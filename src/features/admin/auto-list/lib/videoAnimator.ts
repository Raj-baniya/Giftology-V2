const VIDEO_WIDTH = 800;
const VIDEO_HEIGHT = 1000;
const VIDEO_FPS = 24;
const CROSSFADE_SEC = 0.5;
const FFMPEG_CORE_BASE_URL =
  'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';

const KEN_BURNS_FILTERS = [
  (frames: number) =>
    `zoompan=z='min(zoom+0.0012,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:fps=${VIDEO_FPS}`,
  (frames: number) =>
    `zoompan=z='1.10':x='if(lte(on,1),0,min(iw-iw/zoom,(iw-iw/zoom)*on/${frames}))':y='ih/2-(ih/zoom/2)':d=${frames}:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:fps=${VIDEO_FPS}`,
  (frames: number) =>
    `zoompan=z='max(1.12-0.0012*on,1.0)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:fps=${VIDEO_FPS}`,
  (frames: number) =>
    `zoompan=z='1.10':x='max(0,(iw-iw/zoom)*(1-on/${frames}))':y='ih/2-(ih/zoom/2)':d=${frames}:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:fps=${VIDEO_FPS}`,
] as const;

async function rasterizeBlobToPngBytes(
  blob: Blob,
  fetchFile: (file?: string | File | Blob) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load image for video frame.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = VIDEO_WIDTH;
    canvas.height = VIDEO_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D Canvas context unavailable for video rasterization.');
    }

    ctx.fillStyle = '#FAF8F5';
    ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);

    const pngBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png');
    });
    if (!pngBlob) {
      throw new Error('Failed to rasterize showcase frame to PNG.');
    }
    return await fetchFile(pngBlob);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function formatVideoEnvError(cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : String(cause ?? '');
  const lower = detail.toLowerCase();

  if (
    typeof WebAssembly === 'undefined' ||
    lower.includes('sharedarraybuffer') ||
    lower.includes('cross-origin') ||
    lower.includes('wasm') ||
    lower.includes('worker')
  ) {
    return new Error(
      'Browser MP4 rendering could not start because WebAssembly / SharedArrayBuffer (cross-origin isolation) is unavailable in this environment. Set Showcase Video to Off to continue with 4:5 studio images.',
    );
  }

  return new Error(
    `Showcase video generation failed${detail ? `: ${detail}` : '.'}`,
  );
}

/**
 * Generates a lightweight 4:5 Ken Burns pan/zoom MP4 showcase video with 0.5s
 * crossfades using dynamically imported `@ffmpeg/ffmpeg` and `@ffmpeg/util`.
 */
export async function generateShowcaseVideo(
  imageBlobs: Blob[],
  durationSec: 5 | 8 | 10 | 15,
  onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; mimeType: 'video/mp4'; durationSec: number }> {
  if (imageBlobs.length === 0) {
    throw new Error('At least one studio image is required to generate a showcase video.');
  }

  if (typeof WebAssembly === 'undefined') {
    throw new Error(
      'WebAssembly is unavailable in this browser. Set Showcase Video to Off to continue.',
    );
  }

  const [{ FFmpeg }, { fetchFile, toBlobURL }] = await Promise.all([
    import('@ffmpeg/ffmpeg'),
    import('@ffmpeg/util'),
  ]);

  const ffmpeg = new FFmpeg();
  const progressHandler = ({ progress }: { progress: number }) => {
    const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
    onProgress?.(pct);
  };
  ffmpeg.on('progress', progressHandler);

  try {
    onProgress?.(5);
    try {
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${FFMPEG_CORE_BASE_URL}/ffmpeg-core.js`, 'text/javascript'),
        toBlobURL(`${FFMPEG_CORE_BASE_URL}/ffmpeg-core.wasm`, 'application/wasm'),
      ]);
      await ffmpeg.load({ coreURL, wasmURL });
    } catch {
      // Fallback to default loader (supports local/bundled worker overrides)
      await ffmpeg.load();
    }

    onProgress?.(15);
    const clips = imageBlobs.slice(0, 4);
    const inputNames: string[] = [];

    for (let i = 0; i < clips.length; i += 1) {
      const clipBlob = clips[i];
      if (!clipBlob) continue;
      const frameName = `frame_${i}.png`;
      const pngBytes = await rasterizeBlobToPngBytes(clipBlob, fetchFile);
      await ffmpeg.writeFile(frameName, pngBytes);
      inputNames.push(frameName);
    }

    const args: string[] = [];
    for (const name of inputNames) {
      args.push('-loop', '1', '-i', name);
    }

    const clipCount = inputNames.length;
    if (clipCount === 1) {
      const totalFrames = durationSec * VIDEO_FPS;
      const filter = KEN_BURNS_FILTERS[0](totalFrames);
      args.push(
        '-vf',
        `${filter},format=yuv420p`,
        '-t',
        String(durationSec),
      );
    } else {
      const clipDurationSec =
        (durationSec + CROSSFADE_SEC * (clipCount - 1)) / clipCount;
      const clipFrames = Math.max(24, Math.round(clipDurationSec * VIDEO_FPS));
      const filterParts: string[] = [];

      for (let i = 0; i < clipCount; i += 1) {
        const filterBuilder =
          KEN_BURNS_FILTERS[i % KEN_BURNS_FILTERS.length] ?? KEN_BURNS_FILTERS[0];
        filterParts.push(
          `[${i}:v]${filterBuilder(clipFrames)},setsar=1,trim=duration=${clipDurationSec.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`,
        );
      }

      let prevLabel = '[v0]';
      for (let i = 1; i < clipCount; i += 1) {
        const offset = Math.max(
          0.1,
          i * (clipDurationSec - CROSSFADE_SEC),
        ).toFixed(3);
        const outLabel = i === clipCount - 1 ? '[vout]' : `[xf${i}]`;
        filterParts.push(
          `${prevLabel}[v${i}]xfade=transition=fade:duration=${CROSSFADE_SEC}:offset=${offset}${outLabel}`,
        );
        prevLabel = outLabel;
      }

      args.push(
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '[vout]',
        '-pix_fmt',
        'yuv420p',
        '-t',
        String(durationSec),
      );
    }

    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-movflags',
      '+faststart',
      'showcase.mp4',
    );

    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) {
      throw new Error(`FFmpeg exited with status code ${exitCode}.`);
    }

    const outputData = await ffmpeg.readFile('showcase.mp4');
    if (typeof outputData === 'string') {
      throw new Error('Unexpected string output from FFmpeg MP4 read.');
    }

    const safeBytes = new Uint8Array(outputData.byteLength);
    safeBytes.set(outputData);
    const mp4Blob = new Blob([safeBytes.buffer], { type: 'video/mp4' });
    onProgress?.(100);

    return {
      blob: mp4Blob,
      mimeType: 'video/mp4',
      durationSec,
    };
  } catch (err) {
    throw formatVideoEnvError(err);
  } finally {
    ffmpeg.off('progress', progressHandler);
    ffmpeg.terminate();
  }
}
