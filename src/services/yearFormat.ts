export const BOOK_MIN_YEAR = -1200;
export const MAX_YEAR = 2026;
export const BOOK_SLIDER_MAX = 1000;

export interface SliderTick {
  pos: number;
  label: string;
}

interface Breakpoint {
  pos: number;
  year: number;
}

const BOOK_SLIDER_BREAKPOINTS: readonly Breakpoint[] = [
  { pos: 0, year: BOOK_MIN_YEAR },
  { pos: 150, year: -1 },
  { pos: 300, year: 1500 },
  { pos: 500, year: 1850 },
  { pos: 1000, year: MAX_YEAR },
];

export const BOOK_SLIDER_TICKS: readonly SliderTick[] = [
  { pos: 0, label: '1200 BCE' },
  { pos: 150, label: '1 CE' },
  { pos: 300, label: '1500' },
  { pos: 500, label: '1850' },
  { pos: 1000, label: '2026' },
];

/**
 * Clamp a year to [minYear, maxYear] and avoid historical year 0.
 */
function normalizeYear(year: number, minYear: number, maxYear: number): number {
  let y = Math.round(year);
  if (y === 0) {
    y = minYear < 0 ? -1 : 1;
  }
  if (y < minYear) y = minYear;
  if (y > maxYear) y = maxYear;
  if (y === 0) {
    y = minYear < 0 ? -1 : 1;
  }
  return y;
}

export function formatYear(year: number): string {
  const rounded = Math.round(year);
  if (rounded < 0) {
    return `${Math.abs(rounded)} BCE`;
  }
  if (rounded === 0) {
    return '1 BCE';
  }
  if (rounded < 1000) {
    return `${rounded} CE`;
  }
  return String(rounded);
}

export function formatYearRange(minYear: number, maxYear: number): string {
  return `${formatYear(minYear)} - ${formatYear(maxYear)}`;
}

export function parseYearInput(
  raw: string,
  minYear: number,
  maxYear: number,
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const bceMatch = trimmed.match(/^(\d{1,4})\s*(?:bce|bc)$/i);
  if (bceMatch) {
    const val = -parseInt(bceMatch[1], 10);
    if (!Number.isFinite(val)) return null;
    return normalizeYear(val === 0 ? -1 : val, minYear, maxYear);
  }

  const ceMatch = trimmed.match(/^(\d{1,4})\s*(?:ce|ad)$/i);
  if (ceMatch) {
    const val = parseInt(ceMatch[1], 10);
    if (!Number.isFinite(val)) return null;
    return normalizeYear(val === 0 ? 1 : val, minYear, maxYear);
  }

  const signedMatch = trimmed.match(/^(-?)(\d{1,4})$/);
  if (signedMatch) {
    const isNeg = signedMatch[1] === '-';
    const num = parseInt(signedMatch[2], 10);
    if (!Number.isFinite(num)) return null;
    if (num === 0) return null;
    return normalizeYear(isNeg ? -num : num, minYear, maxYear);
  }

  return null;
}

export function stepYear(
  currentYear: number,
  delta: number,
  minYear: number,
  maxYear: number,
): number {
  const step = Math.round(delta);
  if (step === 0) return normalizeYear(currentYear, minYear, maxYear);
  let next = Math.round(currentYear) + step;
  if (currentYear < 0 && next >= 0) {
    next += 1;
  } else if (currentYear > 0 && next <= 0) {
    next -= 1;
  } else if (next === 0) {
    next = step > 0 ? 1 : -1;
  }
  return Math.max(minYear, Math.min(maxYear, next));
}

export function bookSliderPosToYear(pos: number): number {
  const clamped = Math.max(0, Math.min(BOOK_SLIDER_MAX, pos));
  for (let i = 0; i < BOOK_SLIDER_BREAKPOINTS.length - 1; i++) {
    const a = BOOK_SLIDER_BREAKPOINTS[i];
    const b = BOOK_SLIDER_BREAKPOINTS[i + 1];
    if (clamped <= b.pos) {
      const t = (clamped - a.pos) / (b.pos - a.pos);
      const rawYear = a.year + t * (b.year - a.year);
      let rounded = Math.round(rawYear);
      if (rounded === 0) {
        rounded = rawYear < 0 ? -1 : 1;
      }
      return Math.max(BOOK_MIN_YEAR, Math.min(MAX_YEAR, rounded));
    }
  }
  return MAX_YEAR;
}

export function bookYearToSliderPos(year: number): number {
  const clamped = normalizeYear(year, BOOK_MIN_YEAR, MAX_YEAR);
  if (clamped <= BOOK_SLIDER_BREAKPOINTS[0].year) return 0;
  if (clamped >= BOOK_SLIDER_BREAKPOINTS[BOOK_SLIDER_BREAKPOINTS.length - 1].year) {
    return BOOK_SLIDER_MAX;
  }
  for (let i = 0; i < BOOK_SLIDER_BREAKPOINTS.length - 1; i++) {
    const a = BOOK_SLIDER_BREAKPOINTS[i];
    const b = BOOK_SLIDER_BREAKPOINTS[i + 1];
    if (clamped <= b.year) {
      const t = (clamped - a.year) / (b.year - a.year);
      return Math.round(a.pos + t * (b.pos - a.pos));
    }
  }
  return BOOK_SLIDER_MAX;
}
