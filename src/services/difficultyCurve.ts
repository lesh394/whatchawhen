import { Difficulty, FamiliarityTier, GameMode, WorkCategory } from '../types';

export interface TierWeights {
  1: number;
  2: number;
  3: number;
  4: number;
}

const CLASSIC_RANGE: Record<Difficulty, { start: number; end: number }> = {
  easy: { start: 0.0, end: 0.5 },
  normal: { start: 0.04, end: 0.84 },
  hard: { start: 0.18, end: 0.98 },
};

const FOREVER_RAMP: Record<Difficulty, { start: number; cap: number; tau: number }> = {
  easy: { start: 0.0, cap: 0.84, tau: 14 },
  normal: { start: 0.05, cap: 0.94, tau: 11 },
  hard: { start: 0.18, cap: 1.0, tau: 8 },
};

function clamp01(val: number): number {
  return val < 0 ? 0 : val > 1 ? 1 : val;
}

/**
 * Returns normalized obscurity progress in [0, 1] for a given difficulty, mode, and round:
 * - Classic/Normal fixed-length mode interpolates smoothly across totalRounds (default 5).
 * - Forever mode follows an exponential asymptotic ramp so early rounds feel approachable
 *   and late rounds scale smoothly without exhausting pools prematurely.
 */
export function getCurveProgress(
  difficulty: Difficulty,
  gameMode: GameMode,
  roundIndex: number,
  totalRounds: number = 5
): number {
  const r = Math.max(0, Math.floor(roundIndex));
  if (gameMode === 'classic') {
    const denom = Math.max(1, Math.floor(totalRounds) - 1);
    const t = clamp01(r / denom);
    const { start, end } = CLASSIC_RANGE[difficulty];
    return clamp01(start + (end - start) * t);
  }
  const { start, cap, tau } = FOREVER_RAMP[difficulty];
  return clamp01(start + (cap - start) * (1 - Math.exp(-r / tau)));
}

/**
 * Computes normalized probability weights over FamiliarityTier 1..4 for the current round.
 * Centered at 1 + 3 * progress with a smooth Gaussian spread (sigma = 0.72), keeping
 * Round 1 firmly in recognizable Tier 1 / Tier 2 territory while remaining randomized.
 */
export function getRoundTierWeights(
  difficulty: Difficulty,
  gameMode: GameMode,
  roundIndex: number,
  totalRounds: number = 5
): TierWeights {
  const r = Math.max(0, Math.floor(roundIndex));
  const progress = getCurveProgress(difficulty, gameMode, r, totalRounds);
  const centerTier = 1 + 3 * progress;
  const sigma = 0.72;
  const invTwoSigmaSq = 1 / (2 * sigma * sigma);

  const raw: TierWeights = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const tier of [1, 2, 3, 4] as const) {
    const d = tier - centerTier;
    raw[tier] = Math.exp(-d * d * invTwoSigmaSq);
  }

  // Approachable opening rounds: avoid abrupt obscure picks right on Round 1
  if (r === 0) {
    if (difficulty === 'easy') {
      raw[3] = 0;
      raw[4] = 0;
      raw[1] = Math.max(raw[1], 0.85);
      raw[2] = Math.min(raw[2], 0.15);
    } else if (difficulty === 'normal') {
      raw[4] = 0;
      raw[3] = Math.min(raw[3], 0.025);
      raw[2] = Math.min(raw[2], 0.28);
      raw[1] = Math.max(raw[1], 0.85);
    }
  } else if (r === 1 && difficulty === 'easy') {
    raw[4] = 0;
  }

  const total = raw[1] + raw[2] + raw[3] + raw[4];
  if (total <= 0) {
    return { 1: 1, 2: 0, 3: 0, 4: 0 };
  }
  return {
    1: raw[1] / total,
    2: raw[2] / total,
    3: raw[3] / total,
    4: raw[4] / total,
  };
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
    score = 0.48 * pvLog + 0.22 * rankScore + 0.18 * normLen + 0.12 * sourceBonus;
  }

  if (score >= 0.68) return 1;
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
 * Maps a sampled FamiliarityTier into a Wikipedia CirrusSearch offset depth in [0, 1].
 */
export function tierToSearchProgress(
  tier: FamiliarityTier,
  baseProgress: number,
  rng: () => number = Math.random
): number {
  const u = clamp01(rng());
  let low = 0;
  let high = 0.06;
  if (tier === 2) {
    low = 0.06;
    high = 0.28;
  } else if (tier === 3) {
    low = 0.25;
    high = 0.62;
  } else if (tier === 4) {
    low = 0.55;
    high = 0.96;
  }
  const tierPos = low + (high - low) * u;
  return clamp01(tierPos * 0.82 + clamp01(baseProgress) * 0.18);
}

export function expectedTierFromWeights(weights: TierWeights): number {
  return weights[1] * 1 + weights[2] * 2 + weights[3] * 3 + weights[4] * 4;
}
