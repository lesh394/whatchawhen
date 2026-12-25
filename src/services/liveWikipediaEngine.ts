import { Category, WorkCategory, CulturalItem, Difficulty, FamiliarityTier, GameMode, EasyDistractorMetadata } from '../types';
import { CULTURAL_ITEMS } from '../data/items';
import {
  type TierWeights,
  getCurveProgress,
  getRoundTierWeights,
  sampleTargetTier,
  deriveFamiliarityTier,
  getStaticItemFamiliarityTier,
  tierToSearchProgress,
  computeCandidateSelectionWeight,
  weightedSample,
} from './difficultyCurve';
import { resolveSafeBookCoverItem } from './bookCoverResolver';
import { resolveSafeMusicCoverItem } from './musicCoverResolver';
import { prewarmCoverTextScanner, scanCoverForItem } from './coverTextScanner';
import {
  NON_LATIN_SCRIPT_REGEX,
  hasNonEnglishTitleMarkers,
  isNonEnglishAlbum,
  isNonEnglishFilm,
  isTranslatedWork,
  isForeignBookCoverUrl,
} from './languageFilters';
import {
  getBroadEraLabel,
  sanitizeWikiGenre,
  sanitizeWikiHint,
  scoreDistractorCloseness,
  toEasyOptionKey,
  usesTitleChoices,
  EasyDistractorSource,
  MUSIC_DISTRACTORS,
  BOOKS_DISTRACTORS,
  ART_DISTRACTORS,
  MOVIES_DISTRACTORS,
} from './choices';
import {
  LockedDistractorEntry,
  LockedRoundEntry,
  MultiplayerChallenge,
  createSeededRng,
  seededShuffle,
} from './multiplayer';

export { hasNonEnglishTitleMarkers, isNonEnglishAlbum, isNonEnglishFilm, isTranslatedWork, isForeignBookCoverUrl };
export {
  type FamiliarityTier,
  type TierWeights,
  getRoundTierWeights,
  sampleTargetTier,
  deriveFamiliarityTier,
};

const USER_AGENT = 'WhatchaWhenGame/3.0 (education@whatchawhen.game; open-source-cultural-game)';

export const WORK_CATEGORIES: WorkCategory[] = ['music', 'books', 'art', 'movies'];

function pickConcreteCategory(category: Category, rng: () => number = Math.random): WorkCategory {
  if (category === 'everything') {
    return WORK_CATEGORIES[Math.floor(rng() * WORK_CATEGORIES.length)];
  }
  return category;
}

export type SourceTier = 'prestige' | 'curated' | 'broad';
type PrefixSpan = 'none' | 'small' | 'medium' | 'large';

interface CuratedWikiCategory {
  name: string;
  tier: SourceTier;
  span: PrefixSpan;
}

function makeWikiCats(
  names: readonly string[],
  tier: SourceTier,
  span: PrefixSpan
): CuratedWikiCategory[] {
  return names.map(name => ({
    name: name.startsWith('Category:') ? name : `Category:${name}`,
    tier,
    span,
  }));
}

// Verified Music categories (awards, major English-market labels, iconic studios/producers)
const MUSIC_PRESTIGE_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'Grammy_Hall_of_Fame_Award_recipients',
      'United_States_National_Recording_Registry_albums',
    ],
    'prestige',
    'medium'
  ),
  ...makeWikiCats(
    [
      'Grammy_Award_for_Album_of_the_Year',
      'Juno_Award_for_International_Album_of_the_Year_albums',
      'Brit_Award_for_British_Album_of_the_Year',
      'Grammy_Award_for_Best_Latin_Pop_Album',
      'Grammy_Award_for_Best_Alternative_Music_Album',
      'Mercury_Prize–winning_albums',
      'Grammy_Award_for_Best_Rock_Album',
      'Grammy_Award_for_Best_Pop_Vocal_Album',
      'Grammy_Award_for_Best_R&B_Album',
      'Grammy_Award_for_Best_Rap_Album',
      'Grammy_Award_for_Best_Country_Album',
    ],
    'prestige',
    'small'
  ),
];

const MUSIC_LABEL_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'Columbia_Records_albums',
      'Atlantic_Records_albums',
      'Warner_Records_albums',
      'Capitol_Records_albums',
      'RCA_Records_albums',
      'Epic_Records_albums',
      'MCA_Records_albums',
      'EMI_Records_albums',
      'Polydor_Records_albums',
      'Virgin_Records_albums',
      'Mercury_Records_albums',
      'Blue_Note_Records_albums',
      'Island_Records_albums',
      'A&M_Records_albums',
      'Elektra_Records_albums',
      'Reprise_Records_albums',
      'Verve_Records_albums',
      'Interscope_Records_albums',
      'Arista_Records_albums',
    ],
    'curated',
    'large'
  ),
  ...makeWikiCats(
    [
      'Geffen_Records_albums',
      'Domino_Recording_Company_albums',
      'Sub_Pop_albums',
      'Def_Jam_Recordings_albums',
      'Motown_albums',
      'Chrysalis_Records_albums',
      'Sire_Records_albums',
      'Republic_Records_albums',
      'Parlophone_albums',
      'Vertigo_Records_albums',
      'Rough_Trade_Records_albums',
      '4AD_albums',
      'Matador_Records_albums',
      'Warp_Records_albums',
      'XL_Recordings_albums',
    ],
    'curated',
    'medium'
  ),
  ...makeWikiCats(
    [
      'Harvest_Records_albums',
      'Roc-A-Fella_Records_albums',
      'Aftermath_Entertainment_albums',
      'Factory_Records_albums',
    ],
    'curated',
    'small'
  ),
];

const MUSIC_STUDIO_PRODUCER_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'Albums_recorded_at_Electric_Lady_Studios',
      'Albums_recorded_at_Sunset_Sound_Recorders',
      'Albums_recorded_at_Olympic_Sound_Studios',
      'Albums_produced_by_Timbaland',
      'Albums_produced_by_Steve_Albini',
      'Albums_produced_by_Rick_Rubin',
      'Albums_produced_by_Kanye_West',
    ],
    'curated',
    'medium'
  ),
  ...makeWikiCats(
    [
      'Albums_produced_by_George_Martin',
      'Albums_produced_by_Dr._Dre',
      'Albums_produced_by_Max_Martin',
      'Albums_produced_by_Pharrell_Williams',
      'Albums_produced_by_Brian_Eno',
      'Albums_produced_by_Quincy_Jones',
      'Albums_produced_by_Butch_Vig',
      'Albums_produced_by_Jack_Antonoff',
      'Albums_produced_by_Nigel_Godrich',
    ],
    'curated',
    'small'
  ),
];

// Verified Books categories (literary awards, screen-adapted novels, major genres)
const BOOK_PRESTIGE_CATEGORIES: CuratedWikiCategory[] = makeWikiCats(
  [
    'Pulitzer_Prize_for_Fiction–winning_works',
    'Booker_Prize–winning_works',
    'Hugo_Award_for_Best_Novel–winning_works',
    'Nebula_Award_for_Best_Novel–winning_works',
    'National_Book_Award_for_Fiction–winning_works',
    'Newbery_Medal–winning_works',
  ],
  'prestige',
  'small'
);

const BOOK_EARLY_CLASSIC_CATEGORIES: CuratedWikiCategory[] = makeWikiCats(
  [
    'Epic_poems',
    'Medieval_literature',
    '16th-century_books',
    '17th-century_books',
    'Religious_texts',
  ],
  'prestige',
  'small'
);

const BOOK_ADAPTED_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'American_novels_adapted_into_films',
      'British_novels_adapted_into_films',
      'British_novels_adapted_into_television_shows',
      "Children's_books_adapted_into_films",
    ],
    'curated',
    'large'
  ),
  ...makeWikiCats(
    [
      'American_novels_adapted_into_television_shows',
      'French_novels_adapted_into_films',
      'Science_fiction_novels_adapted_into_films',
      'Horror_novels_adapted_into_films',
      'Fantasy_novels_adapted_into_films',
      'German_novels_adapted_into_films',
      'Japanese_novels_adapted_into_films',
    ],
    'curated',
    'medium'
  ),
  ...makeWikiCats(
    [
      'Italian_novels_adapted_into_films',
      'Russian_novels_adapted_into_films',
      'Canadian_novels_adapted_into_films',
      'Australian_novels_adapted_into_films',
      'Irish_novels_adapted_into_films',
      'Spanish_novels_adapted_into_films',
    ],
    'curated',
    'small'
  ),
];

const BOOK_GENRE_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'American_science_fiction_novels',
      'American_fantasy_novels',
      'British_fantasy_novels',
      'Dystopian_novels',
      'Historical_novels',
    ],
    'curated',
    'large'
  ),
  ...makeWikiCats(['British_science_fiction_novels'], 'curated', 'medium'),
  ...makeWikiCats(
    [
      'Modernist_novels',
      'Detective_novels',
      'Philosophical_novels',
      'Bildungsromans',
      'Satirical_novels',
      'Thriller_novels',
      'Post-apocalyptic_novels',
      'War_novels',
    ],
    'curated',
    'small'
  ),
];

// Verified Art categories (premier museums, broad museums/movements, iconic master painters)
const ART_PREMIER_MUSEUM_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'Paintings_in_the_National_Gallery,_London',
      'Paintings_in_the_Louvre_by_French_artists',
      "Paintings_in_the_Musée_d'Orsay",
      'Paintings_in_the_Uffizi',
    ],
    'prestige',
    'medium'
  ),
  ...makeWikiCats(
    [
      'Paintings_in_the_Rijksmuseum',
      'Paintings_in_the_Louvre_by_Italian_artists',
      'Paintings_in_the_Art_Institute_of_Chicago',
      'Paintings_in_the_Museum_of_Modern_Art_(New_York_City)',
      'Paintings_in_the_Museo_del_Prado_by_Flemish_artists',
      'Paintings_in_the_Louvre_by_Flemish_artists',
      'Paintings_in_the_Museo_del_Prado_by_Italian_artists',
      'Paintings_in_the_Louvre_by_Dutch_artists',
      'Paintings_in_the_Mauritshuis',
    ],
    'prestige',
    'small'
  ),
  ...makeWikiCats(
    [
      'Paintings_in_the_Museo_del_Prado_by_Spanish_artists',
      'Paintings_in_the_Museo_Nacional_Centro_de_Arte_Reina_Sofía',
    ],
    'prestige',
    'none'
  ),
];

const ART_BROAD_MUSEUM_MOVEMENT_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(['Paintings_in_the_Metropolitan_Museum_of_Art'], 'curated', 'large'),
  ...makeWikiCats(
    [
      'Paintings_in_the_National_Gallery_of_Art',
      'Paintings_in_the_Hermitage_Museum',
    ],
    'curated',
    'medium'
  ),
  ...makeWikiCats(
    [
      'Paintings_in_the_Kunsthistorisches_Museum',
      'Paintings_in_the_Gemäldegalerie,_Berlin',
      'Paintings_in_the_Museum_of_Fine_Arts,_Boston',
      'Neoclassical_paintings',
      'Surrealist_paintings',
      'Cubist_paintings',
      'Dutch_Golden_Age_paintings',
      'Renaissance_paintings',
      'Baroque_paintings',
      'Impressionist_paintings',
      'Symbolist_paintings',
    ],
    'curated',
    'small'
  ),
  ...makeWikiCats(['Romantic_paintings', 'Realist_paintings'], 'curated', 'none'),
];

const ART_MASTER_ARTIST_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(['Paintings_by_J._M._W._Turner'], 'prestige', 'medium'),
  ...makeWikiCats(
    [
      'Paintings_by_Vincent_van_Gogh',
      'Paintings_by_Peter_Paul_Rubens',
      'Paintings_by_John_Everett_Millais',
      'Paintings_by_Rembrandt',
      'Paintings_by_El_Greco',
      'Paintings_by_Caravaggio',
      'Paintings_by_Édouard_Manet',
      'Paintings_by_Claude_Monet',
      'Paintings_by_Pablo_Picasso',
      'Paintings_by_Henri_Matisse',
      'Paintings_by_Eugène_Delacroix',
      'Paintings_by_Andy_Warhol',
      'Paintings_by_Salvador_Dalí',
      'Paintings_by_John_Singer_Sargent',
      'Paintings_by_Paul_Cézanne',
      'Paintings_by_Pierre-Auguste_Renoir',
      'Paintings_by_Hieronymus_Bosch',
      'Paintings_by_Pieter_Bruegel_the_Elder',
      'Paintings_by_John_William_Waterhouse',
      'Paintings_by_Francisco_Goya',
      'Paintings_by_Caspar_David_Friedrich',
      'Paintings_by_Jean-Auguste-Dominique_Ingres',
      'Paintings_by_Gustav_Klimt',
      'Genre_paintings_by_Johannes_Vermeer',
      'Paintings_by_Edward_Hopper',
      'Paintings_by_Raphael',
      'Paintings_by_René_Magritte',
      'Paintings_by_Leonardo_da_Vinci',
      'Paintings_by_Jacques-Louis_David',
      'Paintings_by_Camille_Pissarro',
      'Paintings_by_Sandro_Botticelli',
      'Paintings_by_Edvard_Munch',
      "Paintings_by_Georgia_O'Keeffe",
    ],
    'prestige',
    'small'
  ),
  ...makeWikiCats(
    [
      'Paintings_by_Albrecht_Dürer',
      'Paintings_by_Paul_Gauguin',
      'Paintings_by_Edgar_Degas',
      'Paintings_by_Marc_Chagall',
      'Paintings_by_Amedeo_Modigliani',
      'Paintings_by_Titian',
      'Paintings_by_Jan_van_Eyck',
      'Paintings_by_Mark_Rothko',
      'Paintings_by_Diego_Velázquez',
      'Paintings_by_Wassily_Kandinsky',
      'Paintings_by_Jackson_Pollock',
      'Paintings_by_Georges_Seurat',
      'Paintings_by_Egon_Schiele',
      'Paintings_by_Frida_Kahlo',
    ],
    'prestige',
    'none'
  ),
];

// Verified Movies categories (awards, iconic directors, major studios, English-language genres)
const MOVIE_PRESTIGE_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'Best_Picture_Academy_Award_winners',
      'Best_Film_BAFTA_Award_winners',
      'Best_Drama_Picture_Golden_Globe_winners',
      'Best_Musical_or_Comedy_Picture_Golden_Globe_winners',
      'Walt_Disney_Animation_Studios_films',
    ],
    'prestige',
    'small'
  ),
  ...makeWikiCats(
    [
      'Pixar_animated_films',
      'Marvel_Cinematic_Universe_films',
    ],
    'prestige',
    'none'
  ),
];

const MOVIE_TIER1_DIRECTOR_CATEGORIES: CuratedWikiCategory[] = makeWikiCats(
  [
    'Films_directed_by_Steven_Spielberg',
    'Films_directed_by_Christopher_Nolan',
    'Films_directed_by_Martin_Scorsese',
    'Films_directed_by_Quentin_Tarantino',
    'Films_directed_by_Stanley_Kubrick',
    'Films_directed_by_Alfred_Hitchcock',
    'Films_directed_by_Francis_Ford_Coppola',
    'Films_directed_by_James_Cameron',
    'Films_directed_by_Ridley_Scott',
    'Films_directed_by_David_Fincher',
    'Films_directed_by_Peter_Jackson',
    'Films_directed_by_Robert_Zemeckis',
    'Films_directed_by_Tim_Burton',
    'Films_directed_by_the_Coen_brothers',
    'Films_directed_by_George_Lucas',
  ],
  'prestige',
  'none'
);

const MOVIE_ICONIC_DIRECTOR_CATEGORIES: CuratedWikiCategory[] = [
  ...MOVIE_TIER1_DIRECTOR_CATEGORIES,
  ...makeWikiCats(
    [
      'Films_directed_by_Denis_Villeneuve',
      'Films_directed_by_Wes_Anderson',
      'Films_directed_by_Clint_Eastwood',
      'Films_directed_by_Billy_Wilder',
      'Films_directed_by_Orson_Welles',
      'Films_directed_by_Paul_Thomas_Anderson',
      'Films_directed_by_John_Carpenter',
      'Films_directed_by_Sam_Raimi',
      'Films_directed_by_Danny_Boyle',
      'Films_directed_by_Spike_Lee',
      'Films_directed_by_David_Lynch',
      'Films_directed_by_Darren_Aronofsky',
      'Films_directed_by_Edgar_Wright',
      'Films_directed_by_Guillermo_del_Toro',
      'Films_directed_by_Sofia_Coppola',
      'Films_directed_by_Damien_Chazelle',
      'Films_directed_by_Greta_Gerwig',
      'Films_directed_by_Jordan_Peele',
    ],
    'prestige',
    'none'
  ),
];

const MOVIE_STUDIO_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'Warner_Bros._films',
      'Universal_Pictures_films',
      'Paramount_Pictures_films',
      'Columbia_Pictures_films',
      '20th_Century_Fox_films',
      'Metro-Goldwyn-Mayer_films',
    ],
    'curated',
    'large'
  ),
  ...makeWikiCats(
    [
      'New_Line_Cinema_films',
      'Miramax_films',
      'Focus_Features_films',
      'A24_(company)_films',
      'Blumhouse_Productions_films',
    ],
    'curated',
    'medium'
  ),
  ...makeWikiCats(
    [
      'DreamWorks_Animation_films',
      'Searchlight_Pictures_films',
    ],
    'curated',
    'small'
  ),
];

const MOVIE_MAJOR_STUDIO_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'Warner_Bros._films',
      'Universal_Pictures_films',
      'Paramount_Pictures_films',
      'Columbia_Pictures_films',
      '20th_Century_Fox_films',
      'Metro-Goldwyn-Mayer_films',
    ],
    'curated',
    'large'
  ),
  ...makeWikiCats(['New_Line_Cinema_films'], 'curated', 'medium'),
  ...makeWikiCats(['DreamWorks_Animation_films'], 'curated', 'small'),
];

const MOVIE_GENRE_CATEGORIES: CuratedWikiCategory[] = [
  ...makeWikiCats(
    [
      'American_romantic_comedy_films',
      'American_crime_drama_films',
      'British_drama_films',
      'British_comedy_films',
    ],
    'curated',
    'large'
  ),
  ...makeWikiCats(
    [
      'American_psychological_thriller_films',
      'American_science_fiction_action_films',
      'American_neo-noir_films',
      'American_heist_films',
      'American_coming-of-age_comedy-drama_films',
      'American_war_films',
      'American_superhero_films',
      'American_horror_films',
    ],
    'curated',
    'medium'
  ),
];

const SPAN_APPROX_SIZE: Record<PrefixSpan, number> = {
  none: 20,
  small: 60,
  medium: 240,
  large: 800,
};

const COARSE_SORT_PREFIXES = ['', 'C', 'F', 'I', 'L', 'O', 'R', 'T'];
const SORT_PREFIXES = 'ABCDEFGHIJKLMNOPRSTUVW';
const SORT_SUBPREFIXES = [
  'Ab', 'Al', 'An', 'Ar', 'As', 'At', 'Ba', 'Be', 'Bi', 'Bl', 'Bo', 'Br', 'Bu',
  'Ca', 'Ch', 'Ci', 'Cl', 'Co', 'Cr', 'Da', 'De', 'Di', 'Do', 'Dr', 'Ea', 'El',
  'Em', 'En', 'Es', 'Ev', 'Fa', 'Fe', 'Fi', 'Fl', 'Fo', 'Fr', 'Ga', 'Ge', 'Gi',
  'Go', 'Gr', 'Gu', 'Ha', 'He', 'Hi', 'Ho', 'Hu', 'Il', 'Im', 'In', 'It', 'Ja',
  'Je', 'Jo', 'Ju', 'Ka', 'Ke', 'Ki', 'Ko', 'La', 'Le', 'Li', 'Lo', 'Lu', 'Ma',
  'Me', 'Mi', 'Mo', 'Mu', 'My', 'Na', 'Ne', 'Ni', 'No', 'Nu', 'Ob', 'Od', 'Of',
  'Ol', 'On', 'Op', 'Or', 'Ou', 'Pa', 'Pe', 'Ph', 'Pi', 'Pl', 'Po', 'Pr', 'Pu',
  'Qu', 'Ra', 'Re', 'Ri', 'Ro', 'Ru', 'Sa', 'Sc', 'Se', 'Sh', 'Si', 'Sk', 'Sl',
  'Sm', 'So', 'Sp', 'St', 'Su', 'Sw', 'Sy', 'Ta', 'Te', 'Th', 'Ti', 'To', 'Tr',
  'Tu', 'Tw', 'Un', 'Va', 'Ve', 'Vi', 'Vo', 'Wa', 'We', 'Wh', 'Wi', 'Wo', 'Ye',
  'Yo',
];

const SOLO_SEEN_STORAGE_KEY = 'whatchawhen_solo_seen_v1';
const MAX_PERSISTED_SEEN_ENTRIES = 2500;

// In-memory live round queues + random distractor banks populated directly from Wikipedia
const liveQueue: Record<WorkCategory, CulturalItem[]> = {
  music: [],
  books: [],
  art: [],
  movies: [],
};

const liveDistractorBank: Record<WorkCategory, CulturalItem[]> = {
  music: [],
  books: [],
  art: [],
  movies: [],
};

const inflightQueueRefills: Partial<Record<WorkCategory, Promise<void>>> = {};
const seenSlugsSession = new Set<string>();
const seenPageIdsSession = new Set<number>();
const seenWorkKeysSession = new Set<string>();
const seenImageKeysSession = new Set<string>();
const persistedSeenRing: Array<{ s?: string; k?: string; p?: number; m?: string }> = [];
let seenStorageHydrated = false;

export type SeenWorkCandidate = {
  id?: string;
  category: WorkCategory;
  title: string;
  creator: string;
  wikiSlug?: string;
  slug?: string;
  wikiPageId?: number;
  pageId?: number;
  image?: string;
  highResImage?: string;
};

export function extractNormalizedImageKey(url?: string): string {
  if (!url || typeof url !== 'string') return '';
  const clean = url.trim().split('?')[0];
  const wmMatch = clean.match(
    /^https?:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/(?:commons|en)\/(?:thumb\/[0-9a-f]+\/[0-9a-f]+\/([^/]+)\/[^/]+|[0-9a-f]+\/[0-9a-f]+\/([^/]+))$/i
  );
  const rawFile = wmMatch ? wmMatch[1] || wmMatch[2] : '';
  if (!rawFile) return '';
  let decoded = rawFile;
  try {
    decoded = decodeURIComponent(rawFile);
  } catch {
    // Keep raw filename segment if decoding fails
  }
  const norm = decoded
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_\s]+/g, ' ')
    .trim()
    .toLowerCase();
  if (
    norm.length < 8 ||
    /^(?:cover|folder|front|artwork|album|book ?cover|image|photo|portrait|untitled|poster|default|placeholder|no ?cover|unknown)$/.test(
      norm
    )
  ) {
    return '';
  }
  return `wm:${norm}`;
}

function normalizeWorkPart(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toCanonicalWorkKey(
  category: WorkCategory,
  title: string,
  creator?: string
): string {
  const normTitle = normalizeWorkPart(title);
  const rawCreator = (creator || '').trim().toLowerCase();
  const isGeneric =
    !rawCreator ||
    rawCreator === 'acclaimed musician' ||
    rawCreator === 'acclaimed author' ||
    rawCreator === 'master painter' ||
    rawCreator === 'acclaimed director' ||
    rawCreator === 'acclaimed creator';
  const normCreator = isGeneric ? '' : normalizeWorkPart(creator || '');
  return normCreator ? `${category}:${normTitle}::${normCreator}` : `${category}:${normTitle}`;
}

function hydrateSeenStorage() {
  if (seenStorageHydrated) return;
  seenStorageHydrated = true;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(SOLO_SEEN_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const slug = typeof entry.s === 'string' ? entry.s : '';
      const key = typeof entry.k === 'string' ? entry.k : '';
      const pageId = typeof entry.p === 'number' && entry.p > 0 ? entry.p : 0;
      const imgKey = typeof entry.m === 'string' ? entry.m : '';
      if (slug) {
        seenSlugsSession.add(slug);
        seenSlugsSession.add(slug.toLowerCase());
      }
      if (key) seenWorkKeysSession.add(key);
      if (pageId > 0) seenPageIdsSession.add(pageId);
      if (imgKey) seenImageKeysSession.add(imgKey);
      persistedSeenRing.push({
        ...(slug ? { s: slug } : {}),
        ...(key ? { k: key } : {}),
        ...(pageId > 0 ? { p: pageId } : {}),
        ...(imgKey ? { m: imgKey } : {}),
      });
    }
  } catch {
    // Ignore malformed storage
  }
}

export function isWorkSeen(
  item: SeenWorkCandidate,
  extraSeenIds?: ReadonlySet<string>
): boolean {
  hydrateSeenStorage();
  const slug = (item.wikiSlug || item.slug || '').trim();
  const slugLower = slug.toLowerCase();
  const pageId = item.wikiPageId ?? item.pageId;
  const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
  const imgKey = extractNormalizedImageKey(item.image || item.highResImage);

  if (slug && (seenSlugsSession.has(slug) || seenSlugsSession.has(slugLower))) return true;
  if (pageId && seenPageIdsSession.has(pageId)) return true;
  if (workKey && seenWorkKeysSession.has(workKey)) return true;
  if (imgKey && seenImageKeysSession.has(imgKey)) return true;

  if (extraSeenIds) {
    if (item.id && extraSeenIds.has(item.id)) return true;
    if (slug && (extraSeenIds.has(slug) || extraSeenIds.has(slugLower))) return true;
    if (workKey && extraSeenIds.has(workKey)) return true;
    if (pageId && extraSeenIds.has(`pid:${pageId}`)) return true;
    if (imgKey && extraSeenIds.has(imgKey)) return true;
  }
  return false;
}

function isWorkSeenInSet(
  item: SeenWorkCandidate,
  seenSet?: ReadonlySet<string>
): boolean {
  if (!seenSet || seenSet.size === 0) return false;
  const slug = (item.wikiSlug || item.slug || '').trim();
  const slugLower = slug.toLowerCase();
  const pageId = item.wikiPageId ?? item.pageId;
  const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
  const imgKey = extractNormalizedImageKey(item.image || item.highResImage);

  if (item.id && seenSet.has(item.id)) return true;
  if (slug && (seenSet.has(slug) || seenSet.has(slugLower))) return true;
  if (workKey && seenSet.has(workKey)) return true;
  if (pageId && seenSet.has(`pid:${pageId}`)) return true;
  if (imgKey && seenSet.has(imgKey)) return true;
  return false;
}

export function checkLiveDistractorSeen(entry: EasyDistractorSource): boolean {
  if (!entry.category) return false;
  return isWorkSeen({
    id: entry.id,
    category: entry.category,
    title: entry.title,
    creator: entry.creator,
    wikiSlug: entry.slug || entry.wikiSlug,
    wikiPageId: entry.pageId ?? entry.wikiPageId,
    image: entry.image,
  });
}

export function recordSeenWork(item: SeenWorkCandidate): void {
  hydrateSeenStorage();
  const slug = (item.wikiSlug || item.slug || '').trim();
  const slugLower = slug.toLowerCase();
  const pageId = item.wikiPageId ?? item.pageId;
  const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
  const imgKey = extractNormalizedImageKey(item.image || item.highResImage);

  const alreadyRecorded =
    (!slug || seenSlugsSession.has(slugLower)) &&
    seenWorkKeysSession.has(workKey) &&
    (!pageId || seenPageIdsSession.has(pageId)) &&
    (!imgKey || seenImageKeysSession.has(imgKey));

  if (slug) {
    seenSlugsSession.add(slug);
    seenSlugsSession.add(slugLower);
  }
  if (workKey) {
    seenWorkKeysSession.add(workKey);
  }
  if (pageId && pageId > 0) {
    seenPageIdsSession.add(pageId);
  }
  if (imgKey) {
    seenImageKeysSession.add(imgKey);
  }

  if (!alreadyRecorded) {
    persistedSeenRing.push({
      ...(slug ? { s: slug } : {}),
      ...(workKey ? { k: workKey } : {}),
      ...(pageId && pageId > 0 ? { p: pageId } : {}),
      ...(imgKey ? { m: imgKey } : {}),
    });
    if (persistedSeenRing.length > MAX_PERSISTED_SEEN_ENTRIES) {
      persistedSeenRing.splice(0, persistedSeenRing.length - MAX_PERSISTED_SEEN_ENTRIES);
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SOLO_SEEN_STORAGE_KEY, JSON.stringify(persistedSeenRing));
      }
    } catch {
      // Ignore storage quota errors
    }
  }
}

// Polite global queue so parallel Wikipedia requests never trigger HTTP 429
let wikiQueueTail: Promise<void> = Promise.resolve();
let lastWikiRequestAt = 0;

async function fetchJsonThrottled(url: string, retries: number = 3): Promise<any | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const run = wikiQueueTail.then(async () => {
      const waitMs = 110 - (Date.now() - lastWikiRequestAt);
      if (waitMs > 0) {
        await new Promise(r => setTimeout(r, waitMs));
      }
      lastWikiRequestAt = Date.now();
      const init: RequestInit | undefined =
        typeof window === 'undefined' ? { headers: { 'User-Agent': USER_AGENT } } : undefined;
      return fetch(url, init);
    });
    wikiQueueTail = run.then(
      () => undefined,
      () => undefined
    );

    try {
      const res = await run;
      if (res.ok) {
        return await res.json();
      }
      if (res.status === 429 || res.status >= 500) {
        await new Promise(r => setTimeout(r, 550 * (attempt + 1)));
        continue;
      }
      return null;
    } catch {
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 350 * (attempt + 1)));
      }
    }
  }
  return null;
}

// ---------------- WIKIPEDIA PARSING HELPERS ----------------

function cleanCreatorCandidate(raw: string): string {
  let out = (raw || '').trim();
  // Strip verbose descriptor prefixes like "the Dutch writer Willem Frederik Hermans" or "film director Christopher Nolan"
  out = out.replace(
    /^(?:the\s+)?(?:[A-Za-zÀ-ÿ-]+\s+){0,2}(?:author|writer|novelist|poet|painter|artist|sculptor|film director|filmmaker|director|musician|singer(?:-songwriter)?|songwriter|rapper|composer|producer|dj|rock band|pop band|metal band|jazz band|indie band|folk band|band|group|duo|trio|ensemble)\s+(?=[A-ZÀ-Ý])/i,
    ''
  );
  // Strip trailing movie credits clauses like "and written by ..." or "starring ..."
  out = out.replace(
    /\s+(?:and\s+written|and\s+produced|from\s+a\s+screenplay|written\s+by|based\s+on|starring|who\s+co-wrote|who\s+wrote|co-written).*$/i,
    ''
  );
  // Normalize lowercase leading article like "the Mountain Goats" -> "The Mountain Goats"
  out = out.replace(/^the\s+/, 'The ');
  return out.trim();
}

function extractCreator(desc: string, extract: string, category: WorkCategory): string {
  desc = (desc || '').trim();
  extract = (extract || '').trim();

  // Pattern 0 (movies): "directed by <Director>" in extract or description
  if (category === 'movies') {
    const dirDesc = desc.match(/\b(?:directed\s+)?by\s+([^,.(]+)/i);
    if (dirDesc) {
      const candidate = cleanCreatorCandidate(dirDesc[1]);
      if (candidate.length > 1 && candidate.length < 55) return candidate;
    }
    const firstSentenceFilm = extract.split(/[.?!]\s/)[0] || '';
    const dirExt = firstSentenceFilm.match(
      /\bdirected\s+by\s+(?:the\s+)?([A-Z][a-zA-ZÀ-ÿ0-9\s&.'-]+?)(?:,|\s+and\s+(?:written|produced|co-written|starring)|\s+from\s+a|\s+based\s+on|\s+written\s+by|\s+starring|\s*\(|$)/i
    );
    if (dirExt) {
      const candidate = cleanCreatorCandidate(dirExt[1]);
      if (candidate.length > 2 && candidate.length < 55) return candidate;
    }
  }

  // Pattern 1: "... by <Creator>" or "... attributed to <Creator>" in description
  const byMatch = desc.match(/\b(?:by|attributed\s+to)\s+([^,.(]+)/i);
  if (byMatch) {
    const candidate = cleanCreatorCandidate(byMatch[1]);
    if (candidate.length > 1 && candidate.length < 55) return candidate;
  }

  // Pattern 2: "<Year> <Author> novel" / "<Year> <Painter> painting" / "<Year> <Director> film" in description
  const prefixMatch = desc.match(
    /^(?:\d{4}\s+)?([A-Z][a-zA-ZÀ-ÿ\s.'-]+?)\s+(?:novel|novella|book|painting|album|single|film|movie|work)\b/
  );
  if (prefixMatch) {
    const candidate = cleanCreatorCandidate(prefixMatch[1]);
    if (
      candidate.length > 2 &&
      candidate.length < 55 &&
      !/^(?:studio|debut|live|soundtrack|compilation|self-titled|second|third|fourth|fifth|remix|greatest|oil|early|late|young|historical|science|dystopian|fantasy|american|british|english|canadian|australian|irish|animated|epic|superhero|comedy|drama|horror|thriller|action|romantic|science fiction|crime|mystery|biographical|musical|adventure|documentary|disney|walt disney|pixar|dreamworks|marvel|warner|sony|universal|paramount|columbia|20th century)$/i.test(
        candidate
      ) &&
      !/\b(?:disney|pixar|dreamworks|marvel|warner|sony|universal|paramount|columbia|20th century)\b/i.test(
        candidate
      )
    ) {
      return candidate;
    }
  }

  // Pattern 3: First sentence "<verb/workNoun> by <Creator>" or "attributed to <Creator>"
  const firstSentence = extract.split(/[.?!]\s/)[0] || '';
  const extBy = firstSentence.match(
    /\b(?:attributed\s+to|(?:written|painted|recorded|composed|created|executed|authored|sung|performed|directed|novel|novella|book|album|single|song|ep|painting|portrait|fresco|mural|artwork|film|movie|work)\s+by)\s+(?:the\s+)?([A-Z][a-zA-ZÀ-ÿ0-9\s&.'-]+?)(?:,|\s+in\s+|\s+on\s+|\s+for\s+|\s+from\s+|\s+and\s+(?:published|released|written|produced)|\s*\(|$)/i
  );
  if (extBy) {
    const candidate = cleanCreatorCandidate(extBy[1]);
    if (candidate.length > 2 && candidate.length < 55) return candidate;
  }

  // Pattern 4: Strip known filler words in description
  const cleaned = desc
    .replace(/\b\d{4}\b/g, '')
    .replace(
      /\b(?:studio album|debut studio album|novel|novella|painting|oil painting|oil on canvas|fresco|single|debut album|live album|book|feature film|film|movie)\b/gi,
      ''
    )
    .trim();
  if (cleaned.length > 2 && cleaned.length < 40 && !/\b(?:album|book|painting|film|movie|work)\b/i.test(cleaned)) {
    return cleaned;
  }

  return category === 'music'
    ? 'Acclaimed Musician'
    : category === 'books'
    ? 'Acclaimed Author'
    : category === 'movies'
    ? 'Acclaimed Director'
    : 'Master Painter';
}

function cleanWikipediaTitle(title: string): string {
  return title
    .replace(
      /\s*\((?:[A-Za-z0-9À-ÿ.'\s-]{0,30}\s)?(?:\d{4}\s+)?(?:album|novel|novella|painting|single|book|play|EP|song|band|musician|artist|film|movie|series|trilogy|Toorop|Dal[íi]|Monet)\)\s*$/i,
      ''
    )
    .trim();
}

export function extractPageviews7(page: any): number {
  const pv = page?.pageviews;
  if (!pv || typeof pv !== 'object') return 0;
  let total = 0;
  for (const val of Object.values(pv)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      total += val;
    }
  }
  return total;
}

export function meetsNotabilityThreshold(
  pageLength: number,
  pv7: number,
  category: WorkCategory,
  tier: SourceTier,
  isNonEnglish: boolean,
  deterministicOnly: boolean
): boolean {
  const effectivePv7 = deterministicOnly ? 0 : pv7;

  if (category === 'books') {
    if (isNonEnglish) return false;
    if (tier === 'prestige') {
      return pageLength >= 8000 || (effectivePv7 >= 450 && pageLength >= 5000);
    }
    if (tier === 'curated') {
      return pageLength >= 12000 || (effectivePv7 >= 700 && pageLength >= 7500);
    }
    return pageLength >= 18000 || (effectivePv7 >= 1000 && pageLength >= 11000);
  }

  if (category === 'music') {
    if (isNonEnglish) {
      if (tier === 'prestige') {
        return pageLength >= 26000 || (effectivePv7 >= 1500 && pageLength >= 18000);
      }
      return pageLength >= 38000 || (effectivePv7 >= 2600 && pageLength >= 26000);
    }
    if (tier === 'prestige') {
      return pageLength >= 12000 || (effectivePv7 >= 500 && pageLength >= 7500);
    }
    if (tier === 'curated') {
      return pageLength >= 20000 || (effectivePv7 >= 900 && pageLength >= 13000);
    }
    return pageLength >= 28000 || (effectivePv7 >= 1400 && pageLength >= 18000);
  }

  if (category === 'movies') {
    if (isNonEnglish) return false;
    if (tier === 'prestige') {
      return pageLength >= 14000 || (effectivePv7 >= 800 && pageLength >= 9000);
    }
    if (tier === 'curated') {
      return pageLength >= 22000 || (effectivePv7 >= 1200 && pageLength >= 14000);
    }
    return pageLength >= 30000 || (effectivePv7 >= 1800 && pageLength >= 20000);
  }

  // art
  if (isNonEnglish) {
    return pageLength >= 16000 || (effectivePv7 >= 600 && pageLength >= 10000);
  }
  if (tier === 'prestige') {
    return pageLength >= 7500 || (effectivePv7 >= 400 && pageLength >= 5000);
  }
  return pageLength >= 11500 || (effectivePv7 >= 600 && pageLength >= 7500);
}

function isBadThumbnailUrl(url: string): boolean {
  return /\.svg(?:\?|$)|flag_of|coat_of_arms|locator|map_of|commons-logo|question_book|ambox|wikibooks/i.test(
    url
  );
}

function isRelevantWorkPage(
  title: string,
  desc: string,
  extract: string,
  category: WorkCategory
): boolean {
  if (
    /^(?:Category:|File:|List of|History of|Timeline of|Index of|Outline of)/i.test(title) ||
    /\b(?:discography|bibliography|videography|filmography)\b/i.test(title) ||
    /^(?:\d{4}\s+)?(?:Grammy|Latin Grammy|Brit|Juno|MTV|Billboard|American Music|Academy|Pulitzer|Man Booker|Booker|Nobel|Hugo|Nebula|Newbery|Caldecott|Mercury|Polaris|BAFTA|Golden Globe|Palme d'Or|Oscar)\s+(?:Award|Awards|Prize|Medal|for)\b/i.test(
      title.trim()
    )
  ) {
    return false;
  }

  const descLower = (desc || '').toLowerCase();
  const firstClause = (extract || '').split(/[.?!]\s/)[0]?.toLowerCase() || '';
  const combined = `${descLower} ${firstClause}`;

  // Reject biographies, movements, lists, awards, TV/video-game/universe overview pages
  if (
    /\b(?:art movement|style of painting|artistic movement|literary movement|literary genre|music genre|fictional universe|fictional character|television series|tv series|video game|board game|role-playing game|franchise|media franchise|is an? (?:annual )?(?:award|prize|literary award|music award|literary prize|music prize|medal)|award presented (?:by|annually|since))\b/i.test(
      combined
    )
  ) {
    return false;
  }

  if (
    category === 'art' &&
    (/^(?:ancient|baroque|renaissance|impressionist|post-impressionist|dutch golden age|rococo|gothic|modern|contemporary|abstract|western|chinese|japanese|indian|persian|byzantine|flemish|romanesque|neoclassical)\s+painting$/i.test(
      title.trim()
    ) ||
      /^(?:paintings\s+(?:of|by|in)|works\s+(?:of|by)|drawings\s+(?:of|by))\b/i.test(
        title.trim()
      ) ||
      /\b(?:rose|blue)\s+period\b/i.test(title.trim()) ||
      /\([^)]*\bseries\b[^)]*\)/i.test(title.trim()) ||
      /\b(?:painting series|series by)\b/i.test(descLower))
  ) {
    return false;
  }

  // Reject pure person biographies unless description explicitly refers to a creative work
  const hasWorkNoun = /\b(?:album|single|song|ep|mixtape|soundtrack|record|novel|novella|book|story|play|poem|treatise|dialogue|scripture|religious text|religious texts|anthology|classic text|philosophical work|poetry|painting|portrait|fresco|mural|triptych|diptych|polyptych|altarpiece|watercolor|artwork|canvas|panel|film|movie)\b/i.test(
    descLower
  );
  const looksLikeBioDesc = /\b(?:born\s+\d|1[4-9]\d{2}\s*[-–]\s*(?:1[4-9]\d{2}|20\d{2})|\d{4}[-–]\d{4}|painter|sculptor|novelist|author|writer|poet|singer|musician|rapper|bandleader|actor|actress|filmmaker|director|screenwriter)\b/i.test(
    descLower
  );
  if (looksLikeBioDesc && !hasWorkNoun) {
    return false;
  }

  if (category === 'music') {
    // Albums only: reject standalone songs/singles/musicals that live in award categories
    if (
      /\b(?:song|single|musical|stage musical|opera|symphony|composition|piece|march|hymn|aria|ballet|instrumental)\b/i.test(
        descLower
      ) &&
      !/\balbum\b|\bsoundtrack\b|\bmixtape\b|\bep\b|\blp\b/i.test(descLower)
    ) {
      return false;
    }
    return /\b(?:album|ep|mixtape|soundtrack|lp)\b/i.test(combined);
  }
  if (category === 'books') {
    if (
      /\bis (?:a|an) (?:\d{4}\s+)?(?:american|british|japanese|canadian|french|australian|animated)?\s*(?:film|movie|television|tv|video game|manga|comic book)\b/i.test(
        firstClause
      )
    ) {
      return false;
    }
    return /\b(?:novel|novella|book|short story|fiction|romance|thriller|mystery|trilogy|epic poem|narrative poem|treatise|religious text|religious texts|anthology|dialogue|classic text|scripture|philosophical work|poetry|play)\b/i.test(
      combined
    );
  }
  if (category === 'movies') {
    if (
      /\b(?:television series|tv series|miniseries|television film|tv special|video game|soundtrack album|film series|media franchise|short film|animated short|documentary series|web series)\b/i.test(
        combined
      ) ||
      /\((?:film series|franchise|soundtrack|video game)\)\s*$/i.test(title.trim()) ||
      /\bis\s+(?:a|an)\s+(?:\d{4}\s+)?(?:novel|novella|book|comic|manga|play|album|song)\b/i.test(
        firstClause
      )
    ) {
      return false;
    }
    return /\b(?:film|movie)\b/i.test(combined);
  }
  // art
  return /\b(?:painting|oil on|portrait|fresco|mural|triptych|diptych|polyptych|altarpiece|watercolor|canvas|panel|painted|pastel|gouache|tempera|artwork)\b/i.test(
    combined
  );
}

function extractYearFromWikiPage(
  rawTitle: string,
  desc: string,
  extract: string,
  fallbackYear?: number,
  category?: WorkCategory
): number | null {
  const allowAncient = category === 'books';
  const minYear = allowAncient ? -1200 : 1400;

  const parseAncientYear = (text: string): number | null => {
    if (!allowAncient || !text) return null;
    // Exact BCE / BC year: e.g. "375 BC", "c. 800 BCE", "500 BC"
    const bceMatch = text.match(/\b(?:c\.?\s*|circa\s*|around\s*|ca\.?\s*)?(\d{1,4})\s*(?:BCE|BC)\b/i);
    if (bceMatch) {
      const y = -parseInt(bceMatch[1], 10);
      if (y >= minYear && y < 0) return y;
    }
    // Century BCE / BC: e.g. "5th-century BC", "8th century BCE"
    const bceCentury = text.match(/\b(\d{1,2})(?:st|nd|rd|th)[-\s]+century\s*(?:BCE|BC)\b/i);
    if (bceCentury) {
      const c = parseInt(bceCentury[1], 10);
      if (c >= 1 && c <= 12) {
        const y = -((c - 1) * 100 + 50);
        if (y >= minYear && y < 0) return y;
      }
    }
    // Explicit AD / CE year: e.g. "180 CE", "AD 180"
    const ceAfter = text.match(/\b(\d{1,4})\s*(?:CE|AD)\b/i);
    if (ceAfter) {
      const y = parseInt(ceAfter[1], 10);
      if (y >= 1 && y <= 2026) return y;
    }
    const ceBefore = text.match(/\b(?:AD|CE)\s*(\d{1,4})\b/i);
    if (ceBefore) {
      const y = parseInt(ceBefore[1], 10);
      if (y >= 1 && y <= 2026) return y;
    }
    return null;
  };

  const validYears = (text: string): number[] =>
    (allowAncient
      ? text.match(/\b(?:[1-9]\d{2}|1\d{3}|20[0-2]\d)\b/g) || []
      : text.match(/\b(1[4-9]\d{2}|20[0-2]\d)\b/g) || []
    )
      .map(y => parseInt(y, 10))
      .filter(y => y !== 0 && y >= minYear && y <= 2026);

  // 1. Wikipedia short description usually starts with exact year ("1978 novel by ...", "5th-century BC treatise")
  const descAncient = parseAncientYear(desc || '');
  if (descAncient !== null) {
    return descAncient;
  }
  const descYears = validYears(desc || '');
  if (descYears.length > 0) {
    return descYears[0];
  }

  // 2. Strip title prefix & lifespan parentheticals from extract so e.g. "1985 is a novel... published in 1978" gets 1978
  const cleanTitle = cleanWikipediaTitle(rawTitle);
  let body = (extract || '').trim();
  if (cleanTitle && body.toLowerCase().startsWith(cleanTitle.toLowerCase())) {
    body = body.slice(cleanTitle.length);
  }
  // Remove lifespan ranges like "(1853–1890)"
  body = body.replace(/\(\s*(?:c\.\s*)?1[3-9]\d{2}\s*[-–—]\s*(?:1[3-9]\d{2}|20[0-2]\d)\s*\)/g, '');

  const explicitMatch = body.match(
    allowAncient
      ? /\b(?:published|released|painted|completed|created|written|recorded|issued|executed|finished|dated|produced|authored|composed)\s+(?:in|around|c\.?|circa|ca\.?|on|during|between)?\s*(?:[A-Za-z]+\s+\d{0,2},?\s*)?\b([1-9]\d{2}|1\d{3}|20[0-2]\d)\b/i
      : /\b(?:published|released|painted|completed|created|written|recorded|issued|executed|finished|dated|produced)\s+(?:in|around|c\.?|circa|ca\.?|on|during|between)?\s*(?:[A-Za-z]+\s+\d{0,2},?\s*)?\b(1[4-9]\d{2}|20[0-2]\d)\b/i
  );
  if (explicitMatch) {
    const yr = parseInt(explicitMatch[1], 10);
    if (yr !== 0 && yr >= minYear && yr <= 2026) return yr;
  }

  const isYearMatch = body.match(/\bis\s+(?:a|an)\s+(?:c\.?\s*)?(1[4-9]\d{2}|20[0-2]\d)\b/i);
  if (isYearMatch) {
    const yr = parseInt(isYearMatch[1], 10);
    if (yr >= 1400 && yr <= 2026) return yr;
  }

  if (allowAncient && fallbackYear !== undefined && fallbackYear < 1400 && fallbackYear >= minYear) {
    return fallbackYear;
  }

  const bodyAncient = parseAncientYear(body.slice(0, 260));
  if (bodyAncient !== null) {
    return bodyAncient;
  }

  const bodyYears = validYears(body.slice(0, 260));
  if (bodyYears.length > 0) {
    return bodyYears[0];
  }

  return fallbackYear ?? null;
}

interface WikiCategorySource {
  categoryName: string;
  tier: SourceTier;
  span: PrefixSpan;
  approxSize: number;
  expectedYear?: number;
}

function pickFromCuratedList(
  list: readonly CuratedWikiCategory[],
  rng: () => number,
  expectedYear?: number
): WikiCategorySource {
  const chosen = list[Math.floor(rng() * list.length)];
  return {
    categoryName: chosen.name,
    tier: chosen.tier,
    span: chosen.span,
    approxSize: SPAN_APPROX_SIZE[chosen.span],
    expectedYear,
  };
}

const ICONIC_ART_MASTER_SLUGS = new Set([
  'Category:Paintings_by_Leonardo_da_Vinci',
  'Category:Paintings_by_Vincent_van_Gogh',
  'Category:Paintings_by_Claude_Monet',
  'Category:Paintings_by_Pablo_Picasso',
  'Category:Paintings_by_Rembrandt',
  'Category:Paintings_by_Salvador_Dalí',
  'Category:Genre_paintings_by_Johannes_Vermeer',
  'Category:Paintings_by_Andy_Warhol',
  'Category:Paintings_by_Gustav_Klimt',
  'Category:Paintings_by_Edvard_Munch',
  'Category:Paintings_by_Sandro_Botticelli',
  'Category:Paintings_by_Edward_Hopper',
  'Category:Paintings_by_Frida_Kahlo',
  'Category:Paintings_by_Raphael',
  'Category:Paintings_by_Caravaggio',
  'Category:Paintings_by_Édouard_Manet',
  'Category:Paintings_by_Pierre-Auguste_Renoir',
  'Category:Paintings_by_Francisco_Goya',
  'Category:Paintings_by_Hieronymus_Bosch',
  'Category:Paintings_by_René_Magritte',
  'Category:Paintings_by_Edgar_Degas',
  'Category:Paintings_by_Diego_Velázquez',
]);

const ART_ICONIC_MASTER_CATEGORIES: CuratedWikiCategory[] = ART_MASTER_ARTIST_CATEGORIES.filter(c =>
  ICONIC_ART_MASTER_SLUGS.has(c.name)
);
const ART_OTHER_MASTER_CATEGORIES: CuratedWikiCategory[] = ART_MASTER_ARTIST_CATEGORIES.filter(
  c => !ICONIC_ART_MASTER_SLUGS.has(c.name)
);

const BOOK_TIER1_ADAPTED_SLUGS = new Set([
  'Category:American_novels_adapted_into_films',
  'Category:British_novels_adapted_into_films',
  "Category:Children's_books_adapted_into_films",
]);
const BOOK_TIER1_ADAPTED_CATEGORIES: CuratedWikiCategory[] = BOOK_ADAPTED_CATEGORIES.filter(c =>
  BOOK_TIER1_ADAPTED_SLUGS.has(c.name)
);
const BOOK_TIER2_ADAPTED_CATEGORIES: CuratedWikiCategory[] = BOOK_ADAPTED_CATEGORIES.filter(
  c => !BOOK_TIER1_ADAPTED_SLUGS.has(c.name)
);

function pickCategorySource(
  concreteCategory: WorkCategory,
  rng: () => number,
  preferDiverseArt: boolean = false,
  progress: number = 0.25,
  targetTier?: FamiliarityTier
): WikiCategorySource {
  const roll = rng();
  const effectiveTier: FamiliarityTier =
    targetTier ?? (progress < 0.2 ? 1 : progress < 0.48 ? 2 : progress < 0.78 ? 3 : 4);

  if (concreteCategory === 'music') {
    if (effectiveTier === 1) {
      if (roll < 0.78) return pickFromCuratedList(MUSIC_PRESTIGE_CATEGORIES, rng);
      return pickFromCuratedList(MUSIC_LABEL_CATEGORIES, rng);
    }
    if (effectiveTier === 2) {
      if (roll < 0.45) return pickFromCuratedList(MUSIC_PRESTIGE_CATEGORIES, rng);
      if (roll < 0.88) return pickFromCuratedList(MUSIC_LABEL_CATEGORIES, rng);
      return pickFromCuratedList(MUSIC_STUDIO_PRODUCER_CATEGORIES, rng);
    }
    if (effectiveTier === 3) {
      if (roll < 0.5) return pickFromCuratedList(MUSIC_LABEL_CATEGORIES, rng);
      if (roll < 0.78) return pickFromCuratedList(MUSIC_STUDIO_PRODUCER_CATEGORIES, rng);
      const year = Math.floor((1 - Math.pow(rng(), 2.2)) * (2024 - 1965 + 1)) + 1965;
      return {
        categoryName: `Category:${year}_albums`,
        tier: 'broad',
        span: year >= 1972 ? 'large' : 'medium',
        approxSize: year >= 1990 ? 700 : 280,
        expectedYear: year,
      };
    }
    if (roll < 0.35) return pickFromCuratedList(MUSIC_LABEL_CATEGORIES, rng);
    if (roll < 0.6) return pickFromCuratedList(MUSIC_STUDIO_PRODUCER_CATEGORIES, rng);
    const year = Math.floor((1 - Math.pow(rng(), 2.2)) * (2024 - 1958 + 1)) + 1958;
    return {
      categoryName: `Category:${year}_albums`,
      tier: 'broad',
      span: year >= 1972 ? 'large' : 'medium',
      approxSize: year >= 1990 ? 700 : 280,
      expectedYear: year,
    };
  }

  if (concreteCategory === 'books') {
    if (effectiveTier === 1) {
      if (roll < 0.1) return pickFromCuratedList(BOOK_EARLY_CLASSIC_CATEGORIES, rng);
      if (roll < 0.65) return pickFromCuratedList(BOOK_PRESTIGE_CATEGORIES, rng);
      return pickFromCuratedList(BOOK_TIER1_ADAPTED_CATEGORIES, rng);
    }
    if (effectiveTier === 2) {
      if (roll < 0.1) return pickFromCuratedList(BOOK_EARLY_CLASSIC_CATEGORIES, rng);
      if (roll < 0.48) return pickFromCuratedList(BOOK_PRESTIGE_CATEGORIES, rng);
      if (roll < 0.9) return pickFromCuratedList(BOOK_ADAPTED_CATEGORIES, rng);
      return pickFromCuratedList(BOOK_GENRE_CATEGORIES, rng);
    }
    if (effectiveTier === 3) {
      if (roll < 0.4) return pickFromCuratedList(BOOK_TIER2_ADAPTED_CATEGORIES, rng);
      if (roll < 0.76) return pickFromCuratedList(BOOK_GENRE_CATEGORIES, rng);
      const year = Math.floor((1 - Math.pow(rng(), 2.2)) * (2024 - 1920 + 1)) + 1920;
      return {
        categoryName: `Category:${year}_English-language_novels`,
        tier: 'broad',
        span: year >= 1985 ? 'medium' : 'small',
        approxSize: year >= 1985 ? 240 : 90,
        expectedYear: year,
      };
    }
    if (roll < 0.45) return pickFromCuratedList(BOOK_GENRE_CATEGORIES, rng);
    const year = Math.floor((1 - Math.pow(rng(), 2.2)) * (2024 - 1900 + 1)) + 1900;
    return {
      categoryName: `Category:${year}_English-language_novels`,
      tier: 'broad',
      span: year >= 1985 ? 'medium' : 'small',
      approxSize: year >= 1985 ? 240 : 90,
      expectedYear: year,
    };
  }

  if (concreteCategory === 'movies') {
    if (effectiveTier === 1) {
      if (roll < 0.58) return pickFromCuratedList(MOVIE_PRESTIGE_CATEGORIES, rng);
      return pickFromCuratedList(MOVIE_TIER1_DIRECTOR_CATEGORIES, rng);
    }
    if (effectiveTier === 2) {
      if (roll < 0.42) return pickFromCuratedList(MOVIE_PRESTIGE_CATEGORIES, rng);
      if (roll < 0.85) return pickFromCuratedList(MOVIE_ICONIC_DIRECTOR_CATEGORIES, rng);
      return pickFromCuratedList(MOVIE_MAJOR_STUDIO_CATEGORIES, rng);
    }
    if (effectiveTier === 3) {
      if (roll < 0.45) return pickFromCuratedList(MOVIE_STUDIO_CATEGORIES, rng);
      if (roll < 0.8) return pickFromCuratedList(MOVIE_GENRE_CATEGORIES, rng);
      const year = Math.floor((1 - Math.pow(rng(), 2.2)) * (2024 - 1950 + 1)) + 1950;
      return {
        categoryName: `Category:${year}_English-language_films`,
        tier: 'broad',
        span: year >= 1985 ? 'large' : 'medium',
        approxSize: year >= 1995 ? 750 : 320,
        expectedYear: year,
      };
    }
    if (roll < 0.35) return pickFromCuratedList(MOVIE_GENRE_CATEGORIES, rng);
    if (roll < 0.55) return pickFromCuratedList(MOVIE_STUDIO_CATEGORIES, rng);
    const year = Math.floor((1 - Math.pow(rng(), 2.2)) * (2024 - 1935 + 1)) + 1935;
    return {
      categoryName: `Category:${year}_English-language_films`,
      tier: 'broad',
      span: year >= 1985 ? 'large' : 'medium',
      approxSize: year >= 1995 ? 750 : 320,
      expectedYear: year,
    };
  }

  if (effectiveTier === 1) {
    if (roll < 0.5) return pickFromCuratedList(ART_PREMIER_MUSEUM_CATEGORIES, rng);
    return pickFromCuratedList(ART_ICONIC_MASTER_CATEGORIES, rng);
  }
  if (effectiveTier === 2) {
    if (preferDiverseArt && roll < 0.5) {
      return pickFromCuratedList(ART_PREMIER_MUSEUM_CATEGORIES, rng);
    }
    if (roll < 0.45) return pickFromCuratedList(ART_PREMIER_MUSEUM_CATEGORIES, rng);
    if (roll < 0.9) return pickFromCuratedList(ART_MASTER_ARTIST_CATEGORIES, rng);
    return pickFromCuratedList(ART_BROAD_MUSEUM_MOVEMENT_CATEGORIES, rng);
  }
  if (effectiveTier === 3) {
    if (roll < 0.42) return pickFromCuratedList(ART_OTHER_MASTER_CATEGORIES, rng);
    if (roll < 0.85) return pickFromCuratedList(ART_BROAD_MUSEUM_MOVEMENT_CATEGORIES, rng);
    return pickFromCuratedList(ART_PREMIER_MUSEUM_CATEGORIES, rng);
  }
  if (roll < 0.72) return pickFromCuratedList(ART_BROAD_MUSEUM_MOVEMENT_CATEGORIES, rng);
  return pickFromCuratedList(ART_OTHER_MASTER_CATEGORIES, rng);
}

function pickSortPrefixParam(
  source: WikiCategorySource,
  rng: () => number,
  forceNoPrefix: boolean,
  prefixMode: 'auto' | 'letter' | 'sub' = 'auto'
): string {
  const letterIdx = Math.floor(rng() * SORT_PREFIXES.length);
  const subIdx = Math.floor(rng() * SORT_SUBPREFIXES.length);
  const coarseIdx = Math.floor(rng() * COARSE_SORT_PREFIXES.length);
  const modeRoll = rng();
  const dirRoll = rng();

  if (forceNoPrefix || source.span === 'none') {
    return dirRoll < 0.4 ? '&gcmdir=descending' : '';
  }

  if (source.span === 'small') {
    if (prefixMode === 'letter' || modeRoll < 0.85) {
      const coarse = COARSE_SORT_PREFIXES[coarseIdx];
      if (!coarse) {
        return dirRoll < 0.35 ? '&gcmdir=descending' : '';
      }
      return `&gcmstartsortkeyprefix=${coarse}`;
    }
    return dirRoll < 0.4 ? '&gcmdir=descending' : '';
  }

  if (
    source.span === 'large' &&
    (prefixMode === 'sub' || (prefixMode === 'auto' && modeRoll < 0.42))
  ) {
    return `&gcmstartsortkeyprefix=${SORT_SUBPREFIXES[subIdx]}`;
  }
  if (prefixMode === 'letter' || modeRoll < 0.94) {
    return `&gcmstartsortkeyprefix=${SORT_PREFIXES[letterIdx]}`;
  }
  return dirRoll < 0.4 ? '&gcmdir=descending' : '';
}

export function parseWikiBatchPageToItem(
  page: any,
  concreteCategory: WorkCategory,
  expectedYear?: number,
  sourceTier: SourceTier = 'curated',
  deterministicOnly: boolean = false
): CulturalItem | null {
  if (!page || !page.title || !page.thumbnail?.source || !page.extract) return null;
  if (isBadThumbnailUrl(page.thumbnail.source)) return null;
  if (String(page.extract).trim().length < 35) return null;

  const rawTitle = String(page.title);
  const desc = String(page.description || '');
  const extract = String(page.extract || '');

  if (!isRelevantWorkPage(rawTitle, desc, extract, concreteCategory)) return null;

  const cleanTitle = cleanWikipediaTitle(rawTitle);
  const pageLength = typeof page.length === 'number' && Number.isFinite(page.length) ? page.length : 0;
  const pv7 = deterministicOnly ? 0 : extractPageviews7(page);

  let isNonEnglish = false;
  if (concreteCategory === 'books') {
    if (hasNonEnglishTitleMarkers(cleanTitle, extract, 'books')) return null;
  } else if (concreteCategory === 'movies') {
    if (isNonEnglishFilm(cleanTitle, desc, extract)) return null;
  } else if (concreteCategory === 'music') {
    isNonEnglish = isNonEnglishAlbum(cleanTitle, desc, extract);
  } else {
    if (NON_LATIN_SCRIPT_REGEX.test(cleanTitle)) return null;
    isNonEnglish = hasNonEnglishTitleMarkers(cleanTitle, extract, 'art');
  }

  if (
    !meetsNotabilityThreshold(
      pageLength,
      pv7,
      concreteCategory,
      sourceTier,
      isNonEnglish,
      deterministicOnly
    )
  ) {
    return null;
  }

  const finalYear = extractYearFromWikiPage(rawTitle, desc, extract, expectedYear, concreteCategory);
  if (finalYear === null) return null;

  const slug = rawTitle.replace(/\s+/g, '_');
  const title = cleanTitle;
  const creator = extractCreator(desc, extract, concreteCategory);

  return {
    id: `wiki-live-${concreteCategory}-${slug}`,
    wikiPageId: typeof page.pageid === 'number' && page.pageid > 0 ? page.pageid : undefined,
    category: concreteCategory,
    title,
    creator,
    year: finalYear,
    wikiSlug: slug,
    image: page.thumbnail.source,
    highResImage: page.original?.source || page.thumbnail.source,
    genreOrMovement: sanitizeWikiGenre(desc, concreteCategory, finalYear),
    hint1: sanitizeWikiHint({
      category: concreteCategory,
      title,
      creator,
      year: finalYear,
      rawDescription: desc,
      wikiExtract: extract,
    }),
    hint2: `From the ${getBroadEraLabel(finalYear)}.`,
    creatorType:
      concreteCategory === 'music'
        ? 'Artist'
        : concreteCategory === 'books'
        ? 'Author'
        : concreteCategory === 'movies'
        ? 'Director'
        : 'Painter',
    itemType:
      concreteCategory === 'music'
        ? 'Album'
        : concreteCategory === 'books'
        ? 'Novel'
        : concreteCategory === 'movies'
        ? 'Film'
        : 'Painting',
    trivia: extract.slice(0, 220) + (extract.length > 220 ? '...' : ''),
    wikiExtract: extract,
    altTitles: Array.from(new Set([title, rawTitle])),
    altCreators: [creator],
  };
}

/**
 * Fetches up to 20 complete Wikipedia works in a single batched API request.
 * Note: gcmlimit stays capped at 20 to match Wikipedia's exlimit/pilimit maximum of 20.
 */
export async function fetchLiveBatch(
  concreteCategory: WorkCategory,
  rng: () => number = Math.random,
  forceNoPrefix: boolean = false,
  preferDiverseArt: boolean = false,
  prefixMode: 'auto' | 'letter' | 'sub' = 'auto',
  addToDistractorBank: boolean = true,
  deterministicOnly: boolean = false
): Promise<CulturalItem[]> {
  const source = pickCategorySource(concreteCategory, rng, preferDiverseArt);
  const prefixParam = pickSortPrefixParam(source, rng, forceNoPrefix, prefixMode);
  const propList = deterministicOnly
    ? 'pageimages|extracts|description|info'
    : 'pageimages|extracts|description|info|pageviews';
  const pvParam = deterministicOnly ? '' : '&pvipdays=7';
  const url =
    `https://en.wikipedia.org/w/api.php?action=query&generator=categorymembers` +
    `&gcmtitle=${encodeURIComponent(source.categoryName)}` +
    `&gcmtype=page&gcmlimit=20&gcmsort=sortkey${prefixParam}` +
    `&prop=${propList}${pvParam}` +
    `&piprop=thumbnail|original&pithumbsize=400&pilicense=any&pilimit=20` +
    `&exintro=1&explaintext=1&exsentences=3&exlimit=20` +
    `&inprop=canonicalurl&format=json&origin=*`;

  const data = await fetchJsonThrottled(url, 3);
  const pages = Object.values(data?.query?.pages || {}) as any[];
  if (pages.length === 0) return [];

  const parsed: CulturalItem[] = [];
  for (const p of pages) {
    const item = parseWikiBatchPageToItem(
      p,
      concreteCategory,
      source.expectedYear,
      source.tier,
      deterministicOnly
    );
    if (item) {
      parsed.push(item);
      if (addToDistractorBank) {
        pushToDistractorBank(item);
      }
    }
  }

  return parsed;
}

// ---------------- LIVE CIRRUSSEARCH POPULARITY PROGRESSION ----------------

const CURATED_YEAR_BY_SLUG: Record<WorkCategory, Map<string, number>> = {
  music: new Map(),
  books: new Map(),
  art: new Map(),
  movies: new Map(),
};
for (const item of CULTURAL_ITEMS) {
  if (item.wikiSlug) {
    CURATED_YEAR_BY_SLUG[item.category].set(item.wikiSlug.toLowerCase(), item.year);
  }
}

export function getDifficultyProgress(
  difficulty: Difficulty,
  gameMode: GameMode,
  roundIndex: number,
  totalRounds: number = 5
): number {
  return getCurveProgress(difficulty, gameMode, roundIndex, totalRounds);
}

export function computeSearchOffset(
  approxSize: number,
  progress: number,
  rng: () => number = Math.random
): number {
  const maxReach = Math.max(0, Math.min(5000, Math.floor(approxSize * 0.45) - 20));
  if (maxReach <= 0 || progress <= 0.01) {
    return 0;
  }
  const center = Math.floor(progress * maxReach);
  const jitterHalf = Math.min(18, Math.floor(maxReach * 0.12));
  const delta = jitterHalf > 0 ? Math.floor(rng() * (jitterHalf * 2 + 1)) - jitterHalf : 0;
  return Math.max(0, Math.min(maxReach, center + delta));
}

export interface PopularityBatchEntry {
  item: CulturalItem;
  progress: number;
  tier: FamiliarityTier;
  searchIndex: number; // 1-based popularity rank inside the category slice
  categoryName: string;
  pageviews7d?: number;
}

export async function fetchPopularityBatch(
  concreteCategory: WorkCategory,
  progress: number,
  rng: () => number = Math.random,
  options: {
    preferDiverseArt?: boolean;
    addToDistractorBank?: boolean;
    deterministicOnly?: boolean;
    forceZeroOffset?: boolean;
    offsetShift?: number;
    targetTier?: FamiliarityTier;
    sourceCategoryOverride?: string;
    expectedYearOverride?: number;
  } = {}
): Promise<PopularityBatchEntry[]> {
  const deterministicOnly = Boolean(options.deterministicOnly);
  const addToDistractorBank = options.addToDistractorBank !== false;
  const source: WikiCategorySource = options.sourceCategoryOverride
    ? {
        categoryName: options.sourceCategoryOverride,
        tier: 'curated',
        span: 'medium',
        approxSize: 320,
        expectedYear: options.expectedYearOverride,
      }
    : pickCategorySource(
        concreteCategory,
        rng,
        Boolean(options.preferDiverseArt),
        progress,
        options.targetTier
      );
  const effectiveProgress = options.targetTier
    ? tierToSearchProgress(options.targetTier, progress, rng)
    : progress;
  const rawOffset = options.forceZeroOffset
    ? 0
    : Math.max(
        0,
        computeSearchOffset(source.approxSize, effectiveProgress, rng) + (options.offsetShift || 0)
      );
  const catBare = source.categoryName.replace(/^Category:/i, '');

  const buildSearchUrl = (offset: number) => {
    const propList = deterministicOnly
      ? 'pageimages|extracts|description|info'
      : 'pageimages|extracts|description|info|pageviews';
    const pvParam = deterministicOnly ? '' : '&pvipdays=7';
    return (
      `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrnamespace=0` +
      `&gsrsearch=${encodeURIComponent(`incategory:"${catBare}"`)}` +
      `&gsrlimit=20&gsroffset=${offset}&gsrsort=relevance` +
      `&prop=${propList}${pvParam}` +
      `&piprop=thumbnail|original&pithumbsize=400&pilicense=any&pilimit=20` +
      `&exintro=1&explaintext=1&exsentences=6&exlimit=20` +
      `&inprop=canonicalurl&format=json&origin=*`
    );
  };

  let usedOffset = rawOffset;
  let data = await fetchJsonThrottled(buildSearchUrl(usedOffset), 3);
  let pages = Object.values(data?.query?.pages || {}) as any[];
  if (pages.length === 0 && usedOffset > 0) {
    usedOffset = 0;
    data = await fetchJsonThrottled(buildSearchUrl(0), 2);
    pages = Object.values(data?.query?.pages || {}) as any[];
  }
  if (pages.length === 0) return [];

  pages.sort((a, b) => (Number(a?.index) || 9999) - (Number(b?.index) || 9999));

  const parsed: PopularityBatchEntry[] = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    if (!p || !p.title || p.missing !== undefined) continue;
    const titleSlugLower = String(p.title).replace(/\s+/g, '_').toLowerCase();
    const expectedYear =
      CURATED_YEAR_BY_SLUG[concreteCategory].get(titleSlugLower) ?? source.expectedYear;
    const item = parseWikiBatchPageToItem(
      p,
      concreteCategory,
      expectedYear,
      source.tier,
      deterministicOnly
    );
    if (!item) continue;

    const searchIndex = typeof p.index === 'number' && p.index > 0 ? p.index : usedOffset + i + 1;
    const pageLength = typeof p.length === 'number' && Number.isFinite(p.length) ? p.length : 0;
    const pv7 = deterministicOnly ? 0 : extractPageviews7(p);
    const tier = deriveFamiliarityTier({
      category: concreteCategory,
      pageviews7d: pv7,
      pageLength,
      searchIndex,
      sourceTier: source.tier,
      deterministicOnly,
    });
    item.familiarityTier = tier;
    item.sourceCategory = source.categoryName;

    if (addToDistractorBank) {
      pushToDistractorBank(item);
    }

    parsed.push({
      item,
      progress,
      tier,
      searchIndex,
      categoryName: source.categoryName,
      pageviews7d: pv7,
    });
  }

  return parsed;
}

function pickFromPopularityEntries<
  T extends {
    item: CulturalItem;
    searchIndex: number;
    tier?: FamiliarityTier;
    pageviews7d?: number;
  },
>(
  entries: readonly T[],
  _progress: number,
  rng: () => number = Math.random,
  targetTier?: FamiliarityTier
): T | null {
  if (entries.length === 0) return null;

  let pool: readonly T[] = entries;
  if (targetTier) {
    const exact = entries.filter(e => (e.tier ?? e.item.familiarityTier) === targetTier);
    if (exact.length > 0) {
      pool = exact;
    } else {
      const adjacent = entries.filter(
        e => Math.abs((e.tier ?? e.item.familiarityTier ?? targetTier) - targetTier) === 1
      );
      if (adjacent.length > 0) {
        pool = adjacent;
      }
    }
  }

  return weightedSample(
    pool,
    e =>
      computeCandidateSelectionWeight({
        category: e.item.category,
        tier: e.tier ?? e.item.familiarityTier ?? targetTier ?? 2,
        year: e.item.year,
        searchIndex: e.searchIndex,
        pageviews7d: e.pageviews7d,
      }),
    rng
  );
}

const GENERIC_CREATORS = new Set([
  'acclaimed musician',
  'acclaimed author',
  'master painter',
  'acclaimed director',
]);

function isMeaningfulCreator(creator: string): boolean {
  const norm = (creator || '').trim().toLowerCase();
  return norm.length > 1 && !GENERIC_CREATORS.has(norm);
}

function countDistinctCreators(items: readonly CulturalItem[]): number {
  const creators = new Set<string>();
  for (const item of items) {
    if (isMeaningfulCreator(item.creator)) {
      creators.add(item.creator.trim().toLowerCase());
    }
  }
  return creators.size;
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const MAX_DISTRACTOR_BANK_SIZE = 450;

function pushToDistractorBank(item: CulturalItem) {
  const bank = liveDistractorBank[item.category];
  const itemWorkKey = toCanonicalWorkKey(item.category, item.title, item.creator);
  if (
    bank.some(
      existing =>
        existing.wikiSlug === item.wikiSlug ||
        toCanonicalWorkKey(existing.category, existing.title, existing.creator) === itemWorkKey
    )
  ) {
    return;
  }
  bank.push(item);
  if (bank.length > MAX_DISTRACTOR_BANK_SIZE) {
    const seenIdx = bank.findIndex(existing => isWorkSeen(existing));
    bank.splice(seenIdx >= 0 ? seenIdx : 0, 1);
  }
}

/**
 * Returns live Wikipedia items accumulated for Easy distractors & hints
 * so choices always start from the live random pool rather than static options.
 */
export function getLivePoolDistractors(category: Category): CulturalItem[] {
  if (category === 'everything') {
    return [
      ...liveDistractorBank.music,
      ...liveDistractorBank.books,
      ...liveDistractorBank.art,
      ...liveDistractorBank.movies,
    ];
  }
  return [...liveDistractorBank[category]];
}

export function getQueuedLiveOptionKeys(category: Category): Set<string> {
  const cats = category === 'everything' ? WORK_CATEGORIES : [category];
  const keys = new Set<string>();
  for (const cat of cats) {
    for (const item of liveQueue[cat]) {
      keys.add(toEasyOptionKey(item.title, item.creator));
    }
  }
  return keys;
}

// ---------------- SOLO QUEUE & PREWARM ----------------

const MAX_QUEUE_ADD_PER_BATCH = 3;

export async function refillLiveQueue(
  category: Category,
  minQueueSize: number = 6,
  minDistinctCreators: number = 10,
  minBankSize: number = 20,
  extraSeenIds?: ReadonlySet<string>
): Promise<void> {
  hydrateSeenStorage();
  if (category === 'everything') {
    for (const cat of WORK_CATEGORIES) {
      await refillLiveQueue(cat, minQueueSize, minDistinctCreators, minBankSize, extraSeenIds);
    }
    return;
  }

  const needsQueue = () => liveQueue[category].length < minQueueSize;
  const needsCreators = () =>
    countDistinctCreators(liveDistractorBank[category]) < minDistinctCreators ||
    liveDistractorBank[category].length < minBankSize;

  if (!needsQueue() && !needsCreators()) return;

  while (inflightQueueRefills[category]) {
    await inflightQueueRefills[category];
  }

  if (!needsQueue() && !needsCreators()) return;

  const work = (async () => {
    const queuedSlugs = new Set(liveQueue[category].map(it => it.wikiSlug.toLowerCase()));
    const queuedWorkKeys = new Set(
      liveQueue[category].map(it => toCanonicalWorkKey(it.category, it.title, it.creator))
    );
    const queuedImgKeys = new Set(
      liveQueue[category]
        .map(it => extractNormalizedImageKey(it.image || it.highResImage))
        .filter(Boolean)
    );
    const queuedCreators = new Set(
      liveQueue[category].map(it => it.creator.trim().toLowerCase())
    );

    for (let attempt = 0; attempt < 14 && (needsQueue() || needsCreators()); attempt++) {
      const preferDiverseArt = needsCreators();
      const forceNoPrefix = attempt >= 11;
      const prefixMode = attempt >= 8 ? 'letter' : 'auto';
      const batch = await fetchLiveBatch(category, Math.random, forceNoPrefix, preferDiverseArt, prefixMode);
      const fresh = shuffleInPlace(
        batch.filter(it => {
          const slugLower = it.wikiSlug.toLowerCase();
          const workKey = toCanonicalWorkKey(it.category, it.title, it.creator);
          const imgKey = extractNormalizedImageKey(it.image || it.highResImage);
          return (
            !queuedSlugs.has(slugLower) &&
            !queuedWorkKeys.has(workKey) &&
            (!imgKey || !queuedImgKeys.has(imgKey)) &&
            !isWorkSeen(it, extraSeenIds)
          );
        })
      );

      // Prefer unseen creators first and cap intake per batch so consecutive Solo rounds span eras/creators
      const distinctCreatorItems: CulturalItem[] = [];
      const sameCreatorItems: CulturalItem[] = [];
      for (const item of fresh) {
        const cKey = item.creator.trim().toLowerCase();
        if (!queuedCreators.has(cKey)) {
          distinctCreatorItems.push(item);
        } else {
          sameCreatorItems.push(item);
        }
      }
      const prioritized = [...distinctCreatorItems, ...sameCreatorItems];

      let addedFromBatch = 0;
      for (const item of prioritized) {
        if (addedFromBatch >= MAX_QUEUE_ADD_PER_BATCH) break;
        const slugLower = item.wikiSlug.toLowerCase();
        const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
        const imgKey = extractNormalizedImageKey(item.image || item.highResImage);
        queuedSlugs.add(slugLower);
        queuedWorkKeys.add(workKey);
        if (imgKey) queuedImgKeys.add(imgKey);
        queuedCreators.add(item.creator.trim().toLowerCase());
        liveQueue[category].push(item);
        addedFromBatch++;
      }
    }

    if (liveQueue[category].length > 1) {
      shuffleInPlace(liveQueue[category]);
    }
  })().finally(() => {
    delete inflightQueueRefills[category];
  });

  inflightQueueRefills[category] = work;
  await work;
}

/**
 * Fetches a single random item directly from Wikipedia (used if live queue needs an on-demand pull).
 */
export async function fetchLiveRandomItem(
  category: Category,
  seenSlugs: Set<string> = new Set()
): Promise<CulturalItem | null> {
  hydrateSeenStorage();
  const concreteCategory = pickConcreteCategory(category);
  for (let attempt = 0; attempt < 16; attempt++) {
    const forceNoPrefix = attempt >= 12;
    const prefixMode = attempt >= 8 ? 'letter' : 'auto';
    const batch = await fetchLiveBatch(concreteCategory, Math.random, forceNoPrefix, attempt >= 1, prefixMode);
    const eligible = batch.filter(it => !isWorkSeen(it, seenSlugs));
    if (eligible.length > 0) {
      const picked = eligible[Math.floor(Math.random() * eligible.length)];
      let resolved = picked;
      if (picked.category === 'books') resolved = await resolveSafeBookCoverItem(picked);
      else if (picked.category === 'music') resolved = await resolveSafeMusicCoverItem(picked);
      recordSeenWork(resolved);
      return resolved;
    }
  }
  return null;
}

export interface LiveRoundFetchOptions {
  minUnusedDistractors?: number;
  usedDistractorKeys?: ReadonlySet<string>;
  difficulty?: Difficulty;
  gameMode?: GameMode;
  roundIndex?: number;
  totalRounds?: number;
  runSeenSlugs?: ReadonlySet<string>;
  scanPriority?: 'high' | 'low';
  onProgress?: (stage: string, percent: number) => void;
}

async function resolveSafeCoverWithBudget(
  item: CulturalItem,
  budgetMs: number = 1800
): Promise<CulturalItem> {
  if (item.category !== 'books' && item.category !== 'music') {
    return item;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const task =
      item.category === 'books'
        ? resolveSafeBookCoverItem(item)
        : resolveSafeMusicCoverItem(item);
    return await Promise.race([
      task,
      new Promise<CulturalItem>(resolve => {
        timer = setTimeout(() => resolve(item), budgetMs);
      }),
    ]);
  } catch {
    return item;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const popularityPool: Record<WorkCategory, PopularityBatchEntry[]> = {
  music: [],
  books: [],
  art: [],
  movies: [],
};
const MAX_POPULARITY_POOL_CACHE = 48;
const lastPickedWikiCategory: Record<WorkCategory, string> = {
  music: '',
  books: '',
  art: '',
  movies: '',
};

function storePopularityPoolEntries(
  cat: WorkCategory,
  entries: ReadonlyArray<PopularityBatchEntry>
) {
  const pool = popularityPool[cat];
  const existingKeys = new Set(pool.map(e => e.item.wikiSlug.toLowerCase()));
  for (const entry of entries) {
    const slugLower = entry.item.wikiSlug.toLowerCase();
    if (!existingKeys.has(slugLower)) {
      existingKeys.add(slugLower);
      pool.push(entry);
    }
  }
  if (pool.length > MAX_POPULARITY_POOL_CACHE) {
    pool.splice(0, pool.length - MAX_POPULARITY_POOL_CACHE);
  }
}

function countUnusedLiveDistractors(
  cat: WorkCategory,
  seenSlugs: ReadonlySet<string>,
  usedDistractorKeys?: ReadonlySet<string>,
  excludeTargetKey?: string,
  excludeTargetCreator?: string
): { count: number; distinctCreators: number } {
  const queuedKeys = new Set(
    liveQueue[cat].map(it => toEasyOptionKey(it.title, it.creator))
  );
  const targetCreatorLower = (excludeTargetCreator || '').trim().toLowerCase();
  const seenOptKeys = new Set<string>();
  const creators = new Set<string>();

  for (const it of liveDistractorBank[cat]) {
    if (isWorkSeen(it, seenSlugs)) continue;
    const optKey = toEasyOptionKey(it.title, it.creator);
    if (excludeTargetKey && optKey === excludeTargetKey) continue;
    if (queuedKeys.has(optKey)) continue;
    if (usedDistractorKeys?.has(optKey)) continue;
    if (!seenOptKeys.has(optKey)) {
      seenOptKeys.add(optKey);
      const cLower = it.creator.trim().toLowerCase();
      if (cLower !== targetCreatorLower && isMeaningfulCreator(it.creator)) {
        creators.add(cLower);
      }
    }
  }
  return { count: seenOptKeys.size, distinctCreators: creators.size };
}

async function fetchCloseDistractorPeers(targetItem: CulturalItem): Promise<void> {
  const cat = targetItem.category;
  const typeWord =
    cat === 'movies'
      ? 'film'
      : cat === 'music'
      ? 'album'
      : cat === 'books'
      ? 'novel OR book'
      : 'painting';

  const strippedStem = targetItem.title
    .replace(/\s*[:–—-]\s+.*$/, '')
    .replace(/\s+(?:part\s+\w+|\d+|ii|iii|iv|v|vi)$/i, '')
    .trim();
  const hasFranchiseStem =
    strippedStem.length >= 4 && strippedStem.toLowerCase() !== targetItem.title.trim().toLowerCase();

  let searchQuery = '';
  if (hasFranchiseStem) {
    searchQuery = `"${strippedStem}" ${typeWord}`;
  } else if (isMeaningfulCreator(targetItem.creator)) {
    if (cat === 'art') {
      searchQuery = `incategory:"Paintings_by_${targetItem.creator.replace(/\s+/g, '_')}"`;
    } else {
      searchQuery = `"${targetItem.creator}" ${typeWord}`;
    }
  }
  if (!searchQuery) return;

  const runPeerQuery = async (q: string): Promise<any[]> => {
    const url =
      `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrnamespace=0` +
      `&gsrsearch=${encodeURIComponent(q)}` +
      `&gsrlimit=12&gsrsort=relevance` +
      `&prop=pageimages|extracts|description|info` +
      `&piprop=thumbnail|original&pithumbsize=200&pilicense=any&pilimit=12` +
      `&exintro=1&explaintext=1&exsentences=3&exlimit=12` +
      `&inprop=canonicalurl&format=json&origin=*`;
    const data = await fetchJsonThrottled(url, 1);
    return Object.values(data?.query?.pages || {}) as any[];
  };

  let pages = await runPeerQuery(searchQuery);
  if (pages.length === 0 && cat === 'art' && isMeaningfulCreator(targetItem.creator)) {
    pages = await runPeerQuery(`"${targetItem.creator}" painting`);
  }
  if (pages.length === 0) return;

  const targetKey = toEasyOptionKey(targetItem.title, targetItem.creator);
  for (const p of pages) {
    if (!p || !p.title || p.missing !== undefined) continue;
    const item = parseWikiBatchPageToItem(p, cat, undefined, 'prestige', true);
    if (!item) continue;
    if (item.wikiSlug.toLowerCase() === targetItem.wikiSlug.toLowerCase()) continue;
    if (toEasyOptionKey(item.title, item.creator) === targetKey) continue;
    item.sourceCategory = targetItem.sourceCategory;
    pushToDistractorBank(item);
  }
}

async function ensureUnusedLiveDistractors(
  cat: WorkCategory,
  seenSlugs: ReadonlySet<string>,
  minUnused: number,
  usedDistractorKeys?: ReadonlySet<string>,
  excludeTargetKey?: string,
  excludeTargetCreator?: string,
  targetProgress: number = 0.25,
  targetItem?: CulturalItem
): Promise<void> {
  // Targeted single-fetch for close peers (same franchise/creator first, then same sourceCategory/year)
  if (targetItem) {
    const closeYearSpan = targetItem.year < 1200 ? 150 : 12;
    const tCreatorLower = targetItem.creator.trim().toLowerCase();
    const tStem = targetItem.title
      .replace(/\s*[:–—-]\s+.*$/, '')
      .replace(/\s+(?:part\s+\w+|\d+|ii|iii|iv|v|vi)$/i, '')
      .trim()
      .toLowerCase();
    const queuedKeys = new Set(liveQueue[cat].map(it => toEasyOptionKey(it.title, it.creator)));

    const isEligiblePeer = (it: CulturalItem) => {
      if (isWorkSeen(it, seenSlugs)) return false;
      const k = toEasyOptionKey(it.title, it.creator);
      if (excludeTargetKey && k === excludeTargetKey) return false;
      if (queuedKeys.has(k) || usedDistractorKeys?.has(k)) return false;
      return true;
    };

    const countClosePeers = () => {
      let siblingCount = 0;
      let closeUnused = 0;
      for (const it of liveDistractorBank[cat]) {
        if (!isEligiblePeer(it)) continue;
        const sameCreator = Boolean(
          tCreatorLower && isMeaningfulCreator(targetItem.creator) && it.creator.trim().toLowerCase() === tCreatorLower
        );
        const sameStem = Boolean(tStem.length >= 4 && it.title.toLowerCase().includes(tStem));
        if (sameCreator || sameStem) {
          siblingCount++;
          closeUnused++;
        } else if (
          (targetItem.sourceCategory && it.sourceCategory === targetItem.sourceCategory) ||
          Math.abs(it.year - targetItem.year) <= closeYearSpan
        ) {
          closeUnused++;
        }
      }
      return { siblingCount, closeUnused };
    };

    let statsPeers = countClosePeers();
    if (
      (isMeaningfulCreator(targetItem.creator) && statsPeers.siblingCount < 2) ||
      statsPeers.closeUnused < 4
    ) {
      await fetchCloseDistractorPeers(targetItem).catch(() => {});
      statsPeers = countClosePeers();
    }

    if (targetItem.category !== 'art' && statsPeers.closeUnused < 4) {
      const targetYearCat =
        targetItem.year >= 1950 && targetItem.year <= 2024
          ? cat === 'movies'
            ? `Category:${targetItem.year}_English-language_films`
            : cat === 'music'
            ? `Category:${targetItem.year}_albums`
            : `Category:${targetItem.year}_English-language_novels`
          : undefined;
      const overrideCat = targetItem.sourceCategory || targetYearCat;
      if (overrideCat) {
        await fetchPopularityBatch(cat, 0.05, Math.random, {
          addToDistractorBank: true,
          forceZeroOffset: true,
          sourceCategoryOverride: overrideCat,
          expectedYearOverride: targetItem.sourceCategory ? undefined : targetItem.year,
        }).catch(() => []);
      }
    }
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const stats = countUnusedLiveDistractors(
      cat,
      seenSlugs,
      usedDistractorKeys,
      excludeTargetKey,
      excludeTargetCreator
    );
    if (stats.count >= minUnused && stats.distinctCreators >= 4) return;

    if (attempt < 4) {
      const popBatch = await fetchPopularityBatch(cat, targetProgress, Math.random, {
        preferDiverseArt: true,
        addToDistractorBank: true,
        forceZeroOffset: attempt >= 3,
        offsetShift: attempt === 1 ? 14 : attempt === 2 ? -10 : 0,
      });
      if (popBatch.length > 0) continue;
    }

    await fetchLiveBatch(
      cat,
      Math.random,
      attempt >= 7,
      true,
      attempt >= 4 ? 'letter' : 'auto',
      true
    );
  }
}

/**
 * Returns the next Solo live round item across the full live Wikipedia pool,
 * ranked dynamically by CirrusSearch popularity offsets for each difficulty & round.
 */
export async function getNextLiveRoundItem(
  category: Category,
  seenSlugs: Set<string> = new Set(),
  options?: LiveRoundFetchOptions
): Promise<CulturalItem> {
  hydrateSeenStorage();
  const concreteCategory = pickConcreteCategory(category);
  const minUnusedTarget = options?.minUnusedDistractors ?? 0;
  const difficulty = options?.difficulty ?? 'normal';
  const gameMode = options?.gameMode ?? 'classic';
  const roundIndex = options?.roundIndex ?? 0;
  const totalRounds = options?.totalRounds ?? (gameMode === 'classic' ? 5 : 999);
  const runSeenSlugs = options?.runSeenSlugs;
  const scanPriority = options?.scanPriority ?? 'high';
  const targetProgress = getDifficultyProgress(difficulty, gameMode, roundIndex, totalRounds);
  const tierWeights = getRoundTierWeights(difficulty, gameMode, roundIndex, totalRounds);
  const targetTier = sampleTargetTier(tierWeights, Math.random);

  const isBlockedInRun = (item: SeenWorkCandidate): boolean =>
    runSeenSlugs ? isWorkSeenInSet(item, runSeenSlugs) : isWorkSeen(item, seenSlugs);

  const staticTierCache = new Map<string, FamiliarityTier>();
  for (const wCat of WORK_CATEGORIES) {
    const catList = CULTURAL_ITEMS.filter(it => it.category === wCat);
    catList.forEach((it, idx) => {
      staticTierCache.set(it.id, getStaticItemFamiliarityTier(idx, catList.length));
    });
  }

  let resolved: CulturalItem | null = null;
  let shouldPrewarmBackground = false;
  const maxCoverSafetyAttempts =
    concreteCategory === 'art' || typeof document === 'undefined' ? 1 : 8;
  const emitProgress = (stage: string, pct: number) => {
    options?.onProgress?.(stage, pct);
  };

  const pickNextCandidateItem = async (): Promise<CulturalItem> => {
    popularityPool[concreteCategory] = popularityPool[concreteCategory].filter(
      entry => !isBlockedInRun(entry.item)
    );
    liveQueue[concreteCategory] = liveQueue[concreteCategory].filter(
      it => !isBlockedInRun(it)
    );

    const pickCachedMatchingTier = (allowCrossSessionSeen: boolean): CulturalItem | null => {
      const eligible = popularityPool[concreteCategory].filter(e =>
        allowCrossSessionSeen ? !isBlockedInRun(e.item) : !isWorkSeen(e.item, seenSlugs)
      );
      const lastCat = lastPickedWikiCategory[concreteCategory];
      const exactTierDiverse = eligible.filter(
        e => e.tier === targetTier && (!lastCat || e.categoryName !== lastCat)
      );
      const exactTierAny = allowCrossSessionSeen
        ? eligible.filter(e => e.tier === targetTier)
        : [];
      const fallbackPool =
        exactTierDiverse.length > 0
          ? exactTierDiverse
          : exactTierAny.length > 0
          ? exactTierAny
          : allowCrossSessionSeen
          ? eligible
          : [];
      const chosenEntry = pickFromPopularityEntries(
        fallbackPool,
        targetProgress,
        Math.random,
        targetTier
      );
      if (!chosenEntry) return null;
      lastPickedWikiCategory[concreteCategory] = chosenEntry.categoryName;
      popularityPool[concreteCategory] = popularityPool[concreteCategory].filter(
        e => e.item.wikiSlug.toLowerCase() !== chosenEntry.item.wikiSlug.toLowerCase()
      );
      return chosenEntry.item;
    };

    let candidate = pickCachedMatchingTier(false);

    if (!candidate) {
      for (let attempt = 0; attempt < 4 && !candidate; attempt++) {
        const batch = await fetchPopularityBatch(concreteCategory, targetProgress, Math.random, {
          preferDiverseArt: concreteCategory === 'art' && roundIndex > 0,
          addToDistractorBank: true,
          forceZeroOffset: attempt >= 3 && targetTier <= 2,
          offsetShift: attempt === 1 ? 12 : attempt === 2 ? -12 : 0,
          targetTier,
        });
        if (batch.length > 0) {
          storePopularityPoolEntries(concreteCategory, batch);
          const unseenBatch = batch.filter(e => !isWorkSeen(e.item, seenSlugs));
          const poolBatch =
            unseenBatch.length > 0 ? unseenBatch : batch.filter(e => !isBlockedInRun(e.item));
          const picked = pickFromPopularityEntries(poolBatch, targetProgress, Math.random, targetTier);
          if (picked) {
            lastPickedWikiCategory[concreteCategory] = picked.categoryName;
            popularityPool[concreteCategory] = popularityPool[concreteCategory].filter(
              e => e.item.wikiSlug.toLowerCase() !== picked.item.wikiSlug.toLowerCase()
            );
            candidate = picked.item;
          }
        }
      }
    }

    // If cross-session localStorage history exhausted Tier 1/2 iconic works, allow ones unseen in THIS run
    if (!candidate) {
      candidate = pickCachedMatchingTier(true);
    }

    if (candidate) {
      recordSeenWork(candidate);
      let nextItem: CulturalItem = { ...candidate, familiarityTier: candidate.familiarityTier ?? targetTier };
      nextItem = await resolveSafeCoverWithBudget(nextItem, 1800);
      recordSeenWork(nextItem);
      shouldPrewarmBackground = true;
      return nextItem;
    }

    // Fallback to alphabetical live category walker if CirrusSearch returned nothing
    if (
      liveQueue[concreteCategory].length === 0 ||
      countDistinctCreators(liveDistractorBank[concreteCategory]) < 10 ||
      liveDistractorBank[concreteCategory].length < 20
    ) {
      await refillLiveQueue(concreteCategory, 6, 10, 20, seenSlugs);
    }

    while (liveQueue[concreteCategory].length > 0) {
      const fetched = liveQueue[concreteCategory].shift()!;
      if (!isBlockedInRun(fetched)) {
        recordSeenWork(fetched);
        if (
          liveQueue[concreteCategory].length < 4 ||
          liveDistractorBank[concreteCategory].length < 26 ||
          countDistinctCreators(liveDistractorBank[concreteCategory]) < 12
        ) {
          shouldPrewarmBackground = true;
        }
        let nextItem: CulturalItem = { ...fetched, familiarityTier: fetched.familiarityTier ?? targetTier };
        nextItem = await resolveSafeCoverWithBudget(nextItem, 1800);
        recordSeenWork(nextItem);
        return nextItem;
      }
    }

    // Last-resort direct fetch before touching stored catalog
    const liveDirect = await fetchLiveRandomItem(concreteCategory, seenSlugs);
    if (liveDirect && !isBlockedInRun(liveDirect)) {
      shouldPrewarmBackground = true;
      return { ...liveDirect, familiarityTier: liveDirect.familiarityTier ?? targetTier };
    }

    // Emergency offline fallback sorted by closest FamiliarityTier, strictly avoiding current-run repeats
    const sameCat = CULTURAL_ITEMS.filter(it => it.category === concreteCategory);
    const unseenSameCatSession = sameCat.filter(it => !isWorkSeen(it, seenSlugs));
    const unseenSameCatRun = sameCat.filter(it => !isBlockedInRun(it));
    const basePool =
      unseenSameCatSession.length > 0
        ? unseenSameCatSession
        : unseenSameCatRun.length > 0
        ? unseenSameCatRun
        : sameCat;
    const tierMatches = basePool.filter(
      it => Math.abs((staticTierCache.get(it.id) ?? 2) - targetTier) <= 1
    );
    const pool = tierMatches.length > 0 ? tierMatches : basePool;
    const fallback =
      weightedSample(
        pool,
        it =>
          computeCandidateSelectionWeight({
            category: it.category,
            tier: staticTierCache.get(it.id) ?? 2,
            year: it.year,
          }),
        Math.random
      ) ?? pool[0];

    let resolvedFallback: CulturalItem = {
      ...fallback,
      familiarityTier: staticTierCache.get(fallback.id) ?? targetTier,
    };
    resolvedFallback = await resolveSafeCoverWithBudget(resolvedFallback, 1800);
    recordSeenWork(resolvedFallback);
    return resolvedFallback;
  };

  let bestBackup: CulturalItem | null = null;
  let bestBackupConfidence = -1;
  let distractorsPreparedForResolved = false;

  for (let safeTry = 0; safeTry < maxCoverSafetyAttempts; safeTry++) {
    emitProgress(
      safeTry === 0
        ? 'Grabbing a popular pick from Wikipedia...'
        : 'Cover unsure — finding a cleaner pick...',
      safeTry === 0 ? 22 : Math.min(78, 36 + safeTry * 6)
    );
    const candidateItem = await pickNextCandidateItem();
    seenSlugs.add(candidateItem.wikiSlug);
    emitProgress(
      safeTry === 0
        ? 'Checking cover text blur...'
        : `Checking replacement cover (${safeTry + 1}/${maxCoverSafetyAttempts})...`,
      safeTry === 0 ? 48 : Math.min(82, 42 + safeTry * 6)
    );

    let scanResult: Awaited<ReturnType<typeof scanCoverForItem>> = null;
    if (safeTry === 0 && minUnusedTarget > 0) {
      const targetKey = toEasyOptionKey(candidateItem.title, candidateItem.creator);
      const [, scan] = await Promise.all([
        ensureUnusedLiveDistractors(
          candidateItem.category,
          seenSlugs,
          minUnusedTarget,
          options?.usedDistractorKeys,
          targetKey,
          candidateItem.creator,
          targetProgress,
          candidateItem
        ),
        scanCoverForItem(candidateItem, scanPriority),
      ]);
      scanResult = scan;
      distractorsPreparedForResolved = true;
    } else {
      scanResult = await scanCoverForItem(candidateItem, scanPriority);
    }

    if (!scanResult || scanResult.isCoverSafeToUse) {
      resolved = candidateItem;
      emitProgress('Cover locked & ready!', 92);
      break;
    }

    distractorsPreparedForResolved = false;
    if (scanResult.titleConfidence > bestBackupConfidence) {
      bestBackupConfidence = scanResult.titleConfidence;
      bestBackup = candidateItem;
    }
  }

  // If all live candidates failed strict safety check, scan up to 6 unseen curated classics before falling back
  if (!resolved && concreteCategory !== 'art' && typeof document !== 'undefined') {
    const curatedCandidates = shuffleInPlace(
      CULTURAL_ITEMS.filter(it => it.category === concreteCategory && !isBlockedInRun(it))
    ).slice(0, 6);
    for (let cIdx = 0; cIdx < curatedCandidates.length; cIdx++) {
      emitProgress('Scanning classic backup cover...', Math.min(88, 76 + cIdx * 2));
      const curatedBase: CulturalItem = {
        ...curatedCandidates[cIdx],
        familiarityTier: staticTierCache.get(curatedCandidates[cIdx].id) ?? 1,
      };
      const curatedResolved = await resolveSafeCoverWithBudget(curatedBase, 1800);
      const curatedScan = await scanCoverForItem(curatedResolved, scanPriority);
      if (!curatedScan || curatedScan.isCoverSafeToUse) {
        recordSeenWork(curatedResolved);
        seenSlugs.add(curatedResolved.wikiSlug);
        resolved = curatedResolved;
        distractorsPreparedForResolved = false;
        emitProgress('Cover locked & ready!', 92);
        break;
      }
      if (curatedScan.titleConfidence > bestBackupConfidence) {
        bestBackupConfidence = curatedScan.titleConfidence;
        bestBackup = curatedResolved;
      }
    }
  }

  if (!resolved) {
    resolved = bestBackup ?? (await pickNextCandidateItem());
  }

  if (minUnusedTarget > 0 && !distractorsPreparedForResolved) {
    const targetKey = toEasyOptionKey(resolved.title, resolved.creator);
    await ensureUnusedLiveDistractors(
      resolved.category,
      seenSlugs,
      minUnusedTarget,
      options?.usedDistractorKeys,
      targetKey,
      resolved.creator,
      targetProgress,
      resolved
    );
  }

  if (shouldPrewarmBackground) {
    const prefetchCats: WorkCategory[] =
      category === 'everything' ? WORK_CATEGORIES : [resolved.category];
    const nextProgress = getDifficultyProgress(difficulty, gameMode, roundIndex + 1);
    setTimeout(() => {
      void (async () => {
        for (const pCat of prefetchCats) {
          const hasNextInBand = popularityPool[pCat].some(
            e => Math.abs(e.progress - nextProgress) <= 0.1 && !isWorkSeen(e.item, seenSlugs)
          );
          if (!hasNextInBand) {
            const fetched = await fetchPopularityBatch(pCat, nextProgress, Math.random, {
              preferDiverseArt: pCat === 'art',
              addToDistractorBank: true,
            });
            if (fetched.length > 0) {
              storePopularityPoolEntries(pCat, fetched);
              const nextCand = fetched.find(e => !isWorkSeen(e.item, seenSlugs));
              if (nextCand && nextCand.item.category !== 'art') {
                void scanCoverForItem(nextCand.item, 'low');
              }
            }
          }
        }
      })().catch(() => {});
    }, 320);
  }

  return resolved;
}

let prewarmRunning = false;
let preferredPrewarmCategory: WorkCategory | null = null;
let preferredPrewarmDifficulty: Difficulty = 'normal';
let preferredPrewarmGameMode: GameMode = 'classic';

export function prewarmLiveQueues(
  priorityCategory?: Category,
  difficulty: Difficulty = 'normal',
  gameMode: GameMode = 'classic'
) {
  prewarmCoverTextScanner();
  if (priorityCategory && priorityCategory !== 'everything') {
    preferredPrewarmCategory = priorityCategory;
  }
  preferredPrewarmDifficulty = difficulty;
  preferredPrewarmGameMode = gameMode;
  if (prewarmRunning) return;
  prewarmRunning = true;

  (async () => {
    try {
      const visited = new Set<WorkCategory>();
      const nextTarget = (): WorkCategory | null => {
        if (preferredPrewarmCategory && !visited.has(preferredPrewarmCategory)) {
          const picked = preferredPrewarmCategory;
          visited.add(picked);
          return picked;
        }
        for (const cat of WORK_CATEGORIES) {
          if (!visited.has(cat)) {
            visited.add(cat);
            return cat;
          }
        }
        return null;
      };

      let cat: WorkCategory | null;
      while ((cat = nextTarget()) !== null) {
        const p0 = getDifficultyProgress(preferredPrewarmDifficulty, preferredPrewarmGameMode, 0);
        const hasBandItems =
          popularityPool[cat].filter(e => Math.abs(e.progress - p0) <= 0.1).length >= 4;
        const needsDistractors =
          countDistinctCreators(liveDistractorBank[cat]) < 8 || liveDistractorBank[cat].length < 18;
        if (!hasBandItems || needsDistractors) {
          const batch = await fetchPopularityBatch(cat, p0, Math.random, {
            addToDistractorBank: true,
            targetTier: 1,
          }).catch(() => []);
          if (batch.length > 0) {
            storePopularityPoolEntries(cat, batch);
            if (cat !== 'art') {
              const unseenTop = batch.filter(e => !isWorkSeen(e.item)).slice(0, 2);
              for (const entry of unseenTop) {
                const resolvedEntry = await resolveSafeCoverWithBudget(entry.item, 1800);
                void scanCoverForItem(resolvedEntry, 'low');
              }
            }
          }
          await new Promise(r => setTimeout(r, 250));
        }
      }
    } finally {
      prewarmRunning = false;
    }
  })();
}

// ---------------- MULTIPLAYER ZERO-DRIFT ROOM ENGINE ----------------

export function manifestEntryToBaseItem(
  entry: LockedRoundEntry,
  challengeId: string,
  roundIndex: number
): CulturalItem {
  const safeImage = entry.image || '';
  return {
    id: `ch-${challengeId}-${roundIndex}-${entry.slug}`,
    category: entry.category,
    title: entry.title,
    creator: entry.creator,
    year: entry.year,
    wikiSlug: entry.slug,
    image: safeImage,
    highResImage: safeImage,
    altCoverApplied: Boolean(entry.image),
    genreOrMovement:
      entry.genre ||
      sanitizeWikiGenre(undefined, entry.category, entry.year),
    hint1: sanitizeWikiHint({
      category: entry.category,
      title: entry.title,
      creator: entry.creator,
      year: entry.year,
    }),
    hint2: `From the ${getBroadEraLabel(entry.year)}.`,
    creatorType:
      entry.category === 'music'
        ? 'Artist'
        : entry.category === 'books'
        ? 'Author'
        : entry.category === 'movies'
        ? 'Director'
        : 'Painter',
    itemType:
      entry.category === 'music'
        ? 'Album'
        : entry.category === 'books'
        ? 'Novel'
        : entry.category === 'movies'
        ? 'Film'
        : 'Painting',
    trivia: `${entry.title} by ${entry.creator} (${entry.year}).`,
    altTitles: [entry.title, entry.slug.replace(/_/g, ' ')],
    altCreators: [entry.creator],
  };
}

/**
 * Generates a fresh progressively scaled live room pool from Wikipedia for Multiplayer,
 * resolves/pins book & music covers once on the Host, and returns the exact
 * lockable manifest + live distractors + pre-hydrated CulturalItems.
 */
export async function buildMultiplayerLiveRoomPool(
  category: Category,
  gameMode: GameMode = 'classic',
  difficulty: Difficulty = 'normal'
): Promise<{
  manifest: LockedRoundEntry[];
  distractors: LockedDistractorEntry[];
  hydratedItems: CulturalItem[];
}> {
  const targetRoundCount = gameMode === 'forever' ? 10 : 5;
  const targetDistractorCount = gameMode === 'forever' ? 10 : 15;

  hydrateSeenStorage();
  const usedSlugs = new Set<string>();
  const usedPageIds = new Set<number>();
  const usedWorkKeys = new Set<string>();
  const usedImageKeys = new Set<string>();
  const creatorCounts = new Map<string, number>();

  const targetCats: WorkCategory[] =
    category === 'everything' ? ['music', 'books', 'art'] : [category];

  // Build ordered per-round category slots (interleaved evenly in Everything Mix)
  const roundCategories: WorkCategory[] = [];
  if (category === 'everything') {
    const startOffset = Math.floor(Math.random() * WORK_CATEGORIES.length);
    for (let r = 0; r < targetRoundCount; r++) {
      roundCategories.push(WORK_CATEGORIES[(r + startOffset) % WORK_CATEGORIES.length]);
    }
  } else {
    for (let r = 0; r < targetRoundCount; r++) {
      roundCategories.push(category);
    }
  }

  const fetchedPoolByCat: Record<WorkCategory, PopularityBatchEntry[]> = {
    music: [],
    books: [],
    art: [],
    movies: [],
  };
  const fetchedSlugsByCat: Record<WorkCategory, Set<string>> = {
    music: new Set(),
    books: new Set(),
    art: new Set(),
    movies: new Set(),
  };

  const canAcceptItem = (item: CulturalItem, allowRepeatCreator: boolean, allowSeen: boolean): boolean => {
    const slugLower = item.wikiSlug.toLowerCase();
    const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
    const imgKey = extractNormalizedImageKey(item.image || item.highResImage);
    if (usedSlugs.has(slugLower)) return false;
    if (item.wikiPageId && usedPageIds.has(item.wikiPageId)) return false;
    if (usedWorkKeys.has(workKey)) return false;
    if (imgKey && usedImageKeys.has(imgKey)) return false;
    if (!allowSeen && isWorkSeen(item)) return false;

    const cKey = item.creator.trim().toLowerCase();
    if (!allowRepeatCreator && (creatorCounts.get(cKey) || 0) >= 2) return false;
    return true;
  };

  const commitUsedItem = (item: CulturalItem) => {
    const slugLower = item.wikiSlug.toLowerCase();
    const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
    const imgKey = extractNormalizedImageKey(item.image || item.highResImage);
    usedSlugs.add(item.wikiSlug);
    usedSlugs.add(slugLower);
    if (item.wikiPageId) usedPageIds.add(item.wikiPageId);
    usedWorkKeys.add(workKey);
    if (imgKey) usedImageKeys.add(imgKey);
    const cKey = item.creator.trim().toLowerCase();
    creatorCounts.set(cKey, (creatorCounts.get(cKey) || 0) + 1);
  };

  const pullPopularityForCat = async (
    workCat: WorkCategory,
    progress: number,
    forceZeroOffset: boolean = false,
    targetTier?: FamiliarityTier
  ) => {
    const batch = await fetchPopularityBatch(workCat, progress, Math.random, {
      preferDiverseArt: true,
      addToDistractorBank: false,
      forceZeroOffset,
      targetTier,
    });
    for (const entry of batch) {
      const sL = entry.item.wikiSlug.toLowerCase();
      if (!fetchedSlugsByCat[workCat].has(sL)) {
        fetchedSlugsByCat[workCat].add(sL);
        fetchedPoolByCat[workCat].push(entry);
      }
    }
  };

  // Pick each round R1..R5 / R1..R10 using the 4-tier progressive familiarity curve
  const rawRoundItems: CulturalItem[] = [];
  const roundCounts: Record<WorkCategory, number> = { music: 0, books: 0, art: 0, movies: 0 };

  for (let r = 0; r < roundCategories.length; r++) {
    const workCat = roundCategories[r];
    const slotProgress = getDifficultyProgress(difficulty, gameMode, r, targetRoundCount);
    const slotWeights = getRoundTierWeights(difficulty, gameMode, r, targetRoundCount);
    const slotTier = sampleTargetTier(slotWeights, Math.random);

    const findBestInPool = (targetP: number, targetT: FamiliarityTier): CulturalItem | null => {
      const matching = fetchedPoolByCat[workCat].filter(
        e =>
          (e.tier === targetT || Math.abs(e.progress - targetP) <= 0.12) &&
          canAcceptItem(e.item, false, false)
      );
      const fallbackSeen =
        matching.length > 0
          ? matching
          : fetchedPoolByCat[workCat].filter(e => canAcceptItem(e.item, true, true));
      if (fallbackSeen.length === 0) return null;
      const freshCreator = fallbackSeen.filter(
        e => (creatorCounts.get(e.item.creator.trim().toLowerCase()) || 0) === 0
      );
      const candidates = freshCreator.length > 0 ? freshCreator : fallbackSeen;
      return pickFromPopularityEntries(candidates, targetP, Math.random, targetT)?.item || null;
    };

    let chosen: CulturalItem | null = null;
    const maxMpSafetyTries = workCat === 'art' || typeof document === 'undefined' ? 1 : 3;
    let bestMpBackup: CulturalItem | null = null;
    let bestMpConf = -1;

    for (let safetyTry = 0; safetyTry < maxMpSafetyTries; safetyTry++) {
      let cand = findBestInPool(slotProgress, slotTier);
      if (!cand) {
        for (let attempt = 0; attempt < 3 && !cand; attempt++) {
          await pullPopularityForCat(workCat, slotProgress, attempt >= 2 && slotTier <= 2, slotTier);
          cand = findBestInPool(slotProgress, slotTier);
        }
      }

      // Fallback to alphabetical category walker if CirrusSearch returned nothing
      if (!cand) {
        for (let pass = 0; pass < 4 && !cand; pass++) {
          const liveBatch = await fetchLiveBatch(workCat, Math.random, pass >= 3, pass >= 1, 'auto', false);
          const candidates = shuffleInPlace([...liveBatch]).filter(it =>
            canAcceptItem(it, pass >= 2, pass >= 3)
          );
          if (candidates.length > 0) {
            cand = candidates[0];
          }
        }
      }

      if (!cand) break;
      if (workCat === 'art' || typeof document === 'undefined') {
        chosen = cand;
        break;
      }

      const scan = await scanCoverForItem(cand, 'low');
      if (!scan || scan.isCoverSafeToUse) {
        chosen = cand;
        break;
      }
      usedSlugs.add(cand.wikiSlug.toLowerCase());
      if (scan.titleConfidence > bestMpConf) {
        bestMpConf = scan.titleConfidence;
        bestMpBackup = cand;
      }
    }

    if (!chosen && bestMpBackup) {
      chosen = bestMpBackup;
    }

    if (chosen) {
      commitUsedItem(chosen);
      rawRoundItems.push({ ...chosen, familiarityTier: chosen.familiarityTier ?? slotTier });
      roundCounts[chosen.category]++;
    }
  }

  // Stock distractors from a matching popularity range so Easy & Normal choices fit the level difficulty
  for (const workCat of targetCats) {
    const midProgress =
      (getDifficultyProgress(difficulty, gameMode, 0) +
        getDifficultyProgress(difficulty, gameMode, targetRoundCount - 1)) /
      2;
    const desiredFromCat =
      category === 'everything'
        ? Math.ceil(targetDistractorCount / WORK_CATEGORIES.length) + 2
        : targetDistractorCount;
    const availableCount = fetchedPoolByCat[workCat].filter(e =>
      canAcceptItem(e.item, true, false)
    ).length;
            if (availableCount < desiredFromCat) {
              await pullPopularityForCat(workCat, midProgress, false);
            }
          }

          const rawDistractorItems: CulturalItem[] = [];
  const distractorCounts: Record<WorkCategory, number> = { music: 0, books: 0, art: 0, movies: 0 };

  while (rawDistractorItems.length < targetDistractorCount) {
    const availableByCat = targetCats.filter(c =>
      fetchedPoolByCat[c].some(e => canAcceptItem(e.item, false, false))
    );
    const relaxedByCat =
      availableByCat.length > 0
        ? availableByCat
        : targetCats.filter(c => fetchedPoolByCat[c].some(e => canAcceptItem(e.item, true, true)));

    if (relaxedByCat.length === 0) {
      let fetchedAny = false;
      for (const workCat of targetCats) {
        const extra = await fetchLiveBatch(workCat, Math.random, false, true, 'auto', false);
        for (const it of extra) {
          if (canAcceptItem(it, true, true)) {
            fetchedPoolByCat[workCat].push({
              item: it,
              progress: 0.5,
              tier: it.familiarityTier ?? 2,
              searchIndex: 999,
              categoryName: '',
            });
            fetchedAny = true;
          }
        }
      }
      if (!fetchedAny) break;
      continue;
    }

    relaxedByCat.sort((a, b) => {
      const aNeedsBase = roundCounts[a] > 0 && distractorCounts[a] < 3 ? 1 : 0;
      const bNeedsBase = roundCounts[b] > 0 && distractorCounts[b] < 3 ? 1 : 0;
      if (aNeedsBase !== bNeedsBase) return bNeedsBase - aNeedsBase;
      const aDeficit = roundCounts[a] * 3 - distractorCounts[a];
      const bDeficit = roundCounts[b] * 3 - distractorCounts[b];
      return bDeficit - aDeficit;
    });

    const chosenCat = relaxedByCat[0];
    const allowStrict = availableByCat.includes(chosenCat);
    const eligible = fetchedPoolByCat[chosenCat].filter(e =>
      canAcceptItem(e.item, !allowStrict, !allowStrict)
    );
    const matchingRoundTargets = rawRoundItems.filter(it => it.category === chosenCat);
    const ranked = eligible
      .map(entry => {
        let bestScore = 0;
        for (const target of matchingRoundTargets) {
          const s = scoreDistractorCloseness(target, entry.item);
          if (s > bestScore) bestScore = s;
        }
        return { entry, bestScore };
      })
      .sort((a, b) => b.bestScore - a.bestScore);
    const topWindow = ranked.slice(0, Math.min(4, ranked.length));
    const pickedEntry = topWindow[Math.floor(Math.random() * topWindow.length)].entry;
    commitUsedItem(pickedEntry.item);
    rawDistractorItems.push(pickedEntry.item);
    distractorCounts[chosenCat]++;
  }

  // Offline emergency tail ONLY if Wikipedia failed to provide enough live rounds
  if (rawRoundItems.length < targetRoundCount) {
    const offlineTail = [...CULTURAL_ITEMS]
      .filter(it => {
        if (category !== 'everything' && it.category !== category) return false;
        const slugLower = it.wikiSlug.toLowerCase();
        const workKey = toCanonicalWorkKey(it.category, it.title, it.creator);
        return !usedSlugs.has(it.wikiSlug) && !usedSlugs.has(slugLower) && !usedWorkKeys.has(workKey);
      })
      .sort(() => Math.random() - 0.5);
    for (const it of offlineTail) {
      const workKey = toCanonicalWorkKey(it.category, it.title, it.creator);
      if (rawRoundItems.length < targetRoundCount) {
        usedSlugs.add(it.wikiSlug);
        usedSlugs.add(it.wikiSlug.toLowerCase());
        usedWorkKeys.add(workKey);
        rawRoundItems.push(it);
      } else if (rawDistractorItems.length < targetDistractorCount) {
        usedSlugs.add(it.wikiSlug);
        usedSlugs.add(it.wikiSlug.toLowerCase());
        usedWorkKeys.add(workKey);
        rawDistractorItems.push(it);
      } else {
        break;
      }
    }
  }

  // Snapshot original Wikipedia thumbnails before cover spoiler checks so untouched URLs encode as 0 bytes
  const origImageById = new Map<string, string>();
  for (const it of rawRoundItems) {
    origImageById.set(it.id, it.image);
  }

  // Resolve spoiler covers ONCE on Host (bounded per-chunk timeout so Classic takes ~1-2s & Forever ~2-3s)
  const resolveWithBudget = async (item: CulturalItem, budgetMs: number): Promise<CulturalItem> => {
    const fallbackItem: CulturalItem = { ...item, altCoverApplied: true };
    if (typeof document === 'undefined') return fallbackItem;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const resolveTask =
        item.category === 'books'
          ? resolveSafeBookCoverItem(item)
          : item.category === 'music'
          ? resolveSafeMusicCoverItem(item)
          : Promise.resolve(item);

      const resolved = await Promise.race([
        resolveTask.then(res => ({ ...res, altCoverApplied: true })),
        new Promise<CulturalItem>(resolve => {
          timer = setTimeout(() => resolve(fallbackItem), budgetMs);
        }),
      ]);
      return resolved;
    } catch {
      return fallbackItem;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  // Resolve rounds 0..4 with full quality budget, and any rounds 5+ with quick budget
  const hydratedItems: CulturalItem[] = [];
  for (let i = 0; i < rawRoundItems.length; i += 5) {
    const chunk = rawRoundItems.slice(i, i + 5);
    const budget = i === 0 ? 3500 : 1800;
    const resolvedChunk = await Promise.all(chunk.map(it => resolveWithBudget(it, budget)));
    hydratedItems.push(...resolvedChunk);
  }

  // Skip >50% uncertain covers in Host multiplayer pool by swapping from fetched pool
  if (typeof document !== 'undefined') {
    for (let idx = 0; idx < hydratedItems.length; idx++) {
      const cur = hydratedItems[idx];
      if (cur.category !== 'music' && cur.category !== 'books') continue;

      const curScan = await scanCoverForItem(cur, 'high');
      if (!curScan || curScan.isCoverSafeToUse) continue;

      const slotCat = cur.category;
      let bestItem = cur;
      let bestConf = curScan.titleConfidence;

      for (let swapTry = 0; swapTry < 3; swapTry++) {
        const replacementEntry = fetchedPoolByCat[slotCat].find(e => canAcceptItem(e.item, true, true));
        if (!replacementEntry) break;
        commitUsedItem(replacementEntry.item);
        const origRepImg = replacementEntry.item.image;
        const resolvedRep = await resolveWithBudget(replacementEntry.item, 2500);
        const repScan = await scanCoverForItem(resolvedRep, 'high');
        if (!repScan || repScan.isCoverSafeToUse) {
          bestItem = resolvedRep;
          origImageById.set(resolvedRep.id, origRepImg);
          break;
        }
        if (repScan.titleConfidence > bestConf) {
          bestConf = repScan.titleConfidence;
          bestItem = resolvedRep;
          origImageById.set(resolvedRep.id, origRepImg);
        }
      }

      hydratedItems[idx] = bestItem;
    }
  }

  const manifest: LockedRoundEntry[] = hydratedItems.map(item => {
    const origUrl = origImageById.get(item.id) || '';
    const coverChanged = Boolean(item.image && origUrl && item.image !== origUrl);
    return {
      slug: item.wikiSlug,
      title: item.title,
      creator: item.creator,
      year: item.year,
      category: item.category,
      pageId: item.wikiPageId,
      image: item.image,
      coverChanged,
      genre: item.genreOrMovement,
    };
  });

  const distractors: LockedDistractorEntry[] = rawDistractorItems.map(item => ({
    category: item.category,
    title: item.title,
    creator: item.creator,
    pageId: item.wikiPageId,
  }));

  return { manifest, distractors, hydratedItems };
}

/**
 * Hydrates full metadata for both a room's locked `manifest` and its `distractors` using batched
 * Wikipedia `pageids=` (or legacy `titles=`) lookups, while preserving locked years & swapped covers.
 */
export async function hydrateMultiplayerChallenge(
  challenge: MultiplayerChallenge
): Promise<{ challenge: MultiplayerChallenge; items: CulturalItem[] }> {
  const manifest = challenge.manifest || [];
  const distractors = challenge.distractors || [];
  if (manifest.length === 0 && distractors.length === 0) {
    return { challenge, items: [] };
  }

  const pageIdSet = new Set<number>();
  for (const m of manifest) {
    if (m.pageId && m.pageId > 0) pageIdSet.add(m.pageId);
  }
  for (const d of distractors) {
    if (d.pageId && d.pageId > 0) pageIdSet.add(d.pageId);
  }

  const legacyTitleSet = new Set<string>();
  for (const m of manifest) {
    if (!m.pageId && m.slug) {
      legacyTitleSet.add(m.slug.replace(/_/g, ' '));
    }
  }

  const pageById = new Map<number, any>();
  const pageByNormTitle = new Map<string, any>();

  const storeQueryResult = (data: any) => {
    if (!data?.query) return;
    const pages = Object.values(data.query.pages || {}) as any[];
    for (const p of pages) {
      if (typeof p?.pageid === 'number' && p.pageid > 0) {
        pageById.set(p.pageid, p);
      }
      if (p?.title) {
        pageByNormTitle.set(String(p.title).replace(/\s+/g, '_').toLowerCase(), p);
      }
    }
    if (Array.isArray(data.query.normalized)) {
      for (const norm of data.query.normalized) {
        const targetPage = pageByNormTitle.get(String(norm.to).replace(/\s+/g, '_').toLowerCase());
        if (targetPage && norm.from) {
          pageByNormTitle.set(String(norm.from).replace(/\s+/g, '_').toLowerCase(), targetPage);
        }
      }
    }
  };

  const uniqueIds = Array.from(pageIdSet);
  for (let i = 0; i < uniqueIds.length; i += 20) {
    const chunk = uniqueIds.slice(i, i + 20);
    const url =
      `https://en.wikipedia.org/w/api.php?action=query&pageids=${chunk.join('|')}` +
      `&prop=pageimages|extracts|description|info&piprop=thumbnail|original&pithumbsize=400` +
      `&pilicense=any&pilimit=20&exintro=1&explaintext=1&exsentences=3&exlimit=20` +
      `&inprop=canonicalurl&format=json&origin=*`;
    const data = await fetchJsonThrottled(url, 3);
    storeQueryResult(data);
  }

  const uniqueLegacyTitles = Array.from(legacyTitleSet);
  for (let i = 0; i < uniqueLegacyTitles.length; i += 20) {
    const chunk = uniqueLegacyTitles.slice(i, i + 20);
    const url =
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(chunk.join('|'))}` +
      `&prop=pageimages|extracts|description|info&piprop=thumbnail|original&pithumbsize=400` +
      `&pilicense=any&pilimit=20&exintro=1&explaintext=1&exsentences=3&exlimit=20` +
      `&inprop=canonicalurl&format=json&origin=*`;
    const data = await fetchJsonThrottled(url, 2);
    storeQueryResult(data);
  }

  const hydratedItems: CulturalItem[] = [];
  const nextManifest: LockedRoundEntry[] = manifest.map((entry, idx) => {
    const page =
      (entry.pageId ? pageById.get(entry.pageId) : undefined) ||
      (entry.slug ? pageByNormTitle.get(entry.slug.replace(/\s+/g, '_').toLowerCase()) : undefined);

    const pageTitle = page?.title ? String(page.title) : '';
    const desc = String(page?.description || '');
    const extract = String(page?.extract || '');
    const slug =
      entry.slug ||
      (pageTitle ? pageTitle.replace(/\s+/g, '_') : `wiki_${entry.pageId || idx}`);
    const title =
      entry.title ||
      (pageTitle ? cleanWikipediaTitle(pageTitle) : slug.replace(/_/g, ' '));
    const creator =
      entry.creator ||
      (page
        ? extractCreator(desc, extract, entry.category)
        : entry.category === 'music'
        ? 'Acclaimed Musician'
        : entry.category === 'books'
        ? 'Acclaimed Author'
        : entry.category === 'movies'
        ? 'Acclaimed Director'
        : 'Master Painter');

    const coverChanged = Boolean(entry.coverChanged && entry.image);
    const resolvedImage = coverChanged
      ? entry.image || ''
      : entry.image || page?.thumbnail?.source || '';
    const highResImage = coverChanged
      ? resolvedImage
      : entry.image || page?.original?.source || resolvedImage;
    const genre = entry.genre || sanitizeWikiGenre(desc, entry.category, entry.year);
    const resolvedPageId =
      entry.pageId || (typeof page?.pageid === 'number' && page.pageid > 0 ? page.pageid : undefined);

    const hydratedEntry: LockedRoundEntry = {
      slug,
      title,
      creator,
      year: entry.year,
      category: entry.category,
      pageId: resolvedPageId,
      image: resolvedImage || undefined,
      coverChanged,
      genre,
    };

    const base = manifestEntryToBaseItem(hydratedEntry, challenge.id, idx);
    const altTitles = Array.from(
      new Set([title, pageTitle, slug.replace(/_/g, ' ')].filter(Boolean))
    );
    hydratedItems.push({
      ...base,
      wikiPageId: resolvedPageId,
      image: resolvedImage || base.image,
      highResImage: highResImage || base.image,
      altCoverApplied: Boolean(resolvedImage),
      genreOrMovement: genre,
      hint1: sanitizeWikiHint({
        category: entry.category,
        title,
        creator,
        year: entry.year,
        rawDescription: desc,
        wikiExtract: extract,
      }),
      trivia: extract
        ? extract.slice(0, 220) + (extract.length > 220 ? '...' : '')
        : base.trivia,
      wikiExtract: extract || base.wikiExtract,
      altTitles,
      altCreators: [creator],
    });

    return hydratedEntry;
  });

  const nextDistractors: LockedDistractorEntry[] = distractors
    .map(d => {
      if (d.title && d.creator) return d;
      const page = d.pageId ? pageById.get(d.pageId) : undefined;
      if (!page?.title) return d;
      const pageTitle = String(page.title);
      const desc = String(page.description || '');
      const extract = String(page.extract || '');
      return {
        category: d.category,
        pageId: d.pageId,
        title: d.title || cleanWikipediaTitle(pageTitle),
        creator: d.creator || extractCreator(desc, extract, d.category),
      };
    })
    .filter(d => Boolean(d.title && d.creator));

  return {
    challenge: {
      ...challenge,
      manifest: nextManifest.length > 0 ? nextManifest : undefined,
      distractors: nextDistractors.length > 0 ? nextDistractors : undefined,
    },
    items: hydratedItems,
  };
}

export async function hydrateMultiplayerItems(
  challenge: MultiplayerChallenge
): Promise<CulturalItem[]> {
  const res = await hydrateMultiplayerChallenge(challenge);
  return res.items;
}

const mpDistractorBatchCache = new Map<string, CulturalItem[]>();
const MAX_MP_DIST_BATCHES = 90;

export function clearMultiplayerDistractorCacheForTest(): void {
  mpDistractorBatchCache.clear();
}

async function getMpDistractorBatch(
  challengeId: string,
  workCat: WorkCategory,
  batchIdx: number,
  difficulty: Difficulty = 'normal',
  roundIndex: number = 0
): Promise<CulturalItem[]> {
  const cacheKey = `${challengeId}:mp-dist:${difficulty}:${workCat}:b${batchIdx}`;
  const cached = mpDistractorBatchCache.get(cacheKey);
  if (cached) return cached;

  const srcRng = createSeededRng(`${cacheKey}:src`);
  let raw: CulturalItem[];

  if (batchIdx < 12) {
    const progress = getDifficultyProgress(difficulty, 'forever', roundIndex + batchIdx * 2);
    const popBatch = await fetchPopularityBatch(workCat, progress, srcRng, {
      preferDiverseArt: true,
      addToDistractorBank: false,
      deterministicOnly: true,
    });
    raw = popBatch.map(e => e.item);
  } else {
    const forceNoPrefix = batchIdx >= 16 && batchIdx % 3 === 2;
    const prefixMode = batchIdx % 4 === 3 ? 'letter' : 'auto';
    raw = await fetchLiveBatch(workCat, srcRng, forceNoPrefix, true, prefixMode, false, true);
  }

  const dedupedBySlug = new Map<string, CulturalItem>();
  for (const it of raw) {
    const k = it.wikiSlug.toLowerCase();
    if (!dedupedBySlug.has(k)) dedupedBySlug.set(k, it);
  }
  const sorted = Array.from(dedupedBySlug.values()).sort((a, b) =>
    a.wikiSlug.localeCompare(b.wikiSlug)
  );
  const ordered = seededShuffle(sorted, createSeededRng(`${cacheKey}:order`));
  mpDistractorBatchCache.set(cacheKey, ordered);
  return ordered;
}

async function resolveDeterministicMpDistractors(
  baseItem: CulturalItem,
  challenge: MultiplayerChallenge,
  roundIndex: number,
  hydratedManifest: CulturalItem[] | undefined,
  priorItems: readonly CulturalItem[]
): Promise<EasyDistractorMetadata[]> {
  const workCat = baseItem.category;
  const targetCreatorLower = baseItem.creator.trim().toLowerCase();

  const questionOptionKeys = new Set<string>();
  const questionSlugs = new Set<string>();
  const questionPageIds = new Set<number>();
  const questionWorkKeys = new Set<string>();
  const questionImgKeys = new Set<string>();

  const registerQuestion = (
    cat: WorkCategory,
    slug?: string,
    title?: string,
    creator?: string,
    pageId?: number,
    img?: string
  ) => {
    if (slug) {
      questionSlugs.add(slug);
      questionSlugs.add(slug.toLowerCase());
    }
    if (pageId && pageId > 0) questionPageIds.add(pageId);
    if (title) {
      questionWorkKeys.add(toCanonicalWorkKey(cat, title, creator));
      if (creator) questionOptionKeys.add(toEasyOptionKey(title, creator));
    }
    const imgKey = extractNormalizedImageKey(img);
    if (imgKey) questionImgKeys.add(imgKey);
  };

  registerQuestion(
    baseItem.category,
    baseItem.wikiSlug,
    baseItem.title,
    baseItem.creator,
    baseItem.wikiPageId,
    baseItem.image || baseItem.highResImage
  );
  for (const m of challenge.manifest || []) {
    registerQuestion(m.category, m.slug, m.title, m.creator, m.pageId, m.image);
  }
  for (const h of hydratedManifest || []) {
    registerQuestion(
      h.category,
      h.wikiSlug,
      h.title,
      h.creator,
      h.wikiPageId,
      h.image || h.highResImage
    );
  }

  const usedOptionKeys = new Set<string>();
  const usedSlugs = new Set<string>();
  const usedPageIds = new Set<number>();
  const usedWorkKeys = new Set<string>();
  const usedImgKeys = new Set<string>();

  for (const prev of priorItems) {
    registerQuestion(
      prev.category,
      prev.wikiSlug,
      prev.title,
      prev.creator,
      prev.wikiPageId,
      prev.image || prev.highResImage
    );
    for (const d of prev.mpDistractors || []) {
      if (d.slug) {
        usedSlugs.add(d.slug);
        usedSlugs.add(d.slug.toLowerCase());
      }
      if (d.pageId && d.pageId > 0) usedPageIds.add(d.pageId);
      usedWorkKeys.add(toCanonicalWorkKey(d.category, d.title, d.creator));
      usedOptionKeys.add(toEasyOptionKey(d.title, d.creator));
      const imgKey = extractNormalizedImageKey(d.image);
      if (imgKey) usedImgKeys.add(imgKey);
    }
  }

  const reservedLockedDistKeys = new Set<string>();
  const reservedLockedPageIds = new Set<number>();
  for (const ld of challenge.distractors || []) {
    if (ld.title && ld.creator) {
      reservedLockedDistKeys.add(toEasyOptionKey(ld.title, ld.creator));
    }
    if (ld.pageId && ld.pageId > 0) {
      reservedLockedPageIds.add(ld.pageId);
    }
  }

  const picked: EasyDistractorMetadata[] = [];
  const pickedOptionKeys = new Set<string>();
  const pickedWorkKeys = new Set<string>();
  const pickedCreators = new Set<string>();

  const canPickCandidate = (
    cand: {
      category: WorkCategory;
      title: string;
      creator: string;
      slug?: string;
      pageId?: number;
      image?: string;
    },
    allowSameCreator: boolean,
    allowSameRoundCreator: boolean,
    skipLockedReserved: boolean
  ): boolean => {
    if (cand.category !== workCat) return false;
    const tClean = (cand.title || '').trim();
    const cClean = (cand.creator || '').trim();
    if (!tClean || !cClean) return false;
    if (tClean.toLowerCase() === baseItem.title.trim().toLowerCase()) return false;

    const optKey = toEasyOptionKey(tClean, cClean);
    const workKey = toCanonicalWorkKey(cand.category, tClean, cClean);
    const slugLower = (cand.slug || '').trim().toLowerCase();
    const imgKey = extractNormalizedImageKey(cand.image);

    if (pickedOptionKeys.has(optKey) || pickedWorkKeys.has(workKey)) return false;
    if (questionOptionKeys.has(optKey) || questionWorkKeys.has(workKey)) return false;
    if (usedOptionKeys.has(optKey) || usedWorkKeys.has(workKey)) return false;
    if (cand.pageId && (questionPageIds.has(cand.pageId) || usedPageIds.has(cand.pageId))) {
      return false;
    }
    if (
      slugLower &&
      (questionSlugs.has(slugLower) || usedSlugs.has(slugLower))
    ) {
      return false;
    }
    if (imgKey && (questionImgKeys.has(imgKey) || usedImgKeys.has(imgKey))) return false;
    if (
      skipLockedReserved &&
      (reservedLockedDistKeys.has(optKey) ||
        (cand.pageId && reservedLockedPageIds.has(cand.pageId)))
    ) {
      return false;
    }

    const cLower = cClean.toLowerCase();
    if (!allowSameCreator && cLower === targetCreatorLower) return false;
    if (!allowSameRoundCreator && pickedCreators.has(cLower)) return false;
    return true;
  };

  const commitCandidate = (cand: EasyDistractorMetadata) => {
    const optKey = toEasyOptionKey(cand.title, cand.creator);
    pickedOptionKeys.add(optKey);
    pickedWorkKeys.add(toCanonicalWorkKey(cand.category, cand.title, cand.creator));
    pickedCreators.add(cand.creator.trim().toLowerCase());
    picked.push(cand);
  };

  // Priority 1: Unused locked URL distractors matching this category
  const lockedSorted = (challenge.distractors || [])
    .filter(d => d.category === workCat && d.title && d.creator)
    .map(d => ({
      category: d.category,
      title: d.title.trim(),
      creator: d.creator.trim(),
      ...(d.pageId ? { pageId: d.pageId } : {}),
    }))
    .sort((a, b) =>
      `${a.title}--${a.creator}--${a.pageId || 0}`.localeCompare(
        `${b.title}--${b.creator}--${b.pageId || 0}`
      )
    );
  const lockedOrdered = seededShuffle(
    lockedSorted,
    createSeededRng(`${challenge.id}:mp-dist-locked:${workCat}:r${roundIndex}`)
  );

  for (const cand of lockedOrdered) {
    if (picked.length >= 3) break;
    if (canPickCandidate(cand, false, false, false)) {
      commitCandidate(cand);
    }
  }

  // Priority 2: Deterministic room-seeded live Wikipedia batches (cached statelessly per batchIdx)
  const fetchedBatches: CulturalItem[][] = [];
  for (let batchIdx = 0; batchIdx < MAX_MP_DIST_BATCHES && picked.length < 3; batchIdx++) {
    const batch = await getMpDistractorBatch(
      challenge.id,
      workCat,
      batchIdx,
      challenge.difficulty,
      roundIndex
    );
    fetchedBatches.push(batch);
    for (const it of batch) {
      if (picked.length >= 3) break;
      const cand: EasyDistractorMetadata = {
        category: it.category,
        title: it.title,
        creator: it.creator,
        slug: it.wikiSlug,
        ...(it.wikiPageId ? { pageId: it.wikiPageId } : {}),
        ...(it.image ? { image: it.image } : {}),
      };
      if (canPickCandidate(cand, false, false, true)) {
        commitCandidate(cand);
      }
    }
  }

  // Pass B: Relax creator uniqueness using already-available locked + fetched batches if still < 3
  for (const allowSameCreator of [false, true]) {
    if (picked.length >= 3) break;
    for (const cand of lockedOrdered) {
      if (picked.length >= 3) break;
      if (canPickCandidate(cand, allowSameCreator, true, false)) {
        commitCandidate(cand);
      }
    }
    for (const batch of fetchedBatches) {
      if (picked.length >= 3) break;
      for (const it of batch) {
        if (picked.length >= 3) break;
        const cand: EasyDistractorMetadata = {
          category: it.category,
          title: it.title,
          creator: it.creator,
          slug: it.wikiSlug,
          ...(it.wikiPageId ? { pageId: it.wikiPageId } : {}),
          ...(it.image ? { image: it.image } : {}),
        };
        if (canPickCandidate(cand, allowSameCreator, true, true)) {
          commitCandidate(cand);
        }
      }
    }
  }

  // Pass C: Emergency deterministic offline fallback ONLY if live Wikipedia could not deliver 3 distractors
  if (picked.length < 3) {
    const staticList =
      workCat === 'music'
        ? MUSIC_DISTRACTORS
        : workCat === 'books'
        ? BOOKS_DISTRACTORS
        : workCat === 'movies'
        ? MOVIES_DISTRACTORS
        : ART_DISTRACTORS;
    const offlineCombined: EasyDistractorMetadata[] = [
      ...CULTURAL_ITEMS.filter(it => it.category === workCat).map(it => ({
        category: it.category,
        title: it.title,
        creator: it.creator,
        slug: it.wikiSlug,
        pageId: it.wikiPageId,
        image: it.image,
      })),
      ...staticList.map(s => ({ category: workCat, title: s.title, creator: s.creator })),
    ].sort((a, b) => `${a.title}--${a.creator}`.localeCompare(`${b.title}--${b.creator}`));

    const offlineOrdered = seededShuffle(
      offlineCombined,
      createSeededRng(`${challenge.id}:mp-dist-fallback:${workCat}:r${roundIndex}`)
    );
    for (const allowSameCreator of [false, true]) {
      for (const cand of offlineOrdered) {
        if (picked.length >= 3) break;
        if (canPickCandidate(cand, allowSameCreator, true, false)) {
          commitCandidate(cand);
        }
      }
    }
  }

  return picked.slice(0, 3);
}

async function resolveChallengeRoundSingle(
  challenge: MultiplayerChallenge,
  roundIndex: number,
  hydratedManifest: CulturalItem[] | undefined,
  priorItems: readonly CulturalItem[]
): Promise<CulturalItem> {
  let baseItem: CulturalItem | null = null;

  if (hydratedManifest && roundIndex < hydratedManifest.length) {
    baseItem = hydratedManifest[roundIndex];
  } else if (challenge.manifest && roundIndex < challenge.manifest.length) {
    baseItem = manifestEntryToBaseItem(challenge.manifest[roundIndex], challenge.id, roundIndex);
  }

  if (!baseItem) {
    const excludeSlugs = new Set<string>();
    const excludePageIds = new Set<number>();
    const excludeWorkKeys = new Set<string>();
    const excludeImgKeys = new Set<string>();

    const registerExcludedEntry = (
      cat: WorkCategory,
      slug?: string,
      title?: string,
      creator?: string,
      pageId?: number,
      image?: string
    ) => {
      if (slug) {
        excludeSlugs.add(slug);
        excludeSlugs.add(slug.toLowerCase());
      }
      if (pageId && pageId > 0) {
        excludePageIds.add(pageId);
      }
      if (title) {
        excludeWorkKeys.add(toCanonicalWorkKey(cat, title, creator));
      }
      const imgKey = extractNormalizedImageKey(image);
      if (imgKey) {
        excludeImgKeys.add(imgKey);
      }
    };

    for (const m of challenge.manifest || []) {
      registerExcludedEntry(m.category, m.slug, m.title, m.creator, m.pageId, m.image);
    }
    for (const h of hydratedManifest || []) {
      registerExcludedEntry(
        h.category,
        h.wikiSlug,
        h.title,
        h.creator,
        h.wikiPageId,
        h.image || h.highResImage
      );
    }
    if (usesTitleChoices(challenge.difficulty)) {
      for (const d of challenge.distractors || []) {
        registerExcludedEntry(d.category, undefined, d.title, d.creator, d.pageId);
      }
    }
    for (const prev of priorItems) {
      registerExcludedEntry(
        prev.category,
        prev.wikiSlug,
        prev.title,
        prev.creator,
        prev.wikiPageId,
        prev.image || prev.highResImage
      );
      for (const dist of prev.mpDistractors || []) {
        registerExcludedEntry(
          dist.category,
          dist.slug,
          dist.title,
          dist.creator,
          dist.pageId,
          dist.image
        );
      }
    }

    const isExcludedItem = (item: CulturalItem): boolean => {
      const slugLower = item.wikiSlug.toLowerCase();
      if (excludeSlugs.has(item.wikiSlug) || excludeSlugs.has(slugLower)) return true;
      if (item.wikiPageId && excludePageIds.has(item.wikiPageId)) return true;
      const workKey = toCanonicalWorkKey(item.category, item.title, item.creator);
      if (excludeWorkKeys.has(workKey)) return true;
      const imgKey = extractNormalizedImageKey(item.image || item.highResImage);
      if (imgKey && excludeImgKeys.has(imgKey)) return true;
      return false;
    };

    const category = challenge.category;
    const challengeSeed = challenge.id;

    // Deterministic CirrusSearch popularity + fallback live fetch for Round 11+ in Forever Survival
    for (let probe = 0; probe < 28; probe++) {
      const probeRng = createSeededRng(`${challengeSeed}:live:${category}:${roundIndex}:p${probe}`);
      const concreteCategory = pickConcreteCategory(category, probeRng);
          const slotProgress = getDifficultyProgress(
            challenge.difficulty,
            challenge.gameMode,
            roundIndex
          );
          const slotWeights = getRoundTierWeights(
            challenge.difficulty,
            challenge.gameMode,
            roundIndex
          );
          const slotTier = sampleTargetTier(slotWeights, probeRng);

          if (probe < 18) {
            const popBatch = await fetchPopularityBatch(concreteCategory, slotProgress, probeRng, {
              preferDiverseArt: probe < 12,
              addToDistractorBank: false,
              deterministicOnly: true,
              forceZeroOffset: probe >= 14 && slotTier <= 2,
              targetTier: slotTier,
            });
            const eligible = popBatch
              .filter(e => !isExcludedItem(e.item))
              .sort(
                (a, b) =>
                  Math.abs(a.tier - slotTier) - Math.abs(b.tier - slotTier) ||
                  a.searchIndex - b.searchIndex ||
                  a.item.wikiSlug.localeCompare(b.item.wikiSlug)
              );
            const topWidth = slotTier === 1 ? 8 : 12;
            const poolSlice = eligible.slice(0, Math.min(topWidth, eligible.length));
            if (poolSlice.length > 0) {
              const ordered = seededShuffle(poolSlice, probeRng);
              const chosen = ordered[0].item;
              baseItem = {
                ...chosen,
                id: `ch-${challengeSeed}-${roundIndex}-${chosen.wikiSlug}`,
                altCoverApplied: true,
                familiarityTier: chosen.familiarityTier ?? slotTier,
              };
              break;
            }
          } else {
            const source = pickCategorySource(
              concreteCategory,
              probeRng,
              probe < 22,
              slotProgress,
              slotTier
            );
        const forceNoPrefix = probe >= 24;
        const prefixMode = probe >= 20 ? 'letter' : 'auto';
        const prefixParam = pickSortPrefixParam(source, probeRng, forceNoPrefix, prefixMode);

        const url =
          `https://en.wikipedia.org/w/api.php?action=query&generator=categorymembers` +
          `&gcmtitle=${encodeURIComponent(source.categoryName)}` +
          `&gcmtype=page&gcmlimit=20&gcmsort=sortkey${prefixParam}` +
          `&prop=pageimages|extracts|description|info` +
          `&piprop=thumbnail|original&pithumbsize=400&pilicense=any&pilimit=20` +
          `&exintro=1&explaintext=1&exsentences=3&exlimit=20` +
          `&inprop=canonicalurl&format=json&origin=*`;

        const data = await fetchJsonThrottled(url, 2);
        const pages = Object.values(data?.query?.pages || {}) as any[];
        if (pages.length === 0) continue;

        // Canonical alphabetical sort BEFORE seeded shuffle guarantees every client picks the exact same item
        const parsedCandidates = pages
          .map(p =>
            parseWikiBatchPageToItem(p, concreteCategory, source.expectedYear, source.tier, true)
          )
          .filter((it): it is CulturalItem => Boolean(it && !isExcludedItem(it)))
          .sort((a, b) => a.wikiSlug.localeCompare(b.wikiSlug));

        if (parsedCandidates.length > 0) {
          const ordered = seededShuffle(parsedCandidates, probeRng);
          for (const chosen of ordered) {
            if (!isExcludedItem(chosen)) {
              baseItem = {
                ...chosen,
                id: `ch-${challengeSeed}-${roundIndex}-${chosen.wikiSlug}`,
                altCoverApplied: true,
              };
              break;
            }
          }
          if (baseItem) break;
        }
      }
    }

    // Ensure deep Forever Round 11+ translated books still receive English covers
    if (
      baseItem &&
      baseItem.category === 'books' &&
      typeof document !== 'undefined' &&
      (isTranslatedWork(baseItem) || isForeignBookCoverUrl(baseItem.image))
    ) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const resolvedCover = await Promise.race([
          resolveSafeBookCoverItem(baseItem),
          new Promise<CulturalItem>(resolve => {
            timer = setTimeout(() => resolve(baseItem!), 2500);
          }),
        ]);
        baseItem = {
          ...resolvedCover,
          id: baseItem.id,
          altCoverApplied: true,
        };
      } catch {
        // Keep base thumbnail on timeout/error
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    // Deterministic unseen offline fallback strictly if live Wikipedia probes all failed
    if (!baseItem) {
      const offlineDeck = seededShuffle(
        [...CULTURAL_ITEMS]
          .filter(it => category === 'everything' || it.category === category)
          .sort((a, b) => a.id.localeCompare(b.id)),
        createSeededRng(`${challengeSeed}:offline:${category}`)
      );
      const unseenOffline = offlineDeck.filter(it => !isExcludedItem(it));
      const picked =
        unseenOffline.length > 0
          ? unseenOffline[0]
          : offlineDeck[roundIndex % offlineDeck.length];
      baseItem = {
        ...picked,
        id: `ch-${challengeSeed}-${roundIndex}-${picked.wikiSlug || picked.id}`,
        altCoverApplied: true,
      };
    }
  }

  if (usesTitleChoices(challenge.difficulty)) {
    const catRoundCount = Math.max(
      1,
      (challenge.manifest || []).filter(m => m.category === baseItem!.category).length
    );
    const catDistCount = new Set(
      (challenge.distractors || [])
        .filter(d => d.category === baseItem!.category && d.title && d.creator)
        .map(d => toEasyOptionKey(d.title, d.creator))
    ).size;

    const needsMpDistractors =
      challenge.gameMode === 'forever' || catDistCount < catRoundCount * 3;

    if (needsMpDistractors) {
      const mpDistractors = await resolveDeterministicMpDistractors(
        baseItem,
        challenge,
        roundIndex,
        hydratedManifest,
        priorItems
      );
      return {
        ...baseItem,
        mpDistractors,
      };
    }
  }

  return baseItem;
}

/**
 * Deterministic challenge round resolver for any player on a Multiplayer room.
 * 1. Rounds inside `challenge.manifest` return exact locked live items (100% identical across all players).
 * 2. Deep Forever rounds past the pre-locked manifest (or bare legacy `?ch=` seeds)
 *    pull deterministically from canonically sorted verified Wikipedia batches with pinned thumbnails
 *    so clients never diverge on covers or race timeouts, while excluding EVERY prior round & distractor in the room.
 * 3. Easy Forever (and sparse Classic fallback) attaches 3 deterministic non-repeating `mpDistractors`.
 */
export async function getSeededChallengeRoundItem(
  challenge: MultiplayerChallenge,
  roundIndex: number,
  hydratedManifest?: CulturalItem[],
  priorItems: readonly CulturalItem[] = []
): Promise<CulturalItem> {
  const manifestLen = hydratedManifest?.length || challenge.manifest?.length || 0;
  const needsPriorHistory = usesTitleChoices(challenge.difficulty) || roundIndex >= manifestLen;

  if (needsPriorHistory && priorItems.length < roundIndex && roundIndex - priorItems.length <= 25) {
    const resolvedPrior: CulturalItem[] = [...priorItems];
    for (let k = priorItems.length; k < roundIndex; k++) {
      const prevStep = await resolveChallengeRoundSingle(
        challenge,
        k,
        hydratedManifest,
        resolvedPrior
      );
      resolvedPrior.push(prevStep);
    }
    return resolveChallengeRoundSingle(challenge, roundIndex, hydratedManifest, resolvedPrior);
  }

  return resolveChallengeRoundSingle(challenge, roundIndex, hydratedManifest, priorItems);
}
