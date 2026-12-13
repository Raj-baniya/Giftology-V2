import { z } from 'zod';

export const PERSONALIZATION_BUCKET = 'personalization-uploads';
export const MAX_PERSONALIZATION_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_PERSONALIZATION_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const personalizationSchemaConfigSchema = z.object({
  enabled: z.boolean().default(false),
  supports_text: z.boolean().default(false),
  text_label: z.string().optional(),
  text_placeholder: z.string().optional(),
  max_text_characters: z.number().int().positive().max(120).default(24),
  engraving_fee: z.number().min(0).default(0),
  engraving_style: z
    .enum(['laser_wood', 'gold_foil', 'brass_etch', 'linen_stamp'])
    .optional(),
  supports_photo: z.boolean().default(false),
  photo_aspect_ratio: z.enum(['1:1', '4:5']).default('1:1'),
  min_resolution_dpi: z.number().int().positive().default(300),
  min_photo_width: z.number().int().positive().default(800),
  min_photo_height: z.number().int().positive().default(800),
  supports_gift_note: z.boolean().default(true),
  max_note_characters: z.number().int().positive().max(500).default(220),
});

export type PersonalizationSchemaConfig = z.infer<
  typeof personalizationSchemaConfigSchema
>;

export const personalizationDraftSchema = z.object({
  recipient_name: z.string().trim().max(120).optional().default(''),
  sender_name: z.string().trim().max(80).optional().default(''),
  gift_message: z.string().trim().max(500).optional().default(''),
  engraving_text: z.string().trim().max(120).optional().default(''),
  photo_storage_path: z.string().nullable().optional().default(null),
  photo_signed_url: z.string().nullable().optional().default(null),
  addon_ids: z.array(z.string()).default([]),
  custom_fields: z.record(z.unknown()).optional().default({}),
});

export type PersonalizationDraft = z.infer<typeof personalizationDraftSchema>;

export function parsePersonalizationSchema(
  raw: unknown,
  isPersonalizableFlag = false,
): PersonalizationSchemaConfig {
  const parsed = personalizationSchemaConfigSchema.safeParse(
    raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {},
  );

  if (!parsed.success) {
    return personalizationSchemaConfigSchema.parse({
      enabled: isPersonalizableFlag,
      supports_text: isPersonalizableFlag,
    });
  }

  return {
    ...parsed.data,
    enabled: parsed.data.enabled || isPersonalizableFlag,
  };
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
  mimeType: string;
  sizeBytes: number;
}

export function validatePersonalizationFile(file: File | Blob): FileValidationResult {
  const mimeType = file.type || 'application/octet-stream';
  const sizeBytes = file.size;

  if (
    !ALLOWED_PERSONALIZATION_MIME_TYPES.includes(
      mimeType as (typeof ALLOWED_PERSONALIZATION_MIME_TYPES)[number],
    )
  ) {
    return {
      valid: false,
      error: 'Please upload a JPEG, PNG, or WebP photo.',
      mimeType,
      sizeBytes,
    };
  }

  if (sizeBytes <= 0) {
    return {
      valid: false,
      error: 'Selected image file is empty.',
      mimeType,
      sizeBytes,
    };
  }

  if (sizeBytes > MAX_PERSONALIZATION_FILE_BYTES) {
    const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Image is ${sizeMb} MB. Maximum allowed file size is 5 MB.`,
      mimeType,
      sizeBytes,
    };
  }

  return {
    valid: true,
    mimeType,
    sizeBytes,
  };
}

export function checkPhotoResolution(
  width: number,
  height: number,
  minWidth = 800,
  minHeight = 800,
): { isLowResolution: boolean; warning?: string } {
  if (width < minWidth || height < minHeight) {
    return {
      isLowResolution: true,
      warning: `This photo (${width}×${height}px) is below our recommended ${minWidth}×${minHeight}px studio print threshold and may print slightly soft.`,
    };
  }
  return { isLowResolution: false };
}
