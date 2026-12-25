import React, { useEffect, useRef, useState } from 'react';
import {
  type CoverTargetText,
  getCachedCoverTextMask,
  renderScannedCoverToCanvas,
  scanCoverFromImageElement,
} from '../services/coverTextScanner';

interface PixelCoverProps {
  imageUrl: string;
  altText: string;
  category?: 'music' | 'books' | 'movies' | 'art';
  targetTitle?: string;
  targetCreator?: string;
  altTitles?: string[];
  altCreators?: string[];
  className?: string;
  pixelWidth?: number; // target horizontal pixel resolution for fallback mode
  placeholderIcon?: string;
  placeholderBgClass?: string;
}

const PixelCoverInner: React.FC<PixelCoverProps> = ({
  imageUrl,
  altText,
  category,
  targetTitle,
  targetCreator,
  altTitles,
  altCreators,
  className = '',
  pixelWidth = 34,
  placeholderIcon = '📖',
  placeholderBgClass = 'bg-[#1f0f07]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [renderMode, setRenderMode] = useState<'selective' | 'pixelated' | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const hasError = !imageUrl || loadFailed;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageUrl) return;

    const controller = new AbortController();
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const target: CoverTargetText | undefined =
      targetTitle || targetCreator
        ? {
            title: targetTitle || altText,
            creator: targetCreator || '',
            ...(category ? { category } : {}),
            ...(altTitles ? { altTitles } : {}),
            ...(altCreators ? { altCreators } : {}),
          }
        : undefined;

    img.onload = () => {
      if (controller.signal.aborted) return;

      const finishDraw = (scanResult: NonNullable<ReturnType<typeof getCachedCoverTextMask>>) => {
        if (controller.signal.aborted) return;
        const targetCanvas = canvasRef.current;
        if (!targetCanvas) return;
        const mode = renderScannedCoverToCanvas(targetCanvas, img, scanResult, pixelWidth);
        setRenderMode(mode);
      };

      const cached = getCachedCoverTextMask(imageUrl, target);
      if (cached) {
        finishDraw(cached);
        return;
      }

      void scanCoverFromImageElement(img, imageUrl, 'high', target).then(
        (scanResult) => finishDraw(scanResult),
        () => {
          if (!controller.signal.aborted) {
            setLoadFailed(true);
          }
        }
      );
    };

    img.onerror = () => {
      if (!controller.signal.aborted) {
        setLoadFailed(true);
      }
    };

    img.src = imageUrl;

    return () => {
      controller.abort();
    };
  }, [imageUrl, pixelWidth, altText, category, targetTitle, targetCreator, altTitles, altCreators]);

  const isCanvasDrawn = renderMode !== null && !hasError;

  return (
    <div className={`relative w-full h-full overflow-hidden select-none flex items-center justify-center ${className}`}>
      {/* 1. Loading Shimmer (prevents unmasked cover flash) */}
      {!isCanvasDrawn && !hasError && (
        <div className={`absolute inset-0 ${placeholderBgClass} rounded flex flex-col items-center justify-center gap-2.5 px-6`}>
          <span className="text-2xl opacity-70 animate-pulse">{placeholderIcon}</span>
          <div className="w-2/3 max-w-[140px] bg-[#140a05] rounded-full h-1.5 border border-[#804a23]/80 pixel-progress-indeterminate" />
        </div>
      )}

      {/* 2. Selectively Text-Blurred Canvas (or Pixelated Safety Fallback) */}
      <canvas
        ref={canvasRef}
        className={`w-full h-full object-contain pointer-events-none select-none transition-opacity duration-200 ${
          isCanvasDrawn ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          imageRendering: renderMode === 'pixelated' ? 'pixelated' : 'auto',
        }}
      />

      {/* 3. Banded Frosted Fallback (only if CORS/network blocks canvas pixel read — never blurs whole image) */}
      {hasError && imageUrl && !isCanvasDrawn && (
        <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
          <img
            src={imageUrl}
            alt={altText}
            decoding="async"
            className="w-full h-full object-contain pointer-events-none select-none"
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[24%] bg-black/25 backdrop-blur-md" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[16%] bg-black/25 backdrop-blur-md" />
        </div>
      )}
    </div>
  );
};

export const PixelCover: React.FC<PixelCoverProps> = (props) => (
  <PixelCoverInner
    key={`${props.imageUrl}::${props.targetTitle || ''}::${props.targetCreator || ''}::${props.pixelWidth ?? 34}`}
    {...props}
  />
);
