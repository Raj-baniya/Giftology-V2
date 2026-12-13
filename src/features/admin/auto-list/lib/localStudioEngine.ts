export type StudioProcessingMode = 'free_local' | 'ai_editorial' | 'keep_original';

export type BackdropPreset = 'warm_alabaster' | 'studio_white' | 'soft_linen';

export const BACKDROP_HEX: Record<BackdropPreset, string> = {
  warm_alabaster: '#FAF8F5',
  studio_white: '#FFFFFF',
  soft_linen: '#F2ECE4',
};

export interface StudioViewOutput {
  viewType: 'hero' | 'macro' | 'showcase' | 'angle';
  blob: Blob;
  previewUrl: string;
  width: 1200;
  height: 1500;
  mimeType: 'image/webp';
}

const STUDIO_WIDTH = 1200;
const STUDIO_HEIGHT = 1500;
const SAFE_MARGIN_RATIO = 0.12;
const WEBP_QUALITY = 0.92;

interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function createStudioCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = STUDIO_WIDTH;
  canvas.height = STUDIO_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable in this browser.');
  }
  return { canvas, ctx };
}

async function blobToCanvas(source: Blob): Promise<HTMLCanvasElement> {
  const objectUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode studio image.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D Canvas context is unavailable.');
    }
    ctx.drawImage(img, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function canvasToWebpBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY);
  });
  if (!blob) {
    throw new Error('Failed to encode 4:5 studio canvas as WebP.');
  }
  return blob;
}

/**
 * Fallback edge-matte background cleanup when WebGPU/WASM segmentation is
 * unavailable. Samples corners to softly feather uniform studio backgrounds,
 * leaving textured photos untouched with a clean studio edge.
 */
function buildCanvasFallbackCutout(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = sourceCanvas;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas;

  ctx.drawImage(sourceCanvas, 0, 0);
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Sample 4 corner pixels to detect uniform studio backdrop
  const sampleCoords = [
    [2, 2],
    [Math.max(0, width - 3), 2],
    [2, Math.max(0, height - 3)],
    [Math.max(0, width - 3), Math.max(0, height - 3)],
  ];

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (const coord of sampleCoords) {
    const sx = coord[0] ?? 0;
    const sy = coord[1] ?? 0;
    const idx = (sy * width + sx) * 4;
    sumR += data[idx] ?? 255;
    sumG += data[idx + 1] ?? 255;
    sumB += data[idx + 2] ?? 255;
  }
  const avgR = sumR / sampleCoords.length;
  const avgG = sumG / sampleCoords.length;
  const avgB = sumB / sampleCoords.length;

  let maxCornerSpread = 0;
  for (const coord of sampleCoords) {
    const sx = coord[0] ?? 0;
    const sy = coord[1] ?? 0;
    const idx = (sy * width + sx) * 4;
    const dr = (data[idx] ?? 0) - avgR;
    const dg = (data[idx + 1] ?? 0) - avgG;
    const db = (data[idx + 2] ?? 0) - avgB;
    maxCornerSpread = Math.max(maxCornerSpread, Math.hypot(dr, dg, db));
  }

  // Only key out if corners are reasonably uniform and light-toned
  const avgLuma = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;
  if (maxCornerSpread < 28 && avgLuma > 185) {
    const hardThreshold = 24;
    const softThreshold = 46;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const dist = Math.hypot(r - avgR, g - avgG, b - avgB);
      if (dist <= hardThreshold) {
        data[i + 3] = 0;
      } else if (dist < softThreshold) {
        const factor = (dist - hardThreshold) / (softThreshold - hardThreshold);
        const currentAlpha = data[i + 3] ?? 255;
        data[i + 3] = Math.round(currentAlpha * factor);
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }

  return out;
}

/**
 * Finds the tight bounding box of non-transparent foreground pixels.
 */
function findForegroundBounds(canvas: HTMLCanvasElement): BoundingBox {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { x: 0, y: 0, width: canvas.width, height: canvas.height };
  }

  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3] ?? 0;
      if (alpha > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height };
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX + 1),
    height: Math.max(1, maxY - minY + 1),
  };
}

/**
 * Computes subtle luminance & contrast normalization filter values on opaque pixels
 * without altering printed text, logos, or brand hue accuracy.
 */
function computeTonalFilter(canvas: HTMLCanvasElement, bounds: BoundingBox): string {
  const ctx = canvas.getContext('2d');
  if (!ctx) return 'none';

  const sampleStepX = Math.max(1, Math.floor(bounds.width / 48));
  const sampleStepY = Math.max(1, Math.floor(bounds.height / 48));
  const data = ctx.getImageData(
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
  ).data;

  let totalLuma = 0;
  let minLuma = 255;
  let maxLuma = 0;
  let count = 0;

  for (let y = 0; y < bounds.height; y += sampleStepY) {
    for (let x = 0; x < bounds.width; x += sampleStepX) {
      const idx = (y * bounds.width + x) * 4;
      const alpha = data[idx + 3] ?? 0;
      if (alpha < 128) continue;
      const r = data[idx] ?? 0;
      const g = data[idx + 1] ?? 0;
      const b = data[idx + 2] ?? 0;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      totalLuma += luma;
      if (luma < minLuma) minLuma = luma;
      if (luma > maxLuma) maxLuma = luma;
      count += 1;
    }
  }

  if (count === 0) return 'none';
  const meanLuma = totalLuma / count;
  const spread = maxLuma - minLuma;

  // Gently nudge dark/flat smartphone shots toward editorial balance (+/- 8%)
  const brightness =
    meanLuma < 105
      ? Math.min(1.08, 1 + (105 - meanLuma) / 450)
      : meanLuma > 205
        ? Math.max(0.95, 1 - (meanLuma - 205) / 600)
        : 1.01;
  const contrast = spread < 140 ? 1.06 : 1.03;

  return `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(1.02)`;
}

function fillBackdrop(
  ctx: CanvasRenderingContext2D,
  hex: string,
  includeShowcaseFrame = false,
): void {
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, STUDIO_WIDTH, STUDIO_HEIGHT);

  // Subtle top-down studio ambient gradient for depth without shifting backdrop color
  const ambient = ctx.createLinearGradient(0, 0, 0, STUDIO_HEIGHT);
  ambient.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  ambient.addColorStop(0.65, 'rgba(255, 255, 255, 0)');
  ambient.addColorStop(1, 'rgba(28, 22, 18, 0.035)');
  ctx.fillStyle = ambient;
  ctx.fillRect(0, 0, STUDIO_WIDTH, STUDIO_HEIGHT);

  if (includeShowcaseFrame) {
    const inset = Math.round(STUDIO_WIDTH * 0.06);
    const frameW = STUDIO_WIDTH - inset * 2;
    const frameH = STUDIO_HEIGHT - inset * 2;

    ctx.save();
    ctx.strokeStyle = 'rgba(28, 22, 18, 0.09)';
    ctx.lineWidth = 2;
    ctx.strokeRect(inset, inset, frameW, frameH);

    // Soft editorial pedestal highlight in lower third
    const pedestalY = Math.round(STUDIO_HEIGHT * 0.72);
    const pedestal = ctx.createLinearGradient(0, pedestalY, 0, STUDIO_HEIGHT - inset);
    pedestal.addColorStop(0, 'rgba(28, 22, 18, 0)');
    pedestal.addColorStop(1, 'rgba(28, 22, 18, 0.04)');
    ctx.fillStyle = pedestal;
    ctx.fillRect(inset + 1, pedestalY, frameW - 2, STUDIO_HEIGHT - inset - pedestalY);
    ctx.restore();
  }
}

/**
 * Draws a mathematically generated multi-stop elliptical radial contact shadow
 * anchored directly beneath the subject's base.
 */
function drawEllipticalContactShadow(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  baseY: number,
  subjectWidth: number,
): void {
  const shadowRadiusX = Math.max(80, Math.min(STUDIO_WIDTH * 0.42, subjectWidth * 0.48));
  const verticalSquash = 0.22;
  const shadowCenterY = Math.min(STUDIO_HEIGHT - 36, baseY + 8);

  ctx.save();
  ctx.translate(centerX, shadowCenterY);
  ctx.scale(1, verticalSquash);

  // Outer soft ambient floor shadow
  const outerGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, shadowRadiusX);
  outerGrad.addColorStop(0, 'rgba(22, 18, 15, 0.22)');
  outerGrad.addColorStop(0.35, 'rgba(22, 18, 15, 0.14)');
  outerGrad.addColorStop(0.7, 'rgba(22, 18, 15, 0.05)');
  outerGrad.addColorStop(1, 'rgba(22, 18, 15, 0)');
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.arc(0, 0, shadowRadiusX, 0, Math.PI * 2);
  ctx.fill();

  // Tighter darker contact occlusion directly under the product base
  const coreRadiusX = shadowRadiusX * 0.56;
  const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, coreRadiusX);
  coreGrad.addColorStop(0, 'rgba(18, 14, 11, 0.26)');
  coreGrad.addColorStop(0.55, 'rgba(18, 14, 11, 0.09)');
  coreGrad.addColorStop(1, 'rgba(18, 14, 11, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(0, 0, coreRadiusX, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function renderCenteredSubjectView(
  subjectCanvas: HTMLCanvasElement,
  bounds: BoundingBox,
  backdropHex: string,
  tonalFilter: string,
  scaleMultiplier: number,
  includeShowcaseFrame: boolean,
): HTMLCanvasElement {
  const { canvas, ctx } = createStudioCanvas();
  fillBackdrop(ctx, backdropHex, includeShowcaseFrame);

  const safeWidth = STUDIO_WIDTH * (1 - SAFE_MARGIN_RATIO * 2);
  const safeHeight = STUDIO_HEIGHT * (1 - SAFE_MARGIN_RATIO * 2);
  const baseScale = Math.min(
    safeWidth / bounds.width,
    safeHeight / bounds.height,
  );
  const finalScale = baseScale * scaleMultiplier;

  const drawWidth = Math.round(bounds.width * finalScale);
  const drawHeight = Math.round(bounds.height * finalScale);
  const drawX = Math.round((STUDIO_WIDTH - drawWidth) / 2);
  // Slight optical bottom weighting (48% top, 52% bottom) grounds gift silhouettes
  const drawY = Math.round((STUDIO_HEIGHT - drawHeight) * 0.48);

  drawEllipticalContactShadow(
    ctx,
    drawX + drawWidth / 2,
    drawY + drawHeight,
    drawWidth,
  );

  ctx.save();
  ctx.filter = tonalFilter;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    subjectCanvas,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  );
  ctx.restore();

  return canvas;
}

function renderMacroDetailView(
  subjectCanvas: HTMLCanvasElement,
  bounds: BoundingBox,
  backdropHex: string,
  tonalFilter: string,
): HTMLCanvasElement {
  const { canvas, ctx } = createStudioCanvas();
  fillBackdrop(ctx, backdropHex, false);

  // 1.6x anchored zoom on the center/texture highlight region of the product
  const safeWidth = STUDIO_WIDTH * (1 - SAFE_MARGIN_RATIO * 2);
  const safeHeight = STUDIO_HEIGHT * (1 - SAFE_MARGIN_RATIO * 2);
  const heroScale = Math.min(
    safeWidth / bounds.width,
    safeHeight / bounds.height,
  );
  const macroScale = heroScale * 1.6;

  const drawWidth = Math.round(bounds.width * macroScale);
  const drawHeight = Math.round(bounds.height * macroScale);
  const drawX = Math.round((STUDIO_WIDTH - drawWidth) / 2);
  const drawY = Math.round((STUDIO_HEIGHT - drawHeight) * 0.46);

  ctx.save();
  ctx.filter = tonalFilter;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    subjectCanvas,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  );
  ctx.restore();

  // Subtle editorial vignette for macro focus
  const vignette = ctx.createRadialGradient(
    STUDIO_WIDTH / 2,
    STUDIO_HEIGHT / 2,
    STUDIO_WIDTH * 0.28,
    STUDIO_WIDTH / 2,
    STUDIO_HEIGHT / 2,
    STUDIO_HEIGHT * 0.68,
  );
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(24, 18, 14, 0.06)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, STUDIO_WIDTH, STUDIO_HEIGHT);

  return canvas;
}

async function segmentWithImglyOrFallback(
  file: File,
  onProgress?: (stage: string) => void,
): Promise<HTMLCanvasElement> {
  try {
    onProgress?.('Loading local background segmentation model...');
    const { removeBackground } = await import('@imgly/background-removal');
    const cutoutBlob = await removeBackground(file, {
      model: 'isnet_fp16',
      output: {
        format: 'image/png',
        quality: 1,
      },
      progress: (key, current, total) => {
        if (total > 0) {
          const pct = Math.min(100, Math.round((current / total) * 100));
          onProgress?.(`Segmenting (${key}): ${pct}%`);
        }
      },
    });
    return await blobToCanvas(cutoutBlob);
  } catch {
    onProgress?.(
      'WebGPU/WASM segmentation unavailable; applying local studio fallback...',
    );
    const sourceCanvas = await blobToCanvas(file);
    return buildCanvasFallbackCutout(sourceCanvas);
  }
}

async function createViewOutput(
  viewType: StudioViewOutput['viewType'],
  canvas: HTMLCanvasElement,
): Promise<StudioViewOutput> {
  const blob = await canvasToWebpBlob(canvas);
  const previewUrl = URL.createObjectURL(blob);
  return {
    viewType,
    blob,
    previewUrl,
    width: STUDIO_WIDTH,
    height: STUDIO_HEIGHT,
    mimeType: 'image/webp',
  };
}

/**
 * Processes a staged product image group into standardized 1200x1500 (4:5) WebP
 * studio views with $0 API cost.
 *
 * - In `'free_local'` mode: runs in-browser `@imgly/background-removal` (with graceful
 *   Canvas fallback), 12% safe margin centering, tonal normalization, and elliptical
 *   contact shadows. Single-photo inputs auto-expand to Hero + 1.6x Macro + 0.85x Showcase.
 * - In `'keep_original'` mode: retains original lighting and frames cleanly onto the
 *   selected 4:5 editorial backdrop with gentle tonal normalization.
 */
export async function processGroupWithLocalStudio(
  files: File[],
  options: {
    mode: 'free_local' | 'keep_original';
    backdrop: BackdropPreset;
    onProgress?: (stage: string) => void;
  },
): Promise<StudioViewOutput[]> {
  if (files.length === 0) {
    return [];
  }

  const backdropHex = BACKDROP_HEX[options.backdrop];
  const outputs: StudioViewOutput[] = [];

  if (options.mode === 'keep_original') {
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      if (!file) continue;
      options.onProgress?.(
        `Framing original photo ${i + 1} of ${files.length} (4:5)...`,
      );
      const sourceCanvas = await blobToCanvas(file);
      const fullBounds: BoundingBox = {
        x: 0,
        y: 0,
        width: sourceCanvas.width,
        height: sourceCanvas.height,
      };
      const tonalFilter = computeTonalFilter(sourceCanvas, fullBounds);
      const framed = renderCenteredSubjectView(
        sourceCanvas,
        fullBounds,
        backdropHex,
        tonalFilter,
        1.0,
        false,
      );
      outputs.push(await createViewOutput(i === 0 ? 'hero' : 'angle', framed));
    }
    return outputs;
  }

  // Free Local Studio ($0)
  if (files.length === 1 && files[0]) {
    const singleFile = files[0];
    const subjectCanvas = await segmentWithImglyOrFallback(
      singleFile,
      options.onProgress,
    );
    const bounds = findForegroundBounds(subjectCanvas);
    const tonalFilter = computeTonalFilter(subjectCanvas, bounds);

    options.onProgress?.('Compositing 4:5 Hero view...');
    const heroCanvas = renderCenteredSubjectView(
      subjectCanvas,
      bounds,
      backdropHex,
      tonalFilter,
      1.0,
      false,
    );
    outputs.push(await createViewOutput('hero', heroCanvas));

    options.onProgress?.('Compositing 1.6x Macro Detail view...');
    const macroCanvas = renderMacroDetailView(
      subjectCanvas,
      bounds,
      backdropHex,
      tonalFilter,
    );
    outputs.push(await createViewOutput('macro', macroCanvas));

    options.onProgress?.('Compositing 0.85x Gift Showcase view...');
    const showcaseCanvas = renderCenteredSubjectView(
      subjectCanvas,
      bounds,
      backdropHex,
      tonalFilter,
      0.85,
      true,
    );
    outputs.push(await createViewOutput('showcase', showcaseCanvas));

    return outputs;
  }

  // Multi-photo upload (2–4 angles): apply uniform backdrop & shadow across all angles
  const angleFiles = files.slice(0, 4);
  for (let i = 0; i < angleFiles.length; i += 1) {
    const angleFile = angleFiles[i];
    if (!angleFile) continue;
    options.onProgress?.(
      `Processing angle ${i + 1} of ${angleFiles.length}...`,
    );
    const subjectCanvas = await segmentWithImglyOrFallback(
      angleFile,
      options.onProgress,
    );
    const bounds = findForegroundBounds(subjectCanvas);
    const tonalFilter = computeTonalFilter(subjectCanvas, bounds);
    const angleCanvas = renderCenteredSubjectView(
      subjectCanvas,
      bounds,
      backdropHex,
      tonalFilter,
      1.0,
      false,
    );
    outputs.push(await createViewOutput(i === 0 ? 'hero' : 'angle', angleCanvas));
  }

  return outputs;
}
