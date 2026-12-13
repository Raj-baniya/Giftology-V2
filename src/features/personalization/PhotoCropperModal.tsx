import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { AlertTriangle, Camera, Upload, ZoomIn } from 'lucide-react';
import { Button, Modal } from '@/design-system';
import {
  checkPhotoResolution,
  uploadPersonalizationPhoto,
  validatePersonalizationFile,
  type UploadPersonalizationPhotoResult,
} from '@/services/personalizationService';

export type CropAspectRatio = '1:1' | '4:5';

export interface PhotoCropperModalProps {
  isOpen: boolean;
  onClose: () => void;
  productSlug: string;
  defaultAspectRatio?: CropAspectRatio;
  minWidth?: number;
  minHeight?: number;
  onUploaded: (result: UploadPersonalizationPhotoResult) => void;
}

const PREVIEW_CANVAS_WIDTH = 360;

export function PhotoCropperModal({
  isOpen,
  onClose,
  productSlug,
  defaultAspectRatio = '1:1',
  minWidth = 800,
  minHeight = 800,
  onUploaded,
}: PhotoCropperModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(
    null,
  );

  const [aspectRatio, setAspectRatio] = useState<CropAspectRatio>(defaultAspectRatio);
  const [imageObjectUrl, setImageObjectUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0); // -1 to 1 normalized pan
  const [offsetY, setOffsetY] = useState(0); // -1 to 1 normalized pan
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolutionWarning, setResolutionWarning] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    setAspectRatio(defaultAspectRatio);
  }, [defaultAspectRatio]);

  useEffect(() => {
    return () => {
      if (imageObjectUrl) {
        URL.revokeObjectURL(imageObjectUrl);
      }
    };
  }, [imageObjectUrl]);

  const canvasHeight =
    aspectRatio === '4:5'
      ? Math.round((PREVIEW_CANVAS_WIDTH * 5) / 4)
      : PREVIEW_CANVAS_WIDTH;

  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current;
    const img = loadedImageRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#F2ECE4';
    ctx.fillRect(0, 0, cw, ch);

    const coverScale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
    const effectiveScale = coverScale * zoom;
    const drawW = img.naturalWidth * effectiveScale;
    const drawH = img.naturalHeight * effectiveScale;

    const maxPanX = Math.max(0, (drawW - cw) / 2);
    const maxPanY = Math.max(0, (drawH - ch) / 2);

    const dx = (cw - drawW) / 2 + offsetX * maxPanX;
    const dy = (ch - drawH) / 2 + offsetY * maxPanY;

    ctx.drawImage(img, dx, dy, drawW, drawH);

    // Subtle rule-of-thirds guide
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cw / 3, 0);
    ctx.lineTo(cw / 3, ch);
    ctx.moveTo((cw * 2) / 3, 0);
    ctx.lineTo((cw * 2) / 3, ch);
    ctx.moveTo(0, ch / 3);
    ctx.lineTo(cw, ch / 3);
    ctx.moveTo(0, (ch * 2) / 3);
    ctx.lineTo(cw, (ch * 2) / 3);
    ctx.stroke();
  }, [offsetX, offsetY, zoom]);

  useEffect(() => {
    drawPreview();
  }, [drawPreview, aspectRatio, naturalSize]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const validation = validatePersonalizationFile(file);
    if (!validation.valid) {
      setErrorMsg(validation.error ?? 'Unsupported image file.');
      return;
    }

    setErrorMsg(null);
    const nextUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);

      const resCheck = checkPhotoResolution(
        img.naturalWidth,
        img.naturalHeight,
        minWidth,
        minHeight,
      );
      setResolutionWarning(resCheck.isLowResolution ? (resCheck.warning ?? null) : null);
      setImageObjectUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(nextUrl);
      setErrorMsg('Could not decode this image. Please try another JPEG, PNG, or WebP.');
    };
    img.src = nextUrl;
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!loadedImageRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragOriginRef.current = {
      x: event.clientX,
      y: event.clientY,
      offsetX,
      offsetY,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const origin = dragOriginRef.current;
    const canvas = canvasRef.current;
    if (!origin || !canvas) return;
    const deltaX = (event.clientX - origin.x) / (canvas.width * 0.45);
    const deltaY = (event.clientY - origin.y) / (canvas.height * 0.45);
    setOffsetX(Math.max(-1, Math.min(1, origin.offsetX + deltaX)));
    setOffsetY(Math.max(-1, Math.min(1, origin.offsetY + deltaY)));
  };

  const handlePointerUp = () => {
    dragOriginRef.current = null;
  };

  const handleCropAndUpload = async () => {
    const img = loadedImageRef.current;
    if (!img) return;

    setIsUploading(true);
    setErrorMsg(null);

    try {
      const outputWidth = aspectRatio === '4:5' ? 1200 : 1200;
      const outputHeight = aspectRatio === '4:5' ? 1500 : 1200;

      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = outputWidth;
      exportCanvas.height = outputHeight;
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas export is unavailable in this browser.');
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outputWidth, outputHeight);

      const coverScale = Math.max(
        outputWidth / img.naturalWidth,
        outputHeight / img.naturalHeight,
      );
      const effectiveScale = coverScale * zoom;
      const drawW = img.naturalWidth * effectiveScale;
      const drawH = img.naturalHeight * effectiveScale;
      const maxPanX = Math.max(0, (drawW - outputWidth) / 2);
      const maxPanY = Math.max(0, (drawH - outputHeight) / 2);
      const dx = (outputWidth - drawW) / 2 + offsetX * maxPanX;
      const dy = (outputHeight - drawH) / 2 + offsetY * maxPanY;

      ctx.drawImage(img, dx, dy, drawW, drawH);

      const blob = await new Promise<Blob>((resolve, reject) => {
        exportCanvas.toBlob(
          (result) => {
            if (result) {
              resolve(result);
            } else {
              exportCanvas.toBlob(
                (fallbackResult) => {
                  if (fallbackResult) resolve(fallbackResult);
                  else reject(new Error('Could not export cropped photo.'));
                },
                'image/jpeg',
                0.92,
              );
            }
          },
          'image/webp',
          0.92,
        );
      });

      const uploaded = await uploadPersonalizationPhoto(blob, productSlug);
      onUploaded(uploaded);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to upload photo. Please try again.',
      );
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Frame & Upload Your Photo"
      description="Crop your photo to studio dimensions before we craft your keepsake."
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Choose photo file"
        />

        {!naturalSize ? (
          <div className="rounded-sm border border-dashed border-hairline bg-subtle/40 p-6 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface border border-hairline text-brand">
              <Camera className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="font-serif text-base font-medium text-ink">
                Select a high-resolution photo
              </p>
              <p className="text-xs text-muted">
                JPEG, PNG, or WebP up to 5 MB · Recommended {minWidth}×{minHeight}px+
              </p>
            </div>
            <Button
              variant="primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <span className="inline-flex items-center gap-2">
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Choose from Device</span>
              </span>
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-sm border border-hairline bg-subtle/50 p-1">
                {(['1:1', '4:5'] as const).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setAspectRatio(ratio)}
                    className={[
                      'min-h-[36px] rounded-sm px-3 text-xs font-medium transition-colors',
                      aspectRatio === ratio
                        ? 'bg-surface text-ink border border-hairline'
                        : 'text-muted hover:text-ink',
                    ].join(' ')}
                  >
                    {ratio === '1:1' ? '1:1 Square' : '4:5 Portrait'}
                  </button>
                ))}
              </div>

              <Button
                variant="subtle"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                Replace Photo
              </Button>
            </div>

            <div className="flex justify-center rounded-sm border border-hairline bg-subtle/30 p-3">
              <canvas
                ref={canvasRef}
                width={PREVIEW_CANVAS_WIDTH}
                height={canvasHeight}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="max-h-[340px] w-auto cursor-grab touch-none rounded-sm border border-hairline active:cursor-grabbing"
              />
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center justify-between text-xs font-medium text-ink">
                <span className="inline-flex items-center gap-1.5">
                  <ZoomIn className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  <span>Zoom &amp; Position (drag photo above to adjust)</span>
                </span>
                <span className="text-muted tabular-nums">{zoom.toFixed(2)}×</span>
              </label>
              <input
                type="range"
                min={1}
                max={2.5}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-[#B45B3E]"
                aria-label="Zoom cropped photo"
              />
            </div>
          </div>
        )}

        {resolutionWarning && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-sm border border-[#E7C8BE] bg-[#F8ECE8] p-3 text-xs text-ink"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-brand"
              aria-hidden="true"
            />
            <span>{resolutionWarning}</span>
          </div>
        )}

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-brand">
            {errorMsg}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-hairline pt-3">
          <Button variant="secondary" onClick={onClose} disabled={isUploading}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleCropAndUpload()}
            disabled={!naturalSize || isUploading}
            isLoading={isUploading}
          >
            Crop &amp; Attach Photo
          </Button>
        </div>
      </div>
    </Modal>
  );
}
