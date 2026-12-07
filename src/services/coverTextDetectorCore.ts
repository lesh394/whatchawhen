export interface CoverTextMaskResult {
  mode: 'selective' | 'fallback-full';
  maskWidth: number;
  maskHeight: number;
  mask?: Uint8Array;
  regionCount: number;
  maskedAreaRatio: number;
  usedNeuralDetector: boolean;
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

interface ProbComponent {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  bw: number;
  bh: number;
  area: number;
  pad: number;
  pixels: number[];
  boundaryPixels: number[];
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

/**
 * Backup connected-glyph text line detector for high-contrast block display titles
 * mapped cleanly to (dstW, dstH) coordinates.
 */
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

    // Split only if there's an unusually huge horizontal gap (> 3.2 * avgBh) inside candidate row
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

  // Merge duplicate/overlapping heuristic line boxes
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
    Math.round(basePad * 0.65),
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

function paintRoundedBox(
  mask: Uint8Array,
  w: number,
  h: number,
  box: HeuristicTextBox
): void {
  paintRoundedRect(mask, w, h, box.minX, box.maxX, box.minY, box.maxY, box.pad, box.pad);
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

/**
 * Pure multi-scale DBNet + connected-glyph text region mask detector.
 * Returns either a binary mask (mode: 'selective') or 'fallback-full' if neither
 * the neural detector nor heuristic typography analysis could verify cover text safely.
 */
export async function detectCoverTextMaskCore(
  rgba: Uint8Array | Uint8ClampedArray,
  srcW: number,
  srcH: number,
  runDbNet?: DbNetRunner
): Promise<CoverTextMaskResult> {
  const fineSize = computeDbNetTargetSize(srcW, srcH, 448, 2.0);
  const maskW = fineSize.width;
  const maskH = fineSize.height;

  let fusedProb: Float32Array | null = null;
  let usedNeuralDetector = false;

  if (runDbNet) {
    try {
      const fineRgba = resizeRgbaBilinear(rgba, srcW, srcH, maskW, maskH);
      const fineTensor = rgbaToPaddleBgrChw(fineRgba, maskW, maskH);
      const probFine = await runDbNet(fineTensor, maskH, maskW);

      if (probFine && probFine.length >= maskW * maskH) {
        fusedProb = new Float32Array(probFine.subarray(0, maskW * maskH));
        usedNeuralDetector = true;

        const maxDim = Math.max(maskW, maskH);
        const total = maskW * maskH;

        const fuseCoarsePass = async (targetSide: number, weight: number) => {
          const size = computeDbNetTargetSize(srcW, srcH, targetSide, 1.0);
          if (size.width === maskW && size.height === maskH) return;
          const resized = resizeRgbaBilinear(rgba, srcW, srcH, size.width, size.height);
          const tensor = rgbaToPaddleBgrChw(resized, size.width, size.height);
          const prob = await runDbNet(tensor, size.height, size.width);
          if (prob && prob.length >= size.width * size.height) {
            const upsampled = upsampleProbBilinear(prob, size.width, size.height, maskW, maskH);
            for (let i = 0; i < total; i++) {
              const v = upsampled[i] * weight;
              if (v > fusedProb![i]) {
                fusedProb![i] = v;
              }
            }
          }
        };

        // Medium-coarse pass captures mid/large cover display headlines
        if (maxDim > 256) {
          await fuseCoarsePass(224, 0.95);
        }
        // Super-coarse pass captures massive billboard titles & stylized 3D rock/metal band logos
        if (maxDim > 160) {
          await fuseCoarsePass(128, 0.92);
        }
      }
    } catch {
      fusedProb = null;
      usedNeuralDetector = false;
    }
  }

  const dilatedMask = new Uint8Array(maskW * maskH);
  const keptComponents: ProbComponent[] = [];

  if (usedNeuralDetector && fusedProb) {
    const BIN_THRESH = 0.17;
    const total = maskW * maskH;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    const maxPadAllowed = Math.max(10, Math.round(Math.max(maskW, maskH) * 0.095));

    for (let i = 0; i < total; i++) {
      if (fusedProb[i] < BIN_THRESH || visited[i] !== 0) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      visited[i] = 1;

      const compPixels: number[] = [];
      const boundaryPixels: number[] = [];
      let minX = maskW;
      let maxX = 0;
      let minY = maskH;
      let maxY = 0;
      let sumProb = 0;
      let maxProb = 0;
      let perimeter = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % maskW;
        const cy = (cur - cx) / maskW;
        const pVal = fusedProb[cur];

        compPixels.push(cur);
        sumProb += pVal;
        if (pVal > maxProb) maxProb = pVal;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (
          cx === 0 ||
          cx === maskW - 1 ||
          cy === 0 ||
          cy === maskH - 1 ||
          fusedProb[cur - 1] < BIN_THRESH ||
          fusedProb[cur + 1] < BIN_THRESH ||
          fusedProb[cur - maskW] < BIN_THRESH ||
          fusedProb[cur + maskW] < BIN_THRESH
        ) {
          perimeter++;
          boundaryPixels.push(cur);
        }

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= maskH) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= maskW) continue;
            const ni = ny * maskW + nx;
            if (fusedProb[ni] >= BIN_THRESH && visited[ni] === 0) {
              visited[ni] = 1;
              queue[tail++] = ni;
            }
          }
        }
      }

      const area = compPixels.length;
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const meanProb = sumProb / Math.max(1, area);

      const meetsThresholds =
        area >= 8 &&
        Math.max(bw, bh) >= 5 &&
        Math.min(bw, bh) >= 2 &&
        ((meanProb >= 0.25 && maxProb >= 0.38) || (area >= 40 && meanProb >= 0.21 && maxProb >= 0.33));

      if (!meetsThresholds) continue;

      const thickness = clamp(
        Math.round(((2 * area) / Math.max(1, perimeter)) * 2.1),
        4,
        Math.min(bw, bh) + 4
      );
      const pad = clamp(Math.round(thickness * 0.95 + 5), 7, maxPadAllowed);

      for (const px of compPixels) {
        dilatedMask[px] = 1;
      }

      const bPixels = [...boundaryPixels];
      // Add subtle horizontal end-caps for wide word segments so terminal strokes don't peek out
      if (bw >= bh * 1.15) {
        const capW = Math.round(pad * 0.75);
        if (capW > 0) {
          const capY0 = minY + Math.floor(bh * 0.12);
          const capY1 = maxY - Math.floor(bh * 0.12);
          const leftCapX = Math.max(0, minX - capW);
          const rightCapX = Math.min(maskW - 1, maxX + capW);
          for (let y = capY0; y <= capY1; y++) {
            bPixels.push(y * maskW + leftCapX);
            bPixels.push(y * maskW + rightCapX);
            for (let x = leftCapX; x <= minX; x++) {
              dilatedMask[y * maskW + x] = 1;
            }
            for (let x = maxX; x <= rightCapX; x++) {
              dilatedMask[y * maskW + x] = 1;
            }
          }
        }
      }

      keptComponents.push({
        minX,
        maxX,
        minY,
        maxY,
        bw,
        bh,
        area,
        pad,
        pixels: compPixels,
        boundaryPixels: bPixels,
      });
    }

    const stampDisc = createDiscStamper(dilatedMask, maskW, maskH);

    const isBarEligible = (c: ProbComponent) => {
      const boxFill = c.area / Math.max(1, c.bw * c.bh);
      return (
        c.bw >= c.bh * 1.15 ||
        boxFill >= 0.26 ||
        (c.bh >= c.bw * 1.8 && boxFill >= 0.24)
      );
    };

    // Bridge collinear horizontal word gaps BEFORE morphological disc dilation & union collinear line bars
    const sorted = [...keptComponents].sort((a, b) => a.minX - b.minX);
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
      const cyA = (a.minY + a.maxY) * 0.5;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        const gapX = b.minX - a.maxX;
        if (gapX <= 0) continue;

        const maxH = Math.max(a.bh, b.bh);
        if (gapX > 4.5 * maxH) break;

        const minH = Math.min(a.bh, b.bh);
        if (minH / maxH < 0.38) continue;

        const yOv = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + 1;
        const cyB = (b.minY + b.maxY) * 0.5;
        const cyDelta = Math.abs(cyA - cyB);
        if (yOv < 0.35 * minH && cyDelta > 0.48 * maxH) continue;

        const maxAllowedGap =
          yOv >= 0.65 * minH &&
          cyDelta <= 0.25 * maxH &&
          minH / maxH >= 0.6 &&
          (a.bw >= a.bh * 2.0 || b.bw >= b.bh * 2.0)
            ? 4.5 * maxH
            : 2.4 * maxH;
        if (gapX > maxAllowedGap) continue;

        if (isBarEligible(a) && isBarEligible(b)) {
          const rA = findRoot(i);
          const rB = findRoot(j);
          if (rA !== rB) parent[rB] = rA;
        }

        const bridgePad = Math.max(a.pad, b.pad);
        let bridgeY0 = Math.max(a.minY, b.minY);
        let bridgeY1 = Math.min(a.maxY, b.maxY);
        if (bridgeY0 > bridgeY1) {
          const midY = Math.round((cyA + cyB) * 0.5);
          bridgeY0 = Math.max(0, midY - Math.floor(minH * 0.35));
          bridgeY1 = Math.min(maskH - 1, midY + Math.floor(minH * 0.35));
        }

        const startX = clamp(a.maxX, 0, maskW - 1);
        const endX = clamp(b.minX, 0, maskW - 1);
        for (let y = bridgeY0; y <= bridgeY1; y++) {
          for (let x = startX; x <= endX; x++) {
            dilatedMask[y * maskW + x] = 1;
          }
        }
        for (let x = startX; x <= endX; x += Math.max(1, Math.floor(bridgePad * 0.4))) {
          stampDisc(x, bridgeY0, bridgePad + 1);
          if (bridgeY1 !== bridgeY0) {
            stampDisc(x, bridgeY1, bridgePad + 1);
          }
        }
        stampDisc(endX, bridgeY0, bridgePad + 1);
        stampDisc(endX, bridgeY1, bridgePad + 1);
      }
    }

    // Paint full-corner padded rounded rectangles for horizontal/vertical word bars & collinear line groups
    const lineGroups = new Map<
      number,
      { minX: number; maxX: number; minY: number; maxY: number; pad: number; count: number }
    >();
    const maxPadXAllowed = Math.round(maskW * 0.11);

    for (let i = 0; i < sorted.length; i++) {
      const comp = sorted[i];
      if (!isBarEligible(comp)) continue;

      const padX =
        comp.bw >= comp.bh * 1.2
          ? clamp(Math.round(comp.pad * 1.2 + comp.bw * 0.035), 8, maxPadXAllowed)
          : comp.pad;
      paintRoundedRect(
        dilatedMask,
        maskW,
        maskH,
        comp.minX,
        comp.maxX,
        comp.minY,
        comp.maxY,
        padX,
        comp.pad
      );

      const root = findRoot(i);
      const grp = lineGroups.get(root);
      if (!grp) {
        lineGroups.set(root, {
          minX: comp.minX,
          maxX: comp.maxX,
          minY: comp.minY,
          maxY: comp.maxY,
          pad: comp.pad,
          count: 1,
        });
      } else {
        grp.minX = Math.min(grp.minX, comp.minX);
        grp.maxX = Math.max(grp.maxX, comp.maxX);
        grp.minY = Math.min(grp.minY, comp.minY);
        grp.maxY = Math.max(grp.maxY, comp.maxY);
        grp.pad = Math.max(grp.pad, comp.pad);
        grp.count += 1;
      }
    }

    for (const grp of lineGroups.values()) {
      if (grp.count < 2) continue;
      const gBw = grp.maxX - grp.minX + 1;
      const gBh = grp.maxY - grp.minY + 1;
      const padX =
        gBw >= gBh * 1.2
          ? clamp(Math.round(grp.pad * 1.2 + gBw * 0.035), 8, maxPadXAllowed)
          : grp.pad;
      paintRoundedRect(dilatedMask, maskW, maskH, grp.minX, grp.maxX, grp.minY, grp.maxY, padX, grp.pad);
    }

    // Morphological disc dilation around every component boundary (preserves curved/arched contour softness)
    for (const comp of keptComponents) {
      const r = comp.pad + 1;
      for (const bIdx of comp.boundaryPixels) {
        const bx = bIdx % maskW;
        const by = (bIdx - bx) / maskW;
        stampDisc(bx, by, r);
      }
    }
  }

  // Backup connected-glyph text line detection
  const heuristicBoxes = detectHeuristicGlyphBoxes(rgba, srcW, srcH, maskW, maskH);
  if (usedNeuralDetector) {
    for (const box of heuristicBoxes) {
      if (box.highConfidenceBlock) {
        paintRoundedBox(dilatedMask, maskW, maskH, box);
      }
    }
  } else {
    for (const box of heuristicBoxes) {
      paintRoundedBox(dilatedMask, maskW, maskH, box);
    }
  }

  const { regionCount, maskedPixels } = countMaskRegions(dilatedMask, maskW, maskH);

  if (!usedNeuralDetector && regionCount === 0) {
    return {
      mode: 'fallback-full',
      maskWidth: maskW,
      maskHeight: maskH,
      regionCount: 0,
      maskedAreaRatio: 1,
      usedNeuralDetector: false,
    };
  }

  return {
    mode: 'selective',
    maskWidth: maskW,
    maskHeight: maskH,
    mask: dilatedMask,
    regionCount,
    maskedAreaRatio: maskedPixels / Math.max(1, maskW * maskH),
    usedNeuralDetector,
  };
}
