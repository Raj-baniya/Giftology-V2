import { createClient } from '@supabase/supabase-js';
import { publicEnv } from '@/lib/env';
import type { Database } from '@/types/database.types';
import {
  createGuestSupabaseClient,
  supabaseClient,
} from '@/services/supabaseClient';
import {
  readStoredGuestToken,
  type OrderUnwrapCardSummary,
} from '@/services/orderService';

export const UNWRAP_MEDIA_BUCKET = 'unwrap-media';
export const MAX_UNWRAP_MEDIA_BYTES = 26214400; // 25 MB exact bucket cap
export const ALLOWED_UNWRAP_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'audio/mp4',
  'audio/mpeg',
] as const;

export type UnwrapMediaType = 'video' | 'audio' | 'animated_note';
export type UnwrapTheme =
  | 'editorial_warm'
  | 'terracotta_celebration'
  | 'pine_keepsake'
  | 'midnight_gold';

export interface UnwrapCardView {
  id: string;
  media_type: UnwrapMediaType;
  media_storage_path: string | null;
  media_signed_url: string | null;
  theme: string;
  message_text: string | null;
  sender_name: string | null;
  recipient_name: string | null;
  thank_you_reply: string | null;
  scan_count: number;
}

export interface UploadUnwrapMediaResult {
  storagePath: string;
  previewUrl: string;
  mediaType: 'video' | 'audio';
  isLocalFallback: boolean;
  warning?: string;
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
};

function normalizeUnwrapMimeType(rawType: string, fileName?: string): string {
  const base = rawType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/webm') {
    // Chrome MediaRecorder often outputs audio/webm; store under video/webm container
    // which is accepted by the unwrap-media bucket and playable in <audio>/<video>.
    return 'video/webm';
  }
  if (base === 'audio/x-m4a' || base === 'audio/m4a') {
    return 'audio/mp4';
  }
  if (base === 'audio/mp3') {
    return 'audio/mpeg';
  }
  if (base) {
    return base;
  }
  const lowerName = fileName?.toLowerCase() ?? '';
  if (lowerName.endsWith('.mp4')) return 'video/mp4';
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.m4a')) return 'audio/mp4';
  if (lowerName.endsWith('.mp3')) return 'audio/mpeg';
  return '';
}

export function validateUnwrapMediaFile(file: File | Blob): {
  valid: boolean;
  mimeType: string;
  mediaType: 'video' | 'audio';
  error?: string;
} {
  const fileName = file instanceof File ? file.name : undefined;
  const normalizedMime = normalizeUnwrapMimeType(file.type, fileName);

  if (
    !ALLOWED_UNWRAP_MIME_TYPES.includes(
      normalizedMime as (typeof ALLOWED_UNWRAP_MIME_TYPES)[number],
    )
  ) {
    return {
      valid: false,
      mimeType: normalizedMime,
      mediaType: 'video',
      error: 'Please upload an MP4/WebM video or MP3/M4A voice note.',
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      mimeType: normalizedMime,
      mediaType: normalizedMime.startsWith('audio/') ? 'audio' : 'video',
      error: 'Selected media file is empty.',
    };
  }

  if (file.size > MAX_UNWRAP_MEDIA_BYTES) {
    return {
      valid: false,
      mimeType: normalizedMime,
      mediaType: normalizedMime.startsWith('audio/') ? 'audio' : 'video',
      error: 'Media file exceeds the 25 MB limit. Please trim or compress it.',
    };
  }

  const rawWasAudio =
    file.type.toLowerCase().startsWith('audio/') || normalizedMime.startsWith('audio/');

  return {
    valid: true,
    mimeType: normalizedMime,
    mediaType: rawWasAudio ? 'audio' : 'video',
  };
}

function createUnwrapTokenStorageClient(unwrapToken: string) {
  const supabaseUrl = publicEnv.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';
  const supabaseAnonKey =
    publicEnv.VITE_SUPABASE_ANON_KEY ?? 'public-anon-key-placeholder';

  return createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        'x-unwrap-token': unwrapToken,
      },
    },
  });
}

function blobToObjectUrl(blob: Blob): string {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(blob);
  }
  return '';
}

/**
 * Validates and uploads a recorded or uploaded buyer video/audio message
 * (<= 25 MB) into the private `unwrap-media` bucket.
 */
export async function uploadUnwrapMedia(
  file: File | Blob,
  orderId: string,
  guestToken?: string | null,
): Promise<UploadUnwrapMediaResult> {
  const validation = validateUnwrapMediaFile(file);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Unsupported media file');
  }

  const ext = MIME_TO_EXT[validation.mimeType] ?? 'webm';
  const uniquePart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const safeOrderId = orderId.replace(/[^a-zA-Z0-9_-]/g, '') || 'order';
  const storagePath = `${safeOrderId}/${uniquePart}.${ext}`;
  const previewUrl = blobToObjectUrl(file);

  const effectiveGuestToken = guestToken?.trim() || readStoredGuestToken();
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const client =
    !sessionData.session?.user && effectiveGuestToken
      ? createGuestSupabaseClient(effectiveGuestToken)
      : supabaseClient;

  try {
    const { data, error } = await client.storage
      .from(UNWRAP_MEDIA_BUCKET)
      .upload(storagePath, file, {
        contentType: validation.mimeType,
        upsert: false,
      });

    if (error || !data) {
      return {
        storagePath: `local-draft/${storagePath}`,
        previewUrl,
        mediaType: validation.mediaType,
        isLocalFallback: true,
        warning:
          'Cloud media bucket is unreachable; your recording preview is saved locally for this session.',
      };
    }

    return {
      storagePath: data.path || storagePath,
      previewUrl,
      mediaType: validation.mediaType,
      isLocalFallback: false,
    };
  } catch {
    return {
      storagePath: `local-draft/${storagePath}`,
      previewUrl,
      mediaType: validation.mediaType,
      isLocalFallback: true,
      warning:
        'Cloud media bucket is unreachable; your recording preview is saved locally for this session.',
    };
  }
}

/**
 * Saves or updates the gift unwrap card for an order via ownership-checked RPC.
 */
export async function saveOrderUnwrapCard(input: {
  orderId: string;
  mediaType: UnwrapMediaType;
  mediaStoragePath?: string | null;
  theme: string;
  messageText?: string | null;
  senderName?: string | null;
  recipientName?: string | null;
  guestToken?: string | null;
}): Promise<OrderUnwrapCardSummary> {
  const effectiveGuestToken = input.guestToken?.trim() || readStoredGuestToken();
  const { data: sessionData } = await supabaseClient.auth.getSession();
  const client =
    !sessionData.session?.user && effectiveGuestToken
      ? createGuestSupabaseClient(effectiveGuestToken)
      : supabaseClient;

  const rpcClient = client as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('upsert_order_unwrap_card', {
    p_order_id: input.orderId,
    p_media_type: input.mediaType,
    p_media_storage_path: input.mediaStoragePath ?? null,
    p_theme: input.theme,
    p_message_text: input.messageText ?? null,
    p_sender_name: input.senderName ?? null,
    p_recipient_name: input.recipientName ?? null,
    p_guest_token: effectiveGuestToken ?? null,
  });

  if (error) {
    throw new Error(error.message || 'Could not save QR unwrap card');
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error('Unexpected empty response while saving unwrap card');
  }

  const rawType = String(row.media_type ?? 'animated_note');
  return {
    id: String(row.id ?? ''),
    order_id: String(row.order_id ?? input.orderId),
    token: String(row.token ?? ''),
    media_type:
      rawType === 'video' || rawType === 'audio' ? rawType : 'animated_note',
    media_storage_path:
      typeof row.media_storage_path === 'string' ? row.media_storage_path : null,
    theme: typeof row.theme === 'string' ? row.theme : 'editorial_warm',
    message_text:
      typeof row.message_text === 'string' ? row.message_text : null,
    sender_name: typeof row.sender_name === 'string' ? row.sender_name : null,
    recipient_name:
      typeof row.recipient_name === 'string' ? row.recipient_name : null,
    thank_you_reply:
      typeof row.thank_you_reply === 'string' ? row.thank_you_reply : null,
    scan_count: Number(row.scan_count ?? 0),
    first_scanned_at:
      typeof row.first_scanned_at === 'string' ? row.first_scanned_at : null,
    created_at:
      typeof row.created_at === 'string'
        ? row.created_at
        : new Date().toISOString(),
  };
}

/**
 * Fetches zero-login recipient unwrap card by token, increments scan_count,
 * and resolves a short-lived signed URL for private media playback.
 */
export async function getUnwrapCardByToken(
  token: string,
): Promise<UnwrapCardView | null> {
  const cleanToken = token.trim();
  if (!cleanToken) return null;

  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('get_unwrap_card_by_token', {
    p_token: cleanToken,
  });

  if (error) {
    throw new Error(error.message || 'Unable to load unwrap card');
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row) {
    return null;
  }

  const rawType = String(row.media_type ?? 'animated_note');
  const mediaType: UnwrapMediaType =
    rawType === 'video' || rawType === 'audio' ? rawType : 'animated_note';
  const mediaStoragePath =
    typeof row.media_storage_path === 'string' && row.media_storage_path.trim()
      ? row.media_storage_path.trim()
      : null;

  let mediaSignedUrl: string | null = null;
  if (mediaStoragePath && !mediaStoragePath.startsWith('local-draft/')) {
    try {
      const scopedStorageClient = createUnwrapTokenStorageClient(cleanToken);
      const { data: signedData } = await scopedStorageClient.storage
        .from(UNWRAP_MEDIA_BUCKET)
        .createSignedUrl(mediaStoragePath, 3600);
      mediaSignedUrl = signedData?.signedUrl ?? null;
    } catch {
      mediaSignedUrl = null;
    }
  }

  return {
    id: String(row.id ?? ''),
    media_type: mediaType,
    media_storage_path: mediaStoragePath,
    media_signed_url: mediaSignedUrl,
    theme: typeof row.theme === 'string' ? row.theme : 'editorial_warm',
    message_text:
      typeof row.message_text === 'string' ? row.message_text : null,
    sender_name: typeof row.sender_name === 'string' ? row.sender_name : null,
    recipient_name:
      typeof row.recipient_name === 'string' ? row.recipient_name : null,
    thank_you_reply:
      typeof row.thank_you_reply === 'string' ? row.thank_you_reply : null,
    scan_count: Number(row.scan_count ?? 1),
  };
}

/**
 * Submits a recipient's thank-you note back to the gift sender.
 */
export async function submitUnwrapThankYou(
  token: string,
  reply: string,
): Promise<{ id: string; thank_you_reply: string }> {
  const cleanToken = token.trim();
  const cleanReply = reply.trim();
  if (!cleanToken) {
    throw new Error('Missing unwrap token');
  }
  if (!cleanReply) {
    throw new Error('Please write a thank-you note before sending.');
  }

  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('submit_unwrap_thank_you', {
    p_token: cleanToken,
    p_reply: cleanReply,
  });

  if (error) {
    throw new Error(error.message || 'Could not send thank-you note');
  }

  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const row = rows[0] as Record<string, unknown> | undefined;

  return {
    id: String(row?.id ?? ''),
    thank_you_reply:
      typeof row?.thank_you_reply === 'string'
        ? row.thank_you_reply
        : cleanReply,
  };
}
