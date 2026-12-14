import {
  filterCustomerSafeMessages,
  isCustomerVisibleSenderType,
} from '@/features/support/lib/supportMessageParser';
import { GUEST_TOKEN_STORAGE_KEY } from '@/services/cartService';
import {
  createGuestSupabaseClient,
  supabaseClient,
} from '@/services/supabaseClient';

export { GUEST_TOKEN_STORAGE_KEY };

export type SupportConversationStatus =
  | 'ai_handling'
  | 'awaiting_owner'
  | 'owner_replied'
  | 'resolved';

export type CustomerSupportSenderType = 'customer' | 'ai' | 'owner_direct' | 'system';

export interface CustomerSupportMessage {
  id: string;
  conversation_id: string;
  sender_type: CustomerSupportSenderType;
  content: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CustomerSupportConversation {
  id: string;
  ticket_code: string;
  status: SupportConversationStatus;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  context_product_id: string | null;
  context_order_id: string | null;
  ai_summary: string | null;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface SupportChatContextInput {
  productId?: string;
  productTitle?: string;
  variantLabel?: string;
  orderId?: string;
  orderNumber?: string;
  pageUrl?: string;
}

export interface SendSupportMessageResponse {
  conversation: CustomerSupportConversation;
  customerMessage?: CustomerSupportMessage;
  replyMessage: CustomerSupportMessage;
  escalated: boolean;
  ticketCode: string;
  rateLimitRemaining?: number;
}

export interface FetchCustomerConversationParams {
  conversationId?: string | null;
  ticketCode?: string | null;
  guestToken?: string | null;
}

export interface FetchCustomerConversationResult {
  conversation: CustomerSupportConversation | null;
  messages: CustomerSupportMessage[];
}

export interface SendCustomerSupportMessageParams {
  conversationId?: string | null;
  guestToken?: string | null;
  message: string;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  requestHuman?: boolean;
  context?: SupportChatContextInput | null;
}

export const SUPPORT_RATE_LIMIT_MESSAGE =
  'Message limit reached. Please call or WhatsApp our studio directly.';

/**
 * Typed error raised when `support-chat-respond` returns HTTP 429 rate-limit exceeded.
 */
export class SupportRateLimitError extends Error {
  readonly status = 429;

  constructor(message = SUPPORT_RATE_LIMIT_MESSAGE) {
    super(message);
    this.name = 'SupportRateLimitError';
  }
}

interface DynamicRpcResponse {
  data: unknown;
  error: { message?: string } | null;
}

interface DynamicRpcClient {
  rpc: (fn: string, params?: Record<string, unknown>) => Promise<DynamicRpcResponse>;
}

const VALID_CONVERSATION_STATUSES: ReadonlySet<SupportConversationStatus> = new Set([
  'ai_handling',
  'awaiting_owner',
  'owner_replied',
  'resolved',
]);

const FORBIDDEN_METADATA_KEYS: ReadonlySet<string> = new Set([
  'raw_owner_instruction',
  'owner_instruction',
  'internal_note',
  'telegram_message_id',
  'telegram_chat_id',
]);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cachedGuestToken: string | null = null;
let cachedGuestClient: ReturnType<typeof createGuestSupabaseClient> | null = null;

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = (Math.random() * 16) | 0;
    const val = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return val.toString(16);
  });
}

/**
 * Returns `overrideToken` if supplied and valid, or reads/creates the persisted
 * guest token in `localStorage` under `giftology_guest_token`.
 */
export function getOrCreateSupportGuestToken(overrideToken?: string): string {
  const trimmedOverride = overrideToken?.trim();
  if (trimmedOverride && trimmedOverride.length >= 4) {
    return trimmedOverride;
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(GUEST_TOKEN_STORAGE_KEY)?.trim();
      if (existing && existing.length >= 12) {
        return existing;
      }
      const created = generateUuidV4();
      window.localStorage.setItem(GUEST_TOKEN_STORAGE_KEY, created);
      return created;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }

  return generateUuidV4();
}

function getSupportClient(guestToken?: string | null) {
  const resolvedToken = getOrCreateSupportGuestToken(guestToken ?? undefined);
  if (cachedGuestClient && cachedGuestToken === resolvedToken) {
    return { client: cachedGuestClient, guestToken: resolvedToken };
  }
  cachedGuestToken = resolvedToken;
  cachedGuestClient = createGuestSupabaseClient(resolvedToken);
  return { client: cachedGuestClient, guestToken: resolvedToken };
}

function sanitizeMetadata(rawMetadata: unknown): Record<string, unknown> {
  if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
    return {};
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawMetadata as Record<string, unknown>)) {
    if (!FORBIDDEN_METADATA_KEYS.has(key)) {
      clean[key] = value;
    }
  }
  return clean;
}

function toCustomerMessage(raw: unknown): CustomerSupportMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const row = raw as {
    id?: unknown;
    conversation_id?: unknown;
    sender_type?: string | null;
    content?: unknown;
    metadata?: unknown;
    created_at?: unknown;
    raw_owner_instruction?: unknown;
  };

  const safeRows = filterCustomerSafeMessages([row]);
  const safeRow = safeRows[0];
  if (!safeRow) {
    return null;
  }

  const senderType = typeof safeRow.sender_type === 'string' ? safeRow.sender_type : '';
  if (!isCustomerVisibleSenderType(senderType)) {
    return null;
  }

  const id = typeof safeRow.id === 'string' ? safeRow.id : '';
  const conversationId =
    typeof safeRow.conversation_id === 'string' ? safeRow.conversation_id : '';
  const content = typeof safeRow.content === 'string' ? safeRow.content : '';
  if (!id || !conversationId) {
    return null;
  }

  return {
    id,
    conversation_id: conversationId,
    sender_type: senderType as CustomerSupportSenderType,
    content,
    metadata: sanitizeMetadata(safeRow.metadata),
    created_at:
      typeof safeRow.created_at === 'string' && safeRow.created_at.length > 0
        ? safeRow.created_at
        : new Date().toISOString(),
  };
}

function toCustomerMessages(rawList: unknown): CustomerSupportMessage[] {
  if (!Array.isArray(rawList)) {
    return [];
  }

  const typedRows = rawList.filter(
    (item): item is { sender_type?: string | null; raw_owner_instruction?: unknown } =>
      Boolean(item && typeof item === 'object' && !Array.isArray(item)),
  );
  const filteredRows = filterCustomerSafeMessages(typedRows);

  const result: CustomerSupportMessage[] = [];
  for (const row of filteredRows) {
    const sanitized = toCustomerMessage(row);
    if (sanitized) {
      result.push(sanitized);
    }
  }
  return result;
}

function toCustomerConversation(raw: unknown): CustomerSupportConversation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id : '';
  const ticketCode = typeof row.ticket_code === 'string' ? row.ticket_code : '';
  if (!id || !ticketCode) {
    return null;
  }

  const rawStatus = typeof row.status === 'string' ? row.status : 'ai_handling';
  const status: SupportConversationStatus = VALID_CONVERSATION_STATUSES.has(
    rawStatus as SupportConversationStatus,
  )
    ? (rawStatus as SupportConversationStatus)
    : 'ai_handling';

  const nowIso = new Date().toISOString();

  return {
    id,
    ticket_code: ticketCode,
    status,
    customer_name: typeof row.customer_name === 'string' ? row.customer_name : null,
    customer_phone: typeof row.customer_phone === 'string' ? row.customer_phone : null,
    customer_email: typeof row.customer_email === 'string' ? row.customer_email : null,
    context_product_id:
      typeof row.context_product_id === 'string' ? row.context_product_id : null,
    context_order_id:
      typeof row.context_order_id === 'string' ? row.context_order_id : null,
    ai_summary: typeof row.ai_summary === 'string' ? row.ai_summary : null,
    last_seen_at:
      typeof row.last_seen_at === 'string' ? row.last_seen_at : nowIso,
    created_at: typeof row.created_at === 'string' ? row.created_at : nowIso,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : nowIso,
  };
}

function sanitizeContextForEdgeFunction(
  context: SupportChatContextInput | null | undefined,
): Record<string, string> | undefined {
  if (!context) return undefined;
  const clean: Record<string, string> = {};
  if (context.productId && UUID_REGEX.test(context.productId.trim())) {
    clean.productId = context.productId.trim();
  }
  if (context.orderId && UUID_REGEX.test(context.orderId.trim())) {
    clean.orderId = context.orderId.trim();
  }
  if (context.orderNumber && context.orderNumber.trim().length > 0) {
    clean.orderNumber = context.orderNumber.trim().slice(0, 40);
  }
  if (context.pageUrl && context.pageUrl.trim().length > 0) {
    clean.pageUrl = context.pageUrl.trim().slice(0, 400);
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

/**
 * Fetches the customer's support conversation and customer-visible messages via
 * `support_get_customer_conversation` RPC (scoped by `guestToken` or active auth user),
 * defensively filtered with `filterCustomerSafeMessages` so `owner_instruction`,
 * `internal_note`, and `raw_owner_instruction` never appear on the storefront.
 */
export async function fetchCustomerConversation(
  params: FetchCustomerConversationParams = {},
): Promise<FetchCustomerConversationResult> {
  const { client, guestToken } = getSupportClient(params.guestToken);
  const ticketCode = params.ticketCode?.trim() || null;
  const conversationId =
    params.conversationId && UUID_REGEX.test(params.conversationId.trim())
      ? params.conversationId.trim()
      : null;

  try {
    const rpcClient = client as unknown as DynamicRpcClient;
    const { data, error } = await rpcClient.rpc('support_get_customer_conversation', {
      p_ticket_code: ticketCode,
      p_conversation_id: conversationId,
      p_guest_token: guestToken,
    });

    if (!error && data) {
      const payload = Array.isArray(data)
        ? (data[0] as Record<string, unknown> | undefined)
        : (data as Record<string, unknown>);

      if (payload) {
        if (payload.conversation === null) {
          return { conversation: null, messages: [] };
        }
        const convCandidate =
          payload.conversation && typeof payload.conversation === 'object'
            ? payload.conversation
            : payload;
        const conversation = toCustomerConversation(convCandidate);
        const messages = toCustomerMessages(payload.messages);
        if (conversation) {
          return { conversation, messages };
        }
      }
    }
  } catch {
    // Fall through to customer-safe view query
  }

  try {
    const convSelect =
      'id, ticket_code, status, customer_name, customer_phone, customer_email, context_product_id, context_order_id, last_seen_at, created_at, updated_at';

    let convQuery = client.from('support_conversations').select(convSelect);
    if (conversationId) {
      convQuery = convQuery.eq('id', conversationId);
    } else if (ticketCode) {
      convQuery = convQuery.eq('ticket_code', ticketCode);
    } else {
      convQuery = convQuery.eq('guest_token', guestToken);
    }

    const { data: convRow, error: convError } = await convQuery
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (convError || !convRow) {
      return { conversation: null, messages: [] };
    }

    const conversation = toCustomerConversation(convRow);
    if (!conversation) {
      return { conversation: null, messages: [] };
    }

    const { data: msgRows, error: msgError } = await client
      .from('support_messages_customer_view')
      .select('id, conversation_id, sender_type, content, metadata, created_at')
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: true });

    if (msgError || !msgRows) {
      return { conversation, messages: [] };
    }

    return {
      conversation,
      messages: toCustomerMessages(msgRows),
    };
  } catch {
    return { conversation: null, messages: [] };
  }
}

/**
 * Invokes the `support-chat-respond` Edge Function (`POST /functions/v1/support-chat-respond`).
 * Throws `SupportRateLimitError` on HTTP 429 rate-limit responses.
 */
export async function sendCustomerSupportMessage(
  params: SendCustomerSupportMessageParams,
): Promise<SendSupportMessageResponse> {
  const trimmedMessage = params.message.trim();
  if (!trimmedMessage) {
    throw new Error('Please enter a message before sending.');
  }

  const { client, guestToken } = getSupportClient(params.guestToken);
  const validConversationId =
    params.conversationId && UUID_REGEX.test(params.conversationId.trim())
      ? params.conversationId.trim()
      : undefined;

  const { data: sessionData } = await supabaseClient.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  const headers: Record<string, string> = {
    'x-guest-token': guestToken,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const { data, error } = await client.functions.invoke('support-chat-respond', {
    body: {
      conversationId: validConversationId,
      guestToken,
      message: trimmedMessage,
      customerName: params.customerName ?? undefined,
      customerPhone: params.customerPhone ?? undefined,
      customerEmail: params.customerEmail ?? undefined,
      requestHuman: params.requestHuman === true ? true : undefined,
      context: sanitizeContextForEdgeFunction(params.context),
    },
    headers,
  });

  if (error) {
    const errObj = error as {
      message?: string;
      status?: number;
      context?: Response;
    };
    let statusCode = typeof errObj.status === 'number' ? errObj.status : 0;
    let serverMessage = '';

    if (errObj.context && typeof errObj.context.status === 'number') {
      statusCode = errObj.context.status;
      if (typeof errObj.context.clone === 'function') {
        try {
          const parsedErr = (await errObj.context.clone().json()) as {
            error?: string;
            message?: string;
            rate_limited?: boolean;
          };
          serverMessage = parsedErr.message || parsedErr.error || '';
          if (parsedErr.rate_limited) {
            statusCode = 429;
          }
        } catch {
          // Ignore non-JSON error body
        }
      }
    }

    const combinedMsg = (serverMessage || errObj.message || '').toLowerCase();
    const isRateLimited =
      statusCode === 429 ||
      combinedMsg.includes('429') ||
      combinedMsg.includes('rate limit') ||
      combinedMsg.includes('too many requests');

    if (isRateLimited) {
      throw new SupportRateLimitError(SUPPORT_RATE_LIMIT_MESSAGE);
    }

    throw new Error(
      serverMessage ||
        'Our concierge is temporarily unavailable. Please try again in a moment.',
    );
  }

  const payload = (data ?? {}) as Record<string, unknown>;
  if (payload.rate_limited === true || payload.status === 429) {
    throw new SupportRateLimitError(SUPPORT_RATE_LIMIT_MESSAGE);
  }

  const conversation = toCustomerConversation(
    payload.conversation ?? (payload.id && payload.ticket_code ? payload : null),
  );
  if (!conversation) {
    throw new Error('Invalid support conversation response received.');
  }

  const customerMessage = toCustomerMessage(
    payload.customerMessage ?? payload.customer_message,
  ) ?? undefined;

  let replyMessage = toCustomerMessage(
    payload.replyMessage ??
      payload.reply_message ??
      payload.messageRecord ??
      payload.assistantMessage ??
      payload.assistant_message ??
      payload.ai_message,
  );

  if (!replyMessage) {
    const fallbackReplyText =
      typeof payload.reply === 'string' && payload.reply.trim().length > 0
        ? payload.reply.trim()
        : 'Thank you for reaching out. Our concierge has received your message.';

    replyMessage = {
      id: `ai_${Date.now()}`,
      conversation_id: conversation.id,
      sender_type: 'ai',
      content: fallbackReplyText,
      metadata:
        payload.needsEscalationDetails === true
          ? { needs_escalation_details: true }
          : {},
      created_at: new Date().toISOString(),
    };
  }

  const ticketCode =
    typeof payload.ticketCode === 'string' && payload.ticketCode.trim().length > 0
      ? payload.ticketCode.trim()
      : conversation.ticket_code;

  const rateLimitRemaining =
    typeof payload.rateLimitRemaining === 'number' &&
    Number.isFinite(payload.rateLimitRemaining)
      ? payload.rateLimitRemaining
      : undefined;

  return {
    conversation,
    customerMessage,
    replyMessage,
    escalated: Boolean(payload.escalated),
    ticketCode,
    rateLimitRemaining,
  };
}

/**
 * Lightweight heartbeat updating `support_conversations.last_seen_at` while the drawer is open.
 */
export async function touchSupportLastSeen(
  conversationId: string,
  guestToken: string,
): Promise<void> {
  const trimmedId = conversationId.trim();
  if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
    return;
  }

  const { client, guestToken: resolvedToken } = getSupportClient(guestToken);

  try {
    const rpcClient = client as unknown as DynamicRpcClient;
    const { error } = await rpcClient.rpc('support_touch_presence', {
      p_conversation_id: trimmedId,
      p_guest_token: resolvedToken,
    });
    if (!error) {
      return;
    }
  } catch {
    // Graceful no-op when offline or unseeded
  }
}

/**
 * Subscribes to Realtime inserts on `support_messages` and updates on
 * `support_conversations` for a single conversation thread.
 *
 * STRICT PRIVACY: Drops any Realtime event whose `sender_type` is not in
 * `('customer', 'ai', 'owner_direct', 'system')` and explicitly omits
 * `raw_owner_instruction` before invoking `onMessage`.
 */
export function subscribeToCustomerSupportMessages(
  conversationId: string,
  guestToken: string,
  onMessage: (msg: CustomerSupportMessage) => void,
  onStatusChange?: (status: SupportConversationStatus) => void,
): () => void {
  const trimmedId = conversationId.trim();
  if (!trimmedId) {
    return () => {};
  }

  const { client } = getSupportClient(guestToken);
  const channel = client.channel(`support:${trimmedId}`);

  channel.on(
    'postgres_changes',
    {
      event: 'INSERT',
      schema: 'public',
      table: 'support_messages',
      filter: `conversation_id=eq.${trimmedId}`,
    },
    (payload) => {
      const nextRow = payload.new as Record<string, unknown> | undefined;
      if (!nextRow || typeof nextRow !== 'object') {
        return;
      }

      const senderType =
        typeof nextRow.sender_type === 'string' ? nextRow.sender_type : '';
      if (!isCustomerVisibleSenderType(senderType)) {
        return;
      }

      // Explicitly construct a customer-safe record omitting raw_owner_instruction
      const { raw_owner_instruction: _omitted, ...safeCandidate } = nextRow;
      void _omitted;

      const sanitized = toCustomerMessage(safeCandidate);
      if (sanitized) {
        onMessage(sanitized);
      }
    },
  );

  if (onStatusChange) {
    channel.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'support_conversations',
        filter: `id=eq.${trimmedId}`,
      },
      (payload) => {
        const nextConv = payload.new as Record<string, unknown> | undefined;
        if (!nextConv || typeof nextConv !== 'object') {
          return;
        }
        const status = nextConv.status;
        if (
          typeof status === 'string' &&
          VALID_CONVERSATION_STATUSES.has(status as SupportConversationStatus)
        ) {
          onStatusChange(status as SupportConversationStatus);
        }
      },
    );
  }

  channel.subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
