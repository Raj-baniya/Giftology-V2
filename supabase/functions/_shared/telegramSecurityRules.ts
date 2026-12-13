export const CANONICAL_STAFF_ROLES = [
  'super_admin',
  'operations',
  'catalog_manager',
  'support',
] as const;

export type CanonicalStaffRole = (typeof CANONICAL_STAFF_ROLES)[number];

export type TelegramRouteKind =
  | 'callback'
  | 'escalation_reply'
  | 'active_intake_reply'
  | 'active_agent_reply'
  | 'intake_media'
  | 'slash_command'
  | 'natural_language_agent';

export interface TelegramPriorityInput {
  hasCallbackQuery: boolean;
  isReplyToEscalation: boolean;
  hasActiveIntakeReply: boolean;
  hasActiveAgentReply: boolean;
  hasMediaOrZip: boolean;
  text: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const textEncoder = new TextEncoder();

/**
 * Constant-time UTF-8 string equality check to prevent timing side-channel leaks.
 */
export function constantTimeEqualText(a: string, b: string): boolean {
  const aBytes = textEncoder.encode(a);
  const bBytes = textEncoder.encode(b);
  if (aBytes.length !== bBytes.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i]! ^ bBytes[i]!;
  }
  return diff === 0;
}

/**
 * Pure verifier comparing an incoming X-Telegram-Bot-Api-Secret-Token header
 * against the expected webhook secret in constant time.
 */
export function verifyTelegramWebhookSecretWithExpected(
  headerToken: string | null,
  expectedSecret: string | undefined,
): boolean {
  if (!expectedSecret || expectedSecret.trim().length === 0) {
    return false;
  }
  if (!headerToken || headerToken.trim().length === 0) {
    return false;
  }
  return constantTimeEqualText(headerToken.trim(), expectedSecret.trim());
}

export function isCanonicalStaffRole(role: unknown): role is CanonicalStaffRole {
  return (
    typeof role === 'string' &&
    (CANONICAL_STAFF_ROLES as readonly string[]).includes(role)
  );
}

/**
 * Formats a cryptographic UUID nonce into Telegram's <=64-byte callback_data token ("n:<uuid>").
 */
export function formatNonceCallbackData(nonce: string): string {
  const trimmed = nonce.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new Error('Callback nonce must be a valid UUID.');
  }
  return `n:${trimmed}`;
}

/**
 * Extracts and validates a UUID nonce from Telegram callback_data ("n:<uuid>").
 */
export function parseNonceCallbackData(data: string | undefined): string | null {
  if (!data || typeof data !== 'string') {
    return null;
  }
  if (!data.startsWith('n:')) {
    return null;
  }
  const candidate = data.slice(2).trim();
  return UUID_REGEX.test(candidate) ? candidate : null;
}

/**
 * Pure deterministic priority classifier for incoming Telegram updates.
 * Hierarchy:
 * 1. callback_query
 * 2. reply to support escalation
 * 3. /cancel slash command (always exits active prompts)
 * 4. active intake prompt awaiting_field
 * 5. active agent interview session
 * 6. photo / media group / zip / document -> intake_media
 * 7. any other /command -> slash_command
 * 8. fallback -> natural_language_agent
 */
export function classifyTelegramIncomingPriority(
  input: TelegramPriorityInput,
): TelegramRouteKind {
  if (input.hasCallbackQuery) {
    return 'callback';
  }
  if (input.isReplyToEscalation) {
    return 'escalation_reply';
  }

  const trimmedText = (input.text ?? '').trim();
  if (trimmedText.toLowerCase().startsWith('/cancel')) {
    return 'slash_command';
  }

  if (input.hasActiveIntakeReply) {
    return 'active_intake_reply';
  }
  if (input.hasActiveAgentReply) {
    return 'active_agent_reply';
  }
  if (input.hasMediaOrZip) {
    return 'intake_media';
  }
  if (trimmedText.startsWith('/')) {
    return 'slash_command';
  }
  return 'natural_language_agent';
}
