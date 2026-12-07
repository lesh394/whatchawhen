import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const require = createRequire(path.join(repoRoot, 'package.json'));
const esbuild = require('esbuild');

const USER_AGENT = 'WhatchaWhenFameBuilder/1.0 (education@whatchawhen.game)';
const cacheDir = path.join(repoRoot, 'node_modules', '.cache', 'build-fame-index');
fs.mkdirSync(cacheDir, { recursive: true });
const bundlePath = path.join(cacheDir, 'engine.bundle.mjs');

const entryShim = `
export { CULTURAL_ITEMS } from ${JSON.stringify(path.join(repoRoot, 'src/data/items.ts'))};
export { MUSIC_DISTRACTORS, BOOKS_DISTRACTORS, ART_DISTRACTORS } from ${JSON.stringify(path.join(repoRoot, 'src/services/choices.ts'))};
export { hasNonEnglishTitleMarkers, isNonEnglishAlbum } from ${JSON.stringify(path.join(repoRoot, 'src/services/languageFilters.ts'))};
export { getCuratedCategoryNames, parseWikiBatchPageToItem, toCanonicalWorkKey } from ${JSON.stringify(path.join(repoRoot, 'src/services/liveWikipediaEngine.ts'))};
`;
const shimPath = path.join(cacheDir, 'shim.ts');
fs.writeFileSync(shimPath, entryShim, 'utf8');

await esbuild.build({
  entryPoints: [shimPath],
  outfile: bundlePath,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2023',
  plugins: [
    {
      name: 'stub-ocr-worker',
      setup(build) {
        build.onResolve({ filter: /coverTextScanner$/ }, () => ({
          path: 'stub-cover-text-scanner',
          namespace: 'stub',
        }));
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
          contents: `
            export function prewarmCoverTextScanner() {}
            export async function scanCoverForItem() { return null; }
          `,
          loader: 'js',
        }));
      },
    },
  ],
});

const mod = await import(`file:///${bundlePath.replace(/\\/g, '/')}?t=${Date.now()}`);
const {
  CULTURAL_ITEMS,
  MUSIC_DISTRACTORS,
  BOOKS_DISTRACTORS,
  ART_DISTRACTORS,
  hasNonEnglishTitleMarkers,
  getCuratedCategoryNames,
  parseWikiBatchPageToItem,
  toCanonicalWorkKey,
} = mod;

async function fetchWikiJson(paramsObj, retries = 4) {
  const qs = new URLSearchParams({ action: 'query', format: 'json', ...paramsObj });
  const url = `https://en.wikipedia.org/w/api.php?${qs.toString()}`;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (res.ok) return await res.json();
      if (res.status === 429 || res.status >= 500) {
        await new Promise(r => setTimeout(r, 700 * (attempt + 1)));
        continue;
      }
      return null;
    } catch {
      if (attempt < retries) await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  return null;
}

async function mapLimit(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (true) {
      const i = idx++;
      if (i >= items.length) break;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

function prefilterCandidate(title, desc, pageLength, category) {
  if (!title || /^(?:Category:|File:|List of|History of|Timeline of|Index of|Outline of)/i.test(title)) {
    return false;
  }
  if (/\b(?:discography|bibliography|videography|filmography)\b/i.test(title)) return false;

  const minLen = category === 'music' ? 10000 : category === 'books' ? 6000 : 5000;
  if (pageLength < minLen) return false;

  const dLower = (desc || '').toLowerCase();
  if (category === 'books') {
    if (hasNonEnglishTitleMarkers(title.replace(/\s*\([^)]*\)\s*$/, ''), '', 'books')) return false;
  } else if (category === 'music') {
    if (
      /\b(?:song|single|musical|stage musical|opera|symphony|composition|piece|march|hymn|aria|ballet|instrumental)\b/i.test(
        dLower
      ) &&
      !/\balbum\b|\bsoundtrack\b|\bmixtape\b|\bep\b|\blp\b/i.test(dLower)
    ) {
      return false;
    }
  } else {
    if (
      /^(?:paintings\s+(?:of|by|in)|works\s+(?:of|by)|drawings\s+(?:of|by))\b/i.test(title) ||
      /\b(?:rose|blue)\s+period\b/i.test(title) ||
      /\([^)]*\bseries\b[^)]*\)/i.test(title) ||
      /\b(?:painting series|series by)\b/i.test(dLower)
    ) {
      return false;
    }
  }
  return true;
}

async function buildCategoryIndex(category, targetKeep, maxValidate, crawlCap) {
  const t0 = Date.now();
  const baseCats = getCuratedCategoryNames(category);
  const recentCats =
    category === 'music'
      ? Array.from({ length: 10 }, (_, i) => `Category:${2015 + i}_albums`)
      : category === 'books'
      ? Array.from({ length: 25 }, (_, i) => `Category:${2000 + i}_English-language_novels`)
      : [];

  const allCats = Array.from(new Set([...baseCats, ...recentCats]));
  console.log(`\n[${category.toUpperCase()}] Phase 1: crawling ${allCats.length} categories...`);

  const candidates = new Map(); // pageid -> { title, pageid, length, desc, boosted, seeded }

  const prestigePrefixes = new Set(baseCats.slice(0, category === 'music' ? 13 : category === 'books' ? 6 : 63));

  await mapLimit(allCats, 6, async catName => {
    let cont = {};
    const isPrestige = prestigePrefixes.has(catName);
    for (let pageNo = 0; pageNo < 3; pageNo++) {
      const data = await fetchWikiJson({
        generator: 'categorymembers',
        gcmtitle: catName,
        gcmtype: 'page',
        gcmlimit: '500',
        prop: 'info|description',
        ...cont,
      });
      if (!data?.query?.pages) break;
      for (const p of Object.values(data.query.pages)) {
        if (!p || !p.title || typeof p.pageid !== 'number') continue;
        const len = typeof p.length === 'number' ? p.length : 0;
        const desc = String(p.description || '');
        if (!prefilterCandidate(p.title, desc, len, category)) continue;
        const prev = candidates.get(p.pageid);
        candidates.set(p.pageid, {
          title: p.title,
          pageid: p.pageid,
          length: len,
          desc,
          boosted: Boolean(prev?.boosted || isPrestige),
          seeded: Boolean(prev?.seeded),
        });
      }
      if (data.continue && Object.keys(data.continue).length > 0) {
        const { continue: _c, ...rest } = data.continue;
        cont = rest;
        if (Object.keys(cont).length === 0) break;
      } else {
        break;
      }
    }
  });

  // Seed canonical items from CULTURAL_ITEMS + *_DISTRACTORS
  const seededYearBySlug = new Map();
  const seededYearByTitle = new Map();
  const seededItemsForCat = CULTURAL_ITEMS.filter(it => it.category === category);
  for (const it of seededItemsForCat) {
    if (it.wikiSlug) seededYearBySlug.set(it.wikiSlug.toLowerCase(), it.year);
    if (it.title) seededYearByTitle.set(it.title.toLowerCase(), it.year);
  }
  const seededSlugs = new Set(seededItemsForCat.map(it => it.wikiSlug));
  const extraTitles =
    category === 'music'
      ? MUSIC_DISTRACTORS
      : category === 'books'
      ? BOOKS_DISTRACTORS
      : ART_DISTRACTORS;
  const seedLookupTitles = Array.from(
    new Set([
      ...seededSlugs,
      ...extraTitles.map(d => d.title.replace(/\s+/g, '_')),
    ])
  );
  for (let i = 0; i < seedLookupTitles.length; i += 40) {
    const chunk = seedLookupTitles.slice(i, i + 40);
    const data = await fetchWikiJson({
      titles: chunk.join('|'),
      prop: 'info|description',
      redirects: '1',
    });
    for (const p of Object.values(data?.query?.pages || {})) {
      if (!p || typeof p.pageid !== 'number' || p.missing !== undefined) continue;
      const len = typeof p.length === 'number' ? p.length : 0;
      const desc = String(p.description || '');
      if (!prefilterCandidate(p.title, desc, len, category)) continue;
      candidates.set(p.pageid, {
        title: p.title,
        pageid: p.pageid,
        length: len,
        desc,
        boosted: true,
        seeded: true,
      });
    }
  }

  console.log(`[${category.toUpperCase()}] Phase 1 collected ${candidates.size} pre-filtered pages (${((Date.now() - t0) / 1000).toFixed(1)}s)`);

  // Rank & cap before fetching pageviews
  const sortedPhase1 = Array.from(candidates.values()).sort((a, b) => {
    const sa = (a.seeded ? 3.0 : a.boosted ? 1.4 : 1.0) * a.length;
    const sb = (b.seeded ? 3.0 : b.boosted ? 1.4 : 1.0) * b.length;
    return sb - sa;
  });
  const topForPv = sortedPhase1.slice(0, crawlCap);

  // Phase 2: Batched 7-day pageviews (30 pageids per call, concurrency 3, follow continue + retry 0-pv chunks)
  console.log(`[${category.toUpperCase()}] Phase 2: querying 7d pageviews for ${topForPv.length} candidates...`);
  const pvChunks = [];
  for (let i = 0; i < topForPv.length; i += 30) {
    pvChunks.push(topForPv.slice(i, i + 30));
  }

  await mapLimit(pvChunks, 3, async chunk => {
    const pageidsParam = chunk.map(c => c.pageid).join('|');
    const byId = new Map();

    for (let retry = 0; retry < 3; retry++) {
      let cont = {};
      let pagesWithPvInChunk = 0;

      for (let hop = 0; hop < 10; hop++) {
        const data = await fetchWikiJson({
          pageids: pageidsParam,
          prop: 'pageviews',
          pvipdays: '7',
          ...cont,
        });
        if (!data?.query?.pages) break;
        for (const p of Object.values(data.query.pages)) {
          if (!p || typeof p.pageid !== 'number' || !p.pageviews) continue;
          let total = 0;
          let hasNumeric = false;
          for (const v of Object.values(p.pageviews)) {
            if (typeof v === 'number' && Number.isFinite(v)) {
              hasNumeric = true;
              if (v > 0) total += v;
            }
          }
          if (hasNumeric) {
            pagesWithPvInChunk++;
            byId.set(p.pageid, (byId.get(p.pageid) || 0) + total);
          }
        }
        if (data.continue && Object.keys(data.continue).length > 0) {
          const { continue: _c, ...rest } = data.continue;
          cont = rest;
          if (Object.keys(cont).length === 0) break;
        } else {
          break;
        }
      }

      if (pagesWithPvInChunk > 0) break;
      await new Promise(r => setTimeout(r, 600));
    }

    for (const c of chunk) {
      const pv7 = byId.get(c.pageid) || 0;
      const fameScore =
        Math.log10(pv7 + 10) * 1.0 + Math.log10(c.length + 1000) * 0.45 + (c.seeded ? 0.15 : 0);
      c.pv7 = pv7;
      c.fameScore = fameScore;
    }
  });

  topForPv.sort((a, b) => (b.fameScore || 0) - (a.fameScore || 0));
  const toValidate = topForPv.slice(0, maxValidate);

  // Phase 3: Full validation pass via parseWikiBatchPageToItem (20 titles per call, concurrency 6)
  console.log(`[${category.toUpperCase()}] Phase 3: strictly validating top ${toValidate.length} works...`);
  const valChunks = [];
  for (let i = 0; i < toValidate.length; i += 20) {
    valChunks.push(toValidate.slice(i, i + 20));
  }

  const chunkResults = await mapLimit(valChunks, 6, async chunk => {
    const data = await fetchWikiJson({
      titles: chunk.map(c => c.title).join('|'),
      prop: 'pageimages|extracts|description|info',
      piprop: 'thumbnail|original',
      pithumbsize: '400',
      pilicense: 'any',
      pilimit: '20',
      exintro: '1',
      explaintext: '1',
      exsentences: '6',
      exlimit: '20',
      inprop: 'canonicalurl',
      redirects: '1',
    });
    const pagesByPid = new Map();
    const pagesByTitle = new Map();
    for (const p of Object.values(data?.query?.pages || {})) {
      if (!p || !p.title) continue;
      if (typeof p.pageid === 'number') pagesByPid.set(p.pageid, p);
      pagesByTitle.set(p.title.toLowerCase(), p);
    }

    const validInOrder = [];
    for (const c of chunk) {
      const page = pagesByPid.get(c.pageid) || pagesByTitle.get(c.title.toLowerCase());
      if (!page) continue;
      const pageSlugLower = String(page.title).replace(/\s+/g, '_').toLowerCase();
      const expectedYear =
        seededYearBySlug.get(pageSlugLower) ??
        seededYearByTitle.get(String(page.title).toLowerCase());
      const item = parseWikiBatchPageToItem(page, category, expectedYear, 'prestige', true);
      if (item) {
        validInOrder.push({ ...c, item });
      }
    }
    return validInOrder;
  });

  const finalSlugs = [];
  const seenSlugs = new Set();
  const seenWorkKeys = new Set();

  for (const group of chunkResults) {
    for (const entry of group || []) {
      const { item } = entry;
      const slugLower = item.wikiSlug.toLowerCase();
      const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
      if (seenSlugs.has(slugLower) || seenWorkKeys.has(workKey)) continue;
      seenSlugs.add(slugLower);
      seenWorkKeys.add(workKey);
      finalSlugs.push(item.wikiSlug);
      if (finalSlugs.length >= targetKeep) break;
    }
    if (finalSlugs.length >= targetKeep) break;
  }

  console.log(
    `[${category.toUpperCase()}] Done: ${finalSlugs.length} verified slugs in ${((Date.now() - t0) / 1000).toFixed(1)}s`
  );
  console.log('  Top 20:', finalSlugs.slice(0, 20).join(', '));
  const midStart = Math.max(0, Math.floor(finalSlugs.length / 2) - 5);
  console.log('  Mid 10:', finalSlugs.slice(midStart, midStart + 10).join(', '));
  console.log('  Bottom 10:', finalSlugs.slice(-10).join(', '));

  return finalSlugs;
}

const musicSlugs = await buildCategoryIndex('music', 1400, 1800, 2500);
const bookSlugs = await buildCategoryIndex('books', 1400, 1800, 2400);
const artSlugs = await buildCategoryIndex('art', 1100, 1400, 1800);

if (musicSlugs.length < 800 || bookSlugs.length < 800 || artSlugs.length < 600) {
  throw new Error(
    `Insufficient curated index counts: music=${musicSlugs.length}, books=${bookSlugs.length}, art=${artSlugs.length}`
  );
}

const tsOut = `import { WorkCategory } from '../types';

// Auto-generated by scripts/build-fame-index.mjs — sorted from #1 most famous to hardest
export const FAME_INDEX: Record<WorkCategory, readonly string[]> = {
  music: ${JSON.stringify(musicSlugs, null, 2)},
  books: ${JSON.stringify(bookSlugs, null, 2)},
  art: ${JSON.stringify(artSlugs, null, 2)},
};
`;

const targetFile = path.join(repoRoot, 'src/data/fameIndex.ts');
fs.writeFileSync(targetFile, tsOut, 'utf8');
console.log(`\nWrote ${targetFile} cleanly (music=${musicSlugs.length}, books=${bookSlugs.length}, art=${artSlugs.length}).`);
