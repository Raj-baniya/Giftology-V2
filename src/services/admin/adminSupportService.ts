import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';

export type SupportConversationStatus =
  | 'ai_handling'
  | 'awaiting_owner'
  | 'owner_replied'
  | 'resolved';

export type SupportPriority = 'normal' | 'high' | 'urgent';

export type SupportMessageSenderType =
  | 'customer'
  | 'ai'
  | 'owner_instruction'
  | 'owner_direct'
  | 'internal_note'
  | 'system';

export type RelayOwnerReplyMode =
  | 'polish'
  | 'preview'
  | 'direct'
  | 'send_draft'
  | 'internal_note';

export interface AdminSupportConversation {
  id: string;
  ticket_code: string;
  status: SupportConversationStatus;
  priority: SupportPriority;
  customer_id: string | null;
  guest_token: string;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  context_product_id: string | null;
  context_order_id: string | null;
  telegram_message_id: number | null;
  ai_summary: string | null;
  draft_owner_reply: string | null;
  escalated_at: string | null;
  resolved_at: string | null;
  last_customer_msg_at: string | null;
  last_owner_reply_at: string | null;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface AdminSupportMessage {
  id: string;
  conversation_id: string;
  sender_type: SupportMessageSenderType;
  content: string;
  raw_owner_instruction: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdminSupportCustomer360Order {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  fulfillment_status: string | null;
  total_amount: number;
  is_gift: boolean;
  scheduled_delivery_date: string | null;
  created_at: string;
}

export interface AdminSupportCustomer360Product {
  id: string;
  title: string;
  slug: string;
  status: string | null;
  delivery_sla_days: number | null;
  same_day_eligible: boolean | null;
  base_price: number | null;
  image_url: string | null;
}

export interface AdminSupportCustomer360 {
  conversation_id: string;
  ticket_code: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  is_pii_masked: boolean;
  ltv: number;
  total_orders: number;
  self_orders: number;
  gift_orders: number;
  loyalty_points_balance: number | null;
  context_product: AdminSupportCustomer360Product | null;
  context_order: AdminSupportCustomer360Order | null;
  recent_orders: AdminSupportCustomer360Order[];
}

export type SupportCustomer360 = AdminSupportCustomer360;

export interface SupportTriageCounts {
  all: number;
  awaiting_owner: number;
  ai_handling: number;
  owner_replied: number;
  resolved: number;
  overdue_awaiting: number;
}

export interface ListSupportConversationsParams {
  status?: SupportConversationStatus | 'all';
  search?: string;
  limit?: number;
}

export interface ListSupportConversationsResult {
  conversations: AdminSupportConversation[];
  counts: SupportTriageCounts;
}

export interface RelayOwnerReplyInput {
  conversationId: string;
  mode: RelayOwnerReplyMode;
  rawInstruction?: string;
  text?: string;
  instructionId?: string;
}

export interface RelayOwnerReplyResult {
  ok: boolean;
  mode: RelayOwnerReplyMode;
  conversation_id: string;
  previewText: string | null;
  sentMessage: AdminSupportMessage | null;
  conversation: AdminSupportConversation | null;
  draft_text: string | null;
  instruction_id: string | null;
  message_id: string | null;
  status: SupportConversationStatus | null;
  sent_at: string | null;
  ai_provider: string | null;
  offlineNotified: boolean;
}

export interface UpdateSupportTicketStatusInput {
  conversationId: string;
  status: SupportConversationStatus;
  priority?: SupportPriority;
}

export interface SubscribeAdminSupportInboxOptions {
  activeConversationId?: string | null;
  onConversationEvent?: () => void;
  onMessageEvent?: () => void;
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SLA_BREACH_MINUTES = 15;

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNullableString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function asNullableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asNullableBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function normalizeStatus(value: unknown): SupportConversationStatus {
  switch (value) {
    case 'awaiting_owner':
    case 'owner_replied':
    case 'resolved':
    case 'ai_handling':
      return value;
    default:
      return 'ai_handling';
  }
}

function normalizePriority(value: unknown): SupportPriority {
  if (value === 'high' || value === 'urgent') {
    return value;
  }
  return 'normal';
}

function normalizeSenderType(value: unknown): SupportMessageSenderType {
  switch (value) {
    case 'customer':
    case 'ai':
    case 'owner_direct':
    case 'system':
    case 'owner_instruction':
    case 'internal_note':
      return value;
    default:
      return 'system';
  }
}

function normalizeConversation(raw: unknown): AdminSupportConversation {
  const rec = asRecord(raw);
  const nowIso = new Date().toISOString();

  return {
    id: String(rec.id ?? ''),
    ticket_code: String(rec.ticket_code ?? 'ENQ-0000'),
    status: normalizeStatus(rec.status),
    priority: normalizePriority(rec.priority),
    customer_id: asNullableString(rec.customer_id),
    guest_token: String(rec.guest_token ?? ''),
    customer_name: asNullableString(rec.customer_name),
    customer_phone: asNullableString(rec.customer_phone),
    customer_email: asNullableString(rec.customer_email),
    context_product_id: asNullableString(rec.context_product_id),
    context_order_id: asNullableString(rec.context_order_id),
    telegram_message_id: asNullableNumber(rec.telegram_message_id),
    ai_summary: asNullableString(rec.ai_summary),
    draft_owner_reply: asNullableString(rec.draft_owner_reply),
    escalated_at: asNullableString(rec.escalated_at),
    resolved_at: asNullableString(rec.resolved_at),
    last_customer_msg_at: asNullableString(rec.last_customer_msg_at),
    last_owner_reply_at: asNullableString(rec.last_owner_reply_at),
    last_seen_at: asNullableString(rec.last_seen_at) ?? nowIso,
    created_at: asNullableString(rec.created_at) ?? nowIso,
    updated_at: asNullableString(rec.updated_at) ?? nowIso,
  };
}

function normalizeMessage(raw: unknown): AdminSupportMessage {
  const rec = asRecord(raw);
  const metadata = asRecord(rec.metadata as Json);

  return {
    id: String(rec.id ?? ''),
    conversation_id: String(rec.conversation_id ?? ''),
    sender_type: normalizeSenderType(rec.sender_type),
    content: String(rec.content ?? ''),
    raw_owner_instruction:
      typeof rec.raw_owner_instruction === 'string'
        ? rec.raw_owner_instruction
        : null,
    metadata,
    created_at: asNullableString(rec.created_at) ?? new Date().toISOString(),
  };
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Resolves the canonical timestamp used to compute SLA wait age for a ticket.
 */
export function getConversationSlaReferenceIso(
  conversation: Pick<
    AdminSupportConversation,
    'escalated_at' | 'last_customer_msg_at' | 'created_at'
  >,
): string {
  return (
    conversation.escalated_at ??
    conversation.last_customer_msg_at ??
    conversation.created_at
  );
}

/**
 * Returns elapsed waiting time in minutes for a conversation based on its SLA reference timestamp.
 */
export function getSlaWaitMinutes(
  conversation: Pick<
    AdminSupportConversation,
    'escalated_at' | 'last_customer_msg_at' | 'created_at'
  >,
  nowMs: number = Date.now(),
): number {
  const refMs = parseTimestampMs(getConversationSlaReferenceIso(conversation));
  if (refMs <= 0) return 0;
  return Math.max(0, Math.floor((nowMs - refMs) / 60_000));
}

/**
 * Checks whether an awaiting-owner ticket has breached the 15-minute SLA threshold.
 */
export function isSlaBreached(
  conversation: Pick<
    AdminSupportConversation,
    'status' | 'escalated_at' | 'last_customer_msg_at' | 'created_at'
  >,
  thresholdMinutes: number = SLA_BREACH_MINUTES,
  nowMs: number = Date.now(),
): boolean {
  if (conversation.status !== 'awaiting_owner') return false;
  return getSlaWaitMinutes(conversation, nowMs) > thresholdMinutes;
}

/**
 * Formats an ISO timestamp into a compact tabular-friendly waiting age label (e.g. "4m", "22m", "2h 15m").
 */
export function formatWaitingAge(
  iso: string | null,
  nowMs: number = Date.now(),
): string {
  const ms = parseTimestampMs(iso);
  if (ms <= 0) return '—';
  const diffMin = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  if (diffMin < 1) return '<1m';
  if (diffMin < 60) return `${diffMin}m`;
  const hours = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  if (hours < 24) {
    return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function looksMaskedPii(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.includes('***') || value.includes('••••') || value.includes('••');
}

function getLatestActivityMs(conv: AdminSupportConversation): number {
  return Math.max(
    parseTimestampMs(conv.last_customer_msg_at),
    parseTimestampMs(conv.last_owner_reply_at),
    parseTimestampMs(conv.updated_at),
    parseTimestampMs(conv.created_at),
  );
}

const PRIORITY_RANK: Record<SupportPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
};

function sortSupportConversations(
  items: AdminSupportConversation[],
  statusFilter: SupportConversationStatus | 'all',
): AdminSupportConversation[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (statusFilter === 'awaiting_owner') {
      const priorityDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (priorityDiff !== 0) return priorityDiff;
      const aSla = parseTimestampMs(getConversationSlaReferenceIso(a));
      const bSla = parseTimestampMs(getConversationSlaReferenceIso(b));
      if (aSla !== bSla) return aSla - bSla;
      return getLatestActivityMs(b) - getLatestActivityMs(a);
    }

    if (statusFilter === 'all') {
      const aAwaiting = a.status === 'awaiting_owner';
      const bAwaiting = b.status === 'awaiting_owner';
      if (aAwaiting && !bAwaiting) return -1;
      if (!aAwaiting && bAwaiting) return 1;
      if (aAwaiting && bAwaiting) {
        const priorityDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (priorityDiff !== 0) return priorityDiff;
        const aSla = parseTimestampMs(getConversationSlaReferenceIso(a));
        const bSla = parseTimestampMs(getConversationSlaReferenceIso(b));
        if (aSla !== bSla) return aSla - bSla;
      }
    }

    return getLatestActivityMs(b) - getLatestActivityMs(a);
  });
  return copy;
}

function matchesSearchQuery(
  conv: AdminSupportConversation,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true;
  return (
    conv.ticket_code.toLowerCase().includes(normalizedQuery) ||
    (conv.customer_name ?? '').toLowerCase().includes(normalizedQuery) ||
    (conv.customer_phone ?? '').toLowerCase().includes(normalizedQuery) ||
    (conv.customer_email ?? '').toLowerCase().includes(normalizedQuery) ||
    (conv.ai_summary ?? '').toLowerCase().includes(normalizedQuery)
  );
}

function computeTriageCounts(
  rows: readonly AdminSupportConversation[],
  nowMs: number = Date.now(),
): SupportTriageCounts {
  const counts: SupportTriageCounts = {
    all: 0,
    awaiting_owner: 0,
    ai_handling: 0,
    owner_replied: 0,
    resolved: 0,
    overdue_awaiting: 0,
  };

  for (const conv of rows) {
    counts.all += 1;
    counts[conv.status] += 1;
    if (isSlaBreached(conv, SLA_BREACH_MINUTES, nowMs)) {
      counts.overdue_awaiting += 1;
    }
  }

  return counts;
}

/**
 * Lists support conversations with live triage tab counts, ordered by escalation/updated priority.
 */
export async function listSupportConversations(
  params: ListSupportConversationsParams = {},
): Promise<ListSupportConversationsResult> {
  const statusFilter = params.status ?? 'awaiting_owner';
  const normalizedQuery = (params.search ?? '').trim().toLowerCase();
  const limit =
    typeof params.limit === 'number' && params.limit > 0
      ? Math.min(params.limit, 500)
      : 250;

  const { data, error } = await supabaseClient
    .from('support_conversations')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(500);

  if (error) {
    throw new Error(error.message);
  }

  const allNormalized = (data ?? []).map(normalizeConversation);
  const counts = computeTriageCounts(allNormalized);

  const filtered = allNormalized.filter((conv) => {
    if (statusFilter !== 'all' && conv.status !== statusFilter) {
      return false;
    }
    return matchesSearchQuery(conv, normalizedQuery);
  });

  const sorted = sortSupportConversations(filtered, statusFilter);
  return {
    conversations: sorted.slice(0, limit),
    counts,
  };
}

/**
 * Fetches live ticket counts grouped by canonical support_conversations status.
 */
export async function fetchSupportTriageCounts(): Promise<SupportTriageCounts> {
  const { data, error } = await supabaseClient
    .from('support_conversations')
    .select('id, status, escalated_at, last_customer_msg_at, created_at')
    .limit(1000);

  if (error) {
    throw new Error(error.message);
  }

  const normalized = (data ?? []).map(normalizeConversation);
  return computeTriageCounts(normalized);
}

/**
 * Fetches support conversations filtered by status and search term, with awaiting_owner ordered oldest-SLA-first.
 */
export async function fetchSupportConversations(
  statusFilter: SupportConversationStatus | 'all' = 'awaiting_owner',
  searchQuery: string = '',
): Promise<AdminSupportConversation[]> {
  let query = supabaseClient
    .from('support_conversations')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(250);

  if (statusFilter !== 'all') {
    query = query.eq('status', statusFilter);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  const normalized = (data ?? []).map(normalizeConversation);
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? normalized.filter((conv) => matchesSearchQuery(conv, q))
    : normalized;

  return sortSupportConversations(filtered, statusFilter);
}

/**
 * Resolves a support conversation from either a UUID or a ticket code (e.g. "ENQ-1042" or "#ENQ-1042").
 */
export async function getSupportConversationByTicketOrId(
  idOrTicketCode: string,
): Promise<AdminSupportConversation | null> {
  const cleaned = idOrTicketCode.trim().replace(/^#/, '');
  if (!cleaned) return null;

  if (UUID_REGEX.test(cleaned)) {
    const { data, error } = await supabaseClient
      .from('support_conversations')
      .select('*')
      .eq('id', cleaned)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }
    return data ? normalizeConversation(data) : null;
  }

  const normalizedCode = cleaned.toUpperCase();
  const { data, error } = await supabaseClient
    .from('support_conversations')
    .select('*')
    .ilike('ticket_code', normalizedCode)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data ? normalizeConversation(data) : null;
}

export const fetchSupportConversationByTicketOrId =
  getSupportConversationByTicketOrId;

/**
 * Fetches the full admin transcript for a conversation, including owner_instruction, internal_note, and raw_owner_instruction.
 */
export async function listSupportConversationMessages(
  conversationId: string,
): Promise<AdminSupportMessage[]> {
  const { data, error } = await supabaseClient
    .from('support_messages')
    .select(
      'id, conversation_id, sender_type, content, raw_owner_instruction, metadata, created_at',
    )
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map(normalizeMessage);
}

export const fetchSupportThreadMessages = listSupportConversationMessages;

function normalizeCustomer360Order(
  raw: unknown,
): AdminSupportCustomer360Order | null {
  const rec = asRecord(raw);
  const id = asNullableString(rec.id);
  const orderNumber = asNullableString(rec.order_number);
  if (!id || !orderNumber) return null;

  return {
    id,
    order_number: orderNumber,
    status: String(rec.status ?? 'pending_payment'),
    payment_status: String(rec.payment_status ?? ''),
    fulfillment_status: asNullableString(rec.fulfillment_status),
    total_amount: asNullableNumber(rec.total_amount) ?? 0,
    is_gift: Boolean(rec.is_gift),
    scheduled_delivery_date: asNullableString(rec.scheduled_delivery_date),
    created_at: asNullableString(rec.created_at) ?? new Date().toISOString(),
  };
}

function normalizeCustomer360Product(
  raw: unknown,
): AdminSupportCustomer360Product | null {
  const rec = asRecord(raw);
  const id = asNullableString(rec.id);
  const title = asNullableString(rec.title);
  if (!id || !title) return null;

  return {
    id,
    title,
    slug: String(rec.slug ?? ''),
    status: asNullableString(rec.status),
    delivery_sla_days: asNullableNumber(rec.delivery_sla_days),
    same_day_eligible: asNullableBoolean(rec.same_day_eligible),
    base_price:
      asNullableNumber(rec.base_price) ?? asNullableNumber(rec.price),
    image_url:
      asNullableString(rec.primary_image_url) ??
      asNullableString(rec.image_url) ??
      asNullableString(rec.url) ??
      asNullableString(rec.storage_path),
  };
}

function isCountableLtvOrder(status: string, paymentStatus: string): boolean {
  if (
    status === 'cancelled' ||
    status === 'expired' ||
    status === 'pending_payment' ||
    status === 'refunded'
  ) {
    return false;
  }
  if (!paymentStatus) {
    return true;
  }
  return (
    paymentStatus === 'captured' ||
    paymentStatus === 'partially_refunded' ||
    status === 'paid' ||
    status === 'delivered' ||
    status === 'dispatched' ||
    status === 'ready_to_pack' ||
    status === 'processing_fulfillment'
  );
}

function emptyCustomer360(conversationId: string): AdminSupportCustomer360 {
  return {
    conversation_id: conversationId,
    ticket_code: null,
    customer_id: null,
    customer_name: null,
    customer_email: null,
    customer_phone: null,
    is_pii_masked: false,
    ltv: 0,
    total_orders: 0,
    self_orders: 0,
    gift_orders: 0,
    loyalty_points_balance: null,
    context_product: null,
    context_order: null,
    recent_orders: [],
  };
}

function normalizeCustomer360FromRpc(
  raw: unknown,
  conversationId: string,
): AdminSupportCustomer360 {
  const payload = Array.isArray(raw) ? asRecord(raw[0]) : asRecord(raw);
  const customerRec = asRecord(payload.customer);
  const profileRec = asRecord(payload.profile);
  const statsRec = asRecord(payload.stats);

  const customerEmail =
    asNullableString(customerRec.email) ??
    asNullableString(payload.customer_email) ??
    asNullableString(payload.email) ??
    asNullableString(profileRec.email);
  const customerPhone =
    asNullableString(customerRec.phone) ??
    asNullableString(payload.customer_phone) ??
    asNullableString(payload.phone) ??
    asNullableString(profileRec.phone);
  const customerName =
    asNullableString(customerRec.name) ??
    asNullableString(payload.customer_name) ??
    asNullableString(payload.full_name) ??
    asNullableString(profileRec.full_name);

  const recentOrders = asArray(payload.recent_orders)
    .map(normalizeCustomer360Order)
    .filter((item): item is AdminSupportCustomer360Order => item !== null)
    .slice(0, 5);

  const isMasked =
    typeof payload.is_pii_masked === 'boolean'
      ? payload.is_pii_masked
      : looksMaskedPii(customerEmail) || looksMaskedPii(customerPhone);

  return {
    conversation_id: asNullableString(payload.conversation_id) ?? conversationId,
    ticket_code: asNullableString(payload.ticket_code),
    customer_id:
      asNullableString(customerRec.customer_id) ??
      asNullableString(payload.customer_id) ??
      asNullableString(profileRec.id),
    customer_name: customerName,
    customer_email: customerEmail,
    customer_phone: customerPhone,
    is_pii_masked: isMasked,
    ltv:
      asNullableNumber(customerRec.ltv_inr) ??
      asNullableNumber(payload.ltv_inr) ??
      asNullableNumber(payload.ltv) ??
      asNullableNumber(statsRec.ltv) ??
      0,
    total_orders:
      asNullableNumber(customerRec.total_orders) ??
      asNullableNumber(payload.total_orders) ??
      asNullableNumber(statsRec.total_orders) ??
      0,
    self_orders:
      asNullableNumber(customerRec.self_orders_count) ??
      asNullableNumber(payload.self_orders_count) ??
      asNullableNumber(payload.self_orders) ??
      asNullableNumber(statsRec.self_orders) ??
      0,
    gift_orders:
      asNullableNumber(customerRec.gift_orders_count) ??
      asNullableNumber(payload.gift_orders_count) ??
      asNullableNumber(payload.gift_orders) ??
      asNullableNumber(statsRec.gift_orders) ??
      0,
    loyalty_points_balance:
      asNullableNumber(customerRec.loyalty_points_balance) ??
      asNullableNumber(payload.loyalty_points_balance) ??
      asNullableNumber(profileRec.loyalty_points_balance),
    context_product: normalizeCustomer360Product(payload.context_product),
    context_order: normalizeCustomer360Order(payload.context_order),
    recent_orders: recentOrders,
  };
}

/**
 * Fetches Customer 360 intelligence via admin_get_support_customer_360 RPC with graceful empty fallback.
 */
export async function getSupportCustomer360(
  conversationId: string,
): Promise<AdminSupportCustomer360> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  try {
    const { data: rpcData, error: rpcError } = await rpcClient.rpc(
      'admin_get_support_customer_360',
      { p_conversation_id: conversationId },
    );

    if (!rpcError && rpcData) {
      return normalizeCustomer360FromRpc(rpcData, conversationId);
    }
  } catch {
    // Fall through to query fallback when dev DB has not applied RPC yet
  }

  // Graceful fallback when RPC is unavailable or dev DB is unseeded
  const { data: convRow, error: convError } = await supabaseClient
    .from('support_conversations')
    .select('*')
    .eq('id', conversationId)
    .maybeSingle();

  if (convError || !convRow) {
    return emptyCustomer360(conversationId);
  }

  const conv = normalizeConversation(convRow);

  const [profileRes, ordersRes, productRes, contextOrderRes] = await Promise.all([
    conv.customer_id
      ? supabaseClient
          .from('profiles')
          .select('id, full_name, email, phone, loyalty_points_balance')
          .eq('id', conv.customer_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    conv.customer_id
      ? supabaseClient
          .from('orders')
          .select(
            'id, order_number, status, payment_status, fulfillment_status, total_amount, is_gift, scheduled_delivery_date, created_at',
          )
          .eq('user_id', conv.customer_id)
          .order('created_at', { ascending: false })
      : conv.guest_token
        ? supabaseClient
            .from('orders')
            .select(
              'id, order_number, status, payment_status, fulfillment_status, total_amount, is_gift, scheduled_delivery_date, created_at',
            )
            .eq('guest_token', conv.guest_token)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: null, error: null }),
    conv.context_product_id
      ? supabaseClient
          .from('products')
          .select('id, title, slug, status, delivery_sla_days, same_day_eligible')
          .eq('id', conv.context_product_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    conv.context_order_id
      ? supabaseClient
          .from('orders')
          .select(
            'id, order_number, status, payment_status, fulfillment_status, total_amount, is_gift, scheduled_delivery_date, created_at',
          )
          .eq('id', conv.context_order_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  let productImageUrl: string | null = null;
  let productBasePrice: number | null = null;
  if (conv.context_product_id) {
    const [{ data: mediaData }, { data: variantData }] = await Promise.all([
      supabaseClient
        .from('product_media')
        .select('url, is_primary')
        .eq('product_id', conv.context_product_id)
        .order('is_primary', { ascending: false })
        .order('sort_order', { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabaseClient
        .from('product_variants')
        .select('price')
        .eq('product_id', conv.context_product_id)
        .order('price', { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);

    if (mediaData && typeof mediaData.url === 'string') {
      productImageUrl = mediaData.url;
    }
    if (variantData) {
      productBasePrice = asNullableNumber(variantData.price);
    }
  }

  const ordersList = (ordersRes.error ? [] : ordersRes.data ?? [])
    .map(normalizeCustomer360Order)
    .filter((item): item is AdminSupportCustomer360Order => item !== null);

  let ltv = 0;
  let selfOrders = 0;
  let giftOrders = 0;
  for (const order of ordersList) {
    if (order.is_gift) {
      giftOrders += 1;
    } else {
      selfOrders += 1;
    }
    if (isCountableLtvOrder(order.status, order.payment_status)) {
      ltv += order.total_amount;
    }
  }

  const profile = profileRes.error ? null : profileRes.data;
  const customerName =
    asNullableString(profile?.full_name) ?? conv.customer_name;
  const customerEmail =
    asNullableString(profile?.email) ?? conv.customer_email;
  const customerPhone =
    asNullableString(profile?.phone) ?? conv.customer_phone;

  const contextProduct =
    !productRes.error && productRes.data
      ? {
          id: productRes.data.id,
          title: productRes.data.title,
          slug: productRes.data.slug,
          status: asNullableString(productRes.data.status),
          delivery_sla_days: asNullableNumber(productRes.data.delivery_sla_days),
          same_day_eligible: asNullableBoolean(productRes.data.same_day_eligible),
          base_price: productBasePrice,
          image_url: productImageUrl,
        }
      : null;

  const contextOrder =
    !contextOrderRes.error && contextOrderRes.data
      ? normalizeCustomer360Order(contextOrderRes.data)
      : null;

  return {
    conversation_id: conv.id,
    ticket_code: conv.ticket_code,
    customer_id: conv.customer_id,
    customer_name: customerName,
    customer_email: customerEmail,
    customer_phone: customerPhone,
    is_pii_masked:
      looksMaskedPii(customerEmail) || looksMaskedPii(customerPhone),
    ltv,
    total_orders: ordersList.length,
    self_orders: selfOrders,
    gift_orders: giftOrders,
    loyalty_points_balance: asNullableNumber(profile?.loyalty_points_balance),
    context_product: contextProduct,
    context_order: contextOrder,
    recent_orders: ordersList.slice(0, 5),
  };
}

export const fetchSupportCustomer360 = getSupportCustomer360;

async function extractEdgeErrorMessage(error: unknown): Promise<string> {
  if (!error || typeof error !== 'object') {
    return 'Support relay invocation failed.';
  }

  const errObj = error as { message?: string; context?: Response };
  if (errObj.context && typeof errObj.context.clone === 'function') {
    try {
      const payload = (await errObj.context.clone().json()) as {
        error?: string;
        reason?: string;
        message?: string;
      };
      return (
        payload.error ||
        payload.reason ||
        payload.message ||
        errObj.message ||
        'Support relay error'
      );
    } catch {
      // Ignore non-JSON error body
    }
  }

  return errObj.message || 'Support relay invocation failed.';
}

/**
 * Invokes the support-relay-owner-reply Edge Function for AI polish, draft preview, direct reply, or internal notes.
 */
export async function relaySupportOwnerReply(
  input: RelayOwnerReplyInput,
): Promise<RelayOwnerReplyResult> {
  const payloadText = (input.rawInstruction ?? input.text ?? '').trim();

  const { data, error } = await supabaseClient.functions.invoke(
    'support-relay-owner-reply',
    {
      body: {
        conversationId: input.conversationId,
        mode: input.mode,
        ...(payloadText ? { text: payloadText } : {}),
        ...(input.instructionId ? { instructionId: input.instructionId } : {}),
      },
    },
  );

  if (error) {
    const message = await extractEdgeErrorMessage(error);
    throw new Error(message);
  }

  const rec = asRecord(data);
  if (rec.error && typeof rec.error === 'string') {
    throw new Error(rec.error);
  }

  const messageRec = asRecord(rec.messageRecord);
  const convRec = asRecord(rec.conversation);
  const sentMessage = messageRec.id ? normalizeMessage(messageRec) : null;
  const conversation = convRec.id ? normalizeConversation(convRec) : null;

  const previewText =
    asNullableString(rec.draft) ??
    asNullableString(rec.draft_text) ??
    asNullableString(rec.polished_text);

  const draftText =
    previewText ??
    asNullableString(rec.dispatchedReply) ??
    asNullableString(rec.content);

  const aiProvider =
    asNullableString(rec.ai_provider) ??
    (rec.usedLlm === true
      ? 'AI Concierge'
      : rec.usedLlm === false
        ? 'Editorial Fallback'
        : null);

  return {
    ok: rec.ok !== false,
    mode: input.mode,
    conversation_id:
      conversation?.id ??
      asNullableString(rec.conversation_id) ??
      input.conversationId,
    previewText,
    sentMessage,
    conversation,
    draft_text: draftText,
    instruction_id:
      asNullableString(rec.instruction_id) ??
      asNullableString(rec.instructionId),
    message_id:
      sentMessage?.id ??
      asNullableString(rec.message_id) ??
      asNullableString(rec.messageId),
    status: rec.status
      ? normalizeStatus(rec.status)
      : conversation
        ? conversation.status
        : null,
    sent_at:
      sentMessage?.created_at ??
      asNullableString(rec.sent_at) ??
      asNullableString(rec.created_at),
    ai_provider: aiProvider,
    offlineNotified: Boolean(rec.offlineNotified),
  };
}

export const relayOwnerSupportReply = relaySupportOwnerReply;

/**
 * Updates support conversation status and optional priority via the audited admin_update_support_status RPC.
 */
export async function updateSupportTicketStatus(
  input: UpdateSupportTicketStatusInput,
): Promise<AdminSupportConversation | null>;
export async function updateSupportTicketStatus(
  conversationId: string,
  status: SupportConversationStatus,
  priority?: SupportPriority,
): Promise<AdminSupportConversation | null>;
export async function updateSupportTicketStatus(
  arg1: string | UpdateSupportTicketStatusInput,
  arg2?: SupportConversationStatus,
  arg3?: SupportPriority,
): Promise<AdminSupportConversation | null> {
  const params: UpdateSupportTicketStatusInput =
    typeof arg1 === 'string'
      ? { conversationId: arg1, status: arg2 ?? 'awaiting_owner', priority: arg3 }
      : arg1;

  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_update_support_status', {
    p_conversation_id: params.conversationId,
    p_status: params.status,
    ...(params.priority ? { p_priority: params.priority } : {}),
  });

  if (error) {
    throw new Error(error.message);
  }

  return data ? normalizeConversation(data) : null;
}

/**
 * Subscribes to Supabase Realtime updates on support_conversations and support_messages for zero-refresh inbox sync.
 */
export function subscribeToAdminSupportInbox(
  options: SubscribeAdminSupportInboxOptions,
): () => void;
export function subscribeToAdminSupportInbox(
  onUpdate: () => void,
  conversationId?: string | null,
): () => void;
export function subscribeToAdminSupportInbox(
  arg1: (() => void) | SubscribeAdminSupportInboxOptions,
  arg2?: string | null,
): () => void {
  const activeConversationId =
    typeof arg1 === 'function' ? arg2 : arg1.activeConversationId;
  const onConversationEvent =
    typeof arg1 === 'function' ? arg1 : (arg1.onConversationEvent ?? (() => {}));
  const onMessageEvent =
    typeof arg1 === 'function'
      ? arg1
      : (arg1.onMessageEvent ?? arg1.onConversationEvent ?? (() => {}));

  const channelSuffix = `${activeConversationId ?? 'all'}-${Math.random().toString(36).slice(2, 8)}`;
  let convTimer: ReturnType<typeof setTimeout> | null = null;
  let msgTimer: ReturnType<typeof setTimeout> | null = null;

  const triggerConv = () => {
    if (convTimer !== null) clearTimeout(convTimer);
    convTimer = setTimeout(() => {
      convTimer = null;
      onConversationEvent();
    }, 150);
  };

  const triggerMsg = () => {
    if (msgTimer !== null) clearTimeout(msgTimer);
    msgTimer = setTimeout(() => {
      msgTimer = null;
      onMessageEvent();
    }, 150);
  };

  const channel = supabaseClient
    .channel(`admin-support-inbox-${channelSuffix}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'support_conversations',
      },
      triggerConv,
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'support_messages',
        ...(activeConversationId
          ? { filter: `conversation_id=eq.${activeConversationId}` }
          : {}),
      },
      triggerMsg,
    )
    .subscribe();

  return () => {
    if (convTimer !== null) {
      clearTimeout(convTimer);
      convTimer = null;
    }
    if (msgTimer !== null) {
      clearTimeout(msgTimer);
      msgTimer = null;
    }
    void supabaseClient.removeChannel(channel);
  };
}
