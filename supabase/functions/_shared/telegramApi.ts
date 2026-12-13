import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  formatNonceCallbackData,
  parseNonceCallbackData,
} from './telegramSecurityRules.ts';

export { formatNonceCallbackData, parseNonceCallbackData };

const TELEGRAM_API_BASE = 'https://api.telegram.org';

export const DEFAULT_MAX_TELEGRAM_DOWNLOAD_BYTES = 20 * 1024 * 1024;

export interface TelegramInlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export type TelegramInlineButton = TelegramInlineKeyboardButton;

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][];
}

export type TelegramInlineKeyboard = TelegramInlineKeyboardMarkup;

export interface TelegramReplyKeyboardRemove {
  remove_keyboard: true;
}

export interface TelegramSendMessageOptions {
  parse_mode?: 'HTML' | 'MarkdownV2' | 'Markdown';
  parseMode?: 'HTML' | 'MarkdownV2' | 'Markdown';
  reply_markup?:
    | TelegramInlineKeyboardMarkup
    | TelegramReplyKeyboardRemove
    | Record<string, unknown>;
  replyMarkup?:
    | TelegramInlineKeyboardMarkup
    | TelegramReplyKeyboardRemove
    | Record<string, unknown>;
  reply_to_message_id?: number;
  replyToMessageId?: number;
  disable_web_page_preview?: boolean;
  disableWebPagePreview?: boolean;
  disable_notification?: boolean;
  disableNotification?: boolean;
  botToken?: string;
}

export interface TelegramEditMessageOptions {
  parse_mode?: 'HTML' | 'MarkdownV2' | 'Markdown';
  parseMode?: 'HTML' | 'MarkdownV2' | 'Markdown';
  reply_markup?: TelegramInlineKeyboardMarkup | Record<string, unknown>;
  replyMarkup?: TelegramInlineKeyboardMarkup | Record<string, unknown>;
  disable_web_page_preview?: boolean;
  disableWebPagePreview?: boolean;
  botToken?: string;
}

export interface TelegramMediaGroupItem {
  type: 'photo' | 'video' | 'document';
  media: string;
  caption?: string;
  parse_mode?: 'HTML' | 'MarkdownV2';
}

export interface TelegramFileInfo {
  file_id: string;
  file_unique_id: string;
  file_size?: number;
  file_path?: string;
}

export interface TelegramSentMessageResult {
  message_id: number;
  date?: number;
  chat?: { id: number; type: string };
}

export interface TelegramApiEnvelope<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

export interface ConsumedNonceResult {
  valid: boolean;
  actionType: string | null;
  payload: Record<string, unknown>;
}

function readRuntimeEnv(key: string): string | undefined {
  const denoGlobal = (globalThis as {
    Deno?: { env?: { get(name: string): string | undefined } };
  }).Deno;
  if (denoGlobal?.env) {
    return denoGlobal.env.get(key);
  }
  const procGlobal = (globalThis as {
    process?: { env?: Record<string, string | undefined> };
  }).process;
  return procGlobal?.env?.[key];
}

function getTelegramBotToken(overrideToken?: string): string {
  const token = (overrideToken ?? readRuntimeEnv('TELEGRAM_BOT_TOKEN') ?? '').trim();
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
  }
  return token;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Escapes untrusted text for Telegram HTML parse_mode.
 */
export function escapeTelegramHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Escapes untrusted text for Telegram MarkdownV2 parse_mode.
 */
export function escapeTelegramMarkdownV2(text: string): string {
  return text.replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
}

/**
 * Invokes any Telegram Bot API JSON method.
 */
export async function callTelegramBotMethod<T = unknown>(
  method: string,
  payload: Record<string, unknown> = {},
  botToken?: string,
): Promise<T> {
  const token = getTelegramBotToken(botToken);
  const cleanMethod = method.trim().replace(/^\/+/, '');
  if (!cleanMethod) {
    throw new Error('Telegram Bot API method name is required.');
  }

  const response = await fetch(`${TELEGRAM_API_BASE}/bot${token}/${cleanMethod}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const bodyText = await response.text();
  let parsed: TelegramApiEnvelope<T>;
  try {
    parsed = JSON.parse(bodyText) as TelegramApiEnvelope<T>;
  } catch {
    throw new Error(
      `Telegram Bot API ${cleanMethod} returned non-JSON (${response.status}): ${bodyText.slice(0, 200)}`,
    );
  }

  if (!response.ok || !parsed.ok) {
    throw new Error(
      `Telegram Bot API ${cleanMethod} failed (${parsed.error_code ?? response.status}): ${
        parsed.description ?? response.statusText
      }`,
    );
  }

  return parsed.result as T;
}

export async function sendTelegramMessage(
  chatId: number | string,
  text: string,
  opts: TelegramSendMessageOptions = {},
): Promise<TelegramSentMessageResult> {
  const parseMode = opts.parse_mode ?? opts.parseMode;
  const replyMarkup = opts.reply_markup ?? opts.replyMarkup;
  const replyToMessageId = opts.reply_to_message_id ?? opts.replyToMessageId;
  const disableWebPagePreview =
    opts.disable_web_page_preview ?? opts.disableWebPagePreview;
  const disableNotification =
    opts.disable_notification ?? opts.disableNotification;

  return callTelegramBotMethod<TelegramSentMessageResult>(
    'sendMessage',
    {
      chat_id: chatId,
      text,
      ...(parseMode !== undefined ? { parse_mode: parseMode } : {}),
      ...(replyMarkup !== undefined ? { reply_markup: replyMarkup } : {}),
      ...(replyToMessageId !== undefined
        ? { reply_to_message_id: replyToMessageId }
        : {}),
      ...(disableWebPagePreview !== undefined
        ? { disable_web_page_preview: disableWebPagePreview }
        : {}),
      ...(disableNotification !== undefined
        ? { disable_notification: disableNotification }
        : {}),
    },
    opts.botToken,
  );
}

export async function editTelegramMessageText(
  chatId: number | string,
  messageId: number,
  text: string,
  opts: TelegramEditMessageOptions = {},
): Promise<TelegramSentMessageResult | boolean> {
  const parseMode = opts.parse_mode ?? opts.parseMode;
  const replyMarkup = opts.reply_markup ?? opts.replyMarkup;
  const disableWebPagePreview =
    opts.disable_web_page_preview ?? opts.disableWebPagePreview;

  return callTelegramBotMethod<TelegramSentMessageResult | boolean>(
    'editMessageText',
    {
      chat_id: chatId,
      message_id: messageId,
      text,
      ...(parseMode !== undefined ? { parse_mode: parseMode } : {}),
      ...(replyMarkup !== undefined ? { reply_markup: replyMarkup } : {}),
      ...(disableWebPagePreview !== undefined
        ? { disable_web_page_preview: disableWebPagePreview }
        : {}),
    },
    opts.botToken,
  );
}

export async function sendTelegramMediaGroup(
  chatId: number | string,
  mediaItems: TelegramMediaGroupItem[],
  opts: { reply_to_message_id?: number; botToken?: string } = {},
): Promise<TelegramSentMessageResult[]> {
  if (!Array.isArray(mediaItems) || mediaItems.length === 0) {
    throw new Error('mediaItems must be a non-empty array.');
  }

  return callTelegramBotMethod<TelegramSentMessageResult[]>(
    'sendMediaGroup',
    {
      chat_id: chatId,
      media: mediaItems,
      ...(opts.reply_to_message_id !== undefined
        ? { reply_to_message_id: opts.reply_to_message_id }
        : {}),
    },
    opts.botToken,
  );
}

export async function answerTelegramCallbackQuery(
  callbackQueryId: string,
  text?: string,
  showAlert = false,
  botToken?: string,
): Promise<boolean> {
  return callTelegramBotMethod<boolean>(
    'answerCallbackQuery',
    {
      callback_query_id: callbackQueryId,
      ...(text !== undefined ? { text } : {}),
      show_alert: showAlert,
    },
    botToken,
  );
}

export async function getTelegramFileInfo(
  fileId: string,
  botToken?: string,
): Promise<TelegramFileInfo> {
  const trimmed = fileId.trim();
  if (!trimmed) {
    throw new Error('fileId is required for getTelegramFileInfo.');
  }
  return callTelegramBotMethod<TelegramFileInfo>(
    'getFile',
    { file_id: trimmed },
    botToken,
  );
}

/**
 * Downloads Telegram file bytes with strict path traversal & byte-size limits.
 */
export async function downloadTelegramFileBytes(
  filePath: string | undefined,
  maxBytes = DEFAULT_MAX_TELEGRAM_DOWNLOAD_BYTES,
  botToken?: string,
): Promise<Uint8Array> {
  const cleanPath = (filePath ?? '').trim().replace(/^\/+/, '');
  if (!cleanPath || cleanPath.includes('..')) {
    throw new Error('Invalid Telegram file path.');
  }

  const limit =
    Number.isFinite(maxBytes) && maxBytes > 0
      ? Math.floor(maxBytes)
      : DEFAULT_MAX_TELEGRAM_DOWNLOAD_BYTES;

  const token = getTelegramBotToken(botToken);
  const response = await fetch(`${TELEGRAM_API_BASE}/file/bot${token}/${cleanPath}`, {
    method: 'GET',
  });

  if (!response.ok) {
    throw new Error(`Telegram file download failed (${response.status}): ${response.statusText}`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > limit) {
      await response.body?.cancel();
      throw new Error(`Telegram file exceeds max download limit of ${limit} bytes.`);
    }
  }

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > limit) {
      throw new Error(`Telegram file exceeds max download limit of ${limit} bytes.`);
    }
    return new Uint8Array(buffer);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > limit) {
        await reader.cancel();
        throw new Error(`Telegram file exceeds max download limit of ${limit} bytes.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

/**
 * Issues a single-use cryptographic callback nonce via `issue_telegram_nonce` RPC
 * and returns an inline keyboard button bound to the caller's Telegram user ID.
 */
export async function createNonceButton(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  label: string,
  actionType: string,
  payload: Record<string, unknown> = {},
  ttlMinutes = 15,
): Promise<TelegramInlineKeyboardButton> {
  const { data, error } = await supabaseAdmin.rpc('issue_telegram_nonce', {
    p_user_id: telegramUserId,
    p_action_type: actionType,
    p_payload: payload,
    p_ttl_minutes: ttlMinutes,
  });

  if (error || typeof data !== 'string') {
    throw new Error(
      `Failed to issue Telegram callback nonce: ${error?.message ?? 'empty nonce'}`,
    );
  }

  return {
    text: label,
    callback_data: formatNonceCallbackData(data),
  };
}

/**
 * Validates and atomically consumes a single-use callback nonce via `consume_telegram_nonce` RPC.
 */
export async function consumeNonceCallbackData(
  supabaseAdmin: SupabaseClient,
  callbackData: string | undefined,
  telegramUserId: number,
): Promise<ConsumedNonceResult> {
  const nonce = parseNonceCallbackData(callbackData);
  if (!nonce || !Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) {
    return { valid: false, actionType: null, payload: {} };
  }

  const { data, error } = await supabaseAdmin.rpc('consume_telegram_nonce', {
    p_nonce: nonce,
    p_user_id: telegramUserId,
  });

  if (error || !data) {
    return { valid: false, actionType: null, payload: {} };
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { valid?: unknown; action_type?: unknown; payload?: unknown }
    | undefined;

  if (!row || row.valid !== true) {
    return { valid: false, actionType: null, payload: {} };
  }

  return {
    valid: true,
    actionType: typeof row.action_type === 'string' ? row.action_type : null,
    payload: isPlainRecord(row.payload) ? row.payload : {},
  };
}
