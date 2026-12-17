import { CulturalItem } from '../types';
import {
  type CoverTargetText,
  type CoverTextMaskResult,
  detectCoverTextMaskCore,
} from './coverTextDetectorCore';

export type { CoverTargetText, CoverTextMaskResult };

interface WorkerResponseMessage {
  type: 'warmup-done' | 'scan-done' | 'error';
  id: number;
  ok?: boolean;
  result?: CoverTextMaskResult;
  error?: string;
}

const MAX_CACHE_ENTRIES = 120;
const SCAN_INPUT_MAX_SIDE = 448;
const IMAGE_LOAD_TIMEOUT_MS = 7000;
const COLD_WORKER_TIMEOUT_MS = 30000;
const WARM_WORKER_TIMEOUT_MS = 12000;

function buildMaskCacheKey(imageUrl: string, target?: CoverTargetText): string {
  if (!target || (!target.title && !target.creator)) return imageUrl;
  return `${imageUrl}::${target.title.trim().toLowerCase()}::${target.creator.trim().toLowerCase()}`;
}

const maskCache = new Map<string, CoverTextMaskResult>();
const inflightScans = new Map<string, Promise<CoverTextMaskResult>>();

let scannerWorker: Worker | null = null;
let workerCrashCount = 0;
let workerFailed = false;
let isWorkerWarmed = false;
let warmupStarted = false;
let nextMsgId = 1;

const pendingRequests = new Map<
  number,
  {
    resolve: (res: WorkerResponseMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function getAppBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    const base = import.meta.env.BASE_URL || '/';
    return new URL(base, window.location.origin).href;
  }
  return '/';
}

function getCachedMaskEntry(cacheKey: string): CoverTextMaskResult | undefined {
  const existing = maskCache.get(cacheKey);
  if (!existing) return undefined;
  maskCache.delete(cacheKey);
  maskCache.set(cacheKey, existing);
  return existing;
}

function setCachedMaskEntry(cacheKey: string, result: CoverTextMaskResult): void {
  if (maskCache.has(cacheKey)) {
    maskCache.delete(cacheKey);
  }
  while (maskCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = maskCache.keys().next().value;
    if (oldestKey === undefined) break;
    maskCache.delete(oldestKey);
  }
  maskCache.set(cacheKey, result);
}

function ensureWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (scannerWorker) return scannerWorker;

  try {
    const worker = new Worker(new URL('./coverTextScanner.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<WorkerResponseMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== 'number') return;
      const pending = pendingRequests.get(msg.id);
      if (!pending) return;
      pendingRequests.delete(msg.id);
      clearTimeout(pending.timer);
      if (msg.type === 'warmup-done' && msg.ok) {
        isWorkerWarmed = true;
      }
      pending.resolve(msg);
    };

    worker.onerror = () => {
      workerCrashCount += 1;
      workerFailed = workerCrashCount >= 2;
      warmupStarted = false;
      isWorkerWarmed = false;
      for (const [id, pending] of pendingRequests.entries()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('Cover text scanner worker failed.'));
        pendingRequests.delete(id);
      }
      scannerWorker?.terminate();
      scannerWorker = null;
    };

    scannerWorker = worker;
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export function prewarmCoverTextScanner(): void {
  if (warmupStarted || workerFailed || typeof document === 'undefined') return;
  const worker = ensureWorker();
  if (!worker) return;
  warmupStarted = true;

  const id = nextMsgId++;
  const timer = setTimeout(() => {
    pendingRequests.delete(id);
  }, COLD_WORKER_TIMEOUT_MS + 2000);

  pendingRequests.set(id, {
    resolve: (msg) => {
      if (msg.type === 'warmup-done' && msg.ok) {
        isWorkerWarmed = true;
      }
    },
    reject: () => {},
    timer,
  });

  worker.postMessage({
    type: 'warmup',
    id,
    baseUrl: getAppBaseUrl(),
  });
}

if (typeof window !== 'undefined' && typeof Worker !== 'undefined') {
  setTimeout(() => prewarmCoverTextScanner(), 40);
}

export function getCachedCoverTextMask(
  imageUrl: string,
  target?: CoverTargetText
): CoverTextMaskResult | undefined {
  if (!imageUrl) return undefined;
  return getCachedMaskEntry(buildMaskCacheKey(imageUrl, target));
}

function makeFallbackResult(): CoverTextMaskResult {
  return {
    mode: 'fallback-full',
    maskWidth: 34,
    maskHeight: 34,
    regionCount: 0,
    maskedAreaRatio: 1,
    usedNeuralDetector: false,
    titleConfidence: 0,
    isCoverSafeToUse: false,
  };
}

function runWorkerScan(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  priority: 'high' | 'low',
  target?: CoverTargetText
): Promise<CoverTextMaskResult> {
  const worker = ensureWorker();
  if (!worker) {
    return detectCoverTextMaskCore(rgba, width, height, undefined);
  }

  // Keep a separate buffer for worker transfer so emergency fallback retains intact pixels
  const transferCopy = new Uint8ClampedArray(rgba);
  const id = nextMsgId++;
  const timeoutMs = isWorkerWarmed ? WARM_WORKER_TIMEOUT_MS : COLD_WORKER_TIMEOUT_MS;

  return new Promise<CoverTextMaskResult>((resolve) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id);
      void detectCoverTextMaskCore(rgba, width, height, undefined).then(resolve, () =>
        resolve(makeFallbackResult())
      );
    }, timeoutMs);

    pendingRequests.set(id, {
      resolve: (msg) => {
        if (msg.type === 'scan-done' && msg.result) {
          isWorkerWarmed = isWorkerWarmed || msg.result.usedNeuralDetector;
          resolve(msg.result);
        } else {
          void detectCoverTextMaskCore(rgba, width, height, undefined).then(resolve, () =>
            resolve(makeFallbackResult())
          );
        }
      },
      reject: () => {
        void detectCoverTextMaskCore(rgba, width, height, undefined).then(resolve, () =>
          resolve(makeFallbackResult())
        );
      },
      timer,
    });

    try {
      worker.postMessage(
        {
          type: 'scan',
          id,
          baseUrl: getAppBaseUrl(),
          priority,
          width,
          height,
          rgbaBuffer: transferCopy.buffer,
          ...(target ? { target } : {}),
        },
        [transferCopy.buffer]
      );
    } catch {
      clearTimeout(timer);
      pendingRequests.delete(id);
      void detectCoverTextMaskCore(rgba, width, height, undefined).then(resolve, () =>
        resolve(makeFallbackResult())
      );
    }
  });
}

function extractScaledImageData(
  img: HTMLImageElement
): { width: number; height: number; data: Uint8ClampedArray } | null {
  const natW = img.naturalWidth || 0;
  const natH = img.naturalHeight || 0;
  if (natW < 16 || natH < 16 || typeof document === 'undefined') return null;

  const scale = Math.min(1, SCAN_INPUT_MAX_SIDE / Math.max(natW, natH));
  const w = Math.max(16, Math.round(natW * scale));
  const h = Math.max(16, Math.round(natH * scale));

  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    return {
      width: w,
      height: h,
      data: imgData.data,
    };
  } catch {
    return null;
  }
}

export async function scanCoverFromImageElement(
  img: HTMLImageElement,
  imageUrl: string,
  priority: 'high' | 'low' = 'high',
  target?: CoverTargetText
): Promise<CoverTextMaskResult> {
  if (!imageUrl) return makeFallbackResult();

  const cacheKey = buildMaskCacheKey(imageUrl, target);
  const cached = getCachedMaskEntry(cacheKey);
  if (cached) return cached;

  const existing = inflightScans.get(cacheKey);
  if (existing) return existing;

  const pixels = extractScaledImageData(img);
  if (!pixels) {
    return makeFallbackResult();
  }

  const job = runWorkerScan(pixels.data, pixels.width, pixels.height, priority, target)
    .then((res) => {
      if (res.usedNeuralDetector) {
        setCachedMaskEntry(cacheKey, res);
      }
      return res;
    })
    .finally(() => {
      inflightScans.delete(cacheKey);
    });

  inflightScans.set(cacheKey, job);
  return job;
}

export async function scanCoverTextByUrl(
  imageUrl: string,
  priority: 'high' | 'low' = 'low',
  target?: CoverTargetText
): Promise<CoverTextMaskResult> {
  if (!imageUrl || typeof document === 'undefined') {
    return makeFallbackResult();
  }

  const cacheKey = buildMaskCacheKey(imageUrl, target);
  const cached = getCachedMaskEntry(cacheKey);
  if (cached) return cached;

  const existing = inflightScans.get(cacheKey);
  if (existing) return existing;

  const job = new Promise<CoverTextMaskResult>((resolve) => {
    let settled = false;
    const finish = (val: CoverTextMaskResult, allowCache: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (allowCache && val.usedNeuralDetector) {
        setCachedMaskEntry(cacheKey, val);
      }
      resolve(val);
    };

    const timer = setTimeout(() => finish(makeFallbackResult(), false), IMAGE_LOAD_TIMEOUT_MS);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (settled) return;
      const pixels = extractScaledImageData(img);
      if (!pixels) {
        finish(makeFallbackResult(), false);
        return;
      }
      void runWorkerScan(pixels.data, pixels.width, pixels.height, priority, target).then(
        (res) => finish(res, true),
        () => finish(makeFallbackResult(), false)
      );
    };
    img.onerror = () => finish(makeFallbackResult(), false);
    img.src = imageUrl;
  }).finally(() => {
    inflightScans.delete(cacheKey);
  });

  inflightScans.set(cacheKey, job);
  return job;
}

export async function scanCoverForItem(
  item: CulturalItem | null | undefined,
  priority: 'high' | 'low' = 'high'
): Promise<CoverTextMaskResult | null> {
  if (!item || item.category === 'art' || !item.image || typeof document === 'undefined') {
    return null;
  }
  const target: CoverTargetText = {
    title: item.title,
    creator: item.creator,
    ...(item.altTitles ? { altTitles: item.altTitles } : {}),
    ...(item.altCreators ? { altCreators: item.altCreators } : {}),
  };
  return scanCoverTextByUrl(item.image, priority, target);
}

function createDiffusionGrid(
  img: HTMLImageElement,
  mask: Uint8Array,
  maskW: number,
  maskH: number,
  gridW: number,
  gridH: number
): { r: Float32Array; g: Float32Array; b: Float32Array } | null {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = gridW;
  sampleCanvas.height = gridH;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return null;

  sCtx.drawImage(img, 0, 0, gridW, gridH);
  const rgba = sCtx.getImageData(0, 0, gridW, gridH).data;

  const total = gridW * gridH;
  const maskedCell = new Uint8Array(total);
  const rGrid = new Float32Array(total);
  const gGrid = new Float32Array(total);
  const bGrid = new Float32Array(total);

  let unmaskedCount = 0;
  let unmaskedSumR = 0;
  let unmaskedSumG = 0;
  let unmaskedSumB = 0;
  let allSumR = 0;
  let allSumG = 0;
  let allSumB = 0;

  for (let gy = 0; gy < gridH; gy++) {
    const my0 = Math.floor((gy * maskH) / gridH);
    const my1 = Math.max(my0 + 1, Math.ceil(((gy + 1) * maskH) / gridH));
    for (let gx = 0; gx < gridW; gx++) {
      const mx0 = Math.floor((gx * maskW) / gridW);
      const mx1 = Math.max(mx0 + 1, Math.ceil(((gx + 1) * maskW) / gridW));

      let hit = 0;
      let count = 0;
      for (let my = my0; my < my1 && my < maskH; my++) {
        const mRow = my * maskW;
        for (let mx = mx0; mx < mx1 && mx < maskW; mx++) {
          if (mask[mRow + mx] !== 0) hit++;
          count++;
        }
      }

      const gi = gy * gridW + gx;
      const p = gi * 4;
      const cr = rgba[p];
      const cg = rgba[p + 1];
      const cb = rgba[p + 2];
      allSumR += cr;
      allSumG += cg;
      allSumB += cb;

      if (count > 0 && hit / count >= 0.22) {
        maskedCell[gi] = 1;
      } else {
        unmaskedCount++;
        unmaskedSumR += cr;
        unmaskedSumG += cg;
        unmaskedSumB += cb;
        rGrid[gi] = cr;
        gGrid[gi] = cg;
        bGrid[gi] = cb;
      }
    }
  }

  const meanR = unmaskedCount > 0 ? unmaskedSumR / unmaskedCount : allSumR / Math.max(1, total);
  const meanG = unmaskedCount > 0 ? unmaskedSumG / unmaskedCount : allSumG / Math.max(1, total);
  const meanB = unmaskedCount > 0 ? unmaskedSumB / unmaskedCount : allSumB / Math.max(1, total);

  for (let i = 0; i < total; i++) {
    if (maskedCell[i] === 1) {
      rGrid[i] = meanR;
      gGrid[i] = meanG;
      bGrid[i] = meanB;
    }
  }

  // Jacobi 4-neighbor Laplace relaxation diffuses outer artwork colors across masked text bands
  const nextR = new Float32Array(rGrid);
  const nextG = new Float32Array(gGrid);
  const nextB = new Float32Array(bGrid);

  for (let iter = 0; iter < 40; iter++) {
    for (let gy = 0; gy < gridH; gy++) {
      for (let gx = 0; gx < gridW; gx++) {
        const gi = gy * gridW + gx;
        if (maskedCell[gi] === 0) continue;

        let sr = 0;
        let sg = 0;
        let sb = 0;
        let neighbors = 0;

        if (gx > 0) {
          const ni = gi - 1;
          sr += rGrid[ni];
          sg += gGrid[ni];
          sb += bGrid[ni];
          neighbors++;
        }
        if (gx + 1 < gridW) {
          const ni = gi + 1;
          sr += rGrid[ni];
          sg += gGrid[ni];
          sb += bGrid[ni];
          neighbors++;
        }
        if (gy > 0) {
          const ni = gi - gridW;
          sr += rGrid[ni];
          sg += gGrid[ni];
          sb += bGrid[ni];
          neighbors++;
        }
        if (gy + 1 < gridH) {
          const ni = gi + gridW;
          sr += rGrid[ni];
          sg += gGrid[ni];
          sb += bGrid[ni];
          neighbors++;
        }

        if (neighbors > 0) {
          nextR[gi] = sr / neighbors;
          nextG[gi] = sg / neighbors;
          nextB[gi] = sb / neighbors;
        }
      }
    }
    rGrid.set(nextR);
    gGrid.set(nextG);
    bGrid.set(nextB);
  }

  return { r: rGrid, g: gGrid, b: bGrid };
}

/**
 * Renders an image safely to the target `<canvas>`:
 * - In `'fallback-full'` mode, downsamples the entire cover to `fallbackPixelWidth`.
 * - In `'selective'` mode, keeps cover artwork crisp at up to 480px width and composites
 *   a boundary-diffused frosted-pixel censored layer strictly over detected text masks.
 */
export function renderScannedCoverToCanvas(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  scan: CoverTextMaskResult,
  fallbackPixelWidth = 34
): 'selective' | 'pixelated' {
  const natW = Math.max(1, img.naturalWidth || 360);
  const natH = Math.max(1, img.naturalHeight || 360);
  const aspect = natH / natW;

  if (scan.mode === 'fallback-full') {
    const lowW = Math.max(8, fallbackPixelWidth);
    const lowH = Math.max(1, Math.round(lowW * aspect));
    canvas.width = lowW;
    canvas.height = lowH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, lowW, lowH);
    }
    return 'pixelated';
  }

  const dispW = Math.min(480, Math.max(240, natW));
  const dispH = Math.max(1, Math.round(dispW * aspect));
  canvas.width = dispW;
  canvas.height = dispH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return 'selective';

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, dispW, dispH);

  if (
    scan.regionCount <= 0 ||
    !scan.mask ||
    scan.mask.length < scan.maskWidth * scan.maskHeight
  ) {
    return 'selective';
  }

  const gridW = 48;
  const gridH = Math.max(24, Math.round(gridW * aspect));
  const diffused = createDiffusionGrid(img, scan.mask, scan.maskWidth, scan.maskHeight, gridW, gridH);

  const ultraW = 10;
  const ultraH = Math.max(6, Math.round(ultraW * aspect));
  const ultraCanvas = document.createElement('canvas');
  ultraCanvas.width = ultraW;
  ultraCanvas.height = ultraH;
  const uCtx = ultraCanvas.getContext('2d', { willReadFrequently: true });
  if (!diffused || !uCtx) return 'selective';

  uCtx.drawImage(img, 0, 0, ultraW, ultraH);
  const ultraRgba = uCtx.getImageData(0, 0, ultraW, ultraH).data;

  const mosW = 36;
  const mosH = Math.max(18, Math.round(mosW * aspect));
  const mosaicCanvas = document.createElement('canvas');
  mosaicCanvas.width = mosW;
  mosaicCanvas.height = mosH;
  const mCtx = mosaicCanvas.getContext('2d');
  if (!mCtx) return 'selective';

  const mosaicImg = mCtx.createImageData(mosW, mosH);
  const mData = mosaicImg.data;

  for (let my = 0; my < mosH; my++) {
    const gy = Math.min(gridH - 1, Math.floor(((my + 0.5) / mosH) * gridH));
    const uy = Math.min(ultraH - 1, Math.floor(((my + 0.5) / mosH) * ultraH));
    for (let mx = 0; mx < mosW; mx++) {
      const gx = Math.min(gridW - 1, Math.floor(((mx + 0.5) / mosW) * gridW));
      const ux = Math.min(ultraW - 1, Math.floor(((mx + 0.5) / mosW) * ultraW));

      const gi = gy * gridW + gx;
      const ui = (uy * ultraW + ux) * 4;
      const shimmer = ((mx * 7 + my * 13) % 5 - 2) * 2;

      const r = Math.max(0, Math.min(255, Math.round(diffused.r[gi] * 0.88 + ultraRgba[ui] * 0.12 + shimmer)));
      const g = Math.max(
        0,
        Math.min(255, Math.round(diffused.g[gi] * 0.88 + ultraRgba[ui + 1] * 0.12 + shimmer))
      );
      const b = Math.max(
        0,
        Math.min(255, Math.round(diffused.b[gi] * 0.88 + ultraRgba[ui + 2] * 0.12 + shimmer))
      );

      const di = (my * mosW + mx) * 4;
      mData[di] = r;
      mData[di + 1] = g;
      mData[di + 2] = b;
      mData[di + 3] = 255;
    }
  }
  mCtx.putImageData(mosaicImg, 0, 0);

  // Build silhouette-proof smooth frosted censored layer at full display resolution (zero ctx.filter dependency)
  const censoredCanvas = document.createElement('canvas');
  censoredCanvas.width = dispW;
  censoredCanvas.height = dispH;
  const cCtx = censoredCanvas.getContext('2d');
  if (!cCtx) return 'selective';

  cCtx.globalAlpha = 1;
  cCtx.imageSmoothingEnabled = true;
  cCtx.drawImage(mosaicCanvas, 0, 0, dispW, dispH);
  cCtx.globalAlpha = 0.15;
  cCtx.imageSmoothingEnabled = false;
  cCtx.drawImage(mosaicCanvas, 0, 0, dispW, dispH);

  // Build feathered opaque alpha mask so the core stays alpha=255 while outer rim softens smoothly
  const rawMaskCanvas = document.createElement('canvas');
  rawMaskCanvas.width = scan.maskWidth;
  rawMaskCanvas.height = scan.maskHeight;
  const rmCtx = rawMaskCanvas.getContext('2d');
  if (!rmCtx) return 'selective';

  const rmData = rmCtx.createImageData(scan.maskWidth, scan.maskHeight);
  const rmPixels = rmData.data;
  const totalMaskPx = scan.maskWidth * scan.maskHeight;
  for (let i = 0; i < totalMaskPx; i++) {
    const p = i * 4;
    rmPixels[p] = 255;
    rmPixels[p + 1] = 255;
    rmPixels[p + 2] = 255;
    rmPixels[p + 3] = scan.mask[i] ? 255 : 0;
  }
  rmCtx.putImageData(rmData, 0, 0);

  const softW = Math.max(24, Math.round(scan.maskWidth * 0.45));
  const softH = Math.max(24, Math.round(scan.maskHeight * 0.45));
  const softMaskCanvas = document.createElement('canvas');
  softMaskCanvas.width = softW;
  softMaskCanvas.height = softH;
  const smCtx = softMaskCanvas.getContext('2d');
  if (!smCtx) return 'selective';
  smCtx.imageSmoothingEnabled = true;
  smCtx.drawImage(rawMaskCanvas, 0, 0, softW, softH);

  const alphaMaskCanvas = document.createElement('canvas');
  alphaMaskCanvas.width = dispW;
  alphaMaskCanvas.height = dispH;
  const amCtx = alphaMaskCanvas.getContext('2d');
  if (!amCtx) return 'selective';
  amCtx.imageSmoothingEnabled = true;
  amCtx.drawImage(softMaskCanvas, 0, 0, dispW, dispH);
  amCtx.drawImage(rawMaskCanvas, 0, 0, dispW, dispH);

  cCtx.globalAlpha = 1;
  cCtx.imageSmoothingEnabled = true;
  cCtx.globalCompositeOperation = 'destination-in';
  cCtx.drawImage(alphaMaskCanvas, 0, 0, dispW, dispH);

  ctx.drawImage(censoredCanvas, 0, 0, dispW, dispH);
  return 'selective';
}
