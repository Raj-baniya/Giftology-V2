import { supabaseClient } from '@/services/supabaseClient';
import {
  PERSONALIZATION_BUCKET,
  validatePersonalizationFile,
} from '../lib/personalizationSchema.ts';

export {
  ALLOWED_PERSONALIZATION_MIME_TYPES,
  MAX_PERSONALIZATION_FILE_BYTES,
  PERSONALIZATION_BUCKET,
  checkPhotoResolution,
  parsePersonalizationSchema,
  personalizationDraftSchema,
  personalizationSchemaConfigSchema,
  validatePersonalizationFile,
  type FileValidationResult,
  type PersonalizationDraft,
  type PersonalizationSchemaConfig,
} from '../lib/personalizationSchema.ts';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read preview image'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image preview'));
    reader.readAsDataURL(blob);
  });
}

export interface UploadPersonalizationPhotoResult {
  storagePath: string;
  signedUrl: string;
  isLocalFallback: boolean;
  warning?: string;
}

/**
 * Validates and uploads a customer-cropped personalization photo to the private
 * `personalization-uploads` bucket, returning the storage path and a signed
 * (or session-safe preview) URL.
 */
export async function uploadPersonalizationPhoto(
  file: File | Blob,
  contextKey: string,
): Promise<UploadPersonalizationPhotoResult> {
  const validation = validatePersonalizationFile(file);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid personalization image file');
  }

  const safeContext =
    contextKey
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 48) || 'gift';

  const ext = MIME_TO_EXT[validation.mimeType] ?? 'webp';
  const uniquePart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

  const storagePath = `${safeContext}/${uniquePart}.${ext}`;
  const localPreviewUrl = await blobToDataUrl(file);

  try {
    const { data: uploadData, error: uploadError } = await supabaseClient.storage
      .from(PERSONALIZATION_BUCKET)
      .upload(storagePath, file, {
        contentType: validation.mimeType,
        upsert: false,
      });

    if (uploadError || !uploadData) {
      return {
        storagePath: `local-draft/${storagePath}`,
        signedUrl: localPreviewUrl,
        isLocalFallback: true,
        warning:
          'Cloud photo storage is currently unreachable; your cropped preview is saved for this session.',
      };
    }

    const uploadedPath = uploadData.path || storagePath;

    // Private bucket SELECT policy may restrict signed URL creation to staff/Edge;
    // try createSignedUrl and fall back to local preview URL while keeping the real storagePath.
    const { data: signedData } = await supabaseClient.storage
      .from(PERSONALIZATION_BUCKET)
      .createSignedUrl(uploadedPath, 3600);

    return {
      storagePath: uploadedPath,
      signedUrl: signedData?.signedUrl ?? localPreviewUrl,
      isLocalFallback: false,
    };
  } catch {
    return {
      storagePath: `local-draft/${storagePath}`,
      signedUrl: localPreviewUrl,
      isLocalFallback: true,
      warning:
        'Cloud photo storage is currently unreachable; your cropped preview is saved for this session.',
    };
  }
}
