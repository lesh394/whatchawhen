import { WorkCategory } from '../types';

export const NON_LATIN_SCRIPT_REGEX =
  /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Thai}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Georgian}\p{Script=Armenian}]/u;

export const NON_ENGLISH_LATIN_CHAR_REGEX =
  /[łŁńŃśŚźŹżŻćĆčČřŘěĚůŮşŞğĞıİőŐűŰăĂđĐơƠưƯßẞþÞðÐøØåÅ]/;

export const FOREIGN_LEADING_ARTICLE_REGEX =
  /^(?:le|la(?!\s+la\b|\s+crosse\b|\s+jolla\b|\s+paz\b)|les(?!\s+paul\b)|l'|un|une|des(?!\s+moines\b)|du(?!\s+bois\b)|au(?!\s+pair\b)|aux|el(?!\s+paso\b|\s+dorado\b|\s+salvador\b|\s+ni[nñ]o\b)|los(?!\s+angeles\b|\s+alamos\b)|las(?!\s+vegas\b|\s+cruces\b)|una|unos|unas|der|die(?!,|(?:\s+(?:hard|trying|young|alone|first|twice|laughing|with|for|another|before|on|in|now|tomorrow|later|here|fast|slow|today|tonight|slowly|my|by|well)\b))|das|ein|eine|einen|einem|il|lo(?!\s+and\s+behold\b)|gli|uno|het|een|os|um|uma|en(?!\s+masse\b|\s+route\b|\s+garde\b)|ett|det)\s+/i;

export const FOREIGN_GRAMMAR_OR_CONTENT_WORD_REGEX =
  /\b(?:della|delle|degli|dello|nell'|sull'|dell'|all'|agli|alle|dalla|dalle|nel|senza|contro|dopo|sempre|anche|tutto|tutti|essere|zur|zum|über|nicht|noch|auch|durch|gegen|ohne|zwischen|kleine|große|welt|liebe|leben|nacht|avec|pour|dans|chez|sans|entre|sous|toujours|jamais|petit|petite|femme|homme|cœur|coeur|garçon|fille|monde|nuit|amour|sobre|hacia|desde|siempre|nunca|muerte|coraz[oó]n|peque[nñ]o|peque[nñ]a|viento|sombra|sangre|para[ií]so|mujer|hombre|noche|tiempo|mundo|sue[nñ]o|sue[nñ]os|ciudad|camino|puerta|ni[nñ]o|ni[nñ]a|a[nñ]os|d[ií]as|soledad|libertad|esperanza|palabras|historias|cuentos|chansons|lettres|histoires|m[eé]moires|fleurs|ombres|liefde|wereld|och|för|från|inte|eller|efter|över|v[aä]rld|k[aä]rlek|livet|ikke|k[æa]rlighed|verden|przez|jest|oraz|tego|kt[oó]ry|mi[lł]o[sś][cć]|świat|život|svět|svijet|ljubav|bi[zž]uterije|a[sş]k|hayat|gece|d[uü]nya)\b/i;

export const FOREIGN_LOWERCASE_CONNECTOR_REGEX =
  /\b(?:et|des|aux)\b|\bde\s+(?:la|l'|los|las|un|una|mi|tu|su|sus|nuestro|mes|tes|ses)\b|\s+y\s+(?:el|la|los|las|un|una|mi|su)\b/;

export const FOREIGN_PHRASE_REGEX =
  /\b(?:la vie|une vie|ma vie|sa vie|la vida|del mundo|del amor|del sol|del tiempo|del mar|do amor|da vida)\b/i;

export const NON_ENGLISH_BOOK_LOAN_WHITELIST =
  /^(?:les mis[eé]rables|le morte d'arthur|el dorado)$/i;

export const NON_ENGLISH_ALBUM_LANGUAGE_REGEX =
  /\b(?:spanish|french|german|italian|portuguese|japanese|korean|mandarin|cantonese|chinese|russian|polish|swedish|norwegian|danish|finnish|dutch|turkish|arabic|hindi|tamil|telugu|punjabi|bengali|thai|vietnamese|indonesian|malay|tagalog|filipino|greek|czech|slovak|hungarian|romanian|bulgarian|serbian|croatian|ukrainian|hebrew|persian|icelandic|catalan|basque|galician|welsh|latin|swahili|yoruba)[- ]language\b|\b(?:sung|recorded|performed)\s+in\s+(?:spanish|french|german|italian|portuguese|japanese|korean|mandarin|cantonese|russian|polish|swedish|norwegian|danish|finnish|dutch|turkish|arabic|hindi|tamil|telugu|thai|vietnamese|indonesian|greek|czech|hungarian|romanian|serbian|croatian|ukrainian|hebrew|icelandic)\b|\b(?:k-pop|j-pop|c-pop|cantopop|mandopop|reggaeton|latin trap|latin pop|bollywood|tollywood|kollywood|schlager|chanson|mpb|sertanejo|forr[oó]|enka|visual kei|ra[iï]|qawwali|fado|flamenco)\b/i;

const LITERAL_PAREN_TRANSLATION_REGEX =
  /\(([^)]*(?:\b(?:japanese|spanish|french|german|russian|italian|korean|chinese|mandarin|cantonese|portuguese|swedish|norwegian|danish|dutch|polish|czech|hungarian|greek|turkish|arabic|hebrew|hindi|latin|original)\b[^)]*:|:\s*[^\u0020-\u007F])[^)]*)\blit\./i;

function normalizeCmp(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function hasNonEnglishTitleMarkers(
  cleanTitle: string,
  extract: string,
  category: WorkCategory
): boolean {
  const normalizedTitle = (cleanTitle || '').replace(/[’‘`]/g, "'").trim();
  if (!normalizedTitle) return true;

  if (category === 'books' && NON_ENGLISH_BOOK_LOAN_WHITELIST.test(normalizedTitle)) {
    return false;
  }

  if (NON_LATIN_SCRIPT_REGEX.test(normalizedTitle)) return true;
  if (NON_ENGLISH_LATIN_CHAR_REGEX.test(normalizedTitle)) return true;

  if (
    FOREIGN_LEADING_ARTICLE_REGEX.test(normalizedTitle) ||
    /^l'[a-zà-ÿ]/i.test(normalizedTitle) ||
    /^de\s+(?:la|l'|los|las|un|una|cara)\b/i.test(normalizedTitle)
  ) {
    return true;
  }

  if (
    FOREIGN_GRAMMAR_OR_CONTENT_WORD_REGEX.test(normalizedTitle) ||
    FOREIGN_LOWERCASE_CONNECTOR_REGEX.test(normalizedTitle) ||
    FOREIGN_PHRASE_REGEX.test(normalizedTitle)
  ) {
    return true;
  }

  const headExtract = (extract || '').slice(0, 260);
  if (
    /\([^)]{0,140}\b(?:in\s+english|english)\s*:/i.test(headExtract) ||
    /,\s*(?:known in english as|translated into english as|published in english as|released in english as)\b/i.test(
      headExtract
    )
  ) {
    return true;
  }

  // Catch untranslated romanized titles (e.g., "Hana no Furu Gogo (Japanese: ..., Hepburn: Hana no furu gogo)")
  const romanMatch = headExtract.match(
    /\([^)]{0,160}\b(?:hepburn|romanized|revised romanization|pinyin)\s*:\s*([^,);]+)/i
  );
  if (romanMatch && normalizeCmp(romanMatch[1]) === normalizeCmp(normalizedTitle)) {
    return true;
  }

  // Catch untranslated non-Latin/foreign titles glossed only literally, e.g. "Kokoro (Japanese: こころ, lit. 'heart')"
  const litMatch = headExtract.match(LITERAL_PAREN_TRANSLATION_REGEX);
  if (litMatch) {
    const beforeLit = litMatch[1]
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\b(?:original(?:ly)?(?:\s+title)?(?:\s+in)?|[a-z]+(?:[- ]language)?|pronounced|pron\.?|hepburn|romanized|revised romanization|pinyin)\s*:/gi, ' ')
      .replace(new RegExp(NON_LATIN_SCRIPT_REGEX.source, 'gu'), ' ');
    const remainingLatin = normalizeCmp(beforeLit);
    if (!remainingLatin || remainingLatin === normalizeCmp(normalizedTitle)) {
      return true;
    }
  }

  return false;
}

export function isNonEnglishAlbum(
  cleanTitle: string,
  desc: string,
  extract: string
): boolean {
  if (hasNonEnglishTitleMarkers(cleanTitle, extract, 'music')) {
    return true;
  }
  const intro = `${desc || ''} ${(extract || '').slice(0, 320)}`;
  return NON_ENGLISH_ALBUM_LANGUAGE_REGEX.test(intro);
}

const NON_ENGLISH_FILM_LANGUAGE_REGEX =
  /\b(?:french|spanish|german|italian|japanese|korean|south korean|mandarin|cantonese|chinese|russian|polish|swedish|norwegian|danish|finnish|dutch|turkish|arabic|hindi|tamil|telugu|malayalam|kannada|marathi|punjabi|bengali|thai|vietnamese|indonesian|tagalog|filipino|greek|czech|hungarian|romanian|bulgarian|serbian|croatian|ukrainian|hebrew|persian|iranian|icelandic|portuguese|brazilian|mexican|argentine|colombian|chilean|taiwanese|hong kong)[- ]language\b|\b(?:hindi|tamil|telugu|malayalam|kannada|bollywood|tollywood|kollywood|anime|japanese animated)\b[^.]{0,30}\b(?:film|movie)\b/i;

const FOREIGN_COUNTRY_FILM_REGEX =
  /\bis\s+(?:a|an)\s+(?:19\d{2}|20\d{2})\s+(?:french|spanish|german|italian|japanese|korean|south korean|chinese|russian|soviet|polish|swedish|norwegian|danish|finnish|dutch|turkish|indian|hindi|tamil|telugu|malayalam|kannada|bengali|thai|vietnamese|indonesian|filipino|greek|czech|czechoslovak|hungarian|romanian|bulgarian|serbian|yugoslav|croatian|ukrainian|israeli|iranian|persian|icelandic|portuguese|brazilian|mexican|argentine|colombian|chilean|taiwanese|hong kong|belgian|swiss|austrian|egyptian|nigerian|senegalese|moroccan)\b[^.]{0,45}\b(?:film|movie)\b/i;

const ENGLISH_COUNTRY_TOKEN_REGEX =
  /\b(?:american|british|english|canadian|australian|irish|new zealand|scottish|welsh)\b/i;

export function isNonEnglishFilm(
  cleanTitle: string,
  desc: string,
  extract: string
): boolean {
  if (hasNonEnglishTitleMarkers(cleanTitle, extract, 'movies')) {
    return true;
  }
  const intro = `${desc || ''} ${(extract || '').slice(0, 360)}`;
  if (/\benglish[- ]language\b/i.test(intro)) {
    return false;
  }
  if (NON_ENGLISH_FILM_LANGUAGE_REGEX.test(intro)) {
    return true;
  }
  const firstSentence = (extract || '').split(/(?<=[.!?])\s/)[0] || '';
  if (
    FOREIGN_COUNTRY_FILM_REGEX.test(firstSentence) &&
    !ENGLISH_COUNTRY_TOKEN_REGEX.test(firstSentence)
  ) {
    return true;
  }
  return false;
}

const TRANSLATED_SOURCE_LANGUAGES =
  'russian|french|german|spanish|italian|japanese|portuguese|swedish|norwegian|danish|dutch|polish|czech|hungarian|chinese|mandarin|korean|greek|ancient greek|turkish|hebrew|arabic|finnish|icelandic|catalan|romanian|serbian|croatian|ukrainian|yiddish|persian|hindi|bengali|urdu|latin|old norse|albanian|bulgarian|slovak|slovene|estonian|latvian|lithuanian';

const TRANSLATED_PAREN_REGEX = new RegExp(
  `^[^(]{0,160}\\((?:original(?:ly)?(?: title)?(?: in)?\\s+)?(?:${TRANSLATED_SOURCE_LANGUAGES})(?:[- ]language)?(?: title)?\\s*:`,
  'i'
);
const TRANSLATED_DESC_REGEX = new RegExp(
  `\\b(?:${TRANSLATED_SOURCE_LANGUAGES})\\b[^.]{0,40}\\b(?:novel|novella|book|story|epic|poem|fairy tale)\\b`,
  'i'
);
const TRANSLATED_AUTHOR_REGEX = new RegExp(
  `\\bby\\s+(?:the\\s+)?(?:${TRANSLATED_SOURCE_LANGUAGES})\\b[^.]{0,30}\\b(?:author|writer|novelist|poet)\\b|\\b(?:(?:originally|first)\\s+)?(?:written|composed|published)\\s+in\\s+(?:(?:early|late|modern|old|middle|classical|ancient)\\s+){0,2}(?:${TRANSLATED_SOURCE_LANGUAGES})\\b|\\b(?:also\\s+)?translated\\s+(?:from|into\\s+english|as)\\b|\\balso\\s+published\\s+in\\s+english\\s+as\\b`,
  'i'
);

/**
 * True when a book was originally written in a language other than English (e.g. Crime and Punishment).
 * Wikipedia's lead image for such works is often a foreign-language first edition, so callers should
 * swap to an English-language edition cover.
 */
export function isTranslatedWork(item: {
  category: WorkCategory;
  wikiExtract?: string;
  genreOrMovement?: string;
  hint1?: string;
}): boolean {
  if (item.category !== 'books') return false;
  const extract = (item.wikiExtract || '').slice(0, 420);
  if (TRANSLATED_PAREN_REGEX.test(extract)) return true;
  const firstSentence = extract.split(/(?<=[.!?])\s/)[0] || '';
  if (
    TRANSLATED_DESC_REGEX.test(firstSentence) &&
    !/\b(?:english|american|british|irish|scottish|welsh|canadian|australian)\b[^.]{0,20}\b(?:novel|novella|book)\b/i.test(
      firstSentence
    )
  ) {
    return true;
  }
  if (TRANSLATED_AUTHOR_REGEX.test(extract)) return true;
  return false;
}

const FOREIGN_COVER_FILENAME_TOKEN_REGEX =
  /(?:^|[\s_.-])(?:die_verwandlung|l['']?etranger|don_quijote|le_petit_prince|prestuplenie|voyna|russian|french|german|spanish|italian|japanese|portuguese|polish|dutch|swedish|chinese|korean|turkish|arabic|hebrew|czech|hungarian|greek|orig(?:inal)?_ed(?:ition)?|1st_?ed_(?:fr|de|ru|es|it|jp|pl|nl)|(?:fr|de|ru|es|it|jp)_cover)(?:$|[\s_.-])/i;

const FOREIGN_COVER_LEADING_ARTICLE_REGEX =
  /^(?:le|la|les|l'|el|los|las|der|die|das|il|lo|gli|un|une|una|het|een)[\s_-]+/i;

/**
 * Detects foreign-language book cover filenames on Wikimedia/OpenLibrary URLs
 * (e.g. `Franz_Kafka_-_Die_Verwandlung.jpg`, `L'Étranger_-_Albert_Camus.jpg`, `Title_page_first_edition_Don_Quijote.jpg`).
 */
export function isForeignBookCoverUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const rawPath = url.split('?')[0].split('#')[0];
  const lastSegment = rawPath.split('/').pop() || '';
  let decoded = lastSegment;
  try {
    decoded = decodeURIComponent(lastSegment);
  } catch {
    // Keep raw segment if malformed percent-encoding
  }
  const stem = decoded
    .replace(/\.(?:jpg|jpeg|png|webp|gif|tif|tiff)$/i, '')
    .replace(/^\d+px-/, '');
  if (!stem) return false;

  if (NON_LATIN_SCRIPT_REGEX.test(stem) || NON_ENGLISH_LATIN_CHAR_REGEX.test(stem)) {
    return true;
  }

  const normalized = stem
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'");

  if (FOREIGN_COVER_FILENAME_TOKEN_REGEX.test(normalized)) {
    return true;
  }

  const underscoredNorm = normalized.replace(/[\s-]+/g, '_');
  if (
    FOREIGN_COVER_LEADING_ARTICLE_REGEX.test(normalized) &&
    !/^(?:les_miserables|el_dorado)\b/i.test(underscoredNorm)
  ) {
    return true;
  }

  return false;
}
