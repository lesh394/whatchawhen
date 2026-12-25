export interface CoverTargetText {
  title: string;
  creator: string;
  category?: 'music' | 'books' | 'movies' | 'art';
  altTitles?: string[];
  altCreators?: string[];
}

export interface RecNetResult {
  text: string;
  confidence: number;
}

export type RecNetRunner = (
  bgrChwTensor: Float32Array,
  height: number,
  width: number
) => Promise<RecNetResult>;

export interface CoverTextMaskResult {
  mode: 'selective' | 'fallback-banded';
  maskWidth: number;
  maskHeight: number;
  mask?: Uint8Array;
  regionCount: number;
  maskedAreaRatio: number;
  usedNeuralDetector: boolean;
  usedTextRecognizer?: boolean;
  titleConfidence: number;
  isCoverSafeToUse: boolean;
  matchedTexts?: string[];
  rejectedTexts?: string[];
}

export type DbNetRunner = (
  bgrChwTensor: Float32Array,
  height: number,
  width: number
) => Promise<Float32Array>;

export interface HeuristicTextBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  pad: number;
  highConfidenceBlock: boolean;
}

export interface OcrMatchResult {
  kind: 'match' | 'stopword-only' | 'non-target' | 'unreadable';
  matchedRole: 'title' | 'creator' | 'both' | null;
  matchedTokens: string[];
  matchScore: number;
}

interface GlyphBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  bw: number;
  bh: number;
  hRatio: number;
  wRatio: number;
  bgShareSum: number;
}

interface ViewBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  area: number;
  meanP: number;
  maxP: number;
  pixels?: number[];
  boundaryPixels?: number[];
}

interface CandidateBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  bw: number;
  bh: number;
  area: number;
  meanP: number;
  maxP: number;
  pad: number;
  isVertical: boolean;
  sourcePass: string;
  pixels?: number[];
  boundaryPixels?: number[];
  recText: string;
  recConf: number;
  match: OcrMatchResult;
  orientedBox?: {
    cx: number;
    cy: number;
    halfW: number;
    halfH: number;
    angleDeg: number;
  };
}

function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function computeDbNetTargetSize(
  srcW: number,
  srcH: number,
  maxSide: number,
  maxScale = 1.25
): { width: number; height: number } {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const maxDim = Math.max(safeW, safeH);
  const scale = Math.min(maxScale, maxSide / maxDim);
  const rawW = safeW * scale;
  const rawH = safeH * scale;
  const width = Math.max(32, Math.round(rawW / 32) * 32);
  const height = Math.max(32, Math.round(rawH / 32) * 32);
  return { width, height };
}

export function resizeRgbaBilinear(
  src: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8Array {
  const out = new Uint8Array(dstW * dstH * 4);
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return out;

  if (srcW === dstW && srcH === dstH) {
    out.set(src.subarray(0, out.length));
    return out;
  }

  const xScale = srcW / dstW;
  const yScale = srcH / dstH;
  const maxX = srcW - 1;
  const maxY = srcH - 1;

  for (let dy = 0; dy < dstH; dy++) {
    const sy = clamp((dy + 0.5) * yScale - 0.5, 0, maxY);
    const y0 = Math.floor(sy);
    const y1 = y0 < maxY ? y0 + 1 : y0;
    const wy = sy - y0;
    const invWy = 1 - wy;
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;

    for (let dx = 0; dx < dstW; dx++) {
      const sx = clamp((dx + 0.5) * xScale - 0.5, 0, maxX);
      const x0 = Math.floor(sx);
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const wx = sx - x0;
      const invWx = 1 - wx;

      const w00 = invWx * invWy;
      const w10 = wx * invWy;
      const w01 = invWx * wy;
      const w11 = wx * wy;

      const i00 = (row0 + x0) * 4;
      const i10 = (row0 + x1) * 4;
      const i01 = (row1 + x0) * 4;
      const i11 = (row1 + x1) * 4;
      const di = (dy * dstW + dx) * 4;

      out[di] = Math.round(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
      out[di + 1] = Math.round(
        src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11
      );
      out[di + 2] = Math.round(
        src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11
      );
      out[di + 3] = Math.round(
        src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11
      );
    }
  }

  return out;
}

/**
 * Converts RGBA pixels into PaddleOCR PP-OCRv4 DBNet input tensor [1, 3, H, W]
 * using native BGR plane order and ImageNet mean/std normalization.
 */
export function rgbaToPaddleBgrChw(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Float32Array {
  const plane = width * height;
  const out = new Float32Array(plane * 3);
  const inv255 = 1 / 255;

  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    const r = rgba[p] * inv255;
    const g = rgba[p + 1] * inv255;
    const b = rgba[p + 2] * inv255;

    // Channel 0: B, Channel 1: G, Channel 2: R (PaddleOCR native BGR order)
    out[i] = (b - 0.485) / 0.229;
    out[plane + i] = (g - 0.456) / 0.224;
    out[2 * plane + i] = (r - 0.406) / 0.225;
  }

  return out;
}

/**
 * Converts a cropped text region into PP-OCRv4 SVTR recognizer tensor [1, 3, 48, W]
 * using native BGR order normalized to [-1, 1].
 */
export function rgbaToPaddleRecBgrChw(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): { tensor: Float32Array; width: number; height: number } {
  const dstH = 48;
  const dstW = clamp(Math.round((Math.max(1, width) / Math.max(1, height)) * dstH), 16, 640);
  const resized = resizeRgbaBilinear(rgba, Math.max(1, width), Math.max(1, height), dstW, dstH);
  const plane = dstW * dstH;
  const tensor = new Float32Array(plane * 3);
  const inv255 = 1 / 255;

  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    const r = resized[p] * inv255;
    const g = resized[p + 1] * inv255;
    const b = resized[p + 2] * inv255;
    tensor[i] = (b - 0.5) / 0.5;
    tensor[plane + i] = (g - 0.5) / 0.5;
    tensor[2 * plane + i] = (r - 0.5) / 0.5;
  }

  return { tensor, width: dstW, height: dstH };
}

export function parsePaddleDictText(rawKeysText: string): string[] {
  const keys = rawKeysText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => line.length > 0);
  return ['<blank>', ...keys, ' '];
}

export function decodePaddleRecCtc(
  logits: Float32Array | ArrayLike<number>,
  steps: number,
  numClasses: number,
  ctcDict: readonly string[]
): RecNetResult {
  if (steps <= 0 || numClasses <= 1) {
    return { text: '', confidence: 0 };
  }

  let prevIdx = 0;
  let text = '';
  let confSum = 0;
  let confCount = 0;

  for (let s = 0; s < steps; s++) {
    const base = s * numClasses;
    let bestIdx = 0;
    let bestProb = -1;
    for (let c = 0; c < numClasses; c++) {
      const val = logits[base + c];
      if (val > bestProb) {
        bestProb = val;
        bestIdx = c;
      }
    }
    if (bestIdx !== 0 && bestIdx !== prevIdx) {
      const ch = ctcDict[bestIdx] ?? '';
      if (ch) {
        text += ch;
        confSum += bestProb;
        confCount++;
      }
    }
    prevIdx = bestIdx;
  }

  return {
    text: text.trim(),
    confidence: confCount > 0 ? confSum / confCount : 0,
  };
}

export function upsampleProbBilinear(
  prob: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  const out = new Float32Array(dstW * dstH);
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return out;

  if (srcW === dstW && srcH === dstH) {
    out.set(prob.subarray(0, out.length));
    return out;
  }

  const xScale = srcW / dstW;
  const yScale = srcH / dstH;
  const maxX = srcW - 1;
  const maxY = srcH - 1;

  for (let dy = 0; dy < dstH; dy++) {
    const sy = clamp((dy + 0.5) * yScale - 0.5, 0, maxY);
    const y0 = Math.floor(sy);
    const y1 = y0 < maxY ? y0 + 1 : y0;
    const wy = sy - y0;
    const invWy = 1 - wy;
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;

    for (let dx = 0; dx < dstW; dx++) {
      const sx = clamp((dx + 0.5) * xScale - 0.5, 0, maxX);
      const x0 = Math.floor(sx);
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const wx = sx - x0;
      const invWx = 1 - wx;

      out[dy * dstW + dx] =
        prob[row0 + x0] * (invWx * invWy) +
        prob[row0 + x1] * (wx * invWy) +
        prob[row1 + x0] * (invWx * wy) +
        prob[row1 + x1] * (wx * wy);
    }
  }

  return out;
}

// ---------- Image preprocessing views for hidden/unconventional cover typography ----------

function applyMorphCloseGray(gray: Uint8Array, w: number, h: number): Uint8Array {
  const dil = new Uint8Array(w * h);
  const ero = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let mx = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const row = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const v = gray[row + nx];
          if (v > mx) mx = v;
        }
      }
      dil[y * w + x] = mx;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let mn = 255;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const row = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const v = dil[row + nx];
          if (v < mn) mn = v;
        }
      }
      ero[y * w + x] = mn;
    }
  }

  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const v = ero[i];
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = 255;
  }
  return out;
}

function morphCloseLuma(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number, invert: boolean): Uint8Array {
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const luma = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
    gray[i] = invert ? 255 - luma : luma;
  }
  return applyMorphCloseGray(gray, w, h);
}

function whitePopMorphClose(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Uint8Array {
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const mn = Math.min(rgba[p], rgba[p + 1], rgba[p + 2]);
    gray[i] = clamp(Math.round((mn - 90) * 2.2), 0, 255);
  }
  return applyMorphCloseGray(gray, w, h);
}

function localContrastStretch(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const total = w * h;

  for (let c = 0; c < 3; c++) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < total; i++) {
      hist[rgba[i * 4 + c]]++;
    }
    let lo = 0;
    let hi = 255;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= total * 0.02) {
        lo = v;
        break;
      }
    }
    acc = 0;
    for (let v = 255; v >= 0; v--) {
      acc += hist[v];
      if (acc >= total * 0.02) {
        hi = v;
        break;
      }
    }
    const span = Math.max(12, hi - lo);
    for (let i = 0; i < total; i++) {
      out[i * 4 + c] = clamp(Math.round(((rgba[i * 4 + c] - lo) / span) * 255), 0, 255);
    }
  }
  for (let i = 0; i < total; i++) {
    out[i * 4 + 3] = 255;
  }
  return out;
}

function rotate90Rgba(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  direction: 'cw' | 'ccw'
): { rgba: Uint8Array; width: number; height: number } {
  const outW = h;
  const outH = w;
  const out = new Uint8Array(outW * outH * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const rx = direction === 'cw' ? h - 1 - y : y;
      const ry = direction === 'cw' ? x : w - 1 - x;
      const si = (y * w + x) * 4;
      const di = (ry * outW + rx) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }

  return { rgba: out, width: outW, height: outH };
}

function rotate180Rgba(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number
): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const total = w * h;
  for (let i = 0; i < total; i++) {
    const si = i * 4;
    const di = (total - 1 - i) * 4;
    out[di] = rgba[si];
    out[di + 1] = rgba[si + 1];
    out[di + 2] = rgba[si + 2];
    out[di + 3] = rgba[si + 3];
  }
  return out;
}

function chromaEdgePop(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Uint8Array {
  const total = w * h;
  const bins = new Map<number, { count: number; sumR: number; sumG: number; sumB: number }>();

  for (let i = 0; i < total; i += 2) {
    const p = i * 4;
    const key = ((rgba[p] >> 5) << 10) | ((rgba[p + 1] >> 5) << 5) | (rgba[p + 2] >> 5);
    const cur = bins.get(key);
    if (!cur) {
      bins.set(key, { count: 1, sumR: rgba[p], sumG: rgba[p + 1], sumB: rgba[p + 2] });
    } else {
      cur.count++;
      cur.sumR += rgba[p];
      cur.sumG += rgba[p + 1];
      cur.sumB += rgba[p + 2];
    }
  }

  let best = { count: 0, sumR: 0, sumG: 0, sumB: 0 };
  for (const b of bins.values()) {
    if (b.count > best.count) best = b;
  }
  const bgR = best.count > 0 ? best.sumR / best.count : 128;
  const bgG = best.count > 0 ? best.sumG / best.count : 128;
  const bgB = best.count > 0 ? best.sumB / best.count : 128;

  const gray = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const dist = Math.abs(rgba[p] - bgR) + Math.abs(rgba[p + 1] - bgG) + Math.abs(rgba[p + 2] - bgB);
    gray[i] = clamp(Math.round((dist - 28) * 1.9), 0, 255);
  }
  return applyMorphCloseGray(gray, w, h);
}

function adaptiveStrokeEnhance(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Uint8Array {
  const total = w * h;
  const luma = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    luma[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }

  // Fast separable 9x9 box blur (radius 4)
  const horiz = new Float32Array(total);
  const r = 4;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) {
      sum += luma[row + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      horiz[row + x] = sum / count;
      const addX = x + r + 1;
      const remX = x - r;
      if (addX < w) {
        sum += luma[row + addX];
        count++;
      }
      if (remX >= 0) {
        sum -= luma[row + remX];
        count--;
      }
    }
  }

  const out = new Uint8Array(total * 4);
  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) {
      sum += horiz[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      const idx = y * w + x;
      const localMean = sum / count;
      const v = clamp(Math.round(128 + (luma[idx] - localMean) * 2.5), 0, 255);
      const p = idx * 4;
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = 255;

      const addY = y + r + 1;
      const remY = y - r;
      if (addY < h) {
        sum += horiz[addY * w + x];
        count++;
      }
      if (remY >= 0) {
        sum -= horiz[remY * w + x];
        count--;
      }
    }
  }
  return out;
}

function invertRgbRgba(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const total = w * h;
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    out[p] = 255 - rgba[p];
    out[p + 1] = 255 - rgba[p + 1];
    out[p + 2] = 255 - rgba[p + 2];
    out[p + 3] = 255;
  }
  return out;
}

function rotateAngleRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  angleDeg: number
): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  if (w <= 0 || h <= 0) return out;

  // Mean border color avoids harsh black corner artifacts on rotated views
  let bSumR = 0;
  let bSumG = 0;
  let bSumB = 0;
  let bCount = 0;
  for (let x = 0; x < w; x++) {
    for (const y of [0, h - 1]) {
      const p = (y * w + x) * 4;
      bSumR += rgba[p];
      bSumG += rgba[p + 1];
      bSumB += rgba[p + 2];
      bCount++;
    }
  }
  const fillR = Math.round(bSumR / Math.max(1, bCount));
  const fillG = Math.round(bSumG / Math.max(1, bCount));
  const fillB = Math.round(bSumB / Math.max(1, bCount));

  const theta = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const maxX = w - 1;
  const maxY = h - 1;

  for (let dy = 0; dy < h; dy++) {
    const dv = dy - cy;
    for (let dx = 0; dx < w; dx++) {
      const du = dx - cx;
      const sx = cx + du * cos + dv * sin;
      const sy = cy - du * sin + dv * cos;
      const di = (dy * w + dx) * 4;

      if (sx < 0 || sx > maxX || sy < 0 || sy > maxY) {
        out[di] = fillR;
        out[di + 1] = fillG;
        out[di + 2] = fillB;
        out[di + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;
      const wx = sx - x0;
      const wy = sy - y0;
      const invWx = 1 - wx;
      const invWy = 1 - wy;

      const w00 = invWx * invWy;
      const w10 = wx * invWy;
      const w01 = invWx * wy;
      const w11 = wx * wy;

      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;

      out[di] = Math.round(rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11);
      out[di + 1] = Math.round(
        rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11
      );
      out[di + 2] = Math.round(
        rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11
      );
      out[di + 3] = 255;
    }
  }
  return out;
}

function estimateComponentAngleDeg(pixels: readonly number[], w: number): number {
  if (pixels.length < 25) return 0;
  let sumX = 0;
  let sumY = 0;
  for (const idx of pixels) {
    const x = idx % w;
    const y = (idx - x) / w;
    sumX += x;
    sumY += y;
  }
  const mx = sumX / pixels.length;
  const my = sumY / pixels.length;

  let mu20 = 0;
  let mu02 = 0;
  let mu11 = 0;
  for (const idx of pixels) {
    const x = (idx % w) - mx;
    const y = (idx - (idx % w)) / w - my;
    mu20 += x * x;
    mu02 += y * y;
    mu11 += x * y;
  }

  if (Math.abs(mu20 - mu02) < 1e-3 && Math.abs(mu11) < 1e-3) return 0;
  return (0.5 * Math.atan2(2 * mu11, mu20 - mu02) * 180) / Math.PI;
}

function sobelEdgePop(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Uint8Array {
  const total = w * h;
  const luma = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    luma[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }

  const grad = new Uint8Array(total);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -luma[i - w - 1] +
        luma[i - w + 1] -
        2 * luma[i - 1] +
        2 * luma[i + 1] -
        luma[i + w - 1] +
        luma[i + w + 1];
      const gy =
        -luma[i - w - 1] -
        2 * luma[i - w] -
        luma[i - w + 1] +
        luma[i + w - 1] +
        2 * luma[i + w] +
        luma[i + w + 1];
      const mag = Math.sqrt(gx * gx + gy * gy);
      grad[i] = clamp(Math.round((mag - 28) * 1.4), 0, 255);
    }
  }
  return applyMorphCloseGray(grad, w, h);
}

/**
 * Generates a safe banded title fallback mask (top 24% and bottom 16% typography bands),
 * keeping the central 60% artwork completely clear instead of blurring the whole image.
 */
export function createBandedTitleFallbackMask(w: number, h: number): Uint8Array {
  const mask = new Uint8Array(w * h);
  const topEnd = Math.max(1, Math.round(h * 0.24));
  const botStart = Math.min(h - 1, Math.round(h * 0.84));
  for (let y = 0; y < topEnd; y++) {
    mask.fill(1, y * w, (y + 1) * w);
  }
  for (let y = botStart; y < h; y++) {
    mask.fill(1, y * w, (y + 1) * w);
  }
  return mask;
}

// ---------- Strict Title & Author/Artist Matcher ----------

const TITLE_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'by',
  'and',
  'or',
  'with',
  'from',
  'is',
  'are',
  'was',
  'be',
  'as',
  'into',
  'vol',
  'volume',
  'part',
  'pt',
  'no',
]);

const PLACEHOLDER_CREATORS = new Set([
  'acclaimed musician',
  'acclaimed author',
  'master painter',
  'acclaimed director',
  'various artists',
  'unknown',
]);

const BOILERPLATE_PHRASES = [
  'new york times',
  'bestseller',
  'best seller',
  'bestselling',
  'author of',
  'parental advisory',
  'explicit content',
  'explicit lyrics',
  'scholastic',
  'penguin',
  'harpercollins',
  'random house',
  'bantam',
  'signet',
  'del rey',
  'simon schuster',
  'pulitzer prize',
  'booker prize',
  'national book award',
  'million copies',
  'motion picture',
  'netflix',
  'a novel',
  'unabridged',
  'vintage',
  'point',
  'edition',
  'anniversary',
  'deluxe',
  'remastered',
  'collector',
  'soundtrack',
  'original',
  'series',
  'trilogy',
  'classics',
  'modern library',
  'oxford',
  'copyright',
  'stereo',
  'records',
  'entertainment',
  'compact disc',
  'featuring',
  'bonus',
  'special',
  'illustrated',
  'foreword',
  'introduction',
  'translated',
  'winner',
  'award',
  'prize',
  'getty',
  'alamy',
  'shutterstock',
  'watermark',
  'in theaters',
  'only in theaters',
  'coming soon',
  'imax',
  'dolby',
  'rated pg',
  'pg-13',
  'rated r',
  'motion picture association',
  'academy award',
  'golden globe',
];

const CONFUSABLE_GROUPS = [
  'odcqg',
  'iltj',
  'efc',
  'kxh',
  'nmh',
  'pbrd',
  'uvw',
  'ar',
  'sz',
];

function areConfusableChars(a: string, b: string): boolean {
  if (a === b) return true;
  for (const grp of CONFUSABLE_GROUPS) {
    if (grp.includes(a) && grp.includes(b)) return true;
  }
  return false;
}

function normalizeAsciiAlphaNum(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanOcrDigitsAsLetters(raw: string): string {
  return (raw || '')
    .replace(/0/g, 'o')
    .replace(/[1|!]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/6/g, 'g')
    .replace(/8/g, 'b');
}

function stripTrailingDisambiguator(raw: string): string {
  return (raw || '').replace(/\s*\([^)]*\)\s*$/g, '').trim();
}

function ocrWeightedDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Float32Array(n + 1);
  let curr = new Float32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a[i - 1];
    for (let j = 1; j <= n; j++) {
      const cb = b[j - 1];
      const subCost = ca === cb ? 0 : areConfusableChars(ca, cb) ? 0.55 : 1.0;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + subCost;
      curr[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n];
}

function lcsLength(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0 || n === 0) return 0;

  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);

  for (let i = 1; i <= m; i++) {
    const ca = a[i - 1];
    for (let j = 1; j <= n; j++) {
      if (ca === b[j - 1]) {
        curr[j] = prev[j - 1] + 1;
      } else {
        curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }

  return prev[n];
}

function countOrderedSubsequenceChars(needle: string, haystack: string): number {
  let matched = 0;
  let hi = 0;
  for (let ni = 0; ni < needle.length && hi < haystack.length; ni++) {
    const ch = needle[ni];
    while (hi < haystack.length && haystack[hi] !== ch) {
      hi++;
    }
    if (hi < haystack.length) {
      matched++;
      hi++;
    }
  }
  return matched;
}

interface TargetProfile {
  titleContentTokens: string[];
  creatorContentTokens: string[];
  titleStopwords: Set<string>;
  compactTitleTargets: string[];
  compactCreatorTargets: string[];
}

function tokenizeWithContractions(raw: string): {
  tokens: string[];
  compact: string;
} {
  const joined = (raw || '').replace(/['’](?=[a-zA-Z])/g, '');
  const norm = normalizeAsciiAlphaNum(joined);
  if (!norm) return { tokens: [], compact: '' };
  const rawTokens = norm.split(' ').filter(Boolean);
  const expanded: string[] = [];
  for (const t of rawTokens) {
    expanded.push(t);
  }
  // For possessives like "Mama's", also add stem ("mama") when stem length >= 3
  const possessiveRe = /([a-zA-Z0-9]{3,})['’]s\b/g;
  let m: RegExpExecArray | null;
  while ((m = possessiveRe.exec(raw || '')) !== null) {
    const stem = normalizeAsciiAlphaNum(m[1]).replace(/\s+/g, '');
    if (stem.length >= 3 && !expanded.includes(stem)) {
      expanded.push(stem);
    }
  }
  return { tokens: expanded, compact: norm.replace(/\s+/g, '') };
}

function buildTargetProfile(target: CoverTargetText): TargetProfile {
  const rawTitles = [target.title, ...(target.altTitles || [])]
    .map(stripTrailingDisambiguator)
    .filter(Boolean);
  const rawCreators = [target.creator, ...(target.altCreators || [])]
    .map(stripTrailingDisambiguator)
    .filter((c) => Boolean(c) && !PLACEHOLDER_CREATORS.has(normalizeAsciiAlphaNum(c)));

  const titleContentSet = new Set<string>();
  const titleStopwords = new Set<string>();
  const compactTitleSet = new Set<string>();
  const creatorContentSet = new Set<string>();
  const compactCreatorSet = new Set<string>();

  for (const rt of rawTitles) {
    const { tokens, compact } = tokenizeWithContractions(rt);
    if (tokens.length === 0) continue;
    const nonStop = tokens.filter((t) => !TITLE_STOPWORDS.has(t));
    const chosen = nonStop.length > 0 ? nonStop : tokens;
    const multiChar = chosen.filter((t) => t.length >= 2);
    const finalChosen = multiChar.length > 0 ? multiChar : chosen;
    for (const t of finalChosen) titleContentSet.add(t);
    if (nonStop.length > 0) {
      for (const t of tokens) {
        if (TITLE_STOPWORDS.has(t)) titleStopwords.add(t);
      }
    }
    if (compact.length >= 6) {
      compactTitleSet.add(compact);
    }
  }

  for (const rc of rawCreators) {
    const { tokens, compact } = tokenizeWithContractions(rc);
    if (tokens.length === 0) continue;
    const nonStop = tokens.filter((t) => !TITLE_STOPWORDS.has(t) && t !== 'and');
    const chosen = nonStop.length > 0 ? nonStop : tokens;
    const multiChar = chosen.filter((t) => t.length >= 2);
    const finalChosen = multiChar.length > 0 ? multiChar : chosen;
    for (const t of finalChosen) {
      creatorContentSet.add(t);
    }
    if (compact.length >= 6) {
      compactCreatorSet.add(compact);
    }
  }

  // Allow standalone "BY" adjacent to a matched artist/author name to be promoted via stopword proximity
  if (creatorContentSet.size > 0) {
    titleStopwords.add('by');
  }

  return {
    titleContentTokens: Array.from(titleContentSet),
    creatorContentTokens: Array.from(creatorContentSet),
    titleStopwords,
    compactTitleTargets: Array.from(compactTitleSet),
    compactCreatorTargets: Array.from(compactCreatorSet),
  };
}

function tokenMatchScore(
  targetTok: string,
  ocrTokens: string[],
  ocrCompact: string,
  ocrConf: number,
  hasOtherMatchedToken = false
): number {
  const len = targetTok.length;
  const isPureDigits = /^\d+$/.test(targetTok);

  if (len === 1) {
    return ocrConf >= 0.78 && ocrCompact === targetTok ? 1.0 : 0;
  }

  if (len === 2 || isPureDigits) {
    return ocrConf >= 0.58 && ocrTokens.some((ot) => ot === targetTok) ? 1.0 : 0;
  }

  if (len === 3) {
    if (ocrConf >= 0.55 && ocrTokens.some((ot) => ot === targetTok)) return 1.0;
    if (hasOtherMatchedToken && ocrConf >= 0.72) {
      for (const ot of ocrTokens) {
        if (ot.length === 3 && ocrWeightedDistance(ot, targetTok) <= 0.6) {
          return 0.78;
        }
      }
      // Also allow 3-char confusable match at end/inside compact OCR when anchored by another match
      if (ocrCompact.length >= 4) {
        for (let start = 0; start <= ocrCompact.length - 3; start++) {
          const sub = ocrCompact.slice(start, start + 3);
          if (sub === targetTok || ocrWeightedDistance(sub, targetTok) <= 0.6) {
            return 0.78;
          }
        }
      }
    }
    return 0;
  }

  // Exact token or direct compact containment
  if (ocrConf >= 0.42) {
    if (ocrTokens.some((ot) => ot === targetTok)) return 1.0;
    if (ocrCompact.includes(targetTok)) return 0.96;
  }

  if (ocrConf < 0.52) return 0;

  let bestScore = 0;

  // Per-token fuzzy match + edge truncation check ("une" -> "dune", "herber" -> "herbert")
  for (const ot of ocrTokens) {
    if (ot.length < 3) continue;
    if (
      ot.length >= len - 2 &&
      ot.length <= len &&
      (targetTok.startsWith(ot) || targetTok.endsWith(ot)) &&
      len - ot.length <= 2
    ) {
      bestScore = Math.max(bestScore, ot.length / len);
    }
    const dist = ocrWeightedDistance(ot, targetTok);
    const sim = 1 - dist / Math.max(ot.length, len);
    const minSim = len === 4 ? 0.72 : 0.67;
    if (sim >= minSim) {
      bestScore = Math.max(bestScore, sim);
    }
  }

  // Sliding window across compact OCR string for merged or slightly corrupted words (>= 5 chars)
  if (len >= 5 && ocrCompact.length >= len - 1) {
    for (let winLen = len - 1; winLen <= len + 1; winLen++) {
      if (winLen < 4 || winLen > ocrCompact.length) continue;
      for (let start = 0; start <= ocrCompact.length - winLen; start++) {
        const sub = ocrCompact.slice(start, start + winLen);
        const dist = ocrWeightedDistance(sub, targetTok);
        const sim = 1 - dist / Math.max(sub.length, len);
        const ordered = Math.max(
          countOrderedSubsequenceChars(targetTok, sub),
          countOrderedSubsequenceChars(sub, targetTok)
        );
        if (
          (sim >= 0.72 && ordered >= Math.min(4, len - 1)) ||
          (sim >= 0.76 && ordered >= Math.min(3, len - 1))
        ) {
          bestScore = Math.max(bestScore, sim);
        }
      }
    }
  }

  return bestScore;
}

function normalizeCursiveBigrams(s: string): string {
  return (s || '').replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/cl/g, 'd');
}

/**
 * Classifies recognized OCR text against both the work's TITLE and ARTIST/AUTHOR (`creator`).
 * Subtitles, taglines, watermarks, publisher logos, and packaging labels remain 'non-target'.
 */
export function matchOcrToTarget(
  rawOcrText: string,
  ocrConf: number,
  target: CoverTargetText
): OcrMatchResult {
  const rawNorm = normalizeAsciiAlphaNum(rawOcrText);
  if (!rawNorm) {
    return { kind: 'unreadable', matchedRole: null, matchedTokens: [], matchScore: 0 };
  }

  const profile = buildTargetProfile(target);
  const rawTokens = rawNorm.split(' ').filter(Boolean);
  const rawCompact = rawNorm.replace(/\s+/g, '');

  const cleanedStr = cleanOcrDigitsAsLetters(rawOcrText);
  const cleanNorm = normalizeAsciiAlphaNum(cleanedStr);
  const cleanTokens = cleanNorm.split(' ').filter(Boolean);
  const cleanCompact = cleanNorm.replace(/\s+/g, '');

  const cursiveNorm = normalizeCursiveBigrams(cleanNorm);
  const cursiveTokens = cursiveNorm.split(' ').filter(Boolean);
  const cursiveCompact = cursiveNorm.replace(/\s+/g, '');

  const matchedTitleTokens: string[] = [];
  const matchedCreatorTokens: string[] = [];
  let bestTitleScore = 0;
  let bestCreatorScore = 0;

  const evalToken = (tok: string, hasAnchor: boolean): number => {
    const isNum = /^\d+$/.test(tok);
    const toks = isNum ? rawTokens : cleanTokens;
    const comp = isNum ? rawCompact : cleanCompact;
    let score = tokenMatchScore(tok, toks, comp, ocrConf, hasAnchor);
    if (score === 0 && !isNum && cursiveCompact !== cleanCompact) {
      const cursiveTarget = normalizeCursiveBigrams(tok);
      score = tokenMatchScore(cursiveTarget, cursiveTokens, cursiveCompact, ocrConf, hasAnchor) * 0.9;
    }
    return score;
  };

  for (const tok of profile.titleContentTokens) {
    const score = evalToken(tok, false);
    if (score > 0) {
      matchedTitleTokens.push(tok);
      bestTitleScore = Math.max(bestTitleScore, score);
    }
  }

  for (const tok of profile.creatorContentTokens) {
    const score = evalToken(tok, false);
    if (score > 0) {
      matchedCreatorTokens.push(tok);
      bestCreatorScore = Math.max(bestCreatorScore, score);
    }
  }

  // Second pass: if at least one token matched, allow 3-char confusable tokens (e.g. "Cun" -> "Gun" in "Mama's Cun")
  if (matchedTitleTokens.length + matchedCreatorTokens.length >= 1) {
    for (const tok of profile.titleContentTokens) {
      if (tok.length !== 3 || matchedTitleTokens.includes(tok)) continue;
      const score = evalToken(tok, true);
      if (score > 0) {
        matchedTitleTokens.push(tok);
        bestTitleScore = Math.max(bestTitleScore, score);
      }
    }
    for (const tok of profile.creatorContentTokens) {
      if (tok.length !== 3 || matchedCreatorTokens.includes(tok)) continue;
      const score = evalToken(tok, true);
      if (score > 0) {
        matchedCreatorTokens.push(tok);
        bestCreatorScore = Math.max(bestCreatorScore, score);
      }
    }
  }

  // Full-line distressed compact TITLE / CREATOR match (e.g., "THERNCLMBS" -> "thekingoflimbs")
  if (ocrConf >= 0.6 && cleanCompact.length >= 5) {
    const isBoiler = BOILERPLATE_PHRASES.some((bp) => cleanCompact.includes(bp.replace(/\s+/g, '')));
    if (!isBoiler) {
      for (const compact of profile.compactTitleTargets) {
        const lcs = lcsLength(cleanCompact, compact);
        const lcsRatio = lcs / compact.length;
        const dist = ocrWeightedDistance(cleanCompact, compact);
        const sim = 1 - dist / Math.max(cleanCompact.length, compact.length);
        const minSim = compact.length >= 8 ? 0.56 : 0.61;
        const minLcs = compact.length >= 8 ? 0.55 : 0.52;
        if (sim >= minSim && lcsRatio >= minLcs) {
          bestTitleScore = Math.max(bestTitleScore, sim);
          for (const tok of profile.titleContentTokens) {
            if (!matchedTitleTokens.includes(tok)) {
              matchedTitleTokens.push(tok);
            }
          }
        }
      }
      for (const compact of profile.compactCreatorTargets) {
        const lcs = lcsLength(cleanCompact, compact);
        const lcsRatio = lcs / compact.length;
        const dist = ocrWeightedDistance(cleanCompact, compact);
        const sim = 1 - dist / Math.max(cleanCompact.length, compact.length);
        const minSim = compact.length >= 8 ? 0.56 : 0.61;
        const minLcs = compact.length >= 8 ? 0.55 : 0.52;
        if (sim >= minSim && lcsRatio >= minLcs) {
          bestCreatorScore = Math.max(bestCreatorScore, sim);
          for (const tok of profile.creatorContentTokens) {
            if (!matchedCreatorTokens.includes(tok)) {
              matchedCreatorTokens.push(tok);
            }
          }
        }
      }
    }
  }

  if (matchedTitleTokens.length > 0 || matchedCreatorTokens.length > 0) {
    const hasTitle = matchedTitleTokens.length > 0;
    const hasCreator = matchedCreatorTokens.length > 0;
    return {
      kind: 'match',
      matchedRole: hasTitle && hasCreator ? 'both' : hasTitle ? 'title' : 'creator',
      matchedTokens: Array.from(new Set([...matchedTitleTokens, ...matchedCreatorTokens])),
      matchScore: clamp(Math.max(bestTitleScore, bestCreatorScore), 0.5, 1),
    };
  }

  // Boilerplate guard (strictly rejects non-title labels like "SCHOLASTIC", "point", "REMASTERED EDITION")
  if (ocrConf >= 0.68) {
    const joinedClean = cleanTokens.join(' ');
    for (const phrase of BOILERPLATE_PHRASES) {
      const phraseCompact = phrase.replace(/\s+/g, '');
      if (joinedClean.includes(phrase) || cleanCompact.includes(phraseCompact)) {
        return { kind: 'non-target', matchedRole: null, matchedTokens: [], matchScore: 0 };
      }
    }
  }

  // Pure title stopword check (e.g., "OF", "THE") — ONLY stopwords actually inside the target title
  const alphaTokens = cleanTokens.filter((t) => /[a-z]/.test(t));
  const hasNonStopwordContent = alphaTokens.some(
    (t) => t.length >= 3 && !profile.titleStopwords.has(t)
  );
  if (
    !hasNonStopwordContent &&
    alphaTokens.length > 0 &&
    alphaTokens.every((t) => profile.titleStopwords.has(t))
  ) {
    return { kind: 'stopword-only', matchedRole: null, matchedTokens: [], matchScore: 0 };
  }

  const alphaLettersCount = (cleanCompact.match(/[a-z]/g) || []).length;
  if (ocrConf >= 0.65 && alphaLettersCount >= 3) {
    return { kind: 'non-target', matchedRole: null, matchedTokens: [], matchScore: 0 };
  }

  return { kind: 'unreadable', matchedRole: null, matchedTokens: [], matchScore: 0 };
}

// ---------- Heuristic backup detector (retained for no-neural fallback & last-resort verification) ----------

export function detectHeuristicGlyphBoxes(
  rgba: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): HeuristicTextBox[] {
  if (srcW < 16 || srcH < 16 || dstW < 16 || dstH < 16) return [];

  const w = 160;
  const h = Math.max(40, Math.round((w * srcH) / srcW));
  const scaled = resizeRgbaBilinear(rgba, srcW, srcH, w, h);

  const rArr = new Uint8Array(w * h);
  const gArr = new Uint8Array(w * h);
  const bArr = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    rArr[i] = scaled[p];
    gArr[i] = scaled[p + 1];
    bArr[i] = scaled[p + 2];
  }

  const fg = new Uint8Array(w * h);
  const rowBgShare = new Float32Array(h);
  const xStart = w > 24 ? 2 : 0;
  const xEnd = w > 24 ? w - 2 : w;

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);

    const findBestBg = (offset: number) => {
      const binCounts = new Map<number, number>();
      const sumR = new Map<number, number>();
      const sumG = new Map<number, number>();
      const sumB = new Map<number, number>();
      let sampleCount = 0;

      for (let yy = y0; yy <= y1; yy++) {
        for (let x = xStart; x < xEnd; x++) {
          const i = yy * w + x;
          const rk = Math.min(5, ((rArr[i] + offset) / 48) | 0);
          const gk = Math.min(5, ((gArr[i] + offset) / 48) | 0);
          const bk = Math.min(5, ((bArr[i] + offset) / 48) | 0);
          const k = rk * 10000 + gk * 100 + bk;
          binCounts.set(k, (binCounts.get(k) || 0) + 1);
          sumR.set(k, (sumR.get(k) || 0) + rArr[i]);
          sumG.set(k, (sumG.get(k) || 0) + gArr[i]);
          sumB.set(k, (sumB.get(k) || 0) + bArr[i]);
          sampleCount++;
        }
      }

      let bestKey = -1;
      let bestCount = 0;
      for (const [k, count] of binCounts.entries()) {
        if (count > bestCount) {
          bestCount = count;
          bestKey = k;
        }
      }
      if (bestKey === -1 || sampleCount === 0) {
        return { share: 0, bgR: 0, bgG: 0, bgB: 0 };
      }
      return {
        share: bestCount / sampleCount,
        bgR: (sumR.get(bestKey) || 0) / bestCount,
        bgG: (sumG.get(bestKey) || 0) / bestCount,
        bgB: (sumB.get(bestKey) || 0) / bestCount,
      };
    };

    const bg0 = findBestBg(0);
    const bg24 = findBestBg(24);
    const bg = bg24.share > bg0.share ? bg24 : bg0;
    rowBgShare[y] = bg.share;

    if (bg.share < 0.46) continue;

    for (let x = xStart; x < xEnd; x++) {
      const i = y * w + x;
      const dist =
        Math.abs(rArr[i] - bg.bgR) + Math.abs(gArr[i] - bg.bgG) + Math.abs(bArr[i] - bg.bgB);
      if (dist >= 88) {
        fg[i] = 1;
      }
    }
  }

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const glyphs: GlyphBox[] = [];

  for (let sy = 0; sy < h; sy++) {
    for (let sx = xStart; sx < xEnd; sx++) {
      const si = sy * w + sx;
      if (fg[si] !== 1 || visited[si] !== 0) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = si;
      visited[si] = 1;

      let minX = sx;
      let maxX = sx;
      let minY = sy;
      let maxY = sy;
      let area = 0;
      let bgShareSum = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        area++;
        bgShareSum += rowBgShare[cy];

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < xStart || nx >= xEnd) continue;
            const ni = ny * w + nx;
            if (fg[ni] === 1 && visited[ni] === 0) {
              visited[ni] = 1;
              queue[tail++] = ni;
            }
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const hRatio = bh / h;
      const wRatio = bw / w;
      const fill = area / (bw * bh);

      if (
        hRatio >= 0.045 &&
        hRatio <= 0.44 &&
        bw >= 2 &&
        wRatio <= 0.42 &&
        fill >= 0.14 &&
        fill <= 0.94 &&
        (bw / bh >= 0.14 || bh < 14)
      ) {
        glyphs.push({
          minX,
          maxX,
          minY,
          maxY,
          bw,
          bh,
          hRatio,
          wRatio,
          bgShareSum: bgShareSum / Math.max(1, area),
        });
      }
    }
  }

  const rawLines: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    avgHRatio: number;
    meanBgShare: number;
  }[] = [];

  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i];
    const cy = (g.minY + g.maxY) * 0.5;
    const rawMembers: GlyphBox[] = [];

    for (let j = 0; j < glyphs.length; j++) {
      const o = glyphs[j];
      const ocy = (o.minY + o.maxY) * 0.5;
      const maxBh = Math.max(g.bh, o.bh);
      const minBh = Math.min(g.bh, o.bh);
      if (Math.abs(ocy - cy) <= maxBh * 0.42 && minBh / maxBh >= 0.52) {
        rawMembers.push(o);
      }
    }

    rawMembers.sort((a, b) => a.minX - b.minX);
    const members: GlyphBox[] = [];
    for (const m of rawMembers) {
      const overlaps = members.some((k) => {
        const ov = Math.min(k.maxX, m.maxX) - Math.max(k.minX, m.minX) + 1;
        return ov > 0 && ov >= 0.45 * Math.min(k.bw, m.bw);
      });
      if (!overlaps) {
        members.push(m);
      }
    }

    if (members.length < 3) continue;

    let minLX = w;
    let maxLX = 0;
    let minLY = h;
    let maxLY = 0;
    let sumHR = 0;
    let sumWR = 0;
    let sumBg = 0;

    for (const m of members) {
      if (m.minX < minLX) minLX = m.minX;
      if (m.maxX > maxLX) maxLX = m.maxX;
      if (m.minY < minLY) minLY = m.minY;
      if (m.maxY > maxLY) maxLY = m.maxY;
      sumHR += m.hRatio;
      sumWR += m.wRatio;
      sumBg += m.bgShareSum;
    }

    const avgW = sumWR / members.length;
    const avgH = sumHR / members.length;
    const meanBg = sumBg / members.length;
    const spanW = (maxLX - minLX + 1) / w;

    if (avgW <= 0.28 && spanW >= 0.18) {
      rawLines.push({
        minX: minLX,
        maxX: maxLX,
        minY: minLY,
        maxY: maxLY,
        avgHRatio: avgH,
        meanBgShare: meanBg,
      });
    }
  }

  const merged: typeof rawLines = [];
  for (const line of rawLines) {
    const existing = merged.find((m) => {
      const xOv = Math.min(m.maxX, line.maxX) - Math.max(m.minX, line.minX) + 1;
      const yOv = Math.min(m.maxY, line.maxY) - Math.max(m.minY, line.minY) + 1;
      return xOv > 0 && yOv > 0;
    });
    if (existing) {
      existing.minX = Math.min(existing.minX, line.minX);
      existing.maxX = Math.max(existing.maxX, line.maxX);
      existing.minY = Math.min(existing.minY, line.minY);
      existing.maxY = Math.max(existing.maxY, line.maxY);
      existing.avgHRatio = Math.max(existing.avgHRatio, line.avgHRatio);
      existing.meanBgShare = Math.max(existing.meanBgShare, line.meanBgShare);
    } else {
      merged.push({ ...line });
    }
  }

  const sx = dstW / w;
  const sy = dstH / h;
  const maxPad = Math.round(Math.max(dstW, dstH) * 0.08);

  return merged.map((box) => {
    const minX = clamp(Math.floor(box.minX * sx), 0, dstW - 1);
    const maxX = clamp(Math.ceil((box.maxX + 1) * sx) - 1, 0, dstW - 1);
    const minY = clamp(Math.floor(box.minY * sy), 0, dstH - 1);
    const maxY = clamp(Math.ceil((box.maxY + 1) * sy) - 1, 0, dstH - 1);
    const bhDst = maxY - minY + 1;
    const pad = clamp(Math.round(bhDst * 0.25 + 6), 6, maxPad);
    return {
      minX,
      maxX,
      minY,
      maxY,
      pad,
      highConfidenceBlock: box.avgHRatio >= 0.08 && box.meanBgShare >= 0.54,
    };
  });
}

// ---------- Mask painting & DBNet component helpers ----------

function createDiscStamper(mask: Uint8Array, w: number, h: number) {
  const offsetCache = new Map<number, Int32Array>();

  const getDiscOffsets = (radius: number): Int32Array => {
    const r = Math.max(1, radius);
    const cached = offsetCache.get(r);
    if (cached) return cached;

    const coords: number[] = [];
    const rSq = r * r;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= rSq) {
          coords.push(dx, dy);
        }
      }
    }
    const arr = Int32Array.from(coords);
    offsetCache.set(r, arr);
    return arr;
  };

  return (cx: number, cy: number, radius: number) => {
    const offsets = getDiscOffsets(radius);
    for (let k = 0; k < offsets.length; k += 2) {
      const nx = cx + offsets[k];
      const ny = cy + offsets[k + 1];
      if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
        mask[ny * w + nx] = 1;
      }
    }
  };
}

function paintRoundedRect(
  mask: Uint8Array,
  w: number,
  h: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  padX: number,
  padY: number
): void {
  const x0 = clamp(minX - padX, 0, w - 1);
  const x1 = clamp(maxX + padX, 0, w - 1);
  const y0 = clamp(minY - padY, 0, h - 1);
  const y1 = clamp(maxY + padY, 0, h - 1);
  const basePad = Math.min(padX, padY);
  const cornerR = Math.min(
    Math.round(basePad * 0.6),
    Math.floor((x1 - x0) / 3),
    Math.floor((y1 - y0) / 3)
  );
  const rSq = cornerR * cornerR;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (cornerR > 1) {
        let cx = x;
        let cy = y;
        let inCorner = false;
        if (x < x0 + cornerR && y < y0 + cornerR) {
          cx = x0 + cornerR;
          cy = y0 + cornerR;
          inCorner = true;
        } else if (x > x1 - cornerR && y < y0 + cornerR) {
          cx = x1 - cornerR;
          cy = y0 + cornerR;
          inCorner = true;
        } else if (x < x0 + cornerR && y > y1 - cornerR) {
          cx = x0 + cornerR;
          cy = y1 - cornerR;
          inCorner = true;
        } else if (x > x1 - cornerR && y > y1 - cornerR) {
          cx = x1 - cornerR;
          cy = y1 - cornerR;
          inCorner = true;
        }
        if (inCorner) {
          const dx = x - cx;
          const dy = y - cy;
          if (dx * dx + dy * dy > rSq) continue;
        }
      }
      mask[y * w + x] = 1;
    }
  }
}

function countMaskRegions(mask: Uint8Array, w: number, h: number): { regionCount: number; maskedPixels: number } {
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let regionCount = 0;
  let maskedPixels = 0;

  for (let i = 0; i < w * h; i++) {
    if (mask[i] === 0) continue;
    maskedPixels++;
    if (visited[i] !== 0) continue;

    regionCount++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = ny * w + nx;
          if (mask[ni] === 1 && visited[ni] === 0) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
      }
    }
  }

  return { regionCount, maskedPixels };
}

function extractProbBoxes(
  prob: Float32Array,
  w: number,
  h: number,
  keepPixels: boolean
): ViewBox[] {
  const BIN_THRESH = 0.18;
  const total = w * h;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const raw: ViewBox[] = [];

  for (let i = 0; i < total; i++) {
    if (prob[i] < BIN_THRESH || visited[i] !== 0) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    const compPixels: number[] = [];
    const boundaryPixels: number[] = [];
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    let sumProb = 0;
    let maxProb = 0;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const pVal = prob[cur];

      if (keepPixels) compPixels.push(cur);
      sumProb += pVal;
      if (pVal > maxProb) maxProb = pVal;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      if (
        keepPixels &&
        (cx === 0 ||
          cx === w - 1 ||
          cy === 0 ||
          cy === h - 1 ||
          prob[cur - 1] < BIN_THRESH ||
          prob[cur + 1] < BIN_THRESH ||
          prob[cur - w] < BIN_THRESH ||
          prob[cur + w] < BIN_THRESH)
      ) {
        boundaryPixels.push(cur);
      }

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = ny * w + nx;
          if (prob[ni] >= BIN_THRESH && visited[ni] === 0) {
            visited[ni] = 1;
            queue[tail++] = ni;
          }
        }
      }
    }

    const area = tail;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const meanP = sumProb / Math.max(1, area);

    const meetsThresholds =
      area >= 8 &&
      Math.max(bw, bh) >= 5 &&
      Math.min(bw, bh) >= 2 &&
      ((meanP >= 0.25 && maxProb >= 0.38) || (area >= 35 && meanP >= 0.21 && maxProb >= 0.34));

    if (!meetsThresholds) continue;

    raw.push({
      minX,
      maxX,
      minY,
      maxY,
      area,
      meanP,
      maxP: maxProb,
      ...(keepPixels ? { pixels: compPixels, boundaryPixels } : {}),
    });
  }

  return mergeTightFragments(raw);
}

/**
 * Merges only tight intra-word / adjacent glyph fragments on the same baseline so
 * broken letters stay together during OCR recognition while distinct taglines stay separate.
 */
function mergeTightFragments(boxes: ViewBox[]): ViewBox[] {
  if (boxes.length <= 1) return boxes;

  const sorted = [...boxes].sort((a, b) => a.minX - b.minX);
  const parent = sorted.map((_, idx) => idx);
  const findRoot = (idx: number): number => {
    let cur = idx;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]];
      cur = parent[cur];
    }
    return cur;
  };

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const hA = a.maxY - a.minY + 1;
    const cyA = (a.minY + a.maxY) * 0.5;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      const hB = b.maxY - b.minY + 1;
      const maxH = Math.max(hA, hB);
      const minH = Math.min(hA, hB);
      const gapX = b.minX - a.maxX;

      if (gapX > 0.65 * maxH) break;
      if (minH / maxH < 0.45) continue;

      const yOv = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + 1;
      const cyB = (b.minY + b.maxY) * 0.5;
      if (yOv < 0.4 * minH && Math.abs(cyA - cyB) > 0.4 * maxH) continue;

      const rA = findRoot(i);
      const rB = findRoot(j);
      if (rA !== rB) parent[rB] = rA;
    }
  }

  const groups = new Map<number, ViewBox>();
  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i];
    const root = findRoot(i);
    const existing = groups.get(root);
    if (!existing) {
      groups.set(root, {
        ...b,
        ...(b.pixels ? { pixels: [...b.pixels] } : {}),
        ...(b.boundaryPixels ? { boundaryPixels: [...b.boundaryPixels] } : {}),
      });
    } else {
      const totArea = existing.area + b.area;
      existing.meanP = (existing.meanP * existing.area + b.meanP * b.area) / Math.max(1, totArea);
      existing.maxP = Math.max(existing.maxP, b.maxP);
      existing.area = totArea;
      existing.minX = Math.min(existing.minX, b.minX);
      existing.maxX = Math.max(existing.maxX, b.maxX);
      existing.minY = Math.min(existing.minY, b.minY);
      existing.maxY = Math.max(existing.maxY, b.maxY);
      if (existing.pixels && b.pixels) existing.pixels.push(...b.pixels);
      if (existing.boundaryPixels && b.boundaryPixels) {
        existing.boundaryPixels.push(...b.boundaryPixels);
      }
    }
  }

  return Array.from(groups.values());
}

function cropRgbaRect(
  src: Uint8Array | Uint8ClampedArray,
  sw: number,
  sh: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { rgba: Uint8Array; width: number; height: number } {
  const cx0 = clamp(x0, 0, sw - 1);
  const cy0 = clamp(y0, 0, sh - 1);
  const cx1 = clamp(x1, cx0, sw - 1);
  const cy1 = clamp(y1, cy0, sh - 1);
  const cw = Math.max(1, cx1 - cx0 + 1);
  const ch = Math.max(1, cy1 - cy0 + 1);
  const out = new Uint8Array(cw * ch * 4);

  for (let y = 0; y < ch; y++) {
    const srcRow = (cy0 + y) * sw;
    const dstRow = y * cw;
    for (let x = 0; x < cw; x++) {
      const si = (srcRow + cx0 + x) * 4;
      const di = (dstRow + x) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = 255;
    }
  }
  return { rgba: out, width: cw, height: ch };
}

function computeBoxCoverageOfNew(
  existing: { minX: number; maxX: number; minY: number; maxY: number },
  candidate: { minX: number; maxX: number; minY: number; maxY: number }
): number {
  const ix0 = Math.max(existing.minX, candidate.minX);
  const ix1 = Math.min(existing.maxX, candidate.maxX);
  const iy0 = Math.max(existing.minY, candidate.minY);
  const iy1 = Math.min(existing.maxY, candidate.maxY);
  if (ix1 < ix0 || iy1 < iy0) return 0;
  const inter = (ix1 - ix0 + 1) * (iy1 - iy0 + 1);
  const candArea = Math.max(1, (candidate.maxX - candidate.minX + 1) * (candidate.maxY - candidate.minY + 1));
  return inter / candArea;
}

async function recognizeBoxOnView(
  viewRgba: Uint8Array | Uint8ClampedArray,
  viewW: number,
  viewH: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  runRecNet: RecNetRunner,
  stretchXFactor = 1.0
): Promise<RecNetResult> {
  const bh = Math.max(2, maxY - minY + 1);
  const padX = clamp(Math.round(bh * 0.65 + 4), 6, Math.round(viewW * 0.14));
  const padY = clamp(Math.round(bh * 0.8 + 4), 5, Math.round(viewH * 0.14));
  const crop = cropRgbaRect(viewRgba, viewW, viewH, minX - padX, minY - padY, maxX + padX, maxY + padY);

  let recSource = crop;
  if (stretchXFactor > 1.05 && crop.width > 4) {
    const newW = Math.min(640, Math.round(crop.width * stretchXFactor));
    recSource = {
      rgba: resizeRgbaBilinear(crop.rgba, crop.width, crop.height, newW, crop.height),
      width: newW,
      height: crop.height,
    };
  }

  const { tensor, width, height } = rgbaToPaddleRecBgrChw(recSource.rgba, recSource.width, recSource.height);
  return runRecNet(tensor, height, width);
}

function makeCandidateBox(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  area: number,
  meanP: number,
  maxP: number,
  isVertical: boolean,
  sourcePass: string,
  maskW: number,
  maskH: number,
  pixels?: number[],
  boundaryPixels?: number[]
): CandidateBox {
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const maxPadAllowed = Math.max(10, Math.round(Math.max(maskW, maskH) * 0.085));
  const strokeBasis = isVertical ? bw : bh;
  const pad = clamp(Math.round(strokeBasis * 0.6 + 4), 5, maxPadAllowed);

  return {
    minX: clamp(minX, 0, maskW - 1),
    maxX: clamp(maxX, 0, maskW - 1),
    minY: clamp(minY, 0, maskH - 1),
    maxY: clamp(maxY, 0, maskH - 1),
    bw,
    bh,
    area,
    meanP,
    maxP,
    pad,
    isVertical,
    sourcePass,
    pixels,
    boundaryPixels,
    recText: '',
    recConf: 0,
    match: { kind: 'unreadable', matchedRole: null, matchedTokens: [], matchScore: 0 },
  };
}

function paintOrientedRect(
  mask: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  angleDeg: number
): void {
  const theta = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const boundX = Math.ceil(Math.abs(halfW * cos) + Math.abs(halfH * sin)) + 1;
  const boundY = Math.ceil(Math.abs(halfW * sin) + Math.abs(halfH * cos)) + 1;
  const x0 = clamp(Math.floor(cx - boundX), 0, w - 1);
  const x1 = clamp(Math.ceil(cx + boundX), 0, w - 1);
  const y0 = clamp(Math.floor(cy - boundY), 0, h - 1);
  const y1 = clamp(Math.ceil(cy + boundY), 0, h - 1);

  for (let y = y0; y <= y1; y++) {
    const dv = y - cy;
    for (let x = x0; x <= x1; x++) {
      const du = x - cx;
      const u = du * cos - dv * sin;
      const v = du * sin + dv * cos;
      if (Math.abs(u) <= halfW && Math.abs(v) <= halfH) {
        mask[y * w + x] = 1;
      }
    }
  }
}

function computeOrientedBoxFromPixels(
  pixels: readonly number[],
  maskW: number
): CandidateBox['orientedBox'] {
  if (pixels.length < 40) return undefined;
  const angleDeg = estimateComponentAngleDeg(pixels, maskW);
  if (Math.abs(angleDeg) < 10 || Math.abs(angleDeg) > 65) return undefined;

  let sumX = 0;
  let sumY = 0;
  for (const idx of pixels) {
    const x = idx % maskW;
    const y = (idx - x) / maskW;
    sumX += x;
    sumY += y;
  }
  const mx = sumX / pixels.length;
  const my = sumY / pixels.length;

  // Rotate pixel coordinates by -angleDeg so principal axis aligns with u
  const theta = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const idx of pixels) {
    const x = (idx % maskW) - mx;
    const y = (idx - (idx % maskW)) / maskW - my;
    const u = x * cos - y * sin;
    const v = x * sin + y * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const halfW = (maxU - minU) * 0.5;
  const halfH = (maxV - minV) * 0.5;
  if (halfW < halfH * 1.45) return undefined;

  const cu = (minU + maxU) * 0.5;
  const cv = (minV + maxV) * 0.5;
  // Rotate center offset back by +angleDeg
  const invCos = Math.cos(-theta);
  const invSin = Math.sin(-theta);
  return {
    cx: mx + cu * invCos - cv * invSin,
    cy: my + cu * invSin + cv * invCos,
    halfW,
    halfH,
    angleDeg: -angleDeg,
  };
}

function cropOrientedBoxRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  ob: NonNullable<CandidateBox['orientedBox']>,
  padW: number,
  padH: number
): { rgba: Uint8Array; width: number; height: number } {
  const theta = (ob.angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const outW = clamp(Math.ceil((ob.halfW + padW) * 2), 8, 640);
  const outH = clamp(Math.ceil((ob.halfH + padH) * 2), 8, 256);
  const out = new Uint8Array(outW * outH * 4);
  const cxOut = (outW - 1) * 0.5;
  const cyOut = (outH - 1) * 0.5;

  for (let oy = 0; oy < outH; oy++) {
    const v = oy - cyOut;
    for (let ox = 0; ox < outW; ox++) {
      const u = ox - cxOut;
      const sx = clamp(ob.cx + u * cos + v * sin, 0, w - 1);
      const sy = clamp(ob.cy - u * sin + v * cos, 0, h - 1);
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(h - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;
      const dstIdx = (oy * outW + ox) * 4;

      out[dstIdx] = Math.round(rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11);
      out[dstIdx + 1] = Math.round(
        rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11
      );
      out[dstIdx + 2] = Math.round(
        rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11
      );
      out[dstIdx + 3] = 255;
    }
  }

  return { rgba: out, width: outW, height: outH };
}

function paintFinalSurgicalMask(
  mask: Uint8Array,
  maskW: number,
  maskH: number,
  kept: readonly CandidateBox[],
  nonTargets: readonly CandidateBox[] = []
): void {
  const stampDisc = createDiscStamper(mask, maskW, maskH);
  const maxPadXAllowed = Math.round(maskW * 0.095);
  const maxPadYAllowed = Math.round(maskH * 0.085);

  const clampPadAgainstNonTargets = (
    c: CandidateBox,
    rawPadLeft: number,
    rawPadRight: number,
    rawPadTop: number,
    rawPadBottom: number
  ) => {
    let padTop = rawPadTop;
    let padBottom = rawPadBottom;
    let padLeft = rawPadLeft;
    let padRight = rawPadRight;
    for (const nt of nonTargets) {
      const xOverlap =
        Math.min(c.maxX + padRight, nt.maxX) - Math.max(c.minX - padLeft, nt.minX);
      if (xOverlap > 0) {
        if (nt.maxY < c.minY) {
          padTop = Math.min(padTop, Math.max(2, c.minY - nt.maxY - 4));
        } else if (nt.minY > c.maxY) {
          padBottom = Math.min(padBottom, Math.max(2, nt.minY - c.maxY - 4));
        }
      }
      const yOverlap =
        Math.min(c.maxY + padBottom, nt.maxY) - Math.max(c.minY - padTop, nt.minY);
      if (yOverlap > 0) {
        if (nt.maxX < c.minX) {
          padLeft = Math.min(padLeft, Math.max(2, c.minX - nt.maxX - 4));
        } else if (nt.minX > c.maxX) {
          padRight = Math.min(padRight, Math.max(2, nt.minX - c.maxX - 4));
        }
      }
    }
    return { padTop, padBottom, padLeft, padRight };
  };

  for (const c of kept) {
    const autoOriented =
      c.orientedBox ?? (c.pixels && !c.isVertical ? computeOrientedBoxFromPixels(c.pixels, maskW) : undefined);
    if (autoOriented) {
      const padH = clamp(Math.round(autoOriented.halfH * 0.85 + 4), 5, Math.round(maskH * 0.07));
      const padW = clamp(Math.round(autoOriented.halfH * 0.7 + 5), 6, maxPadXAllowed);
      paintOrientedRect(
        mask,
        maskW,
        maskH,
        autoOriented.cx,
        autoOriented.cy,
        autoOriented.halfW + padW,
        autoOriented.halfH + padH,
        autoOriented.angleDeg
      );
      continue;
    }

    if (c.pixels) {
      for (const px of c.pixels) {
        mask[px] = 1;
      }
    }

    let boxPadYTop = 0;
    let boxPadYBot = 0;
    let boxPadLeft = 0;
    let boxPadRight = 0;

    if (c.isVertical || c.bh > c.bw * 1.6) {
      const padX = clamp(Math.round(c.bw * 0.6 + 4), 5, maxPadXAllowed);
      const padY = clamp(Math.round(c.bw * 0.52 + c.bh * 0.04 + 4), 6, maxPadYAllowed);
      const clamped = clampPadAgainstNonTargets(c, padX, padX, padY, padY);
      boxPadLeft = clamped.padLeft;
      boxPadRight = clamped.padRight;
      boxPadYTop = clamped.padTop;
      boxPadYBot = clamped.padBottom;
    } else if (c.sourcePass === 'tallStretch') {
      // Horizontally compressed wide-logo detections tend to clip outer edge glyphs (e.g. "S" and "2" in SPIDER-MAN 2)
      const padY = clamp(Math.round(c.bh * 0.6 + 3), 4, Math.round(maskH * 0.07));
      const padX = clamp(Math.round(c.bw * 0.16 + c.bh * 0.65), 8, Math.round(maskW * 0.16));
      const clamped = clampPadAgainstNonTargets(c, padX, padX, padY, padY);
      boxPadLeft = clamped.padLeft;
      boxPadRight = clamped.padRight;
      boxPadYTop = clamped.padTop;
      boxPadYBot = clamped.padBottom;
    } else if (c.sourcePass === 'tierA-fine') {
      const padY = clamp(Math.round(c.bh * 0.52 + 3), 4, Math.round(maskH * 0.065));
      const padX = clamp(Math.round(c.bh * 0.48 + c.bw * 0.03 + 4), 5, maxPadXAllowed);
      const clamped = clampPadAgainstNonTargets(c, padX, padX, padY, padY);
      boxPadLeft = clamped.padLeft;
      boxPadRight = clamped.padRight;
      boxPadYTop = clamped.padTop;
      boxPadYBot = clamped.padBottom;
    } else {
      const padY = clamp(Math.round(c.bh * 0.55 + 3), 4, Math.round(maskH * 0.07));
      const padX = clamp(Math.round(c.bh * 0.5 + c.bw * 0.03 + 4), 5, maxPadXAllowed);
      const clamped = clampPadAgainstNonTargets(c, padX, padX, padY, padY);
      boxPadLeft = clamped.padLeft;
      boxPadRight = clamped.padRight;
      boxPadYTop = clamped.padTop;
      boxPadYBot = clamped.padBottom;
    }

    const effPadY = Math.round((boxPadYTop + boxPadYBot) * 0.5);
    const xMinEff = clamp(c.minX - boxPadLeft, 0, maskW - 1);
    const xMaxEff = clamp(c.maxX + boxPadRight, 0, maskW - 1);
    const yMinEff = clamp(c.minY - boxPadYTop, 0, maskH - 1);
    const yMaxEff = clamp(c.maxY + boxPadYBot, 0, maskH - 1);
    paintRoundedRect(mask, maskW, maskH, xMinEff, xMaxEff, yMinEff, yMaxEff, 0, 0);

    if (c.boundaryPixels && c.boundaryPixels.length > 0 && effPadY >= 4) {
      const r = Math.max(3, Math.min(effPadY, Math.round(c.pad * 0.75)));
      for (const bIdx of c.boundaryPixels) {
        const bx = bIdx % maskW;
        const by = (bIdx - bx) / maskW;
        if (by - r < yMinEff || by + r > yMaxEff || bx - r < xMinEff || bx + r > xMaxEff) continue;
        stampDisc(bx, by, r);
      }
    }
  }

  // Bridge horizontal gaps strictly between kept collinear text candidates (max 1.8x height so occluders stay clear)
  const horiz = [...kept].filter((k) => !k.isVertical && !k.orientedBox).sort((a, b) => a.minX - b.minX);
  for (let i = 0; i < horiz.length; i++) {
    const a = horiz[i];
    const cyA = (a.minY + a.maxY) * 0.5;
    for (let j = i + 1; j < horiz.length; j++) {
      const b = horiz[j];
      const gapX = b.minX - a.maxX;
      if (gapX <= 0) continue;

      const maxH = Math.max(a.bh, b.bh);
      const minH = Math.min(a.bh, b.bh);
      if (gapX > 1.8 * maxH) break;
      if (minH / maxH < 0.45) continue;

      const yOv = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + 1;
      const cyB = (b.minY + b.maxY) * 0.5;
      if (yOv < 0.35 * minH && Math.abs(cyA - cyB) > 0.4 * maxH) continue;

      const bridgePadY = clamp(Math.round(maxH * 0.52 + 3), 4, Math.round(maskH * 0.065));
      const bY0 = Math.max(0, Math.min(a.minY, b.minY) - bridgePadY);
      const bY1 = Math.min(maskH - 1, Math.max(a.maxY, b.maxY) + bridgePadY);
      const bridgeHitsNonTarget = nonTargets.some(
        (nt) => nt.maxX >= a.maxX && nt.minX <= b.minX && nt.maxY >= bY0 && nt.minY <= bY1
      );
      if (bridgeHitsNonTarget) continue;

      paintRoundedRect(mask, maskW, maskH, a.maxX, b.minX, bY0, bY1, 1, 0);
    }
  }
}

/**
 * Adaptive two-tier multi-view DBNet text detector + PP-OCRv4 SVTR recognizer:
 * 1. Tier A runs multi-scale DBNet on the natural image.
 * 2. When `runRecNet` + `targetText` are provided, every box is read and checked strictly
 *    against the work's title & author/artist.
 * 3. If title or creator is still missing, Tier B probes morphological-close, white-pop+stretch,
 *    inverted-luma, contrast-stretched, and 90-degree rotated views until both are covered.
 */
export async function detectCoverTextMaskCore(
  rgba: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  runDbNet?: DbNetRunner,
  runRecNet?: RecNetRunner,
  targetText?: CoverTargetText
): Promise<CoverTextMaskResult> {
  const scanStartMs = Date.now();
  const fineSize = computeDbNetTargetSize(srcW, srcH, 448, 2.0);
  const maskW = fineSize.width;
  const maskH = fineSize.height;

  let fineRgba: Uint8Array | null = null;
  let probFine: Float32Array | null = null;
  let usedNeuralDetector = false;

  if (runDbNet) {
    try {
      fineRgba = resizeRgbaBilinear(rgba, srcW, srcH, maskW, maskH);
      const fineTensor = rgbaToPaddleBgrChw(fineRgba, maskW, maskH);
      const outFine = await runDbNet(fineTensor, maskH, maskW);

      if (outFine && outFine.length >= maskW * maskH) {
        probFine = new Float32Array(outFine.subarray(0, maskW * maskH));
        usedNeuralDetector = true;
      }
    } catch {
      probFine = null;
      usedNeuralDetector = false;
    }
  }

  const dilatedMask = new Uint8Array(maskW * maskH);
  const matchedTexts: string[] = [];
  const rejectedTexts: string[] = [];
  let usedTextRecognizer = false;

  const canRecognizeAndFilter = Boolean(
    usedNeuralDetector && runDbNet && runRecNet && targetText && fineRgba && probFine
  );

  // Legacy neural path (no recognizer or no target metadata): keep fused multi-scale behavior
  if (usedNeuralDetector && probFine && !canRecognizeAndFilter) {
    const fusedProb = new Float32Array(probFine);
    const maxDim = Math.max(maskW, maskH);
    const total = maskW * maskH;
    const fuseCoarseLegacy = async (targetSide: number, weight: number) => {
      const size = computeDbNetTargetSize(srcW, srcH, targetSide, 1.0);
      if (size.width === maskW && size.height === maskH) return;
      const resized = resizeRgbaBilinear(rgba, srcW, srcH, size.width, size.height);
      const tensor = rgbaToPaddleBgrChw(resized, size.width, size.height);
      const prob = await runDbNet!(tensor, size.height, size.width);
      if (prob && prob.length >= size.width * size.height) {
        const upsampled = upsampleProbBilinear(prob, size.width, size.height, maskW, maskH);
        for (let i = 0; i < total; i++) {
          const v = upsampled[i] * weight;
          if (v > fusedProb[i]) fusedProb[i] = v;
        }
      }
    };
    if (runDbNet && maxDim > 256) await fuseCoarseLegacy(224, 0.95);
    if (runDbNet && maxDim > 160) await fuseCoarseLegacy(128, 0.92);

    const viewBoxes = extractProbBoxes(fusedProb, maskW, maskH, true);
    const candidates = viewBoxes.map((b) =>
      makeCandidateBox(
        b.minX,
        b.maxX,
        b.minY,
        b.maxY,
        b.area,
        b.meanP,
        b.maxP,
        b.maxY - b.minY > (b.maxX - b.minX) * 1.6,
        'tierA-fine',
        maskW,
        maskH,
        b.pixels,
        b.boundaryPixels
      )
    );
    paintFinalSurgicalMask(dilatedMask, maskW, maskH, candidates);

    const heuristicBoxes = detectHeuristicGlyphBoxes(rgba, srcW, srcH, maskW, maskH);
    for (const box of heuristicBoxes) {
      if (box.highConfidenceBlock) {
        paintRoundedRect(dilatedMask, maskW, maskH, box.minX, box.maxX, box.minY, box.maxY, box.pad, box.pad);
      }
    }

    const { regionCount, maskedPixels } = countMaskRegions(dilatedMask, maskW, maskH);
    const titleConfidence = 0.6;
    return {
      mode: 'selective',
      maskWidth: maskW,
      maskHeight: maskH,
      mask: dilatedMask,
      regionCount,
      maskedAreaRatio: maskedPixels / Math.max(1, maskW * maskH),
      usedNeuralDetector,
      titleConfidence,
      isCoverSafeToUse: true,
    };
  }

  // Full intelligent multi-view DBNet + SVTR recognizer + title/creator filter
  if (canRecognizeAndFilter && runDbNet && runRecNet && targetText && fineRgba && probFine) {
    usedTextRecognizer = true;
    const targetProfile = buildTargetProfile(targetText);
    const matchedTitleSet = new Set<string>();
    const matchedCreatorSet = new Set<string>();
    const allCandidates: CandidateBox[] = [];

    const registerMatchCoverage = (m: OcrMatchResult) => {
      if (m.kind !== 'match') return;
      for (const tok of m.matchedTokens) {
        if (targetProfile.titleContentTokens.includes(tok)) matchedTitleSet.add(tok);
        if (targetProfile.creatorContentTokens.includes(tok)) matchedCreatorSet.add(tok);
      }
    };

    const requiredTitleTokens =
      targetProfile.titleContentTokens.length <= 2
        ? targetProfile.titleContentTokens.length
        : Math.max(2, Math.ceil(targetProfile.titleContentTokens.length * 0.7));

    const isTitleSatisfied = (): boolean =>
      targetProfile.titleContentTokens.length === 0 ||
      matchedTitleSet.size >= requiredTitleTokens;

    const isCreatorSatisfied = (): boolean =>
      targetProfile.creatorContentTokens.length === 0 ||
      matchedCreatorSet.size >= 1;

    const isCoverageSatisfied = (): boolean =>
      isTitleSatisfied() && isCreatorSatisfied();

    const evaluateCandidateWithView = async (
      cand: CandidateBox,
      viewRgba: Uint8Array,
      viewW: number,
      viewH: number,
      vx0: number,
      vx1: number,
      vy0: number,
      vy1: number
    ) => {
      const boxW = Math.max(1, vx1 - vx0 + 1);
      const boxH = Math.max(1, vy1 - vy0 + 1);
      const isTallVerticalBox =
        (cand.isVertical || boxH > boxW * 1.35) &&
        cand.sourcePass !== 'rot90cw' &&
        cand.sourcePass !== 'rot90ccw' &&
        boxH >= 18 &&
        cand.area >= 40 &&
        cand.maxP >= 0.55;

      let bestRec: RecNetResult = { text: '', confidence: 0 };
      let bestMatch: OcrMatchResult = { kind: 'unreadable', matchedRole: null, matchedTokens: [], matchScore: 0 };
      let orientedCrop: { rgba: Uint8Array; width: number; height: number } | null = null;

      if (isTallVerticalBox) {
        const padX = clamp(Math.round(boxW * 0.75 + 4), 6, Math.round(viewW * 0.14));
        const padY = clamp(Math.round(boxW * 0.8 + 4), 6, Math.round(viewH * 0.14));
        const vCrop = cropRgbaRect(viewRgba, viewW, viewH, vx0 - padX, vy0 - padY, vx1 + padX, vy1 + padY);
        const rotCw = rotate90Rgba(vCrop.rgba, vCrop.width, vCrop.height, 'cw');
        const rotCcw = rotate90Rgba(vCrop.rgba, vCrop.width, vCrop.height, 'ccw');

        const tryRec = async (src: { rgba: Uint8Array; width: number; height: number }) => {
          const inp = rgbaToPaddleRecBgrChw(src.rgba, src.width, src.height);
          const rec = await runRecNet(inp.tensor, inp.height, inp.width);
          const m = matchOcrToTarget(rec.text, rec.confidence, targetText);
          return { rec, m };
        };

        const cwRes = await tryRec(rotCw);
        bestRec = cwRes.rec;
        bestMatch = cwRes.m;

        if (bestMatch.kind !== 'match') {
          const ccwRes = await tryRec(rotCcw);
          if (
            ccwRes.m.kind === 'match' ||
            (bestMatch.kind === 'unreadable' && (ccwRes.m.kind === 'non-target' || ccwRes.rec.confidence > bestRec.confidence))
          ) {
            bestRec = ccwRes.rec;
            bestMatch = ccwRes.m;
          }
        }

        if (bestMatch.kind === 'unreadable' && Date.now() - scanStartMs < 3200) {
          const cwStr = {
            rgba: localContrastStretch(rotCw.rgba, rotCw.width, rotCw.height),
            width: rotCw.width,
            height: rotCw.height,
          };
          const cwStrRes = await tryRec(cwStr);
          if (
            cwStrRes.m.kind === 'match' ||
            (bestMatch.kind === 'unreadable' && (cwStrRes.m.kind === 'non-target' || cwStrRes.rec.confidence > bestRec.confidence))
          ) {
            bestRec = cwStrRes.rec;
            bestMatch = cwStrRes.m;
          }
        }

        if (bestMatch.kind === 'unreadable' && Date.now() - scanStartMs < 3200) {
          const ccwStr = {
            rgba: localContrastStretch(rotCcw.rgba, rotCcw.width, rotCcw.height),
            width: rotCcw.width,
            height: rotCcw.height,
          };
          const ccwStrRes = await tryRec(ccwStr);
          if (
            ccwStrRes.m.kind === 'match' ||
            (bestMatch.kind === 'unreadable' && (ccwStrRes.m.kind === 'non-target' || ccwStrRes.rec.confidence > bestRec.confidence))
          ) {
            bestRec = ccwStrRes.rec;
            bestMatch = ccwStrRes.m;
          }
        }

        cand.recText = bestRec.text;
        cand.recConf = bestRec.confidence;
        cand.match = bestMatch;
        registerMatchCoverage(bestMatch);
        allCandidates.push(cand);
        return;
      }

      if (viewRgba === fineRgba && !cand.isVertical && cand.pixels && cand.pixels.length >= 40) {
        const autoOb = cand.orientedBox ?? computeOrientedBoxFromPixels(cand.pixels, maskW);
        if (autoOb) {
          cand.orientedBox = autoOb;
          const padW = clamp(Math.round(autoOb.halfH * 0.9 + 5), 6, Math.round(viewW * 0.1));
          const padH = clamp(Math.round(autoOb.halfH * 0.95 + 4), 5, Math.round(viewH * 0.08));
          orientedCrop = cropOrientedBoxRgba(viewRgba, viewW, viewH, autoOb, padW, padH);
        }
      }

      const rec1 = orientedCrop
        ? await (async () => {
            const { tensor, width, height } = rgbaToPaddleRecBgrChw(
              orientedCrop!.rgba,
              orientedCrop!.width,
              orientedCrop!.height
            );
            return runRecNet(tensor, height, width);
          })()
        : await recognizeBoxOnView(viewRgba, viewW, viewH, vx0, vx1, vy0, vy1, runRecNet, 1.0);
      bestRec = rec1;
      bestMatch = matchOcrToTarget(rec1.text, rec1.confidence, targetText);

      // For non-matching boxes on coarse/enhanced views, also check natural fineRgba
      if (bestMatch.kind !== 'match' && viewRgba !== fineRgba && !cand.isVertical && cand.sourcePass !== 'rotNeg20' && cand.sourcePass !== 'rotPos20') {
        const recRaw = await recognizeBoxOnView(
          fineRgba,
          maskW,
          maskH,
          cand.minX,
          cand.maxX,
          cand.minY,
          cand.maxY,
          runRecNet,
          1.0
        );
        const rawMatch = matchOcrToTarget(recRaw.text, recRaw.confidence, targetText);
        if (rawMatch.kind === 'match') {
          bestRec = recRaw;
          bestMatch = rawMatch;
        }
      }

      // Moment-based deskew retry for slanted / handwritten angled text
      if (
        bestMatch.kind !== 'match' &&
        !orientedCrop &&
        cand.pixels &&
        cand.pixels.length >= 25 &&
        !cand.isVertical
      ) {
        const angleDeg = estimateComponentAngleDeg(cand.pixels, maskW);
        if (Math.abs(angleDeg) >= 9 && Math.abs(angleDeg) <= 65) {
          const bh = Math.max(2, vy1 - vy0 + 1);
          const padX = clamp(Math.round(bh * 0.7 + 4), 6, Math.round(viewW * 0.14));
          const padY = clamp(Math.round(bh * 0.85 + 4), 6, Math.round(viewH * 0.14));
          const rawCrop = cropRgbaRect(viewRgba, viewW, viewH, vx0 - padX, vy0 - padY, vx1 + padX, vy1 + padY);
          const deskewed = rotateAngleRgba(rawCrop.rgba, rawCrop.width, rawCrop.height, -angleDeg);
          const { tensor, width, height } = rgbaToPaddleRecBgrChw(deskewed, rawCrop.width, rawCrop.height);
          const recDeskew = await runRecNet(tensor, height, width);
          const deskewMatch = matchOcrToTarget(recDeskew.text, recDeskew.confidence, targetText);
          if (
            deskewMatch.kind === 'match' ||
            (bestMatch.kind === 'unreadable' && deskewMatch.kind === 'non-target' && recDeskew.confidence >= 0.7)
          ) {
            bestRec = recDeskew;
            bestMatch = deskewMatch;
          }
        }
      }

      // Skip expensive contrast/invert/stretch retries on microscopic Tier-B billing-block credits once title is already found
      const skipMicroCreditRetries =
        isTitleSatisfied() && cand.sourcePass !== 'tierA-fine' && cand.bh <= 8;

      // Faint ink contrast-stretch + inverted crop retries when text looks unreadable/borderline
      if (bestMatch.kind === 'unreadable' && !skipMicroCreditRetries) {
        const bh = Math.max(2, vy1 - vy0 + 1);
        const padX = clamp(Math.round(bh * 0.65 + 4), 6, Math.round(viewW * 0.14));
        const padY = clamp(Math.round(bh * 0.8 + 4), 5, Math.round(viewH * 0.14));
        const crop =
          orientedCrop ??
          cropRgbaRect(viewRgba, viewW, viewH, vx0 - padX, vy0 - padY, vx1 + padX, vy1 + padY);

        const stretchedCrop = localContrastStretch(crop.rgba, crop.width, crop.height);
        const stretchedInput = rgbaToPaddleRecBgrChw(stretchedCrop, crop.width, crop.height);
        const recContrast = await runRecNet(stretchedInput.tensor, stretchedInput.height, stretchedInput.width);
        const contrastMatch = matchOcrToTarget(recContrast.text, recContrast.confidence, targetText);
        if (contrastMatch.kind === 'match') {
          bestRec = recContrast;
          bestMatch = contrastMatch;
        } else {
          const invertedCrop = invertRgbRgba(stretchedCrop, crop.width, crop.height);
          const invInput = rgbaToPaddleRecBgrChw(invertedCrop, crop.width, crop.height);
          const recInv = await runRecNet(invInput.tensor, invInput.height, invInput.width);
          const invMatch = matchOcrToTarget(recInv.text, recInv.confidence, targetText);
          if (invMatch.kind === 'match') {
            bestRec = recInv;
            bestMatch = invMatch;
          } else if (contrastMatch.kind === 'non-target' || recContrast.confidence > bestRec.confidence) {
            bestRec = recContrast;
            bestMatch = contrastMatch;
          }
        }
      }

      if (
        bestMatch.kind !== 'match' &&
        !skipMicroCreditRetries &&
        !cand.isVertical &&
        cand.bw >= cand.bh * 4.2 &&
        cand.sourcePass !== 'tallStretch'
      ) {
        const bh = Math.max(2, vy1 - vy0 + 1);
        const padX = clamp(Math.round(bh * 0.65 + 4), 6, Math.round(viewW * 0.14));
        const padY = clamp(Math.round(bh * 0.8 + 4), 5, Math.round(viewH * 0.14));
        const baseCrop =
          orientedCrop ??
          cropRgbaRect(viewRgba, viewW, viewH, vx0 - padX, vy0 - padY, vx1 + padX, vy1 + padY);
        const compW = Math.max(24, Math.round(baseCrop.width * 0.58));
        const compressed = resizeRgbaBilinear(
          baseCrop.rgba,
          baseCrop.width,
          baseCrop.height,
          compW,
          baseCrop.height
        );
        const compIn = rgbaToPaddleRecBgrChw(compressed, compW, baseCrop.height);
        const recComp = await runRecNet(compIn.tensor, compIn.height, compIn.width);
        const compMatch = matchOcrToTarget(recComp.text, recComp.confidence, targetText);
        if (compMatch.kind === 'match') {
          bestRec = recComp;
          bestMatch = compMatch;
        }
      }

      if (
        bestMatch.kind !== 'match' &&
        !skipMicroCreditRetries &&
        !cand.isVertical &&
        cand.bw >= cand.bh * 1.4
      ) {
        const recStretch = orientedCrop
          ? await (async () => {
              const newW = Math.min(640, Math.round(orientedCrop!.width * 1.4));
              const stretched = resizeRgbaBilinear(
                orientedCrop!.rgba,
                orientedCrop!.width,
                orientedCrop!.height,
                newW,
                orientedCrop!.height
              );
              const { tensor, width, height } = rgbaToPaddleRecBgrChw(stretched, newW, orientedCrop!.height);
              return runRecNet(tensor, height, width);
            })()
          : await recognizeBoxOnView(
              viewRgba,
              viewW,
              viewH,
              vx0,
              vx1,
              vy0,
              vy1,
              runRecNet,
              1.4
            );
        const stretchMatch = matchOcrToTarget(recStretch.text, recStretch.confidence, targetText);
        if (stretchMatch.kind === 'match') {
          bestRec = recStretch;
          bestMatch = stretchMatch;
        }
      }

      // 180-degree rotated retry for upside-down border / frame text (e.g. Mama's Gun bottom edge)
      if (
        bestMatch.kind !== 'match' &&
        !skipMicroCreditRetries &&
        !cand.isVertical &&
        cand.bw >= cand.bh * 2.0 &&
        cand.area >= 120 &&
        cand.meanP >= 0.55 &&
        Date.now() - scanStartMs < 3500
      ) {
        const bh = Math.max(2, vy1 - vy0 + 1);
        const padX = clamp(Math.round(bh * 0.65 + 4), 6, Math.round(viewW * 0.14));
        const padY = clamp(Math.round(bh * 0.8 + 4), 5, Math.round(viewH * 0.14));
        const baseCrop =
          orientedCrop ??
          cropRgbaRect(viewRgba, viewW, viewH, vx0 - padX, vy0 - padY, vx1 + padX, vy1 + padY);
        const flipped = rotate180Rgba(baseCrop.rgba, baseCrop.width, baseCrop.height);
        const { tensor, width, height } = rgbaToPaddleRecBgrChw(flipped, baseCrop.width, baseCrop.height);
        const rec180 = await runRecNet(tensor, height, width);
        const match180 = matchOcrToTarget(rec180.text, rec180.confidence, targetText);
        if (
          match180.kind === 'match' ||
          (bestMatch.kind === 'unreadable' && match180.kind === 'non-target' && rec180.confidence >= 0.72)
        ) {
          bestRec = rec180;
          bestMatch = match180;
        }
      }

      cand.recText = bestRec.text;
      cand.recConf = bestRec.confidence;
      cand.match = bestMatch;
      registerMatchCoverage(bestMatch);
      allCandidates.push(cand);
    };

    // --- Tier A: High-res fine DBNet pass (448px) keeps every line cleanly separated ---
    const tierABoxes = extractProbBoxes(probFine, maskW, maskH, true);
    for (const b of tierABoxes) {
      const cand = makeCandidateBox(
        b.minX,
        b.maxX,
        b.minY,
        b.maxY,
        b.area,
        b.meanP,
        b.maxP,
        b.maxY - b.minY > (b.maxX - b.minX) * 1.6,
        'tierA-fine',
        maskW,
        maskH,
        b.pixels,
        b.boundaryPixels
      );
      await evaluateCandidateWithView(
        cand,
        fineRgba,
        maskW,
        maskH,
        cand.minX,
        cand.maxX,
        cand.minY,
        cand.maxY
      );
    }

    const PRIMARY_UNREADABLE_PASSES = new Set([
      'tierA-fine',
      'tierB-224',
      'contrastStretch',
      'adaptiveStrokeEnhance',
      'tallStretch',
      'rot90cw',
      'rot90ccw',
    ]);

    const getMaskCoverageForBox = (
      mask: Uint8Array,
      w: number,
      h: number,
      box: { minX: number; maxX: number; minY: number; maxY: number }
    ): number => {
      const x0 = clamp(box.minX, 0, w - 1);
      const x1 = clamp(box.maxX, 0, w - 1);
      const y0 = clamp(box.minY, 0, h - 1);
      const y1 = clamp(box.maxY, 0, h - 1);
      let hit = 0;
      let total = 0;
      for (let y = y0; y <= y1; y++) {
        const row = y * w;
        for (let x = x0; x <= x1; x++) {
          total++;
          if (mask[row + x] !== 0) hit++;
        }
      }
      return total > 0 ? hit / total : 0;
    };

    const hasStrongUnresolvedUnreadable = (): boolean => {
      const covSatisfied = isCoverageSatisfied();
      const minArea = covSatisfied
        ? Math.max(180, Math.round(maskW * maskH * 0.0045))
        : Math.max(90, Math.round(maskW * maskH * 0.002));
      const matches = allCandidates.filter((k) => k.match.kind === 'match');
      const nonTargets = allCandidates.filter((nt) => nt.match.kind === 'non-target' && nt.recConf >= 0.68);
      return allCandidates.some((c) => {
        if (c.match.kind !== 'unreadable') return false;
        if (!PRIMARY_UNREADABLE_PASSES.has(c.sourcePass)) return false;
        if (c.area < minArea || c.meanP < 0.65 || c.maxP < 0.88) return false;
        if (Math.max(c.bw, c.bh) < Math.min(c.bw, c.bh) * 1.4) return false;
        if (covSatisfied && Math.min(c.bw, c.bh) < 12) return false;
        const coveredByMatch = matches.some((m) =>
          computeBoxCoverageOfNew(
            {
              minX: Math.max(0, m.minX - m.pad),
              maxX: Math.min(maskW - 1, m.maxX + m.pad),
              minY: Math.max(0, m.minY - m.pad),
              maxY: Math.min(maskH - 1, m.maxY + m.pad),
            },
            c
          ) >= 0.4
        );
        if (coveredByMatch) return false;
        const coveredByNonTarget = nonTargets.some((nt) => computeBoxCoverageOfNew(nt, c) >= 0.5);
        return !coveredByNonTarget;
      });
    };

    // --- Tier B: Coarser scales (224/128) + Handwritten / Stylized / Sideways / Tilted views ---
    if (!isCoverageSatisfied() || hasStrongUnresolvedUnreadable()) {
      const maxDim = Math.max(maskW, maskH);
      const s224 = computeDbNetTargetSize(srcW, srcH, 224, 1.0);
      const s128 = computeDbNetTargetSize(srcW, srcH, 128, 1.0);
      const s320 = computeDbNetTargetSize(srcW, srcH, 320, 1.0);
      const s288 = computeDbNetTargetSize(srcW, srcH, 288, 1.0);

      let r320: Uint8Array | null = null;
      let r288: Uint8Array | null = null;
      let fineRotCw: { rgba: Uint8Array; width: number; height: number } | null = null;
      let fineRotCcw: { rgba: Uint8Array; width: number; height: number } | null = null;
      const getR320 = () => (r320 ??= resizeRgbaBilinear(rgba, srcW, srcH, s320.width, s320.height));
      const getR288 = () => (r288 ??= resizeRgbaBilinear(rgba, srcW, srcH, s288.width, s288.height));
      const getFineRotCw = () => (fineRotCw ??= rotate90Rgba(fineRgba!, maskW, maskH, 'cw'));
      const getFineRotCcw = () => (fineRotCcw ??= rotate90Rgba(fineRgba!, maskW, maskH, 'ccw'));

      const s256 = computeDbNetTargetSize(srcW, srcH, 256, 1.0);
      let r256: Uint8Array | null = null;
      const getR256 = () => (r256 ??= resizeRgbaBilinear(rgba, srcW, srcH, s256.width, s256.height));

      const stretchW = Math.min(448, Math.max(64, Math.round((s288.width * 1.65) / 32) * 32));
      const stretchH = s288.height;
      const tallW = Math.max(96, Math.round((maskW * 0.56) / 32) * 32);
      const tallH = maskH;

      type TierBSpec = {
        name: string;
        enabled?: boolean;
        buildView: () => {
          rgba: Uint8Array;
          width: number;
          height: number;
          rot?: 'cw' | 'ccw';
          angleDeg?: number;
        };
      };

      const tierBSpecs: TierBSpec[] = [
        {
          name: 'tierB-224',
          enabled: maxDim > 256 && (s224.width !== maskW || s224.height !== maskH),
          buildView: () => ({
            rgba: resizeRgbaBilinear(rgba, srcW, srcH, s224.width, s224.height),
            width: s224.width,
            height: s224.height,
          }),
        },
        {
          name: 'contrastStretch',
          buildView: () => ({
            rgba: localContrastStretch(getR288(), s288.width, s288.height),
            width: s288.width,
            height: s288.height,
          }),
        },
        {
          name: 'adaptiveStrokeEnhance',
          buildView: () => ({
            rgba: adaptiveStrokeEnhance(getR320(), s320.width, s320.height),
            width: s320.width,
            height: s320.height,
          }),
        },
        {
          name: 'tallStretch',
          enabled: tallW < maskW,
          buildView: () => ({
            rgba: resizeRgbaBilinear(rgba, srcW, srcH, tallW, tallH),
            width: tallW,
            height: tallH,
          }),
        },
        {
          name: 'rot90cw',
          buildView: () => {
            const rot = rotate90Rgba(getR320(), s320.width, s320.height, 'cw');
            return { ...rot, rot: 'cw' };
          },
        },
        {
          name: 'rot90ccw',
          buildView: () => {
            const rot = rotate90Rgba(getR320(), s320.width, s320.height, 'ccw');
            return { ...rot, rot: 'ccw' };
          },
        },
        {
          name: 'morphCloseBright',
          buildView: () => ({
            rgba: morphCloseLuma(getR320(), s320.width, s320.height, false),
            width: s320.width,
            height: s320.height,
          }),
        },
        {
          name: 'whitePopStretch',
          buildView: () => {
            const stretched = resizeRgbaBilinear(rgba, srcW, srcH, stretchW, stretchH);
            return {
              rgba: whitePopMorphClose(stretched, stretchW, stretchH),
              width: stretchW,
              height: stretchH,
            };
          },
        },
        {
          name: 'rotPos20',
          buildView: () => ({
            rgba: rotateAngleRgba(getR288(), s288.width, s288.height, 20),
            width: s288.width,
            height: s288.height,
            angleDeg: 20,
          }),
        },
        {
          name: 'rotNeg20',
          buildView: () => ({
            rgba: rotateAngleRgba(getR288(), s288.width, s288.height, -20),
            width: s288.width,
            height: s288.height,
            angleDeg: -20,
          }),
        },
        {
          name: 'tierB-128',
          enabled: maxDim > 160 && (s128.width !== maskW || s128.height !== maskH),
          buildView: () => ({
            rgba: resizeRgbaBilinear(rgba, srcW, srcH, s128.width, s128.height),
            width: s128.width,
            height: s128.height,
          }),
        },
        {
          name: 'morphCloseDark',
          buildView: () => ({
            rgba: morphCloseLuma(getR320(), s320.width, s320.height, true),
            width: s320.width,
            height: s320.height,
          }),
        },
        {
          name: 'chromaEdgePop',
          buildView: () => ({
            rgba: chromaEdgePop(getR256(), s256.width, s256.height),
            width: s256.width,
            height: s256.height,
          }),
        },
        {
          name: 'sobelEdgePop',
          buildView: () => ({
            rgba: sobelEdgePop(getR256(), s256.width, s256.height),
            width: s256.width,
            height: s256.height,
          }),
        },
        {
          name: 'rotPos38',
          buildView: () => ({
            rgba: rotateAngleRgba(getR256(), s256.width, s256.height, 38),
            width: s256.width,
            height: s256.height,
            angleDeg: 38,
          }),
        },
        {
          name: 'rotNeg38',
          buildView: () => ({
            rgba: rotateAngleRgba(getR256(), s256.width, s256.height, -38),
            width: s256.width,
            height: s256.height,
            angleDeg: -38,
          }),
        },
      ];

      let coreAddedCreatorOrUnreadable = false;
      let coreViewsFinished = false;
      let rot90Finished = false;
      for (const spec of tierBSpecs) {
        if (spec.enabled === false) continue;
        if (isCoverageSatisfied() && !hasStrongUnresolvedUnreadable()) break;

        const isCoreView =
          spec.name === 'tierB-224' ||
          spec.name === 'contrastStretch' ||
          spec.name === 'adaptiveStrokeEnhance';
        const creatorBeforePass = matchedCreatorSet.size;
        const unreadableBeforePass = allCandidates.filter(
          (c) => c.match.kind === 'unreadable' && c.area >= 45 && c.maxP >= 0.72
        ).length;
        const tokensBeforePass = new Set<string>([...matchedTitleSet, ...matchedCreatorSet]);
        const view = spec.buildView();
        const tensor = rgbaToPaddleBgrChw(view.rgba, view.width, view.height);
        const prob = await runDbNet(tensor, view.height, view.width);
        if (!prob || prob.length < view.width * view.height) continue;

        const boxes = extractProbBoxes(prob, view.width, view.height, false);
        for (const vb of boxes) {
          if (coreViewsFinished && Date.now() - scanStartMs >= 4800) break;
          let mMinX: number;
          let mMaxX: number;
          let mMinY: number;
          let mMaxY: number;
          let isVert = false;
          let orientedBox: CandidateBox['orientedBox'];

          if (view.rot === 'cw') {
            isVert = true;
            const sx = maskW / view.height;
            const sy = maskH / view.width;
            mMinX = Math.floor(vb.minY * sx);
            mMaxX = Math.ceil((vb.maxY + 1) * sx) - 1;
            mMinY = Math.floor((view.width - 1 - vb.maxX) * sy);
            mMaxY = Math.ceil((view.width - vb.minX) * sy) - 1;
          } else if (view.rot === 'ccw') {
            isVert = true;
            const sx = maskW / view.height;
            const sy = maskH / view.width;
            mMinX = Math.floor((view.height - 1 - vb.maxY) * sx);
            mMaxX = Math.ceil((view.height - vb.minY) * sx) - 1;
            mMinY = Math.floor(vb.minX * sy);
            mMaxY = Math.ceil((vb.maxX + 1) * sy) - 1;
          } else if (typeof view.angleDeg === 'number' && view.angleDeg !== 0) {
            const theta = (view.angleDeg * Math.PI) / 180;
            const cos = Math.cos(theta);
            const sin = Math.sin(theta);
            const vcx = (view.width - 1) * 0.5;
            const vcy = (view.height - 1) * 0.5;
            const corners = [
              [vb.minX, vb.minY],
              [vb.maxX, vb.minY],
              [vb.minX, vb.maxY],
              [vb.maxX, vb.maxY],
            ];
            let rMinX = view.width - 1;
            let rMaxX = 0;
            let rMinY = view.height - 1;
            let rMaxY = 0;
            for (const [cxp, cyp] of corners) {
              const du = cxp - vcx;
              const dv = cyp - vcy;
              const sxp = vcx + du * cos + dv * sin;
              const syp = vcy - du * sin + dv * cos;
              if (sxp < rMinX) rMinX = sxp;
              if (sxp > rMaxX) rMaxX = sxp;
              if (syp < rMinY) rMinY = syp;
              if (syp > rMaxY) rMaxY = syp;
            }
            const sx = maskW / view.width;
            const sy = maskH / view.height;
            mMinX = Math.floor(rMinX * sx);
            mMaxX = Math.ceil((rMaxX + 1) * sx) - 1;
            mMinY = Math.floor(rMinY * sy);
            mMaxY = Math.ceil((rMaxY + 1) * sy) - 1;

            const boxCxV = (vb.minX + vb.maxX) * 0.5;
            const boxCyV = (vb.minY + vb.maxY) * 0.5;
            const duC = boxCxV - vcx;
            const dvC = boxCyV - vcy;
            orientedBox = {
              cx: (vcx + duC * cos + dvC * sin) * sx,
              cy: (vcy - duC * sin + dvC * cos) * sy,
              halfW: ((vb.maxX - vb.minX + 1) * 0.5) * sx,
              halfH: ((vb.maxY - vb.minY + 1) * 0.5) * sy,
              angleDeg: view.angleDeg,
            };
          } else {
            const sx = maskW / view.width;
            const sy = maskH / view.height;
            mMinX = Math.floor(vb.minX * sx);
            mMaxX = Math.ceil((vb.maxX + 1) * sx) - 1;
            mMinY = Math.floor(vb.minY * sy);
            mMaxY = Math.ceil((vb.maxY + 1) * sy) - 1;
          }

          const mapped = {
            minX: clamp(mMinX, 0, maskW - 1),
            maxX: clamp(mMaxX, 0, maskW - 1),
            minY: clamp(mMinY, 0, maskH - 1),
            maxY: clamp(mMaxY, 0, maskH - 1),
          };

          // Skip candidate boxes only when an existing confirmed match already covers >= 75% of this box
          const alreadyCovered = allCandidates.some(
            (ex) => ex.match.kind === 'match' && computeBoxCoverageOfNew(ex, mapped) >= 0.75
          );
          if (alreadyCovered) continue;

          // Skip re-evaluating regions that fine Tier A already cleanly read as high-confidence non-target English
          const overlapsCleanTierANonTarget = allCandidates.some(
            (ex) =>
              ex.sourcePass === 'tierA-fine' &&
              ex.recConf >= 0.85 &&
              ex.match.kind === 'non-target' &&
              !isVert &&
              !ex.isVertical &&
              computeBoxCoverageOfNew(ex, mapped) >= 0.78
          );
          if (overlapsCleanTierANonTarget) continue;

          // Reject composite blobs from coarse/enhanced views that touch a clean fine non-target
          const wouldTouchFineNonTarget = allCandidates.some(
            (nt) =>
              nt.sourcePass === 'tierA-fine' &&
              nt.match.kind === 'non-target' &&
              nt.recConf >= 0.8 &&
              computeBoxCoverageOfNew(mapped, nt) >= 0.15
          );
          if (wouldTouchFineNonTarget) continue;

          const scaledArea = Math.round(
            vb.area * ((maskW * maskH) / Math.max(1, view.width * view.height))
          );
          const cand = makeCandidateBox(
            mapped.minX,
            mapped.maxX,
            mapped.minY,
            mapped.maxY,
            scaledArea,
            vb.meanP,
            vb.maxP,
            isVert || mapped.maxY - mapped.minY > (mapped.maxX - mapped.minX) * 1.6,
            spec.name,
            maskW,
            maskH
          );
          if (orientedBox) {
            cand.orientedBox = orientedBox;
          }

          // Crop sideways recognition directly from full-res rotated fineRgba for sharper cursive/thin script
          let recViewRgba = view.rgba;
          let recViewW = view.width;
          let recViewH = view.height;
          let recVx0 = vb.minX;
          let recVx1 = vb.maxX;
          let recVy0 = vb.minY;
          let recVy1 = vb.maxY;
          if (view.rot === 'cw' || view.rot === 'ccw') {
            const fineRot = view.rot === 'cw' ? getFineRotCw() : getFineRotCcw();
            const rSx = fineRot.width / view.width;
            const rSy = fineRot.height / view.height;
            recViewRgba = fineRot.rgba;
            recViewW = fineRot.width;
            recViewH = fineRot.height;
            recVx0 = clamp(Math.floor(vb.minX * rSx), 0, fineRot.width - 1);
            recVx1 = clamp(Math.ceil((vb.maxX + 1) * rSx) - 1, 0, fineRot.width - 1);
            recVy0 = clamp(Math.floor(vb.minY * rSy), 0, fineRot.height - 1);
            recVy1 = clamp(Math.ceil((vb.maxY + 1) * rSy) - 1, 0, fineRot.height - 1);
          }

          await evaluateCandidateWithView(
            cand,
            recViewRgba,
            recViewW,
            recViewH,
            recVx0,
            recVx1,
            recVy0,
            recVy1
          );

          // Discard duplicate boxes that only re-match already-covered tokens without expanding coverage
          if (cand.match.kind === 'match') {
            const addsNewToken = cand.match.matchedTokens.some((tok) => !tokensBeforePass.has(tok));
            const alreadyCoveredByEarlier = allCandidates.some(
              (prev) =>
                prev !== cand &&
                prev.match.kind === 'match' &&
                computeBoxCoverageOfNew(prev, cand) >= 0.55
            );
            if (!addsNewToken && alreadyCoveredByEarlier) {
              cand.match = { kind: 'non-target', matchedRole: null, matchedTokens: [], matchScore: 0 };
            }
          }
        }

        if (isCoreView) {
          const unreadableAfterPass = allCandidates.filter(
            (c) => c.match.kind === 'unreadable' && c.area >= 45 && c.maxP >= 0.72
          ).length;
          if (matchedCreatorSet.size > creatorBeforePass || unreadableAfterPass > unreadableBeforePass) {
            coreAddedCreatorOrUnreadable = true;
          }
        }

        if (spec.name === 'adaptiveStrokeEnhance') {
          coreViewsFinished = true;
          // All-text-already-read exit: title satisfied, nothing unreadable, core views found no new creator/unreadable boxes
          const hasUnresolvedUnreadable = allCandidates.some(
            (c) => c.match.kind === 'unreadable' && c.area >= 45 && c.maxP >= 0.72
          );
          if (
            isTitleSatisfied() &&
            !hasUnresolvedUnreadable &&
            !coreAddedCreatorOrUnreadable &&
            !hasStrongUnresolvedUnreadable()
          ) {
            break;
          }
        }

        if (spec.name === 'rot90ccw') {
          rot90Finished = true;
          // Text-free cover exit only after upright + 90-degree rotated scans find zero boxes
          if (allCandidates.length === 0) break;
        }

        if (coreViewsFinished && Date.now() - scanStartMs >= 4800) {
          break;
        }
        if (coreViewsFinished && rot90Finished) {
          const elapsedMs = Date.now() - scanStartMs;
          // Bound total scan time well below WARM_WORKER_TIMEOUT_MS (12s) so dense billing blocks never trigger banded fallback
          if (isTitleSatisfied() && !hasStrongUnresolvedUnreadable() && elapsedMs >= 2400) {
            break;
          }
        }
      }
    }

    // Also evaluate heuristic glyph blocks through the recognizer ONLY if title or creator is still missing
    if (!isCoverageSatisfied()) {
      const heuristicBoxes = detectHeuristicGlyphBoxes(rgba, srcW, srcH, maskW, maskH);
      for (const hBox of heuristicBoxes) {
        const alreadyCovered = allCandidates.some(
          (ex) =>
            (ex.match.kind === 'match' || ex.match.kind === 'non-target') &&
            computeBoxCoverageOfNew(ex, hBox) >= 0.75
        );
        if (alreadyCovered) continue;

        const cand = makeCandidateBox(
          hBox.minX,
          hBox.maxX,
          hBox.minY,
          hBox.maxY,
          (hBox.maxX - hBox.minX + 1) * (hBox.maxY - hBox.minY + 1),
          hBox.highConfidenceBlock ? 0.72 : 0.45,
          0.75,
          hBox.maxY - hBox.minY > (hBox.maxX - hBox.minX) * 1.6,
          'heuristic',
          maskW,
          maskH
        );
        await evaluateCandidateWithView(
          cand,
          fineRgba,
          maskW,
          maskH,
          cand.minX,
          cand.maxX,
          cand.minY,
          cand.maxY
        );
      }
    }

    // Decide final kept boxes: strictly matched targets + spatial promotions
    const isCompositeSwallowingNonTarget = (c: CandidateBox): boolean => {
      if (c.sourcePass === 'tierA-fine') return false;
      return allCandidates.some(
        (nt) =>
          nt.sourcePass === 'tierA-fine' &&
          nt.match.kind === 'non-target' &&
          nt.recConf >= 0.8 &&
          computeBoxCoverageOfNew(c, nt) >= 0.15
      );
    };

    const keptSet = new Set<CandidateBox>();
    for (const c of allCandidates) {
      if (c.match.kind === 'match' && !isCompositeSwallowingNonTarget(c)) {
        keptSet.add(c);
      }
    }

    // Pairwise collinear occlusion & tight stacked-line concatenation for split/partially blocked titles
    const pairPool = allCandidates.filter(
      (c) => !keptSet.has(c) && !c.isVertical && c.recText.trim().length >= 2
    );
    for (let i = 0; i < pairPool.length; i++) {
      const a = pairPool[i];
      for (let j = i + 1; j < pairPool.length; j++) {
        const b = pairPool[j];
        if (keptSet.has(a) && keptSet.has(b)) continue;

        const maxH = Math.max(a.bh, b.bh);
        const minH = Math.min(a.bh, b.bh);
        if (minH / maxH < 0.45) continue;

        // Collinear horizontally split across an occluder (e.g., "DRAC" + [head] + "ULA")
        const yOv = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + 1;
        const left = a.minX <= b.minX ? a : b;
        const right = left === a ? b : a;
        const gapX = right.minX - left.maxX;
        // DBNet shrinks height to ~40% of glyph height, so a foreground occluder can span ~6x shrunk height
        const isCollinearSplit = yOv >= 0.4 * minH && gapX > 0 && gapX <= 6.2 * maxH;

        // Tight vertically stacked split word (e.g., "FRANKEN-" / "STEIN")
        const xOv = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) + 1;
        const top = a.minY <= b.minY ? a : b;
        const bottom = top === a ? b : a;
        const gapY = bottom.minY - top.maxY;
        const isStackedSplit = xOv > 0 && gapY >= 0 && gapY <= 1.2 * maxH;

        if (!isCollinearSplit && !isStackedSplit) continue;

        const first = isCollinearSplit ? left : top;
        const second = isCollinearSplit ? right : bottom;
        const avgConf = Math.max(0.65, (first.recConf + second.recConf) * 0.5);
        const joinedNoSpace = `${first.recText.replace(/[-–—]+$/, '')}${second.recText}`;
        const joinedSpaced = `${first.recText} ${second.recText}`;
        const mJoin = matchOcrToTarget(joinedNoSpace, avgConf, targetText);
        const mSpaced = matchOcrToTarget(joinedSpaced, avgConf, targetText);
        const bestPair = mJoin.kind === 'match' ? mJoin : mSpaced.kind === 'match' ? mSpaced : null;
        if (bestPair && !isCompositeSwallowingNonTarget(first) && !isCompositeSwallowingNonTarget(second)) {
          first.match = bestPair;
          second.match = bestPair;
          registerMatchCoverage(bestPair);
          keptSet.add(first);
          keptSet.add(second);
        }
      }
    }

    // 2-pass transitive stopword promotion for multi-line titles ("IN THE" / "AEROPLANE" / "OVER THE" / "SEA")
    for (let pass = 0; pass < 2; pass++) {
      const currentKept = Array.from(keptSet);
      for (const c of allCandidates) {
        if (keptSet.has(c) || c.match.kind !== 'stopword-only') continue;
        const isNearMatch = currentKept.some((m) => {
          const xOv = Math.min(m.maxX, c.maxX) - Math.max(m.minX, c.minX) + 1;
          const yOv = Math.min(m.maxY, c.maxY) - Math.max(m.minY, c.minY) + 1;
          const gapY = Math.max(c.minY - m.maxY, m.minY - c.maxY, 0);
          const gapX = Math.max(c.minX - m.maxX, m.minX - c.maxX, 0);
          const maxH = Math.max(m.bh, c.bh);
          const minH = Math.min(m.bh, c.bh);
          const compatibleScale = minH / maxH >= 0.25;
          return (
            compatibleScale &&
            ((xOv > -maxH && gapY <= 2.2 * maxH) || (yOv > 0 && gapX <= 2.2 * maxH))
          );
        });
        if (isNearMatch) {
          keptSet.add(c);
        }
      }
    }

    const matchedList = Array.from(keptSet);

    // Promote tiny unreadable fragments immediately collinear on the same baseline as a matched box
    // Never promote vertical sideways OCR fragments or fragments overlapping any verified non-target (e.g., author/artist)
    for (const c of allCandidates) {
      if (keptSet.has(c) || c.match.kind !== 'unreadable') continue;
      if (c.isVertical || c.orientedBox) continue;
      const cleanLen = c.recText.replace(/[^a-z0-9]/gi, '').length;
      if (cleanLen === 0 || cleanLen > 2 || c.recConf >= 0.45) continue;
      const overlapsNonTarget = allCandidates.some(
        (nt) => nt.match.kind === 'non-target' && computeBoxCoverageOfNew(nt, c) >= 0.35
      );
      if (overlapsNonTarget) continue;

      const isCollinear = matchedList.some((m) => {
        if (m.orientedBox) return false;
        const maxH = Math.max(m.bh, c.bh);
        const minH = Math.min(m.bh, c.bh);
        if (minH / maxH < 0.45) return false;
        const yOv = Math.min(m.maxY, c.maxY) - Math.max(m.minY, c.minY) + 1;
        const gapX = Math.max(c.minX - m.maxX, m.minX - c.maxX, 0);
        return yOv >= 0.45 * minH && gapX <= 1.2 * maxH;
      });
      if (isCollinear) {
        keptSet.add(c);
      }
    }

    // Conservative safety net ONLY when zero target text matched anywhere on the cover
    let usedUnreadableFallback = false;
    if (keptSet.size === 0) {
      const fallbackCandidates = allCandidates
        .filter((c) => {
          if (keptSet.has(c) || c.match.kind !== 'unreadable') return false;
          const longSide = Math.max(c.bw, c.bh);
          const shortSide = Math.max(1, Math.min(c.bw, c.bh));
          return (
            c.meanP >= 0.82 &&
            c.maxP >= 0.96 &&
            longSide >= shortSide * 2.2 &&
            c.area >= 140
          );
        })
        .sort((a, b) => b.area * b.meanP - a.area * a.meanP);

      for (const fb of fallbackCandidates.slice(0, 2)) {
        const overlapsNonTarget = allCandidates.some(
          (nt) =>
            nt.match.kind === 'non-target' &&
            (computeBoxCoverageOfNew(nt, fb) >= 0.4 || computeBoxCoverageOfNew(fb, nt) >= 0.4)
        );
        if (!overlapsNonTarget) {
          keptSet.add(fb);
          usedUnreadableFallback = true;
        }
      }
    }

    const finalKept = Array.from(keptSet);
    const finalNonTargets = allCandidates.filter((c) => c.match.kind === 'non-target');
    paintFinalSurgicalMask(dilatedMask, maskW, maskH, finalKept, finalNonTargets);

    for (const c of allCandidates) {
      if (keptSet.has(c)) {
        if (c.recText) matchedTexts.push(c.recText);
      } else if (c.recText && (c.match.kind === 'non-target' || c.recConf >= 0.55)) {
        rejectedTexts.push(c.recText);
      }
    }

    // Compute calibrated confidence [0..1] for strict uncertainty gating
    const directlyMatched = finalKept.filter((c) => c.match.kind === 'match');
    const covSatisfiedFinal = isCoverageSatisfied();
    const minFinalUnreadableArea = covSatisfiedFinal
      ? Math.max(180, Math.round(maskW * maskH * 0.0045))
      : Math.max(90, Math.round(maskW * maskH * 0.002));
    const confidentNonTargets = allCandidates.filter(
      (nt) => nt.match.kind === 'non-target' && nt.recConf >= 0.68
    );
    const hasUnmaskedProminentUnreadable = allCandidates.some((c) => {
      if (c.match.kind !== 'unreadable') return false;
      if (!PRIMARY_UNREADABLE_PASSES.has(c.sourcePass)) return false;
      if (c.area < minFinalUnreadableArea || c.meanP < 0.68 || c.maxP < 0.9) return false;
      if (Math.max(c.bw, c.bh) < Math.min(c.bw, c.bh) * 1.5) return false;
      if (covSatisfiedFinal && Math.min(c.bw, c.bh) < 12) return false;
      if (getMaskCoverageForBox(dilatedMask, maskW, maskH, c) >= 0.45) return false;
      const coveredByNonTarget = confidentNonTargets.some(
        (nt) => computeBoxCoverageOfNew(nt, c) >= 0.5
      );
      return !coveredByNonTarget;
    });
    const { regionCount, maskedPixels } = countMaskRegions(dilatedMask, maskW, maskH);
    const maskedAreaRatio = maskedPixels / Math.max(1, maskW * maskH);

    let titleConfidence = 0;
    const requiresVisibleTitle =
      targetText.category === 'movies' || targetText.category === 'books';
    if (usedUnreadableFallback) {
      titleConfidence = 0.2;
    } else if (allCandidates.length === 0) {
      if (requiresVisibleTitle) {
        titleConfidence = 0.25;
      } else {
        const heuristicCheck = detectHeuristicGlyphBoxes(rgba, srcW, srcH, maskW, maskH);
        const hasHighConfHeuristic = heuristicCheck.some((hb) => hb.highConfidenceBlock);
        titleConfidence = hasHighConfHeuristic ? 0.3 : 0.9;
      }
    } else if (directlyMatched.length === 0) {
      if (requiresVisibleTitle) {
        titleConfidence = 0.25;
      } else {
        const hasUnreadable = allCandidates.some(
          (c) => c.match.kind === 'unreadable' && c.area >= 45 && c.maxP >= 0.72
        );
        const allCleanNonTarget = allCandidates.every(
          (c) => c.match.kind === 'non-target' && c.recConf >= 0.74
        );
        titleConfidence = allCleanNonTarget && !hasUnreadable ? 0.9 : 0.25;
      }
    } else {
      let sumCert = 0;
      let minCert = 1;
      for (const m of directlyMatched) {
        const cert = clamp(0.55 * clamp(m.recConf, 0, 1) + 0.45 * clamp(m.match.matchScore, 0, 1), 0, 1);
        sumCert += cert;
        if (cert < minCert) minCert = cert;
      }
      const meanCert = sumCert / directlyMatched.length;
      titleConfidence = Math.min(meanCert, minCert + 0.12);
      if (!isTitleSatisfied() || hasUnmaskedProminentUnreadable || maskedAreaRatio > 0.42) {
        titleConfidence = Math.min(titleConfidence, 0.35);
      }
    }

    return {
      mode: 'selective',
      maskWidth: maskW,
      maskHeight: maskH,
      mask: dilatedMask,
      regionCount,
      maskedAreaRatio,
      usedNeuralDetector: true,
      usedTextRecognizer,
      titleConfidence,
      isCoverSafeToUse: titleConfidence >= 0.62,
      matchedTexts: Array.from(new Set(matchedTexts)),
      rejectedTexts: Array.from(new Set(rejectedTexts)),
    };
  }

  // Fallback non-neural heuristic path
  const heuristicBoxes = detectHeuristicGlyphBoxes(rgba, srcW, srcH, maskW, maskH);
  for (const box of heuristicBoxes) {
    paintRoundedRect(dilatedMask, maskW, maskH, box.minX, box.maxX, box.minY, box.maxY, box.pad, box.pad);
  }

  const { regionCount, maskedPixels } = countMaskRegions(dilatedMask, maskW, maskH);
  if (regionCount === 0) {
    const bandedMask = createBandedTitleFallbackMask(maskW, maskH);
    const bandedStats = countMaskRegions(bandedMask, maskW, maskH);
    return {
      mode: 'fallback-banded',
      maskWidth: maskW,
      maskHeight: maskH,
      mask: bandedMask,
      regionCount: bandedStats.regionCount,
      maskedAreaRatio: bandedStats.maskedPixels / Math.max(1, maskW * maskH),
      usedNeuralDetector: false,
      titleConfidence: 0,
      isCoverSafeToUse: false,
    };
  }

  return {
    mode: 'selective',
    maskWidth: maskW,
    maskHeight: maskH,
    mask: dilatedMask,
    regionCount,
    maskedAreaRatio: maskedPixels / Math.max(1, maskW * maskH),
    usedNeuralDetector: false,
    titleConfidence: 0.35,
    isCoverSafeToUse: false,
  };
}
