import { Difficulty, FamiliarityTier, GameMode, WorkCategory } from '../types';

export interface TierWeights {
  1: number;
  2: number;
  3: number;
  4: number;
}

/**
 * Stationary familiarity-tier probability weights used across ALL difficulties,
 * game modes (Classic & Forever), and rounds so rarity never ramps over a run.
 * Heavily favors iconic/well-known items while keeping rarer picks possible.
 */
export const STATIONARY_TIER_WEIGHTS: TierWeights = {
  1: 0.72,
  2: 0.21,
  3: 0.05,
  4: 0.02,
};

function clamp01(val: number): number {
  return val < 0 ? 0 : val > 1 ? 1 : val;
}

/**
 * Returns a stationary normalized depth in [0, 1] across all difficulties, modes, and rounds.
 */
export function getCurveProgress(
  _difficulty: Difficulty,
  _gameMode: GameMode,
  _roundIndex: number,
  _totalRounds: number = 5
): number {
  return 0.18;
}

/**
 * Returns the exact same stationary probability weights over FamiliarityTier 1..4
 * for every difficulty level, mode, and round.
 */
export function getRoundTierWeights(
  _difficulty: Difficulty,
  _gameMode: GameMode,
  _roundIndex: number,
  _totalRounds: number = 5
): TierWeights {
  return { ...STATIONARY_TIER_WEIGHTS };
}

/**
 * Draws a target familiarity tier (1..4) from normalized round weights.
 */
export function sampleTargetTier(
  weights: TierWeights,
  rng: () => number = Math.random
): FamiliarityTier {
  const roll = clamp01(rng());
  let acc = weights[1];
  if (roll < acc) return 1;
  acc += weights[2];
  if (roll < acc) return 2;
  acc += weights[3];
  if (roll < acc) return 3;
  return 4;
}

export interface DeriveTierInput {
  category: WorkCategory;
  pageviews7d: number;
  pageLength: number;
  searchIndex: number;
  sourceTier: 'prestige' | 'curated' | 'broad';
  deterministicOnly?: boolean;
}

/**
 * Derives a work's familiarity tier (1 = iconic/household, 2 = well-known, 3 = niche, 4 = obscure)
 * from live Wikipedia pageviews, article byte length, CirrusSearch popularity rank, and category tier.
 */
export function deriveFamiliarityTier(params: DeriveTierInput): FamiliarityTier {
  const { category, pageviews7d, pageLength, searchIndex, sourceTier, deterministicOnly } = params;

  const lengthWeight = category === 'art' ? 0.55 : 1.0;
  const normLen = clamp01((pageLength - 3500) / (45000 * lengthWeight));
  const rankScore =
    searchIndex <= 10
      ? 1.0
      : searchIndex <= 30
      ? 0.8
      : searchIndex <= 90
      ? 0.55
      : searchIndex <= 220
      ? 0.32
      : 0.12;
  const sourceBonus = sourceTier === 'prestige' ? 1.0 : sourceTier === 'curated' ? 0.55 : 0.2;

  let score: number;
  if (deterministicOnly || pageviews7d <= 0) {
    score = 0.42 * rankScore + 0.34 * normLen + 0.24 * sourceBonus;
  } else {
    // Log-scaled 7-day Wikipedia views (~50 -> 0.0, ~2500 -> 0.65, ~20000+ -> 1.0)
    const pvLog = clamp01((Math.log10(Math.max(10, pageviews7d)) - 1.7) / 2.65);
    score = 0.54 * pvLog + 0.2 * rankScore + 0.14 * normLen + 0.12 * sourceBonus;
  }

  if (score >= 0.65) return 1;
  if (score >= 0.46) return 2;
  if (score >= 0.26) return 3;
  return 4;
}

/**
 * Maps an item's ordered index in the static curated fallback list into Tier 1..4.
 */
export function getStaticItemFamiliarityTier(
  indexInCategory: number,
  totalInCategory: number
): FamiliarityTier {
  const ratio = indexInCategory / Math.max(1, totalInCategory);
  if (ratio < 0.22) return 1;
  if (ratio < 0.52) return 2;
  if (ratio < 0.8) return 3;
  return 4;
}

/**
 * Maps a sampled FamiliarityTier into a Wikipedia CirrusSearch offset depth in [0, 1],
 * biased toward shallower (more popular) results via u^1.4.
 */
export function tierToSearchProgress(
  tier: FamiliarityTier,
  baseProgress: number,
  rng: () => number = Math.random
): number {
  const u = Math.pow(clamp01(rng()), 1.7);
  let low = 0;
  let high = 0.03;
  if (tier === 2) {
    low = 0.02;
    high = 0.12;
  } else if (tier === 3) {
    low = 0.1;
    high = 0.32;
  } else if (tier === 4) {
    low = 0.3;
    high = 0.65;
  }
  const tierPos = low + (high - low) * u;
  return clamp01(tierPos * 0.85 + clamp01(baseProgress) * 0.15);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

/**
 * Smooth category-specific recency multiplier favoring newer releases while
 * keeping older classics and ancient books in the random pool.
 */
export function getRecencyMultiplier(category: WorkCategory, year: number): number {
  if (!Number.isFinite(year)) return 1.0;

  if (category === 'music') {
    return lerp(0.55, 2.15, (year - 1950) / (2026 - 1950));
  }
  if (category === 'movies') {
    return lerp(0.45, 2.2, (year - 1920) / (2026 - 1920));
  }
  if (category === 'books') {
    if (year < 1600) return 0.55;
    if (year < 1850) return lerp(0.75, 1.05, (year - 1600) / (1850 - 1600));
    if (year < 1950) return lerp(1.05, 1.45, (year - 1850) / (1950 - 1850));
    if (year < 2000) return lerp(1.45, 1.85, (year - 1950) / (2000 - 1950));
    return lerp(1.85, 2.2, (year - 2000) / (2026 - 2000));
  }
  // art
  if (year < 1750) return lerp(0.85, 1.05, (year - 1400) / (1750 - 1400));
  if (year < 1900) return lerp(1.05, 1.4, (year - 1750) / (1900 - 1750));
  return lerp(1.4, 1.85, (year - 1900) / (2026 - 1900));
}

export interface CandidateWeightInput {
  category: WorkCategory;
  tier?: FamiliarityTier;
  year: number;
  searchIndex?: number;
  pageviews7d?: number;
}

const TIER_MULTIPLIER: Record<FamiliarityTier, number> = {
  1: 4.5,
  2: 2.0,
  3: 0.55,
  4: 0.18,
};

/**
 * Combined popularity + recency selection weight used for weighted random sampling.
 */
export function computeCandidateSelectionWeight(input: CandidateWeightInput): number {
  const tier = input.tier ?? 2;
  const tierMult = TIER_MULTIPLIER[tier] ?? 1.0;
  const idx = Math.max(1, Math.floor(input.searchIndex ?? 1));
  const rankMult = 1 / (1 + Math.max(0, idx - 1) * 0.09);
  const pv = input.pageviews7d ?? 0;
  const pvMult =
    pv > 0
      ? 0.45 + 2.6 * Math.pow(clamp01((Math.log10(Math.max(10, pv)) - 1.8) / 2.5), 1.35)
      : 0.85;
  const recencyMult = getRecencyMultiplier(input.category, input.year);
  return Math.max(0.01, tierMult * rankMult * pvMult * recencyMult);
}

/**
 * Samples one item randomly in proportion to getWeight(item).
 */
export function weightedSample<T>(
  items: readonly T[],
  getWeight: (item: T) => number,
  rng: () => number = Math.random
): T | null {
  if (items.length === 0) return null;
  if (items.length === 1) return items[0];

  const weights: number[] = new Array(items.length);
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    const w = Math.max(0, Number(getWeight(items[i])) || 0);
    weights[i] = w;
    total += w;
  }

  if (total <= 0) {
    return items[Math.floor(clamp01(rng()) * items.length)];
  }

  let threshold = clamp01(rng()) * total;
  for (let i = 0; i < items.length; i++) {
    threshold -= weights[i];
    if (threshold <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function expectedTierFromWeights(weights: TierWeights): number {
  return weights[1] * 1 + weights[2] * 2 + weights[3] * 3 + weights[4] * 4;
}
