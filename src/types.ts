export type WorkCategory = 'music' | 'books' | 'art' | 'movies';
export type Category = WorkCategory | 'everything';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type GameMode = 'classic' | 'forever';
export type GamePhase = 'home' | 'playing' | 'revealing' | 'gameover';
export type FamiliarityTier = 1 | 2 | 3 | 4;

export interface EasyDistractorMetadata {
  category: WorkCategory;
  title: string;
  creator: string;
  slug?: string;
  pageId?: number;
  image?: string;
}

export interface CulturalItem {
  id: string;
  category: WorkCategory;
  title: string;
  creator: string;
  year: number;
  wikiSlug: string;
  wikiPageId?: number;
  image: string;
  highResImage?: string;
  altCoverApplied?: boolean;
  genreOrMovement: string;
  hint1: string;
  hint2: string;
  creatorType: 'Artist' | 'Author' | 'Painter' | 'Band' | 'Director';
  itemType:
    | 'Album'
    | 'Single'
    | 'Novel'
    | 'Play'
    | 'Painting'
    | 'Artwork'
    | 'Film'
    | 'Epic Poem'
    | 'Narrative Poem'
    | 'Treatise'
    | 'Religious Text'
    | 'Philosophical Text'
    | 'Philosophical Work'
    | 'Dialogue';
  trivia: string;
  altTitles?: string[];
  altCreators?: string[];
  wikiExtract?: string;
  mpDistractors?: EasyDistractorMetadata[];
  familiarityTier?: FamiliarityTier;
  sourceCategory?: string;
}

export interface EasyRoundOptions {
  years: number[];
  identifications: {
    title: string;
    creator: string;
    label: string;
    isCorrect: boolean;
    category?: WorkCategory;
    slug?: string;
    pageId?: number;
    image?: string;
  }[];
}

export interface RoundGuess {
  yearGuess: number;
  rawGuess: string;
  hintsUsed: number;
  isEasyChoice?: boolean;
  shownDistractorKeys?: string[];
  shownDistractors?: EasyDistractorMetadata[];
}

export interface RoundResult {
  item: CulturalItem;
  guess: RoundGuess;
  yearDelta: number;
  yearPoints: number;
  identificationPoints: number;
  creatorMatchAccuracy: 'exact' | 'partial' | 'none';
  titleMatchAccuracy: 'exact' | 'partial' | 'none';
  totalPoints: number;
  wikiExtract?: string;
  wikiUrl: string;
  wikiThumbnail?: string;
  
  // Forever Survival Mode mechanics
  damageTaken?: number;
  healed?: number;
  remainingHp?: number;
  
  // Streak & Difficulty metadata
  multiplierUsed?: number;
  newStreak?: number;
  difficultyUsed?: Difficulty;
  guessTier?: 'perfect' | 'half' | 'blunder';
}

export interface CategoryThemeConfig {
  id: Category;
  name: string;
  tagline: string;
  description: string;
  creatorLabel: string;
  titleLabel: string;
  yearRange: [number, number];
  woodBorder: string;
  bgTexture: string;
  accentColor: string;
  badgeBg: string;
  ambientIcon: string;
}
