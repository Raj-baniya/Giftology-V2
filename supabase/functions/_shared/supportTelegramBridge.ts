import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { checkFinopsBudget, recordAiUsage } from './aiFinops.ts';
import {
  buildSupportDeepLink,
  normalizePolishedFallback,
  shouldSendOfflineNotification,
} from './supportGuardrails.ts';
import {
  answerTelegramCallbackQuery,
  createNonceButton,
  editTelegramMessageText,
  escapeTelegramHtml,
  sendTelegramMessage,
  type TelegramInlineKeyboardButton,
} from './telegramApi.ts';
import type { TelegramHandlerContext } from './telegramRouter.ts';

export type RelayMode =
  | 'polish'
  | 'preview'
  | 'direct'
  | 'send_draft'
  | 'internal_note';

export interface EscalationConversationInput {
  id: string;
  ticket_code: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_email?: string | null;
  context_product_id?: string | null;
  context_order_id?: string | null;
  telegram_message_id?: number | null;
  ai_summary?: string | null;
}

export interface NotifyOwnerEscalationParams {
  conversationId: string;
  ticketCode: string;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  contextLabel?: string | null;
  customerMessage: string;
  aiSummary: string;
  isFollowUp?: boolean;
}

export interface NotifyOwnerEscalationResult {
  sent: number;
  skipped: boolean;
  reason?: string;
}

export interface RelayOwnerSupportReplyParams {
  supabaseAdmin: SupabaseClient;
  actorId: string;
  actorRole: string;
  conversationId: string;
  mode: RelayMode;
  rawInstruction?: string;
}

export interface RelayOwnerSupportReplyResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  mode: RelayMode;
  conversation_id: string;
  dispatchedReply?: string;
  draft?: string | null;
  draft_text?: string | null;
  instruction_id?: string | null;
  message_id?: string | null;
  status?: string;
  sent_at?: string | null;
  ai_provider?: string | null;
  usedLlm?: boolean;
  messageRecord?: Record<string, unknown> | null;
  conversation?: Record<string, unknown> | null;
  offlineNotified: boolean;
  whatsappSent: boolean;
}

interface SupportConversationDbRow {
  id: string;
  ticket_code: string;
  status: 'ai_handling' | 'awaiting_owner' | 'owner_replied' | 'resolved';
  priority: 'normal' | 'high' | 'urgent';
  customer_id: string | null;
  guest_token: string;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  last_seen_at: string;
  draft_owner_reply: string | null;
  resolved_at?: string | null;
  metadata?: Record<string, unknown> | null;
}

interface AuthorizedOperatorRow {
  telegram_user_id: number;
  profile_id: string;
  profiles?:
    | { id?: string; role?: string }
    | Array<{ id?: string; role?: string }>
    | null;
}

const PREFLIGHT_ESTIMATED_POLISH_USD = 0.001;

const ALLOWED_ESCALATION_ROLES = new Set([
  'super_admin',
  'support',
  'operations',
]);

function getSiteUrl(): string {
  const raw =
    Deno.env.get('VITE_SITE_URL') ??
    Deno.env.get('PUBLIC_SITE_URL') ??
    Deno.env.get('SITE_URL') ??
    'https://giftology.in';
  return raw.trim().replace(/\/+$/, '');
}

function estimateLlmUsd(inputTokens: number, outputTokens: number): number {
  const usd = (inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000;
  return Math.max(0.0001, Math.round(usd * 1_000_000) / 1_000_000);
}

async function polishOwnerInstructionWithLlm(
  apiKey: string,
  rawInstruction: string,
  customerName: string | null,
  ticketCode: string,
): Promise<{
  text: string;
  modelId: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}> {
  const providerEnv = (Deno.env.get('AI_LLM_PROVIDER') ?? '').trim().toLowerCase();
  const baseUrl = (Deno.env.get('AI_LLM_BASE_URL') ?? '').trim();
  const isGemini =
    providerEnv === 'gemini' ||
    (!providerEnv && !baseUrl && apiKey.startsWith('AIza'));
  const modelId =
    (Deno.env.get('AI_LLM_MODEL') ?? '').trim() ||
    (isGemini ? 'gemini-2.5-flash' : 'gpt-4o-mini');

  const systemPrompt = [
    'You are the Giftology 2.0 Editorial Gifting Concierge.',
    'Rewrite the founder/owner shorthand instruction into a warm, refined, polite customer-facing response.',
    'STRICT RULES:',
    '1. Preserve EVERY exact price, number, quantity, percentage, date, courier/timeline, and condition from the owner instruction.',
    '2. NEVER invent extra discounts, freebies, or promises not stated by the owner.',
    '3. Address the customer naturally without mentioning internal instructions or backend staff notes.',
    '4. Keep it concise (2-4 crisp sentences).',
  ].join('\n');

  const userPrompt = [
    `Ticket: #${ticketCode}`,
    `Customer Name: ${customerName?.trim() || 'Guest'}`,
    `Owner Instruction: ${rawInstruction}`,
  ].join('\n');

  if (isGemini) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelId,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.25 },
      }),
    });

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`Gemini polish failed (${res.status}): ${rawText.slice(0, 240)}`);
    }

    const parsed = JSON.parse(rawText) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = (parsed.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('')
      .trim();

    if (!text) {
      throw new Error('Gemini returned empty polished reply.');
    }

    const inputTokens = Number(parsed.usageMetadata?.promptTokenCount ?? 0);
    const outputTokens = Number(parsed.usageMetadata?.candidatesTokenCount ?? 0);
    return {
      text,
      modelId,
      provider: 'gemini',
      inputTokens,
      outputTokens,
      estimatedUsd: estimateLlmUsd(inputTokens, outputTokens),
    };
  }

  const openAiBaseUrl = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const res = await fetch(`${openAiBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelId,
      temperature: 0.25,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(
      `OpenAI-compatible polish failed (${res.status}): ${rawText.slice(0, 240)}`,
    );
  }

  const parsed = JSON.parse(rawText) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = (parsed.choices?.[0]?.message?.content ?? '').trim();
  if (!text) {
    throw new Error('OpenAI-compatible model returned empty polished reply.');
  }

  const inputTokens = Number(parsed.usage?.prompt_tokens ?? 0);
  const outputTokens = Number(parsed.usage?.completion_tokens ?? 0);
  return {
    text,
    modelId,
    provider: providerEnv || 'openai',
    inputTokens,
    outputTokens,
    estimatedUsd: estimateLlmUsd(inputTokens, outputTokens),
  };
}

async function generatePolishedText(
  supabaseAdmin: SupabaseClient,
  actorId: string,
  conv: SupportConversationDbRow,
  rawInstruction: string,
): Promise<{ text: string; usedLlm: boolean; provider: string }> {
  const apiKey = (Deno.env.get('AI_LLM_API_KEY') ?? '').trim();
  if (apiKey) {
    try {
      const budget = await checkFinopsBudget(
        supabaseAdmin,
        PREFLIGHT_ESTIMATED_POLISH_USD,
      );
      if (budget.allowed) {
        const startedAt = Date.now();
        const llmRes = await polishOwnerInstructionWithLlm(
          apiKey,
          rawInstruction,
          conv.customer_name,
          conv.ticket_code,
        );
        await recordAiUsage(supabaseAdmin, {
          featureDomain: 'support_polish',
          actorId,
          modelId: llmRes.modelId,
          inputTokens: llmRes.inputTokens,
          outputTokens: llmRes.outputTokens,
          estimatedUsd: llmRes.estimatedUsd,
          latencyMs: Date.now() - startedAt,
          metadata: {
            conversation_id: conv.id,
            ticket_code: conv.ticket_code,
          },
        });
        return {
          text: llmRes.text,
          usedLlm: true,
          provider: llmRes.provider,
        };
      }
    } catch (err) {
      console.error(
        '[supportTelegramBridge] LLM polish failed, using deterministic fallback:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  return {
    text: normalizePolishedFallback(rawInstruction, {
      customerName: conv.customer_name,
      ticketCode: conv.ticket_code,
    }),
    usedLlm: false,
    provider: 'deterministic_fallback',
  };
}

async function dispatchWhatsappIfConfigured(
  phone: string,
  ticketCode: string,
  replyText: string,
  deepLink: string,
): Promise<boolean> {
  const waToken = (Deno.env.get('WHATSAPP_API_TOKEN') ?? '').trim();
  const waPhoneId = (Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '').trim();
  if (!waToken || !waPhoneId) {
    return false;
  }

  const normalizedDigits = phone.replace(/\D/g, '');
  const toPhone =
    normalizedDigits.length === 10 ? `91${normalizedDigits}` : normalizedDigits;
  if (toPhone.length < 10) {
    return false;
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'text',
          text: {
            preview_url: true,
            body: `Giftology Concierge (#${ticketCode}):\n${replyText}\n\nContinue chatting: ${deepLink}`,
          },
        }),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Shared owner-reply relay engine invoked by both `support-relay-owner-reply`
 * Edge Function and Telegram direct escalation replies/callbacks.
 */
export async function relayOwnerSupportReply(
  params: RelayOwnerSupportReplyParams,
): Promise<RelayOwnerSupportReplyResult> {
  const { supabaseAdmin, actorId, actorRole, conversationId, mode } = params;
  const inputText = (params.rawInstruction ?? '').trim();

  if (mode !== 'send_draft' && !inputText) {
    return {
      ok: false,
      statusCode: 400,
      error: `Non-empty instruction text is required for mode "${mode}".`,
      mode,
      conversation_id: conversationId,
      offlineNotified: false,
      whatsappSent: false,
    };
  }

  const { data: convData, error: convErr } = await supabaseAdmin
    .from('support_conversations')
    .select('*')
    .eq('id', conversationId)
    .maybeSingle();

  if (convErr) {
    return {
      ok: false,
      statusCode: 500,
      error: convErr.message,
      mode,
      conversation_id: conversationId,
      offlineNotified: false,
      whatsappSent: false,
    };
  }
  if (!convData) {
    return {
      ok: false,
      statusCode: 404,
      error: 'Support conversation not found.',
      mode,
      conversation_id: conversationId,
      offlineNotified: false,
      whatsappSent: false,
    };
  }

  const beforeConv = convData as SupportConversationDbRow;
  const nowIso = new Date().toISOString();

  // 1. Internal Note (never visible to customer, no status/notification change)
  if (mode === 'internal_note') {
    const { data: noteMsg, error: noteErr } = await supabaseAdmin
      .from('support_messages')
      .insert({
        conversation_id: beforeConv.id,
        sender_type: 'internal_note',
        content: inputText,
        raw_owner_instruction: inputText,
        metadata: { actor_id: actorId, actor_role: actorRole },
      })
      .select('id, conversation_id, sender_type, content, metadata, created_at')
      .single();

    if (noteErr) {
      return {
        ok: false,
        statusCode: 500,
        error: noteErr.message,
        mode,
        conversation_id: beforeConv.id,
        offlineNotified: false,
        whatsappSent: false,
      };
    }

    await supabaseAdmin.from('admin_activity_logs').insert({
      actor_id: actorId,
      actor_role: actorRole,
      action: 'support_relay_internal_note',
      target_table: 'support_conversations',
      target_id: beforeConv.id,
      before_state: { status: beforeConv.status },
      after_state: { status: beforeConv.status, internal_note_id: noteMsg?.id },
      metadata: { ticket_code: beforeConv.ticket_code, mode },
    });

    return {
      ok: true,
      statusCode: 200,
      mode,
      conversation_id: beforeConv.id,
      message_id: typeof noteMsg?.id === 'string' ? noteMsg.id : null,
      status: beforeConv.status,
      sent_at: typeof noteMsg?.created_at === 'string' ? noteMsg.created_at : nowIso,
      messageRecord: (noteMsg as Record<string, unknown>) ?? null,
      conversation: beforeConv as unknown as Record<string, unknown>,
      offlineNotified: false,
      whatsappSent: false,
    };
  }

  // 2. Preview Mode (computes polished draft, stores on draft_owner_reply without sending)
  if (mode === 'preview') {
    const polished = await generatePolishedText(
      supabaseAdmin,
      actorId,
      beforeConv,
      inputText,
    );

    const { data: updatedConv, error: updErr } = await supabaseAdmin
      .from('support_conversations')
      .update({
        draft_owner_reply: polished.text,
        updated_at: nowIso,
      })
      .eq('id', beforeConv.id)
      .select('*')
      .single();

    if (updErr) {
      return {
        ok: false,
        statusCode: 500,
        error: updErr.message,
        mode,
        conversation_id: beforeConv.id,
        offlineNotified: false,
        whatsappSent: false,
      };
    }

    await supabaseAdmin.from('admin_activity_logs').insert({
      actor_id: actorId,
      actor_role: actorRole,
      action: 'support_relay_preview',
      target_table: 'support_conversations',
      target_id: beforeConv.id,
      before_state: { draft_owner_reply: beforeConv.draft_owner_reply },
      after_state: { draft_owner_reply: polished.text },
      metadata: {
        ticket_code: beforeConv.ticket_code,
        mode,
        used_llm: polished.usedLlm,
      },
    });

    return {
      ok: true,
      statusCode: 200,
      mode,
      conversation_id: beforeConv.id,
      draft: polished.text,
      draft_text: polished.text,
      ai_provider: polished.provider,
      usedLlm: polished.usedLlm,
      status: beforeConv.status,
      conversation: (updatedConv as Record<string, unknown>) ?? null,
      offlineNotified: false,
      whatsappSent: false,
    };
  }

  // 3. Customer-Dispatched Modes: 'polish' | 'direct' | 'send_draft'
  let dispatchedReply = '';
  let senderType: 'ai' | 'owner_direct' = 'ai';
  let usedLlm = false;
  let aiProvider: string | null = null;
  let instructionId: string | null = null;

  if (mode === 'polish') {
    const { data: instrRow, error: instrErr } = await supabaseAdmin
      .from('support_messages')
      .insert({
        conversation_id: beforeConv.id,
        sender_type: 'owner_instruction',
        content: inputText,
        raw_owner_instruction: inputText,
        metadata: { actor_id: actorId, mode: 'polish' },
      })
      .select('id')
      .single();

    if (instrErr) {
      return {
        ok: false,
        statusCode: 500,
        error: instrErr.message,
        mode,
        conversation_id: beforeConv.id,
        offlineNotified: false,
        whatsappSent: false,
      };
    }
    instructionId = typeof instrRow?.id === 'string' ? instrRow.id : null;

    const polished = await generatePolishedText(
      supabaseAdmin,
      actorId,
      beforeConv,
      inputText,
    );
    dispatchedReply = polished.text;
    usedLlm = polished.usedLlm;
    aiProvider = polished.provider;
    senderType = 'ai';
  } else if (mode === 'direct') {
    dispatchedReply = inputText;
    senderType = 'owner_direct';
    aiProvider = 'owner_direct';
  } else {
    const draft = inputText || (beforeConv.draft_owner_reply ?? '').trim();
    if (!draft) {
      return {
        ok: false,
        statusCode: 400,
        error: 'No saved draft_owner_reply found to dispatch.',
        mode,
        conversation_id: beforeConv.id,
        offlineNotified: false,
        whatsappSent: false,
      };
    }
    dispatchedReply = draft;
    senderType = 'ai';
    aiProvider = 'saved_draft';
  }

  const { data: dispatchedMsg, error: msgErr } = await supabaseAdmin
    .from('support_messages')
    .insert({
      conversation_id: beforeConv.id,
      sender_type: senderType,
      content: dispatchedReply,
      raw_owner_instruction: null,
      metadata: {
        actor_id: actorId,
        relay_mode: mode,
        ...(mode === 'polish' ? { used_llm: usedLlm } : {}),
      },
    })
    .select('id, conversation_id, sender_type, content, metadata, created_at')
    .single();

  if (msgErr) {
    return {
      ok: false,
      statusCode: 500,
      error: msgErr.message,
      mode,
      conversation_id: beforeConv.id,
      offlineNotified: false,
      whatsappSent: false,
    };
  }

  // 4. Offline Fallback Notification (> 2 minutes offline + reachable channel)
  let offlineNotified = false;
  let whatsappSent = false;
  let nextMetadata: Record<string, unknown> | undefined;

  const isOffline = shouldSendOfflineNotification(beforeConv.last_seen_at);
  const hasPhone = Boolean(beforeConv.customer_phone?.trim());
  const hasEmail = Boolean(beforeConv.customer_email?.trim());
  const hasAccount = Boolean(beforeConv.customer_id);

  if (isOffline && (hasAccount || hasPhone || hasEmail)) {
    const deepLink = buildSupportDeepLink(
      getSiteUrl(),
      beforeConv.ticket_code,
      beforeConv.guest_token,
    );
    const channel: 'whatsapp' | 'email' | 'in_app' = hasPhone
      ? 'whatsapp'
      : hasEmail
        ? 'email'
        : 'in_app';

    if (beforeConv.customer_id) {
      await supabaseAdmin.from('notifications').insert({
        user_id: beforeConv.customer_id,
        channel,
        title: `Concierge reply ready (#${beforeConv.ticket_code})`,
        body: dispatchedReply.slice(0, 240),
        link_url: deepLink,
      });
    }

    if (hasPhone && beforeConv.customer_phone) {
      whatsappSent = await dispatchWhatsappIfConfigured(
        beforeConv.customer_phone,
        beforeConv.ticket_code,
        dispatchedReply,
        deepLink,
      );
    }

    const existingMeta =
      beforeConv.metadata &&
      typeof beforeConv.metadata === 'object' &&
      !Array.isArray(beforeConv.metadata)
        ? beforeConv.metadata
        : {};

    nextMetadata = {
      ...existingMeta,
      offline_dispatch: {
        ticket_code: beforeConv.ticket_code,
        channel,
        is_guest: !beforeConv.customer_id,
        recipient_phone: beforeConv.customer_phone ?? null,
        recipient_email: beforeConv.customer_email ?? null,
        deep_link: deepLink,
        whatsapp_sent: whatsappSent,
        notification_inserted: Boolean(beforeConv.customer_id),
        dispatched_at: nowIso,
        preview: dispatchedReply.slice(0, 180),
      },
    };

    offlineNotified = Boolean(beforeConv.customer_id) || whatsappSent || hasPhone || hasEmail;
  }

  const { data: afterConv, error: updConvErr } = await supabaseAdmin
    .from('support_conversations')
    .update({
      status: 'owner_replied',
      last_owner_reply_at: nowIso,
      draft_owner_reply: null,
      updated_at: nowIso,
      ...(nextMetadata !== undefined ? { metadata: nextMetadata } : {}),
    })
    .eq('id', beforeConv.id)
    .select('*')
    .single();

  if (updConvErr) {
    return {
      ok: false,
      statusCode: 500,
      error: updConvErr.message,
      mode,
      conversation_id: beforeConv.id,
      offlineNotified: false,
      whatsappSent: false,
    };
  }

  // 5. Immutable Admin Activity Audit Entry
  await supabaseAdmin.from('admin_activity_logs').insert({
    actor_id: actorId,
    actor_role: actorRole,
    action: `support_relay_${mode}`,
    target_table: 'support_conversations',
    target_id: beforeConv.id,
    before_state: {
      status: beforeConv.status,
      draft_owner_reply: beforeConv.draft_owner_reply,
    },
    after_state: {
      status: 'owner_replied',
      dispatched_message_id: dispatchedMsg?.id,
    },
    metadata: {
      ticket_code: beforeConv.ticket_code,
      mode,
      sender_type: senderType,
      offline_notified: offlineNotified,
      whatsapp_sent: whatsappSent,
    },
  });

  return {
    ok: true,
    statusCode: 200,
    mode,
    conversation_id: beforeConv.id,
    dispatchedReply,
    draft_text: dispatchedReply,
    instruction_id: instructionId,
    message_id: typeof dispatchedMsg?.id === 'string' ? dispatchedMsg.id : null,
    status: 'owner_replied',
    sent_at:
      typeof dispatchedMsg?.created_at === 'string'
        ? dispatchedMsg.created_at
        : nowIso,
    ai_provider: aiProvider,
    usedLlm,
    messageRecord: (dispatchedMsg as Record<string, unknown>) ?? null,
    conversation: (afterConv as Record<string, unknown>) ?? null,
    offlineNotified,
    whatsappSent,
  };
}

function formatEscalationCardHtml(params: NotifyOwnerEscalationParams): string {
  const header = params.isFollowUp
    ? `💬 <b>CUSTOMER FOLLOW-UP: #${escapeTelegramHtml(params.ticketCode)}</b>`
    : `🚨 <b>NEW ESCALATED ENQUIRY: #${escapeTelegramHtml(params.ticketCode)}</b>`;

  const namePart = params.customerName?.trim()
    ? escapeTelegramHtml(params.customerName.trim())
    : 'Guest Customer';

  const contactBits: string[] = [];
  if (params.customerPhone?.trim()) {
    contactBits.push(escapeTelegramHtml(params.customerPhone.trim()));
  }
  if (params.customerEmail?.trim()) {
    contactBits.push(escapeTelegramHtml(params.customerEmail.trim()));
  }
  const contactPart =
    contactBits.length > 0 ? contactBits.join(' · ') : 'Not provided yet';

  const trimmedMsg = params.customerMessage.trim();
  const clippedMsg =
    trimmedMsg.length > 700 ? `${trimmedMsg.slice(0, 697)}...` : trimmedMsg;

  const lines: string[] = [
    header,
    '',
    `👤 <b>Customer:</b> ${namePart}`,
    `📞 <b>Contact:</b> ${contactPart}`,
  ];

  if (params.contextLabel?.trim()) {
    lines.push(
      `🎁 <b>Context:</b> ${escapeTelegramHtml(params.contextLabel.trim())}`,
    );
  }

  lines.push(
    `💬 <b>Enquiry:</b> ${escapeTelegramHtml(clippedMsg)}`,
    `🤖 <b>AI Summary:</b> ${escapeTelegramHtml(params.aiSummary.trim())}`,
    '',
    '<i>"What should I tell the customer? Reply directly to run AI Polish, or tap an action below:"</i>',
  );

  return lines.join('\n');
}

async function buildEscalationKeyboard(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  conversationId: string,
  ticketCode: string,
  siteUrl: string,
): Promise<TelegramInlineKeyboardButton[][]> {
  const payload = {
    conversation_id: conversationId,
    ticket_code: ticketCode,
  };

  const [polishBtn, directBtn, previewBtn, resolveBtn] = await Promise.all([
    createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '✨ Reply via AI (Polite Polish)',
      'support_polish',
      payload,
      240,
    ),
    createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '💬 Send Exact Words',
      'support_direct',
      payload,
      240,
    ),
    createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '👀 Preview AI Draft First',
      'support_preview',
      payload,
      240,
    ),
    createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '✅ Mark Resolved',
      'support_resolve',
      payload,
      240,
    ),
  ]);

  const adminUrlBtn: TelegramInlineKeyboardButton = {
    text: '🌐 Open in Admin Inbox',
    url: `${siteUrl}/admin/support?id=${encodeURIComponent(ticketCode)}`,
  };

  return [[polishBtn, directBtn], [previewBtn, resolveBtn], [adminUrlBtn]];
}

async function resolveContextLabelForConversation(
  supabaseAdmin: SupabaseClient,
  conv: EscalationConversationInput,
): Promise<string | null> {
  const parts: string[] = [];
  if (conv.context_product_id) {
    const { data: prod } = await supabaseAdmin
      .from('products')
      .select('title')
      .eq('id', conv.context_product_id)
      .maybeSingle();
    if (prod?.title) {
      parts.push(`Product: ${String(prod.title)}`);
    }
  }
  if (conv.context_order_id) {
    const { data: ord } = await supabaseAdmin
      .from('orders')
      .select('order_number')
      .eq('id', conv.context_order_id)
      .maybeSingle();
    if (ord?.order_number) {
      parts.push(`Order: ${String(ord.order_number)}`);
    }
  }
  return parts.length > 0 ? parts.join(' | ') : null;
}

function isNotifyParamsObject(
  input: EscalationConversationInput | NotifyOwnerEscalationParams,
): input is NotifyOwnerEscalationParams {
  return 'conversationId' in input && typeof input.conversationId === 'string';
}

/**
 * Dispatches an escalation card with single-use nonce buttons to authorized
 * support/operations/super_admin Telegram operators and records thread links.
 */
export async function notifyOwnerEscalation(
  supabaseAdmin: SupabaseClient,
  conversationOrParams: EscalationConversationInput | NotifyOwnerEscalationParams,
  latestMessageText?: string,
  opts?: { contextLabel?: string | null; isFollowUp?: boolean },
): Promise<NotifyOwnerEscalationResult> {
  let params: NotifyOwnerEscalationParams;
  if (isNotifyParamsObject(conversationOrParams)) {
    params = conversationOrParams;
  } else {
    const contextLabel =
      opts?.contextLabel !== undefined
        ? opts.contextLabel
        : await resolveContextLabelForConversation(supabaseAdmin, conversationOrParams);
    params = {
      conversationId: conversationOrParams.id,
      ticketCode: conversationOrParams.ticket_code,
      customerName: conversationOrParams.customer_name ?? null,
      customerPhone: conversationOrParams.customer_phone ?? null,
      customerEmail: conversationOrParams.customer_email ?? null,
      contextLabel,
      customerMessage: latestMessageText ?? '',
      aiSummary:
        conversationOrParams.ai_summary?.trim() ||
        'Customer requires concierge assistance.',
      isFollowUp:
        opts?.isFollowUp ?? Boolean(conversationOrParams.telegram_message_id),
    };
  }

  const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '').trim();
  if (!botToken) {
    return { sent: 0, skipped: true, reason: 'TELEGRAM_BOT_TOKEN not configured' };
  }

  const { data: settingsRows } = await supabaseAdmin
    .from('settings')
    .select('key, value')
    .in('key', ['telegram_alerts_enabled', 'telegram_alert_preferences']);

  const settingsMap = new Map<string, unknown>(
    (settingsRows ?? []).map((r: { key: string; value: unknown }) => [
      String(r.key),
      r.value,
    ]),
  );

  const globalEnabled = settingsMap.get('telegram_alerts_enabled');
  if (globalEnabled === false || globalEnabled === 'false') {
    return { sent: 0, skipped: true, reason: 'telegram_alerts_enabled is false' };
  }

  const alertPrefs = settingsMap.get('telegram_alert_preferences') as
    | Record<string, unknown>
    | undefined;
  if (alertPrefs && alertPrefs.support_escalations === false) {
    return {
      sent: 0,
      skipped: true,
      reason: 'support_escalations alert preference disabled',
    };
  }

  const { data: operatorsData, error: opError } = await supabaseAdmin
    .from('telegram_authorized_users')
    .select('telegram_user_id, profile_id, profiles!inner(id, role)')
    .eq('is_active', true);

  if (opError || !operatorsData) {
    return {
      sent: 0,
      skipped: true,
      reason: opError?.message ?? 'No operators found',
    };
  }

  const targetOperators = (operatorsData as AuthorizedOperatorRow[]).filter((row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    const role = typeof profile?.role === 'string' ? profile.role : '';
    return (
      ALLOWED_ESCALATION_ROLES.has(role) &&
      Number.isSafeInteger(Number(row.telegram_user_id)) &&
      Number(row.telegram_user_id) > 0
    );
  });

  if (targetOperators.length === 0) {
    return {
      sent: 0,
      skipped: true,
      reason: 'No active super_admin/support/operations Telegram operators',
    };
  }

  const [{ data: convRow }, { data: existingThreads }] = await Promise.all([
    supabaseAdmin
      .from('support_conversations')
      .select('telegram_message_id')
      .eq('id', params.conversationId)
      .maybeSingle(),
    supabaseAdmin
      .from('telegram_escalation_threads')
      .select('telegram_chat_id, telegram_message_id, created_at')
      .eq('conversation_id', params.conversationId)
      .order('created_at', { ascending: false }),
  ]);

  const latestThreadByChat = new Map<number, number>();
  for (const t of existingThreads ?? []) {
    const chatId = Number(t.telegram_chat_id);
    const msgId = Number(t.telegram_message_id);
    if (
      Number.isSafeInteger(chatId) &&
      Number.isSafeInteger(msgId) &&
      !latestThreadByChat.has(chatId)
    ) {
      latestThreadByChat.set(chatId, msgId);
    }
  }

  const cardText = formatEscalationCardHtml(params);
  const siteUrl = getSiteUrl();
  let sentCount = 0;
  let primaryMessageId: number | null =
    typeof convRow?.telegram_message_id === 'number'
      ? convRow.telegram_message_id
      : null;

  for (const op of targetOperators) {
    const tgUserId = Number(op.telegram_user_id);
    try {
      const keyboard = await buildEscalationKeyboard(
        supabaseAdmin,
        tgUserId,
        params.conversationId,
        params.ticketCode,
        siteUrl,
      );

      const replyToMsgId =
        latestThreadByChat.get(tgUserId) ??
        (targetOperators.length === 1 && primaryMessageId !== null
          ? primaryMessageId
          : undefined);

      let sentResult;
      try {
        sentResult = await sendTelegramMessage(tgUserId, cardText, {
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          reply_markup: { inline_keyboard: keyboard },
          ...(replyToMsgId !== undefined
            ? { reply_to_message_id: replyToMsgId }
            : {}),
        });
      } catch (threadErr) {
        if (replyToMsgId !== undefined) {
          sentResult = await sendTelegramMessage(tgUserId, cardText, {
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: { inline_keyboard: keyboard },
          });
        } else {
          throw threadErr;
        }
      }

      sentCount += 1;
      if (primaryMessageId === null) {
        primaryMessageId = sentResult.message_id;
      }

      await supabaseAdmin.from('telegram_escalation_threads').upsert(
        {
          conversation_id: params.conversationId,
          telegram_chat_id: tgUserId,
          telegram_message_id: sentResult.message_id,
        },
        { onConflict: 'telegram_chat_id,telegram_message_id' },
      );
    } catch (err) {
      console.error(
        `[supportTelegramBridge] Failed to notify Telegram operator ${tgUserId}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  if (primaryMessageId !== null && convRow?.telegram_message_id == null) {
    await supabaseAdmin
      .from('support_conversations')
      .update({ telegram_message_id: primaryMessageId })
      .eq('id', params.conversationId);
  }

  return {
    sent: sentCount,
    skipped: sentCount === 0,
  };
}

/**
 * Handles an operator's `reply_to_message` text in Telegram for an escalated
 * support thread, defaulting to `polish` mode via `relayOwnerSupportReply`.
 */
export async function handleSupportEscalationReply(
  ctx: TelegramHandlerContext,
): Promise<boolean> {
  const chatId = ctx.message?.chat?.id ?? ctx.operator.chatId;
  if (chatId === undefined) {
    return false;
  }

  const conversationId = ctx.escalationConversationId;
  const instructionText = (
    ctx.message?.text ??
    ctx.message?.caption ??
    ''
  ).trim();

  if (!conversationId) {
    return false;
  }

  if (!instructionText) {
    await sendTelegramMessage(
      chatId,
      'Please reply with text instructions so I can relay a response to the customer.',
      {
        ...(ctx.message?.message_id
          ? { reply_to_message_id: ctx.message.message_id }
          : {}),
      },
    );
    return true;
  }

  const repliedPromptText = (
    ctx.message?.reply_to_message?.text ??
    ctx.message?.reply_to_message?.caption ??
    ''
  ).trim();

  let mode: 'polish' | 'direct' | 'preview' = 'polish';
  if (repliedPromptText.includes('Send Exact Words Mode')) {
    mode = 'direct';
  } else if (repliedPromptText.includes('Preview AI Draft Mode')) {
    mode = 'preview';
  }

  const relayRes = await relayOwnerSupportReply({
    supabaseAdmin: ctx.supabaseAdmin,
    actorId: ctx.operator.profileId,
    actorRole: ctx.operator.role,
    conversationId,
    mode,
    rawInstruction: instructionText,
  });

  if (!relayRes.ok) {
    await sendTelegramMessage(
      chatId,
      `⚠️ Could not relay reply (${relayRes.statusCode}): ${escapeTelegramHtml(
        relayRes.error ?? 'Unknown error',
      )}`,
      {
        parse_mode: 'HTML',
        ...(ctx.message?.message_id
          ? { reply_to_message_id: ctx.message.message_id }
          : {}),
      },
    );
    return true;
  }

  const ticketCode = ctx.escalationTicketCode ?? 'ENQ';
  const payload = {
    conversation_id: conversationId,
    ticket_code: ticketCode,
  };

  if (mode === 'preview') {
    const draft = relayRes.draft ?? '';
    const [sendDraftBtn, cancelBtn] = await Promise.all([
      createNonceButton(
        ctx.supabaseAdmin,
        ctx.operator.telegramUserId,
        '✅ Send Draft Now',
        'support_send_draft',
        payload,
        240,
      ),
      createNonceButton(
        ctx.supabaseAdmin,
        ctx.operator.telegramUserId,
        '❌ Cancel',
        'support_cancel',
        payload,
        240,
      ),
    ]);

    const sentPreview = await sendTelegramMessage(
      chatId,
      `👀 <b>AI Draft Preview for #${escapeTelegramHtml(ticketCode)}</b>\n\n${escapeTelegramHtml(
        draft,
      )}\n\n<i>Tap "Send Draft Now" below or reply again to revise.</i>`,
      {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[sendDraftBtn, cancelBtn]] },
        ...(ctx.message?.message_id
          ? { reply_to_message_id: ctx.message.message_id }
          : {}),
      },
    );

    await ctx.supabaseAdmin.from('telegram_escalation_threads').upsert(
      {
        conversation_id: conversationId,
        telegram_chat_id: chatId,
        telegram_message_id: sentPreview.message_id,
      },
      { onConflict: 'telegram_chat_id,telegram_message_id' },
    );
    return true;
  }

  const resolveBtn = await createNonceButton(
    ctx.supabaseAdmin,
    ctx.operator.telegramUserId,
    '✅ Mark Resolved',
    'support_resolve',
    payload,
    240,
  );

  const deliveredText = relayRes.dispatchedReply ?? instructionText;
  const deliveryStatus = relayRes.whatsappSent
    ? '\n📲 <i>Customer offline >2 mins — WhatsApp + inbox notification dispatched.</i>'
    : relayRes.offlineNotified
      ? '\n📲 <i>Customer offline >2 mins — notification logged.</i>'
      : '\n🟢 <i>Delivered to live customer thread.</i>';
  const modeLabel =
    mode === 'direct' ? 'Exact Words Sent' : 'Polished & Sent via AI';

  const sentConfirm = await sendTelegramMessage(
    chatId,
    `✅ <b>${modeLabel} (#${escapeTelegramHtml(ticketCode)})</b>\n\n<blockquote>${escapeTelegramHtml(
      deliveredText,
    )}</blockquote>${deliveryStatus}`,
    {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[resolveBtn]] },
      ...(ctx.message?.message_id
        ? { reply_to_message_id: ctx.message.message_id }
        : {}),
    },
  );

  await ctx.supabaseAdmin.from('telegram_escalation_threads').upsert(
    {
      conversation_id: conversationId,
      telegram_chat_id: chatId,
      telegram_message_id: sentConfirm.message_id,
    },
    { onConflict: 'telegram_chat_id,telegram_message_id' },
  );

  return true;
}

async function editOrReplySupportPrompt(
  ctx: TelegramHandlerContext,
  chatId: number,
  conversationId: string,
  textHtml: string,
  inlineKeyboard?: TelegramInlineKeyboardButton[][],
): Promise<void> {
  const sourceMessageId = ctx.callbackQuery?.message?.message_id;
  if (sourceMessageId !== undefined) {
    try {
      await editTelegramMessageText(chatId, sourceMessageId, textHtml, {
        parse_mode: 'HTML',
        ...(inlineKeyboard
          ? { reply_markup: { inline_keyboard: inlineKeyboard } }
          : {}),
      });
      await ctx.supabaseAdmin.from('telegram_escalation_threads').upsert(
        {
          conversation_id: conversationId,
          telegram_chat_id: chatId,
          telegram_message_id: sourceMessageId,
        },
        { onConflict: 'telegram_chat_id,telegram_message_id' },
      );
      return;
    } catch {
      // Fall through to sending a threaded reply if original message cannot be edited
    }
  }

  const sentMsg = await sendTelegramMessage(chatId, textHtml, {
    parse_mode: 'HTML',
    ...(inlineKeyboard
      ? { reply_markup: { inline_keyboard: inlineKeyboard } }
      : {}),
    ...(sourceMessageId !== undefined
      ? { reply_to_message_id: sourceMessageId }
      : {}),
  });

  await ctx.supabaseAdmin.from('telegram_escalation_threads').upsert(
    {
      conversation_id: conversationId,
      telegram_chat_id: chatId,
      telegram_message_id: sentMsg.message_id,
    },
    { onConflict: 'telegram_chat_id,telegram_message_id' },
  );
}

/**
 * Handles single-use nonce callbacks for support escalation inline buttons:
 * `support_polish`, `support_direct`, `support_direct_prompt`,
 * `support_preview`, `support_send_draft`, `support_cancel`, `support_resolve`.
 */
export async function handleSupportTelegramCallback(
  ctx: TelegramHandlerContext,
): Promise<void> {
  const callbackQuery = ctx.callbackQuery;
  if (!callbackQuery) {
    return;
  }

  const chatId =
    callbackQuery.message?.chat?.id ?? ctx.operator.chatId ?? ctx.operator.telegramUserId;
  const action = ctx.nonceAction ?? '';
  const payload = ctx.noncePayload ?? {};
  const conversationId =
    typeof payload.conversation_id === 'string' ? payload.conversation_id : '';
  const ticketCode =
    typeof payload.ticket_code === 'string' && payload.ticket_code.trim()
      ? payload.ticket_code.trim()
      : 'ENQ';

  if (!conversationId) {
    await answerTelegramCallbackQuery(
      callbackQuery.id,
      'Missing support conversation context.',
      true,
    );
    return;
  }

  if (action === 'support_polish') {
    const { data: convRow } = await ctx.supabaseAdmin
      .from('support_conversations')
      .select('draft_owner_reply')
      .eq('id', conversationId)
      .maybeSingle();

    const queuedDraft =
      typeof convRow?.draft_owner_reply === 'string'
        ? convRow.draft_owner_reply.trim()
        : '';

    if (queuedDraft) {
      const relayRes = await relayOwnerSupportReply({
        supabaseAdmin: ctx.supabaseAdmin,
        actorId: ctx.operator.profileId,
        actorRole: ctx.operator.role,
        conversationId,
        mode: 'send_draft',
      });

      if (!relayRes.ok) {
        await answerTelegramCallbackQuery(
          callbackQuery.id,
          relayRes.error ?? 'Failed to dispatch queued draft',
          true,
        );
        return;
      }

      await answerTelegramCallbackQuery(callbackQuery.id, 'Queued draft sent!');
      const resolveBtn = await createNonceButton(
        ctx.supabaseAdmin,
        ctx.operator.telegramUserId,
        '✅ Mark Resolved',
        'support_resolve',
        { conversation_id: conversationId, ticket_code: ticketCode },
        240,
      );
      await editOrReplySupportPrompt(
        ctx,
        chatId,
        conversationId,
        `✅ <b>Polished Draft Sent (#${escapeTelegramHtml(ticketCode)})</b>\n\n<blockquote>${escapeTelegramHtml(
          relayRes.dispatchedReply ?? queuedDraft,
        )}</blockquote>`,
        [[resolveBtn]],
      );
      return;
    }

    await answerTelegramCallbackQuery(callbackQuery.id, 'Reply to send via AI polish');
    await editOrReplySupportPrompt(
      ctx,
      chatId,
      conversationId,
      `✨ <b>AI Polish Mode Ready</b> for #${escapeTelegramHtml(
        ticketCode,
      )}\nReply to this message with your shorthand note (e.g. "tell her 380/piece for 30 qty, needs 5 days") and I will polish and deliver it politely.`,
    );
    return;
  }

  if (action === 'support_direct' || action === 'support_direct_prompt') {
    await answerTelegramCallbackQuery(callbackQuery.id, 'Reply with exact words');
    await editOrReplySupportPrompt(
      ctx,
      chatId,
      conversationId,
      `💬 <b>Send Exact Words Mode</b> for #${escapeTelegramHtml(
        ticketCode,
      )}\nReply to this message with the exact text you want sent verbatim to the customer.`,
    );
    return;
  }

  if (action === 'support_preview') {
    const { data: convRow } = await ctx.supabaseAdmin
      .from('support_conversations')
      .select('draft_owner_reply, ai_summary')
      .eq('id', conversationId)
      .maybeSingle();

    let existingDraft =
      typeof convRow?.draft_owner_reply === 'string'
        ? convRow.draft_owner_reply.trim()
        : '';

    if (!existingDraft && typeof convRow?.ai_summary === 'string' && convRow.ai_summary.trim()) {
      const previewRes = await relayOwnerSupportReply({
        supabaseAdmin: ctx.supabaseAdmin,
        actorId: ctx.operator.profileId,
        actorRole: ctx.operator.role,
        conversationId,
        mode: 'preview',
        rawInstruction: `Acknowledge ticket #${ticketCode} regarding ${convRow.ai_summary.trim()} and let them know our founder is reviewing pricing and availability.`,
      });
      if (previewRes.ok && previewRes.draft) {
        existingDraft = previewRes.draft;
      }
    }

    if (existingDraft) {
      await answerTelegramCallbackQuery(callbackQuery.id, 'AI Draft Preview ready');
      const buttonPayload = {
        conversation_id: conversationId,
        ticket_code: ticketCode,
      };
      const [sendDraftBtn, cancelBtn] = await Promise.all([
        createNonceButton(
          ctx.supabaseAdmin,
          ctx.operator.telegramUserId,
          '✅ Send Draft Now',
          'support_send_draft',
          buttonPayload,
          240,
        ),
        createNonceButton(
          ctx.supabaseAdmin,
          ctx.operator.telegramUserId,
          '❌ Cancel',
          'support_cancel',
          buttonPayload,
          240,
        ),
      ]);
      await editOrReplySupportPrompt(
        ctx,
        chatId,
        conversationId,
        `👀 <b>AI Draft Preview for #${escapeTelegramHtml(
          ticketCode,
        )}</b>\n\n${escapeTelegramHtml(
          existingDraft,
        )}\n\n<i>Tap "Send Draft Now" or reply to this message with custom instructions to regenerate.</i>`,
        [[sendDraftBtn, cancelBtn]],
      );
      return;
    }

    await answerTelegramCallbackQuery(callbackQuery.id, 'Reply to generate AI draft');
    await editOrReplySupportPrompt(
      ctx,
      chatId,
      conversationId,
      `👀 <b>Preview AI Draft Mode</b> for #${escapeTelegramHtml(
        ticketCode,
      )}\nReply to this message with your raw instruction and I will generate a draft preview before sending anything to the customer.`,
    );
    return;
  }

  if (action === 'support_send_draft') {
    const relayRes = await relayOwnerSupportReply({
      supabaseAdmin: ctx.supabaseAdmin,
      actorId: ctx.operator.profileId,
      actorRole: ctx.operator.role,
      conversationId,
      mode: 'send_draft',
    });

    if (!relayRes.ok) {
      await answerTelegramCallbackQuery(
        callbackQuery.id,
        relayRes.error ?? 'Failed to send draft',
        true,
      );
      return;
    }

    await answerTelegramCallbackQuery(callbackQuery.id, 'Draft sent to customer!');
    const resolveBtn = await createNonceButton(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      '✅ Mark Resolved',
      'support_resolve',
      { conversation_id: conversationId, ticket_code: ticketCode },
      240,
    );
    await editOrReplySupportPrompt(
      ctx,
      chatId,
      conversationId,
      `🚀 <b>Draft Sent to Customer (#${escapeTelegramHtml(
        ticketCode,
      )})</b>\n\n<blockquote>${escapeTelegramHtml(
        relayRes.dispatchedReply ?? '',
      )}</blockquote>`,
      [[resolveBtn]],
    );
    return;
  }

  if (action === 'support_cancel') {
    await ctx.supabaseAdmin
      .from('support_conversations')
      .update({
        draft_owner_reply: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversationId);

    await answerTelegramCallbackQuery(callbackQuery.id, 'Draft cancelled');
    await editOrReplySupportPrompt(
      ctx,
      chatId,
      conversationId,
      `❌ <b>Draft Preview Cancelled</b> for #${escapeTelegramHtml(ticketCode)}.`,
    );
    return;
  }

  if (action === 'support_resolve') {
    const { data: beforeConv } = await ctx.supabaseAdmin
      .from('support_conversations')
      .select('*')
      .eq('id', conversationId)
      .maybeSingle();

    if (!beforeConv) {
      await answerTelegramCallbackQuery(
        callbackQuery.id,
        'Conversation not found.',
        true,
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const { data: afterConv, error: updateError } = await ctx.supabaseAdmin
      .from('support_conversations')
      .update({
        status: 'resolved',
        resolved_at: beforeConv.resolved_at ?? nowIso,
        draft_owner_reply: null,
        updated_at: nowIso,
      })
      .eq('id', conversationId)
      .select('*')
      .single();

    if (updateError) {
      await answerTelegramCallbackQuery(
        callbackQuery.id,
        `Resolve failed: ${updateError.message}`,
        true,
      );
      return;
    }

    await ctx.supabaseAdmin.from('admin_activity_logs').insert({
      actor_id: ctx.operator.profileId,
      actor_role: ctx.operator.role,
      action: 'update_support_status',
      target_table: 'support_conversations',
      target_id: conversationId,
      before_state: beforeConv,
      after_state: afterConv,
      metadata: {
        source: 'telegram_callback',
        ticket_code: ticketCode,
        to_status: 'resolved',
      },
    });

    await answerTelegramCallbackQuery(
      callbackQuery.id,
      `Ticket #${ticketCode} marked Resolved`,
    );

    await editOrReplySupportPrompt(
      ctx,
      chatId,
      conversationId,
      `✅ <b>Ticket #${escapeTelegramHtml(ticketCode)} marked Resolved.</b>`,
    );
    return;
  }

  await answerTelegramCallbackQuery(
    callbackQuery.id,
    'Unsupported support action.',
    true,
  );
}
