import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  computeNextIstRunIso,
  evaluateBlastRadius,
  IST_OFFSET_MS,
  validateRecipeAgainstRegistry,
  type ValidatedAutomationRecipe,
} from './automationGuards.ts';
import {
  advanceRollbackConfirmationState,
  escapeTelegramHtml,
  formatTelegramApprovalsCard,
  formatTelegramAutomationsPage,
  formatTelegramClarificationQuestion,
  formatTelegramDryRunCard,
  formatTelegramOperationalStatus,
  formatTelegramRunsList,
  type TelegramAutomationListItem,
  type TelegramAutomationRunItem,
  type TelegramButtonSpec,
  type TelegramClarificationQuestion,
  type TelegramDryRunPreviewInput,
  type TelegramDryRunRecipeInput,
  type TelegramKeyboardLayout,
  type TelegramOperationalStats,
  type TelegramPendingApprovalRun,
} from './telegramFormatter.ts';

export interface TelegramOperatorContext {
  telegramUserId: number;
  profileId: string;
  role: string;
  telegramUsername?: string | null;
  fullName?: string | null;
  chatId?: number;
}

export interface TelegramUserRef {
  id: number;
  username?: string;
  first_name?: string;
}

export interface TelegramChatRef {
  id: number;
  type?: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: TelegramChatRef;
  from?: TelegramUserRef;
  text?: string;
  caption?: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUserRef;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface TelegramHandlerContext {
  supabaseAdmin: SupabaseClient;
  operator: TelegramOperatorContext;
  update: TelegramUpdate;
  message?: TelegramMessage;
  callbackQuery?: TelegramCallbackQuery;
  nonceAction?: string;
  noncePayload?: Record<string, unknown>;
}

interface TelegramAgentSessionRow {
  id: string;
  telegram_user_id: number;
  chat_id: number;
  state: 'interviewing' | 'dry_run_ready' | 'completed' | 'cancelled';
  raw_prompt: string;
  questions: TelegramClarificationQuestion[];
  answers: Record<string, unknown>;
  current_q_index: number;
  compiled_automation_id: string | null;
  expires_at: string;
}

interface TelegramInlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

const RESERVED_ANSWER_KEYS = new Set([
  '__compiled_recipe',
  '__dry_run_preview',
  '__intent_summary',
  '__suggested_name',
]);

function getBotToken(): string {
  return (Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '').trim();
}

function getSiteUrl(): string {
  const raw =
    Deno.env.get('VITE_SITE_URL') ??
    Deno.env.get('SITE_URL') ??
    Deno.env.get('PUBLIC_SITE_URL') ??
    'https://giftology.in';
  return raw.trim().replace(/\/+$/, '');
}

function resolveChatId(ctx: TelegramHandlerContext): number {
  return (
    ctx.message?.chat?.id ??
    ctx.callbackQuery?.message?.chat?.id ??
    ctx.update?.message?.chat?.id ??
    ctx.update?.callback_query?.message?.chat?.id ??
    ctx.operator.chatId ??
    ctx.operator.telegramUserId
  );
}

function filterUserAnswers(answers: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (!RESERVED_ANSWER_KEYS.has(k) && !k.startsWith('__')) {
      clean[k] = v;
    }
  }
  return clean;
}

async function createCallbackNonce(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  actionType: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from('telegram_callback_nonces')
    .insert({
      telegram_user_id: telegramUserId,
      action_type: actionType,
      payload,
    })
    .select('nonce')
    .single();

  if (error || !data?.nonce) {
    throw new Error(`Failed to mint callback nonce for ${actionType}: ${error?.message ?? 'unknown'}`);
  }

  return `cb:${String(data.nonce)}`;
}

async function compileInlineKeyboard(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  layout: TelegramKeyboardLayout,
): Promise<TelegramInlineKeyboardButton[][]> {
  const rows: TelegramInlineKeyboardButton[][] = [];
  for (const row of layout) {
    const compiledRow: TelegramInlineKeyboardButton[] = [];
    for (const btn of row) {
      if (btn.url) {
        compiledRow.push({ text: btn.text, url: btn.url });
      } else if (btn.action) {
        const callbackData = await createCallbackNonce(
          supabaseAdmin,
          telegramUserId,
          btn.action,
          btn.payload ?? {},
        );
        compiledRow.push({ text: btn.text, callback_data: callbackData });
      }
    }
    if (compiledRow.length > 0) {
      rows.push(compiledRow);
    }
  }
  return rows;
}

async function callTelegramApi(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; description?: string; result?: unknown }> {
  if (!botToken) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };
  }
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  try {
    return (await res.json()) as { ok: boolean; description?: string; result?: unknown };
  } catch {
    return { ok: false, description: `HTTP ${res.status}` };
  }
}

async function sendTelegramHtml(
  chatId: number,
  text: string,
  inlineKeyboard?: TelegramInlineKeyboardButton[][],
): Promise<void> {
  const token = getBotToken();
  if (!token) return;

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }

  const res = await callTelegramApi(token, 'sendMessage', payload);
  // Gracefully retry without URL buttons if Telegram rejects localhost/invalid URL
  if (
    !res.ok &&
    inlineKeyboard &&
    res.description &&
    /BUTTON_URL_INVALID/i.test(res.description)
  ) {
    const sanitized = inlineKeyboard
      .map((row) => row.filter((btn) => !btn.url))
      .filter((row) => row.length > 0);
    await callTelegramApi(token, 'sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(sanitized.length > 0 ? { reply_markup: { inline_keyboard: sanitized } } : {}),
    });
  }
}

async function editTelegramHtml(
  chatId: number,
  messageId: number,
  text: string,
  inlineKeyboard?: TelegramInlineKeyboardButton[][],
): Promise<void> {
  const token = getBotToken();
  if (!token) return;

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(inlineKeyboard ? { reply_markup: { inline_keyboard: inlineKeyboard } } : {}),
  };

  const res = await callTelegramApi(token, 'editMessageText', payload);
  if (
    !res.ok &&
    inlineKeyboard &&
    res.description &&
    /BUTTON_URL_INVALID/i.test(res.description)
  ) {
    const sanitized = inlineKeyboard
      .map((row) => row.filter((btn) => !btn.url))
      .filter((row) => row.length > 0);
    await callTelegramApi(token, 'editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: sanitized },
    });
  }
}

async function editTelegramReplyMarkup(
  chatId: number,
  messageId: number,
  inlineKeyboard: TelegramInlineKeyboardButton[][],
): Promise<void> {
  const token = getBotToken();
  if (!token) return;

  await callTelegramApi(token, 'editMessageReplyMarkup', {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: { inline_keyboard: inlineKeyboard },
  });
}

async function answerCallback(
  callbackQueryId: string | undefined,
  text?: string,
  showAlert = false,
): Promise<void> {
  const token = getBotToken();
  if (!token || !callbackQueryId) return;

  await callTelegramApi(token, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text: text.slice(0, 190) } : {}),
    ...(showAlert ? { show_alert: true } : {}),
  });
}

function buildInternalFunctionHeaders(profileId: string): Record<string, string> {
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  const cronSecret = (Deno.env.get('CRON_SECRET') ?? '').trim();
  return {
    'Content-Type': 'application/json',
    ...(serviceRoleKey ? { Authorization: `Bearer ${serviceRoleKey}` } : {}),
    ...(cronSecret ? { 'x-cron-secret': cronSecret } : {}),
    'x-actor-profile-id': profileId,
  };
}

async function invokeEdgeEndpoint<T>(
  functionName: string,
  profileId: string,
  body: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/+$/, '');
  if (!supabaseUrl) {
    return { ok: false, status: 500, error: 'SUPABASE_URL not configured' };
  }

  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: buildInternalFunctionHeaders(profileId),
      body: JSON.stringify(body),
    });
    const raw = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      parsed = { error: raw };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: String(parsed.error ?? parsed.message ?? `HTTP ${res.status}`),
      };
    }
    return { ok: true, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      error: err instanceof Error ? err.message : 'Edge fetch failed',
    };
  }
}

async function buildLiveFallbackClarification(
  supabaseAdmin: SupabaseClient,
  prompt: string,
): Promise<{
  questions: TelegramClarificationQuestion[];
  intent_summary: string;
  suggested_name: string;
}> {
  const [collectionsRes, giftTagsRes] = await Promise.all([
    supabaseAdmin.from('collections').select('slug, title').eq('is_active', true).limit(8),
    supabaseAdmin.from('gift_tags').select('slug, label').eq('is_active', true).limit(8),
  ]);

  const collections = (collectionsRes.data ?? []) as Array<{ slug: string; title: string }>;
  const giftTags = (giftTagsRes.data ?? []) as Array<{ slug: string; label: string }>;
  const lower = prompt.toLowerCase();

  const scheduleQuestion: TelegramClarificationQuestion = {
    id: 'schedule_cron',
    label: 'When should this automation run? (Asia/Kolkata IST)',
    type: 'schedule_picker',
    required: true,
    timezone: 'Asia/Kolkata',
    default_value: lower.includes('daily') || lower.includes('9') ? '0 21 * * *' : 'manual',
  };

  if (lower.includes('price') || lower.includes('discount') || lower.includes('slow') || lower.includes('markdown')) {
    return {
      intent_summary: 'Adjust variant prices on matched products while respecting the ₹ INR minimum price floor.',
      suggested_name: 'Slow-Mover Price Optimization',
      questions: [
        {
          id: 'discount_pct',
          label: 'Price adjustment percentage (%)',
          type: 'number_input',
          required: true,
          unit: '%',
          min: 1,
          max: 50,
          default_value: 10,
        },
        {
          id: 'min_price_floor',
          label: 'Minimum INR price floor (never drop below)',
          type: 'number_input',
          required: true,
          unit: '₹',
          min: 50,
          max: 50000,
          default_value: 450,
        },
        {
          id: 'max_sales_30d',
          label: 'Target variants with 30-day sales at or below',
          type: 'number_input',
          required: true,
          unit: 'units',
          min: 0,
          max: 100,
          default_value: 3,
        },
        scheduleQuestion,
      ],
    };
  }

  if (lower.includes('tag') || lower.includes('collection') || lower.includes('seo')) {
    return {
      intent_summary: 'Tag or curate active catalog products with live Gift Finder tags and collections.',
      suggested_name: 'Catalog Tagging & Collection Sync',
      questions: [
        {
          id: 'target_collections',
          label: 'Target collections to update',
          type: 'multi_select',
          required: false,
          options:
            collections.length > 0
              ? collections.map((c) => ({ value: c.slug, label: c.title }))
              : [{ value: 'featured', label: 'Featured Gifts' }],
        },
        {
          id: 'gift_tags',
          label: 'Gift Finder tags to apply',
          type: 'multi_select',
          required: false,
          options:
            giftTags.length > 0
              ? giftTags.map((t) => ({ value: t.slug, label: t.label }))
              : [{ value: 'birthday', label: 'Birthday' }],
        },
        {
          id: 'require_super_admin',
          label: 'Require Super Admin approval before execution?',
          type: 'toggle',
          required: false,
          default_value: false,
        },
        scheduleQuestion,
      ],
    };
  }

  return {
    intent_summary: 'Compile a safe allowlisted Giftology automation rule with IST schedule and blast-radius guard.',
    suggested_name: 'Giftology Operations Automation',
    questions: [
      {
        id: 'automation_goal',
        label: 'Primary automation workflow',
        type: 'single_select',
        required: true,
        options: [
          { value: 'ops_digest', label: 'KPI & Operations Telegram Digest' },
          { value: 'orders_triage', label: 'Pending Proofs & NDR Triage' },
          { value: 'catalog_seo', label: 'Catalog SEO & Gift Finder Tagging' },
        ],
        default_value: 'ops_digest',
      },
      {
        id: 'require_super_admin',
        label: 'Always require Super Admin approval before writes?',
        type: 'toggle',
        required: false,
        default_value: false,
      },
      scheduleQuestion,
    ],
  };
}

async function buildLiveFallbackDryRun(
  supabaseAdmin: SupabaseClient,
  prompt: string,
  answers: Record<string, unknown>,
  suggestedName: string,
  actorRole: string,
): Promise<{
  recipe: TelegramDryRunRecipeInput;
  preview: TelegramDryRunPreviewInput;
}> {
  const cleanAnswers = filterUserAnswers(answers);
  const scheduleChoice =
    typeof cleanAnswers.schedule_cron === 'string' ? cleanAnswers.schedule_cron.trim() : 'manual';
  const trigger: TelegramDryRunRecipeInput['trigger'] =
    scheduleChoice && scheduleChoice !== 'manual'
      ? { type: 'schedule', schedule_cron: scheduleChoice, timezone: 'Asia/Kolkata' }
      : { type: 'manual', timezone: 'Asia/Kolkata' };

  const approvalMode: 'auto' | 'super_admin_required' =
    cleanAnswers.require_super_admin === true ? 'super_admin_required' : 'auto';

  const lower = prompt.toLowerCase();
  let candidate: Record<string, unknown>;
  let previewDiffs: TelegramDryRunPreviewInput['diffs'] = [];
  let affectedCount = 1;
  let matchedCount = 1;
  let safetySummary = 'Always-Available stock policy';

  if (
    lower.includes('price') ||
    lower.includes('discount') ||
    typeof cleanAnswers.min_price_floor === 'number'
  ) {
    const floor = Math.max(1, Number(cleanAnswers.min_price_floor ?? 450));
    const pct = Math.min(50, Math.max(1, Number(cleanAnswers.discount_pct ?? 10)));
    const maxSales = Math.max(0, Number(cleanAnswers.max_sales_30d ?? 3));

    const { data: variants } = await supabaseAdmin
      .from('product_variants')
      .select('id, label, price, products(title)')
      .eq('is_available', true)
      .limit(20);

    const rows = (variants ?? []) as Array<{
      id: string;
      label: string | null;
      price: number;
      products?: { title?: string } | null;
    }>;

    matchedCount = rows.length;
    previewDiffs = rows.map((v) => {
      const currentPrice = Number(v.price ?? 0);
      const proposed = Math.round(currentPrice * (1 - pct / 100));
      const skipped = currentPrice <= floor || proposed < floor;
      return {
        id: v.id,
        label: `${v.products?.title ?? 'Product'} · ${v.label ?? 'Standard'}`,
        target_table: 'product_variants',
        column: 'price',
        current_value: currentPrice,
        proposed_value: skipped ? currentPrice : proposed,
        skipped_reason: skipped ? `Below ₹${floor} floor` : null,
      };
    });
    affectedCount = previewDiffs.filter((d) => !d.skipped_reason).length;
    safetySummary = `Min price floor ₹${floor} · Always-Available stock policy`;

    candidate = {
      version: 1,
      name: suggestedName || 'Slow-Mover Price Adjustment',
      description: prompt,
      trigger,
      approval_mode: approvalMode,
      steps: [
        {
          id: 'step-query-variants',
          tool: 'query_variants_by_sales_or_price',
          params: { max_units_sold: maxSales, slow_mover_days: 30, limit: 100 },
        },
        {
          id: 'step-adjust-prices',
          tool: 'adjust_variant_prices',
          params: {
            use_matched_from_step: 'step-query-variants',
            adjustment_type: 'percentage',
            adjustment_value: -pct,
            min_price_floor: floor,
          },
        },
      ],
    };
  } else {
    candidate = {
      version: 1,
      name: suggestedName || 'Giftology Daily Ops Digest',
      description: prompt,
      trigger,
      approval_mode: approvalMode,
      steps: [
        {
          id: 'step-kpis',
          tool: 'aggregate_sales_kpis',
          params: { days: 1, include_top_products: true },
        },
        {
          id: 'step-notify',
          tool: 'send_telegram_summary',
          params: {
            title: suggestedName || 'Giftology Daily Ops Digest',
            include_previous_summary: true,
          },
        },
      ],
    };
  }

  const validated = validateRecipeAgainstRegistry(candidate, actorRole);
  if (!validated.ok) {
    throw new Error(validated.errors[0] ?? 'Recipe validation failed for your role.');
  }

  const validatedRecipe = validated.recipe as unknown as TelegramDryRunRecipeInput;
  const blast = evaluateBlastRadius(affectedCount, actorRole, approvalMode, false);
  return {
    recipe: validatedRecipe,
    preview: {
      diffs: previewDiffs,
      plain_english_summary: `Runs ${validatedRecipe.steps?.length ?? 0} allowlisted steps under ${actorRole} RBAC.`,
      safety_floors_summary: safetySummary,
      matched_count: matchedCount,
      affected_count: affectedCount,
      skipped_count: Math.max(0, matchedCount - affectedCount),
      requires_super_admin_approval: blast.haltForApproval,
      blast_radius_exceeded: affectedCount > 50,
    },
  };
}

async function compileAndDryRunSession(
  supabaseAdmin: SupabaseClient,
  operator: TelegramOperatorContext,
  session: TelegramAgentSessionRow,
): Promise<{
  recipe: TelegramDryRunRecipeInput;
  preview: TelegramDryRunPreviewInput;
}> {
  const cleanAnswers = filterUserAnswers(session.answers);
  const suggestedName =
    typeof session.answers.__suggested_name === 'string'
      ? session.answers.__suggested_name
      : 'Telegram Automation Rule';

  const edgeRes = await invokeEdgeEndpoint<{
    recipe: TelegramDryRunRecipeInput;
    preview: TelegramDryRunPreviewInput;
  }>('agent-compile-and-dryrun', operator.profileId, {
    prompt: session.raw_prompt,
    answers: cleanAnswers,
    name: suggestedName,
  });

  if (edgeRes.ok && edgeRes.data?.recipe && edgeRes.data?.preview) {
    return edgeRes.data;
  }

  return await buildLiveFallbackDryRun(
    supabaseAdmin,
    session.raw_prompt,
    cleanAnswers,
    suggestedName,
    operator.role,
  );
}

async function sendClarificationQuestionMessage(
  supabaseAdmin: SupabaseClient,
  operator: TelegramOperatorContext,
  chatId: number,
  sessionId: string,
  question: TelegramClarificationQuestion,
  answers: Record<string, unknown>,
  index: number,
  total: number,
  editMessageId?: number,
): Promise<void> {
  const formatted = formatTelegramClarificationQuestion(
    question,
    filterUserAnswers(answers),
    index,
    total,
  );

  const webAdminUrl = `${getSiteUrl()}/admin/automations?telegramSessionId=${encodeURIComponent(sessionId)}`;
  const footerRow: TelegramButtonSpec[] = [
    { text: '🌐 Continue in Web Admin', url: webAdminUrl },
    { text: '❌ Cancel', action: 'agent_cancel', payload: { sessionId } },
  ];

  const keyboard = await compileInlineKeyboard(supabaseAdmin, operator.telegramUserId, [
    ...formatted.buttons,
    footerRow,
  ]);

  if (editMessageId) {
    await editTelegramHtml(chatId, editMessageId, formatted.text, keyboard);
  } else {
    await sendTelegramHtml(chatId, formatted.text, keyboard);
  }
}

async function sendDryRunCardMessage(
  supabaseAdmin: SupabaseClient,
  operator: TelegramOperatorContext,
  chatId: number,
  sessionId: string,
  recipe: TelegramDryRunRecipeInput,
  preview: TelegramDryRunPreviewInput,
  editMessageId?: number,
): Promise<void> {
  const cardHtml = formatTelegramDryRunCard(recipe, preview);
  const webAdminUrl = `${getSiteUrl()}/admin/automations?telegramSessionId=${encodeURIComponent(sessionId)}`;

  const layout: TelegramKeyboardLayout = [
    [{ text: '▶️ Run Once Now', action: 'agent_run_once', payload: { sessionId } }],
    [
      { text: '✅ Save & Activate', action: 'agent_save_active', payload: { sessionId } },
      { text: '⏸️ Save Paused', action: 'agent_save_paused', payload: { sessionId } },
    ],
    [
      { text: '🔄 Refine Answers', action: 'agent_refine', payload: { sessionId } },
      { text: '❌ Cancel', action: 'agent_cancel', payload: { sessionId } },
    ],
    [{ text: '🌐 Continue in Web Admin', url: webAdminUrl }],
  ];

  const keyboard = await compileInlineKeyboard(supabaseAdmin, operator.telegramUserId, layout);

  if (editMessageId) {
    await editTelegramHtml(chatId, editMessageId, cardHtml, keyboard);
  } else {
    await sendTelegramHtml(chatId, cardHtml, keyboard);
  }
}

async function startAutomationInterview(
  ctx: TelegramHandlerContext,
  prompt: string,
): Promise<void> {
  const { supabaseAdmin, operator } = ctx;
  const chatId = resolveChatId(ctx);

  const edgeRes = await invokeEdgeEndpoint<{
    questions: TelegramClarificationQuestion[];
    intent_summary: string;
    suggested_name: string;
  }>('agent-clarify-automation', operator.profileId, {
    prompt,
    round: 1,
    previous_answers: {},
  });

  let questions: TelegramClarificationQuestion[];
  let intentSummary: string;
  let suggestedName: string;

  if (edgeRes.ok && Array.isArray(edgeRes.data?.questions) && edgeRes.data.questions.length > 0) {
    questions = edgeRes.data.questions;
    intentSummary = edgeRes.data.intent_summary || prompt;
    suggestedName = edgeRes.data.suggested_name || 'Telegram Automation';
  } else {
    const fallback = await buildLiveFallbackClarification(supabaseAdmin, prompt);
    questions = fallback.questions;
    intentSummary = fallback.intent_summary;
    suggestedName = fallback.suggested_name;
  }

  // Cancel any stale interviewing sessions for this operator
  await supabaseAdmin
    .from('telegram_agent_sessions')
    .update({ state: 'cancelled' })
    .eq('telegram_user_id', operator.telegramUserId)
    .in('state', ['interviewing', 'dry_run_ready']);

  const initialAnswers: Record<string, unknown> = {
    __intent_summary: intentSummary,
    __suggested_name: suggestedName,
  };

  const { data: session, error } = await supabaseAdmin
    .from('telegram_agent_sessions')
    .insert({
      telegram_user_id: operator.telegramUserId,
      chat_id: chatId,
      state: 'interviewing',
      raw_prompt: prompt,
      questions,
      answers: initialAnswers,
      current_q_index: 0,
    })
    .select('*')
    .single();

  if (error || !session) {
    await sendTelegramHtml(
      chatId,
      `❌ Unable to start automation session: ${escapeTelegramHtml(error?.message ?? 'database error')}`,
    );
    return;
  }

  const firstQuestion = questions[0];
  if (!firstQuestion) {
    await sendTelegramHtml(chatId, '❌ No clarification questions were generated for this prompt.');
    return;
  }

  await sendClarificationQuestionMessage(
    supabaseAdmin,
    operator,
    chatId,
    String(session.id),
    firstQuestion,
    initialAnswers,
    0,
    questions.length,
  );
}

async function fetchAutomationsAndKeyboard(
  supabaseAdmin: SupabaseClient,
  operator: TelegramOperatorContext,
  page: number,
): Promise<{ text: string; keyboard: TelegramInlineKeyboardButton[][] }> {
  const { data, error } = await supabaseAdmin
    .from('admin_automations')
    .select('id, name, status, trigger_type, schedule_cron, event_name, timezone, approval_mode, last_run_at')
    .neq('status', 'archived')
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  const list = (data ?? []) as TelegramAutomationListItem[];
  const formatted = formatTelegramAutomationsPage(list, page, 5);
  const layout: TelegramKeyboardLayout = [];

  for (const auto of formatted.items) {
    const isActive = auto.status === 'active';
    const shortName = auto.name.length > 20 ? `${auto.name.slice(0, 19)}…` : auto.name;
    layout.push([
      {
        text: isActive ? `⏸️ Pause · ${shortName}` : `▶️ Resume · ${shortName}`,
        action: 'auto_toggle',
        payload: { automationId: auto.id, nextActive: !isActive, page: formatted.page },
      },
      {
        text: '⚡ Run Now',
        action: 'auto_run',
        payload: { automationId: auto.id, page: formatted.page },
      },
    ]);
  }

  if (formatted.hasPrev || formatted.hasNext) {
    const navRow: TelegramButtonSpec[] = [];
    if (formatted.hasPrev) {
      navRow.push({
        text: '◀️ Prev',
        action: 'auto_page',
        payload: { page: formatted.page - 1 },
      });
    }
    if (formatted.hasNext) {
      navRow.push({
        text: 'Next ▶️',
        action: 'auto_page',
        payload: { page: formatted.page + 1 },
      });
    }
    layout.push(navRow);
  }

  const keyboard = await compileInlineKeyboard(supabaseAdmin, operator.telegramUserId, layout);
  return { text: formatted.text, keyboard };
}

async function fetchOperationalStatusFallback(
  supabaseAdmin: SupabaseClient,
): Promise<TelegramOperationalStats> {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const todayIstStartUtc = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0) -
      IST_OFFSET_MS,
  ).toISOString();
  const monthStartUtc = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1, 0, 0, 0) - IST_OFFSET_MS,
  ).toISOString();

  const [
    ordersRes,
    proofsRes,
    claimsRes,
    escalationsRes,
    automationsRes,
    aiUsageRes,
    settingsRes,
  ] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select('total_amount')
      .eq('payment_status', 'captured')
      .gte('created_at', todayIstStartUtc),
    supabaseAdmin
      .from('gift_personalizations')
      .select('id', { count: 'exact', head: true })
      .not('order_item_id', 'is', null)
      .eq('proof_status', 'pending'),
    supabaseAdmin
      .from('gift_claims')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    supabaseAdmin
      .from('support_conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'awaiting_owner'),
    supabaseAdmin
      .from('admin_automations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'active'),
    supabaseAdmin
      .from('ai_usage_ledger')
      .select('estimated_usd')
      .gte('created_at', monthStartUtc),
    supabaseAdmin
      .from('settings')
      .select('key, value')
      .in('key', ['ai_monthly_spend_cap_usd', 'ai_monthly_finops_cap_usd', 'ai_monthly_budget_usd']),
  ]);

  const gross = (ordersRes.data ?? []).reduce(
    (sum: number, r: { total_amount?: number }) => sum + (Number(r.total_amount) || 0),
    0,
  );
  const aiSpend = (aiUsageRes.data ?? []).reduce(
    (sum: number, r: { estimated_usd?: number }) => sum + (Number(r.estimated_usd) || 0),
    0,
  );

  let capUsd = 25;
  for (const row of settingsRes.data ?? []) {
    const val = Number((row as { value?: unknown }).value);
    if (Number.isFinite(val) && val > 0) {
      capUsd = val;
      break;
    }
  }

  return {
    today_gross_revenue_inr: gross,
    today_settled_orders: (ordersRes.data ?? []).length,
    pending_proofs_count: proofsRes.count ?? 0,
    unclaimed_claims_count: claimsRes.count ?? 0,
    open_escalations_count: escalationsRes.count ?? 0,
    active_automations_count: automationsRes.count ?? 0,
    monthly_ai_spend_usd: aiSpend,
    monthly_ai_cap_usd: capUsd,
  };
}

async function performAuditedRollbackFallback(
  supabaseAdmin: SupabaseClient,
  operator: TelegramOperatorContext,
  runId: string,
): Promise<{ restoredCount: number }> {
  const { data: runRow, error: runErr } = await supabaseAdmin
    .from('admin_automation_runs')
    .select('*')
    .eq('id', runId)
    .maybeSingle();

  if (runErr || !runRow) {
    throw new Error(runErr?.message ?? 'Automation run not found.');
  }
  if (runRow.status === 'rolled_back') {
    throw new Error('Automation run has already been rolled back.');
  }
  if (runRow.status !== 'completed' && runRow.status !== 'failed') {
    throw new Error(`Only completed or failed runs can be rolled back (status: ${runRow.status}).`);
  }

  const { data: snapshots, error: snapErr } = await supabaseAdmin
    .from('admin_automation_snapshots')
    .select('*')
    .eq('run_id', runId)
    .is('restored_at', null)
    .order('created_at', { ascending: false });

  if (snapErr) throw new Error(snapErr.message);

  let restoredCount = 0;
  for (const snap of (snapshots ?? []) as Array<{
    id: string;
    target_table: string;
    target_id: string;
    before_state: Record<string, unknown>;
    after_state: Record<string, unknown>;
  }>) {
    const before = snap.before_state ?? {};
    const after = snap.after_state ?? {};

    if (snap.target_table === 'products') {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const field of [
        'status',
        'title',
        'short_description',
        'seo_title',
        'seo_description',
        'is_featured',
        'is_personalizable',
        'is_hamper_eligible',
        'delivery_sla_days',
        'same_day_eligible',
      ]) {
        if (field in before) patch[field] = before[field];
      }
      await supabaseAdmin.from('products').update(patch).eq('id', snap.target_id);
    } else if (snap.target_table === 'product_variants') {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const field of ['price', 'compare_at_price', 'is_available']) {
        if (field in before) patch[field] = before[field];
      }
      await supabaseAdmin.from('product_variants').update(patch).eq('id', snap.target_id);
    } else if (snap.target_table === 'coupons') {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const field of ['is_active', 'discount_value', 'max_discount_amount', 'expires_at']) {
        if (field in before) patch[field] = before[field];
      }
      await supabaseAdmin.from('coupons').update(patch).eq('id', snap.target_id);
    } else if (snap.target_table === 'orders') {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if ('notes' in before) patch.notes = before.notes;
      await supabaseAdmin.from('orders').update(patch).eq('id', snap.target_id);
    } else if (snap.target_table === 'reviews') {
      const patch: Record<string, unknown> = {};
      for (const field of ['moderation_status', 'is_verified_purchase']) {
        if (field in before) patch[field] = before[field];
      }
      await supabaseAdmin.from('reviews').update(patch).eq('id', snap.target_id);
    } else if (snap.target_table === 'product_gift_tags') {
      const productId = String(before.product_id ?? after.product_id ?? snap.target_id);
      const tagId = String(before.tag_id ?? after.tag_id ?? '');
      if (before._existed === false && productId && tagId) {
        await supabaseAdmin
          .from('product_gift_tags')
          .delete()
          .eq('product_id', productId)
          .eq('tag_id', tagId);
      } else if (productId && tagId) {
        await supabaseAdmin.from('product_gift_tags').upsert({
          product_id: productId,
          tag_id: tagId,
          relevance_weight: Number(before.relevance_weight ?? 5),
        });
      }
    } else if (snap.target_table === 'collection_products') {
      const collectionId = String(before.collection_id ?? after.collection_id ?? '');
      const productId = String(before.product_id ?? after.product_id ?? snap.target_id);
      if (before._existed === false && collectionId && productId) {
        await supabaseAdmin
          .from('collection_products')
          .delete()
          .eq('collection_id', collectionId)
          .eq('product_id', productId);
      } else if (collectionId && productId) {
        await supabaseAdmin.from('collection_products').upsert({
          collection_id: collectionId,
          product_id: productId,
          sort_order: Number(before.sort_order ?? 0),
        });
      }
    }

    await supabaseAdmin
      .from('admin_automation_snapshots')
      .update({
        restored_at: new Date().toISOString(),
        restored_by: operator.profileId,
      })
      .eq('id', snap.id);

    restoredCount += 1;
  }

  await supabaseAdmin
    .from('admin_automation_runs')
    .update({
      status: 'rolled_back',
      completed_at: runRow.completed_at ?? new Date().toISOString(),
    })
    .eq('id', runId);

  await supabaseAdmin.from('admin_activity_logs').insert({
    actor_id: operator.profileId,
    actor_role: operator.role,
    action: 'rollback_automation_run',
    target_table: 'admin_automation_runs',
    target_id: runId,
    before_state: runRow,
    after_state: { status: 'rolled_back', restored_count: restoredCount },
    metadata: { source: 'telegram', telegram_user_id: operator.telegramUserId },
  });

  return { restoredCount };
}

/**
 * Sends a nonce-protected Super Admin approval card to active `super_admin`
 * Telegram operators when a run halts with `status = 'awaiting_approval'`.
 * Gracefully no-ops if TELEGRAM_BOT_TOKEN is unconfigured or alerts are disabled.
 */
export async function pushTelegramApprovalAlert(
  supabaseAdmin: SupabaseClient,
  runId: string,
): Promise<void> {
  const botToken = getBotToken();
  if (!botToken) return;

  try {
    const { data: settingsRows } = await supabaseAdmin
      .from('settings')
      .select('key, value')
      .in('key', ['telegram_alerts_enabled', 'telegram_alert_preferences']);

    const settingsMap = new Map<string, unknown>(
      (settingsRows ?? []).map((r: { key: string; value: unknown }) => [String(r.key), r.value]),
    );

    const globalEnabled = settingsMap.get('telegram_alerts_enabled');
    if (globalEnabled === false || globalEnabled === 'false') {
      return;
    }

    const prefs = settingsMap.get('telegram_alert_preferences') as
      | Record<string, unknown>
      | undefined;
    if (prefs && prefs.blast_radius_approvals === false) {
      return;
    }

    const { data: runRow } = await supabaseAdmin
      .from('admin_automation_runs')
      .select('id, automation_id, trigger_source, status, matched_count, affected_count, dry_run_summary, started_at, admin_automations(name)')
      .eq('id', runId)
      .maybeSingle();

    if (!runRow || runRow.status !== 'awaiting_approval') {
      return;
    }

    const { data: authUsers } = await supabaseAdmin
      .from('telegram_authorized_users')
      .select('telegram_user_id, profile_id')
      .eq('is_active', true);

    const profileIds = Array.from(
      new Set((authUsers ?? []).map((u: { profile_id: string }) => String(u.profile_id))),
    );
    if (profileIds.length === 0) return;

    const { data: profiles } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .in('id', profileIds)
      .eq('role', 'super_admin');

    const superAdminIds = new Set((profiles ?? []).map((p: { id: string }) => String(p.id)));
    const targetTelegramUsers = (authUsers ?? []).filter((u: { profile_id: string }) =>
      superAdminIds.has(String(u.profile_id)),
    );

    if (targetTelegramUsers.length === 0) return;

    const joinedAuto = (runRow as { admin_automations?: { name?: string } | null }).admin_automations;
    const cardText = formatTelegramApprovalsCard([
      {
        id: String(runRow.id),
        automation_id: runRow.automation_id ? String(runRow.automation_id) : null,
        automation_name: joinedAuto?.name ?? 'Ad-hoc Automation Run',
        trigger_source: runRow.trigger_source ? String(runRow.trigger_source) : 'manual',
        matched_count: Number(runRow.matched_count ?? 0),
        affected_count: Number(runRow.affected_count ?? 0),
        dry_run_summary: (runRow.dry_run_summary as Record<string, unknown> | null) ?? null,
        started_at: runRow.started_at ? String(runRow.started_at) : null,
      },
    ]);

    for (const target of targetTelegramUsers) {
      const tgUserId = Number((target as { telegram_user_id: number }).telegram_user_id);
      if (!Number.isFinite(tgUserId)) continue;

      const keyboard = await compileInlineKeyboard(supabaseAdmin, tgUserId, [
        [
          {
            text: '✅ Approve & Execute',
            action: 'appr_yes',
            payload: { runId: String(runRow.id) },
          },
          {
            text: '❌ Reject',
            action: 'appr_no',
            payload: { runId: String(runRow.id) },
          },
        ],
      ]);

      await sendTelegramHtml(tgUserId, cardText, keyboard);
    }
  } catch (err) {
    console.error('[pushTelegramApprovalAlert] non-fatal error:', err);
  }
}

/**
 * Handles slash commands (`/start`, `/help`, `/cancel`, `/status`, `/automations`,
 * `/approvals`, `/runs`, `/agent <prompt>`) and free-form natural language automation prompts.
 */
export async function handleTelegramAgentCommand(
  ctx: TelegramHandlerContext,
): Promise<boolean> {
  const { supabaseAdmin, operator } = ctx;
  const chatId = resolveChatId(ctx);
  const rawText = (
    ctx.message?.text ??
    ctx.update?.message?.text ??
    ''
  ).trim();

  if (!rawText) {
    return false;
  }

  const cmdMatch = rawText.match(/^\/([a-zA-Z0-9_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/);
  if (!cmdMatch) {
    // Free-form natural language text starts the automation agent interview
    await startAutomationInterview(ctx, rawText);
    return true;
  }

  const cmd = (cmdMatch[1] ?? '').toLowerCase();
  const arg = (cmdMatch[2] ?? '').trim();

  if (cmd === 'start' || cmd === 'help') {
    const directory = [
      '<b>🤖 Giftology 2.0 Command Center</b>',
      '',
      '<b>Automation &amp; Ops Commands:</b>',
      '• <code>/agent &lt;goal&gt;</code> — Build or run an automation via Q&amp;A (or send any plain text)',
      '• <code>/automations [page]</code> — List saved automations (Pause / Resume / Run Now)',
      '• <code>/approvals</code> — Review runs awaiting Super Admin approval (&gt;50 rows)',
      '• <code>/runs</code> — View last 10 runs &amp; 2-step snapshot rollback',
      '• <code>/status</code> — Today’s INR revenue, proofs, claims, Phase 5E escalations &amp; AI spend',
      '• <code>/cancel</code> — Cancel active agent Q&amp;A or pending intake input',
      '',
      '<b>📸 Product Studio Upload Guide:</b>',
      '• Send a <b>Photo</b>, <b>Media Album</b>, or <b>.ZIP archive</b> with an optional caption (e.g. price/title) to queue a Phase 5B intake batch.',
    ].join('\n');
    await sendTelegramHtml(chatId, directory);
    return true;
  }

  if (cmd === 'cancel') {
    await supabaseAdmin
      .from('telegram_agent_sessions')
      .update({ state: 'cancelled' })
      .eq('telegram_user_id', operator.telegramUserId)
      .in('state', ['interviewing', 'dry_run_ready']);

    try {
      const { data: jobs } = await supabaseAdmin
        .from('product_intake_jobs')
        .select('id')
        .eq('created_by', operator.profileId)
        .eq('source_channel', 'telegram');
      const jobIds = (jobs ?? []).map((j: { id: string }) => String(j.id));
      if (jobIds.length > 0) {
        await supabaseAdmin
          .from('product_intake_items')
          .update({ awaiting_field: null })
          .in('job_id', jobIds);
      }
    } catch {
      // Ignore if awaiting_field column is not present in schema
    }

    await sendTelegramHtml(
      chatId,
      '🛑 Active automation interview and pending Telegram intake prompts have been cancelled.',
    );
    return true;
  }

  if (cmd === 'status') {
    let stats: TelegramOperationalStats | null = null;
    const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
      'telegram_get_operational_status',
      { p_actor_profile_id: operator.profileId },
    );

    if (!rpcErr && rpcData && typeof rpcData === 'object') {
      stats = rpcData as TelegramOperationalStats;
    } else {
      stats = await fetchOperationalStatusFallback(supabaseAdmin);
    }

    await sendTelegramHtml(chatId, formatTelegramOperationalStatus(stats));
    return true;
  }

  if (cmd === 'automations') {
    const requestedPage = Math.max(1, Number.parseInt(arg, 10) || 1);
    const { text, keyboard } = await fetchAutomationsAndKeyboard(
      supabaseAdmin,
      operator,
      requestedPage,
    );
    await sendTelegramHtml(chatId, text, keyboard);
    return true;
  }

  if (cmd === 'approvals') {
    const { data, error } = await supabaseAdmin
      .from('admin_automation_runs')
      .select('id, automation_id, trigger_source, matched_count, affected_count, dry_run_summary, started_at, admin_automations(name)')
      .eq('status', 'awaiting_approval')
      .order('started_at', { ascending: false })
      .limit(10);

    if (error) {
      await sendTelegramHtml(chatId, `❌ Failed to load pending approvals: ${escapeTelegramHtml(error.message)}`);
      return true;
    }

    const runs: TelegramPendingApprovalRun[] = (data ?? []).map((row: Record<string, unknown>) => {
      const joined = row.admin_automations as { name?: string } | null | undefined;
      return {
        id: String(row.id),
        automation_id: row.automation_id ? String(row.automation_id) : null,
        automation_name: joined?.name ?? 'Ad-hoc Automation Run',
        trigger_source: row.trigger_source ? String(row.trigger_source) : 'manual',
        matched_count: Number(row.matched_count ?? 0),
        affected_count: Number(row.affected_count ?? 0),
        dry_run_summary: (row.dry_run_summary as Record<string, unknown> | null) ?? null,
        started_at: row.started_at ? String(row.started_at) : null,
      };
    });

    const cardText = formatTelegramApprovalsCard(runs);
    const layout: TelegramKeyboardLayout = [];

    if (operator.role === 'super_admin') {
      for (const run of runs.slice(0, 5)) {
        const shortName =
          (run.automation_name ?? 'Run').length > 16
            ? `${(run.automation_name ?? 'Run').slice(0, 15)}…`
            : run.automation_name ?? 'Run';
        layout.push([
          {
            text: `✅ Approve · ${shortName}`,
            action: 'appr_yes',
            payload: { runId: run.id },
          },
          {
            text: '❌ Reject',
            action: 'appr_no',
            payload: { runId: run.id },
          },
        ]);
      }
    }

    const keyboard = await compileInlineKeyboard(supabaseAdmin, operator.telegramUserId, layout);
    const suffix =
      runs.length > 0 && operator.role !== 'super_admin'
        ? '\n\n🔒 <i>Super Admin role is required to approve or reject these runs.</i>'
        : '';

    await sendTelegramHtml(chatId, `${cardText}${suffix}`, keyboard);
    return true;
  }

  if (cmd === 'runs') {
    const { data: runRows, error } = await supabaseAdmin
      .from('admin_automation_runs')
      .select('id, automation_id, status, trigger_source, matched_count, affected_count, started_at, completed_at, admin_automations(name)')
      .order('started_at', { ascending: false })
      .limit(10);

    if (error) {
      await sendTelegramHtml(chatId, `❌ Failed to load recent runs: ${escapeTelegramHtml(error.message)}`);
      return true;
    }

    const runIds = (runRows ?? []).map((r: { id: string }) => String(r.id));
    const snapshotCounts = new Map<string, number>();

    if (runIds.length > 0) {
      const { data: snaps } = await supabaseAdmin
        .from('admin_automation_snapshots')
        .select('run_id')
        .in('run_id', runIds)
        .is('restored_at', null);

      for (const snap of snaps ?? []) {
        const rId = String((snap as { run_id: string }).run_id);
        snapshotCounts.set(rId, (snapshotCounts.get(rId) ?? 0) + 1);
      }
    }

    const items: TelegramAutomationRunItem[] = (runRows ?? []).map((row: Record<string, unknown>) => {
      const joined = row.admin_automations as { name?: string } | null | undefined;
      const rId = String(row.id);
      return {
        id: rId,
        automation_id: row.automation_id ? String(row.automation_id) : null,
        automation_name: joined?.name ?? 'Ad-hoc Run',
        status: String(row.status),
        trigger_source: row.trigger_source ? String(row.trigger_source) : 'manual',
        matched_count: Number(row.matched_count ?? 0),
        affected_count: Number(row.affected_count ?? 0),
        started_at: row.started_at ? String(row.started_at) : null,
        completed_at: row.completed_at ? String(row.completed_at) : null,
        unrestored_snapshots_count: snapshotCounts.get(rId) ?? 0,
      };
    });

    const runsText = formatTelegramRunsList(items);
    const layout: TelegramKeyboardLayout = [];

    for (const item of items) {
      if (
        (item.unrestored_snapshots_count ?? 0) > 0 &&
        (item.status === 'completed' || item.status === 'failed')
      ) {
        const labelName =
          (item.automation_name ?? 'Run').length > 20
            ? `${(item.automation_name ?? 'Run').slice(0, 19)}…`
            : item.automation_name ?? 'Run';
        layout.push([
          {
            text: `↩️ Rollback Run · ${labelName}`,
            action: 'run_rb_init',
            payload: { runId: item.id },
          },
        ]);
      }
    }

    const keyboard = await compileInlineKeyboard(supabaseAdmin, operator.telegramUserId, layout);
    await sendTelegramHtml(chatId, runsText, keyboard);
    return true;
  }

  if (cmd === 'agent') {
    if (!arg || arg.length < 3) {
      await sendTelegramHtml(
        chatId,
        '🤖 Describe what you want to automate after <code>/agent</code>, e.g.:\n<code>/agent Discount slow-moving mugs by 10% above ₹450 every weekend</code>',
      );
      return true;
    }
    await startAutomationInterview(ctx, arg);
    return true;
  }

  return false;
}

function parseFreeTextAnswerForQuestion(
  question: TelegramClarificationQuestion,
  rawText: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = rawText.trim();

  if (question.type === 'number_input') {
    const cleaned = trimmed.replace(/[₹,\s%]/g, '');
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: 'Please enter a valid number (or tap one of the preset buttons).' };
    }
    if (typeof question.min === 'number' && parsed < question.min) {
      return { ok: false, error: `Value must be at least ${question.min}.` };
    }
    if (typeof question.max === 'number' && parsed > question.max) {
      return { ok: false, error: `Value must be at most ${question.max}.` };
    }
    return { ok: true, value: parsed };
  }

  if (question.type === 'schedule_picker') {
    const lower = trimmed.toLowerCase();
    if (lower === 'manual' || lower === 'now' || lower === 'once') {
      return { ok: true, value: 'manual' };
    }
    if (lower === 'daily 9pm' || lower === 'daily 9 pm' || lower === '9pm' || lower === '9 pm') {
      return { ok: true, value: '0 21 * * *' };
    }
    if (lower === 'daily 9am' || lower === 'daily 9 am' || lower === '9am' || lower === '9 am') {
      return { ok: true, value: '0 9 * * *' };
    }
    if (lower === 'weekends' || lower === 'weekend') {
      return { ok: true, value: '0 10 * * 0,6' };
    }
    if (computeNextIstRunIso(trimmed) !== null) {
      return { ok: true, value: trimmed };
    }
    return {
      ok: false,
      error: 'Enter <code>manual</code> or a valid 5-field IST cron (e.g. <code>0 21 * * *</code>).',
    };
  }

  if (question.type === 'toggle') {
    const lower = trimmed.toLowerCase();
    if (['yes', 'y', 'true', 'enable', 'enabled', 'on', '1'].includes(lower)) {
      return { ok: true, value: true };
    }
    if (['no', 'n', 'false', 'disable', 'disabled', 'off', '0'].includes(lower)) {
      return { ok: true, value: false };
    }
    return { ok: false, error: 'Reply with <code>yes</code> or <code>no</code> (or tap a button).' };
  }

  if (question.type === 'single_select') {
    const options = question.options ?? [];
    const byExact = options.find(
      (o) =>
        o.value.toLowerCase() === trimmed.toLowerCase() ||
        o.label.toLowerCase() === trimmed.toLowerCase(),
    );
    if (byExact) return { ok: true, value: byExact.value };
    const idx = Number.parseInt(trimmed, 10);
    if (Number.isInteger(idx) && idx >= 1 && idx <= options.length) {
      const picked = options[idx - 1];
      if (picked) return { ok: true, value: picked.value };
    }
    return { ok: false, error: 'Tap one of the option buttons above to select.' };
  }

  // multi_select
  const options = question.options ?? [];
  const tokens = trimmed
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const matched = options
    .filter((o) => tokens.includes(o.value.toLowerCase()) || tokens.includes(o.label.toLowerCase()))
    .map((o) => o.value);
  if (matched.length > 0) {
    return { ok: true, value: matched };
  }
  return { ok: false, error: 'Use the checkboxes above and tap <b>✅ Done</b>.' };
}

async function advanceSessionOrDryRun(
  supabaseAdmin: SupabaseClient,
  operator: TelegramOperatorContext,
  chatId: number,
  session: TelegramAgentSessionRow,
  updatedAnswers: Record<string, unknown>,
  nextIndex: number,
  editMessageId?: number,
): Promise<void> {
  const questions = Array.isArray(session.questions) ? session.questions : [];
  if (nextIndex < questions.length) {
    const nextQuestion = questions[nextIndex];
    if (nextQuestion) {
      await supabaseAdmin
        .from('telegram_agent_sessions')
        .update({
          answers: updatedAnswers,
          current_q_index: nextIndex,
        })
        .eq('id', session.id);

      await sendClarificationQuestionMessage(
        supabaseAdmin,
        operator,
        chatId,
        session.id,
        nextQuestion,
        updatedAnswers,
        nextIndex,
        questions.length,
        editMessageId,
      );
      return;
    }
  }

  // All questions answered — compile & dry-run
  const compiled = await compileAndDryRunSession(supabaseAdmin, operator, {
    ...session,
    answers: updatedAnswers,
  });

  const persistedAnswers: Record<string, unknown> = {
    ...updatedAnswers,
    __compiled_recipe: compiled.recipe,
    __dry_run_preview: compiled.preview,
  };

  await supabaseAdmin
    .from('telegram_agent_sessions')
    .update({
      state: 'dry_run_ready',
      answers: persistedAnswers,
      current_q_index: questions.length,
    })
    .eq('id', session.id);

  await sendDryRunCardMessage(
    supabaseAdmin,
    operator,
    chatId,
    session.id,
    compiled.recipe,
    compiled.preview,
    editMessageId,
  );
}

/**
 * Handles free-text replies when the operator has an open `telegram_agent_sessions`
 * row in `state = 'interviewing'`. Returns `false` if no active session exists so
 * the caller can treat the message as a new prompt or command.
 */
export async function handleTelegramActiveAgentReply(
  ctx: TelegramHandlerContext,
): Promise<boolean> {
  const { supabaseAdmin, operator } = ctx;
  const rawText = (ctx.message?.text ?? ctx.update?.message?.text ?? '').trim();
  if (!rawText || rawText.startsWith('/')) {
    return false;
  }

  const { data: sessionRow } = await supabaseAdmin
    .from('telegram_agent_sessions')
    .select('*')
    .eq('telegram_user_id', operator.telegramUserId)
    .eq('state', 'interviewing')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!sessionRow) {
    return false;
  }

  const session = sessionRow as TelegramAgentSessionRow;
  const chatId = resolveChatId(ctx);
  const questions = Array.isArray(session.questions) ? session.questions : [];
  const currentQuestion = questions[session.current_q_index];

  if (!currentQuestion) {
    return false;
  }

  const parsed = parseFreeTextAnswerForQuestion(currentQuestion, rawText);
  if (!parsed.ok) {
    await sendTelegramHtml(chatId, `⚠️ ${parsed.error}`);
    return true;
  }

  const updatedAnswers: Record<string, unknown> = {
    ...(session.answers ?? {}),
    [currentQuestion.id]: parsed.value,
  };

  try {
    await advanceSessionOrDryRun(
      supabaseAdmin,
      operator,
      chatId,
      session,
      updatedAnswers,
      session.current_q_index + 1,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to compile automation dry-run';
    await sendTelegramHtml(chatId, `❌ ${escapeTelegramHtml(msg)}`);
  }

  return true;
}

/**
 * Handles all consumed Telegram inline button callbacks for the Agent, Automations,
 * Approvals, and 2-step Snapshot Rollback flows.
 */
export async function handleTelegramAgentCallback(
  ctx: TelegramHandlerContext,
): Promise<boolean> {
  const { supabaseAdmin, operator, callbackQuery } = ctx;
  const action = ctx.nonceAction ?? '';
  const payload = ctx.noncePayload ?? {};
  const chatId = resolveChatId(ctx);
  const messageId = callbackQuery?.message?.message_id;

  if (!action) {
    return false;
  }

  // 1. Agent Clarification Answers
  if (action === 'agent_ans' || action === 'agent_multi_toggle' || action === 'agent_multi_done') {
    const { data: sessionRow } = await supabaseAdmin
      .from('telegram_agent_sessions')
      .select('*')
      .eq('telegram_user_id', operator.telegramUserId)
      .eq('state', 'interviewing')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!sessionRow) {
      await answerCallback(callbackQuery?.id, 'Session expired or cancelled. Send a new /agent prompt.', true);
      return true;
    }

    const session = sessionRow as TelegramAgentSessionRow;
    const qid = String(payload.qid ?? '');
    const questions = Array.isArray(session.questions) ? session.questions : [];
    const currentIndex = typeof payload.idx === 'number' ? payload.idx : session.current_q_index;
    const currentQuestion = questions[currentIndex];

    if (!currentQuestion || (qid && currentQuestion.id !== qid)) {
      await answerCallback(callbackQuery?.id, 'Question state out of date.', false);
      return true;
    }

    if (action === 'agent_multi_toggle') {
      const toggleVal = String(payload.val ?? '');
      const existingRaw = session.answers?.[currentQuestion.id];
      const existingArr = Array.isArray(existingRaw)
        ? existingRaw.map((v) => String(v))
        : Array.isArray(currentQuestion.defaultValue ?? currentQuestion.default_value)
          ? ((currentQuestion.defaultValue ?? currentQuestion.default_value) as unknown[]).map((v) =>
              String(v),
            )
          : [];
      const nextSet = new Set(existingArr);
      if (nextSet.has(toggleVal)) {
        nextSet.delete(toggleVal);
      } else {
        nextSet.add(toggleVal);
      }

      const updatedAnswers: Record<string, unknown> = {
        ...(session.answers ?? {}),
        [currentQuestion.id]: Array.from(nextSet),
      };

      await supabaseAdmin
        .from('telegram_agent_sessions')
        .update({ answers: updatedAnswers })
        .eq('id', session.id);

      await sendClarificationQuestionMessage(
        supabaseAdmin,
        operator,
        chatId,
        session.id,
        currentQuestion,
        updatedAnswers,
        currentIndex,
        questions.length,
        messageId,
      );
      await answerCallback(callbackQuery?.id);
      return true;
    }

    if (action === 'agent_multi_done') {
      const existingRaw = session.answers?.[currentQuestion.id];
      const finalArr = Array.isArray(existingRaw)
        ? existingRaw
        : Array.isArray(currentQuestion.defaultValue ?? currentQuestion.default_value)
          ? (currentQuestion.defaultValue ?? currentQuestion.default_value)
          : [];
      const updatedAnswers: Record<string, unknown> = {
        ...(session.answers ?? {}),
        [currentQuestion.id]: finalArr,
      };
      await answerCallback(callbackQuery?.id);
      try {
        await advanceSessionOrDryRun(
          supabaseAdmin,
          operator,
          chatId,
          session,
          updatedAnswers,
          currentIndex + 1,
          messageId,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Dry-run failed';
        await sendTelegramHtml(chatId, `❌ ${escapeTelegramHtml(msg)}`);
      }
      return true;
    }

    // agent_ans
    const updatedAnswers: Record<string, unknown> = {
      ...(session.answers ?? {}),
      [currentQuestion.id]: payload.val,
    };
    await answerCallback(callbackQuery?.id);
    try {
      await advanceSessionOrDryRun(
        supabaseAdmin,
        operator,
        chatId,
        session,
        updatedAnswers,
        currentIndex + 1,
        messageId,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Dry-run failed';
      await sendTelegramHtml(chatId, `❌ ${escapeTelegramHtml(msg)}`);
    }
    return true;
  }

  // 2. Agent Dry-Run Actions
  if (
    action === 'agent_refine' ||
    action === 'agent_cancel' ||
    action === 'agent_save_active' ||
    action === 'agent_save_paused' ||
    action === 'agent_run_once'
  ) {
    const sessionId = String(payload.sessionId ?? '');
    const { data: sessionRow } = await supabaseAdmin
      .from('telegram_agent_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('telegram_user_id', operator.telegramUserId)
      .maybeSingle();

    if (!sessionRow) {
      await answerCallback(callbackQuery?.id, 'Automation session not found.', true);
      return true;
    }
    const session = sessionRow as TelegramAgentSessionRow;

    if (action === 'agent_cancel') {
      await supabaseAdmin
        .from('telegram_agent_sessions')
        .update({ state: 'cancelled' })
        .eq('id', session.id);
      await answerCallback(callbackQuery?.id, 'Cancelled');
      if (messageId) {
        await editTelegramHtml(chatId, messageId, '🛑 Automation wizard cancelled.');
      } else {
        await sendTelegramHtml(chatId, '🛑 Automation wizard cancelled.');
      }
      return true;
    }

    if (action === 'agent_refine') {
      const questions = Array.isArray(session.questions) ? session.questions : [];
      const firstQ = questions[0];
      if (!firstQ) {
        await answerCallback(callbackQuery?.id, 'No questions available to refine.', true);
        return true;
      }
      await supabaseAdmin
        .from('telegram_agent_sessions')
        .update({ state: 'interviewing', current_q_index: 0 })
        .eq('id', session.id);

      await answerCallback(callbackQuery?.id);
      await sendClarificationQuestionMessage(
        supabaseAdmin,
        operator,
        chatId,
        session.id,
        firstQ,
        session.answers ?? {},
        0,
        questions.length,
        messageId,
      );
      return true;
    }

    const compiledRecipe = session.answers?.__compiled_recipe as ValidatedAutomationRecipe | undefined;
    const dryRunPreview = session.answers?.__dry_run_preview as TelegramDryRunPreviewInput | undefined;
    if (!compiledRecipe) {
      await answerCallback(callbackQuery?.id, 'Compiled recipe missing. Please re-run /agent.', true);
      return true;
    }

    const rbacCheck = validateRecipeAgainstRegistry(compiledRecipe, operator.role);
    if (!rbacCheck.ok) {
      await answerCallback(callbackQuery?.id, rbacCheck.errors[0] ?? 'RBAC check failed', true);
      return true;
    }

    if (action === 'agent_save_active' || action === 'agent_save_paused') {
      const status = action === 'agent_save_active' ? 'active' : 'paused';
      const triggerType = rbacCheck.recipe.trigger.type;
      const scheduleCron =
        triggerType === 'schedule' ? (rbacCheck.recipe.trigger.schedule_cron ?? null) : null;
      const eventName =
        triggerType === 'event' ? (rbacCheck.recipe.trigger.event_name ?? null) : null;
      const nextRunAt =
        status === 'active' && triggerType === 'schedule' && scheduleCron
          ? computeNextIstRunIso(scheduleCron)
          : null;

      const { data: savedAuto, error: saveErr } = await supabaseAdmin
        .from('admin_automations')
        .insert({
          name: rbacCheck.recipe.name,
          description: rbacCheck.recipe.description || session.raw_prompt,
          created_by: operator.profileId,
          trigger_type: triggerType,
          schedule_cron: scheduleCron,
          event_name: eventName,
          timezone: 'Asia/Kolkata',
          approval_mode: rbacCheck.recipe.approval_mode ?? 'auto',
          next_run_at: nextRunAt,
          recipe: rbacCheck.recipe,
          status,
        })
        .select('id, name, status')
        .single();

      if (saveErr || !savedAuto) {
        await answerCallback(callbackQuery?.id, saveErr?.message ?? 'Failed to save', true);
        return true;
      }

      await supabaseAdmin
        .from('telegram_agent_sessions')
        .update({
          state: 'completed',
          compiled_automation_id: String(savedAuto.id),
        })
        .eq('id', session.id);

      await supabaseAdmin.from('admin_activity_logs').insert({
        actor_id: operator.profileId,
        actor_role: operator.role,
        action: 'create_automation',
        target_table: 'admin_automations',
        target_id: String(savedAuto.id),
        before_state: null,
        after_state: savedAuto,
        metadata: { source: 'telegram', telegram_user_id: operator.telegramUserId },
      });

      const msg =
        status === 'active'
          ? `✅ Saved &amp; activated <b>${escapeTelegramHtml(savedAuto.name)}</b> (Asia/Kolkata).`
          : `⏸️ Saved paused rule <b>${escapeTelegramHtml(savedAuto.name)}</b>.`;
      await answerCallback(callbackQuery?.id, status === 'active' ? 'Saved & Activated' : 'Saved Paused');
      if (messageId) {
        await editTelegramHtml(chatId, messageId, msg);
      } else {
        await sendTelegramHtml(chatId, msg);
      }
      return true;
    }

    // agent_run_once
    await answerCallback(callbackQuery?.id, 'Executing automation...');
    const runRes = await invokeEdgeEndpoint<{
      run_id?: string;
      status?: string;
      affected_count?: number;
      snapshots_count?: number;
      message?: string;
    }>('run-admin-automation', operator.profileId, {
      mode: 'run_once',
      recipe: rbacCheck.recipe,
      dryRunSummary: dryRunPreview ?? {},
      triggerSource: 'telegram',
    });

    if (!runRes.ok) {
      await sendTelegramHtml(
        chatId,
        `❌ Execution failed (${runRes.status}): ${escapeTelegramHtml(runRes.error)}`,
      );
      return true;
    }

    await supabaseAdmin
      .from('telegram_agent_sessions')
      .update({ state: 'completed' })
      .eq('id', session.id);

    const runStatus = String(runRes.data?.status ?? 'completed');
    const runId = String(runRes.data?.run_id ?? '');

    if (runStatus === 'awaiting_approval' && runId) {
      await pushTelegramApprovalAlert(supabaseAdmin, runId);
      const waitMsg = `⏳ Run <code>${escapeTelegramHtml(runId.slice(0, 8))}</code> triggered the &gt;50 blast-radius / approval gate and is awaiting Super Admin approval.`;
      if (messageId) await editTelegramHtml(chatId, messageId, waitMsg);
      else await sendTelegramHtml(chatId, waitMsg);
      return true;
    }

    const doneMsg = `✅ Automation executed (<code>${escapeTelegramHtml(runId.slice(0, 8))}</code>)\nStatus: <b>${escapeTelegramHtml(runStatus)}</b> · Affected: <b>${Number(runRes.data?.affected_count ?? 0)}</b> · Snapshots: <b>${Number(runRes.data?.snapshots_count ?? 0)}</b>`;
    if (messageId) await editTelegramHtml(chatId, messageId, doneMsg);
    else await sendTelegramHtml(chatId, doneMsg);
    return true;
  }

  // 3. Automations List Callbacks
  if (action === 'auto_page' || action === 'auto_toggle' || action === 'auto_run') {
    if (action === 'auto_page') {
      const nextPage = Number(payload.page ?? 1);
      const { text, keyboard } = await fetchAutomationsAndKeyboard(supabaseAdmin, operator, nextPage);
      await answerCallback(callbackQuery?.id);
      if (messageId) {
        await editTelegramHtml(chatId, messageId, text, keyboard);
      } else {
        await sendTelegramHtml(chatId, text, keyboard);
      }
      return true;
    }

    if (action === 'auto_toggle') {
      const automationId = String(payload.automationId ?? '');
      const nextActive = Boolean(payload.nextActive);
      const currentPage = Number(payload.page ?? 1);

      const { data: beforeRow } = await supabaseAdmin
        .from('admin_automations')
        .select('*')
        .eq('id', automationId)
        .maybeSingle();

      if (!beforeRow) {
        await answerCallback(callbackQuery?.id, 'Automation not found.', true);
        return true;
      }

      const nextStatus = nextActive ? 'active' : 'paused';
      const nextRunAt =
        nextActive && beforeRow.trigger_type === 'schedule' && beforeRow.schedule_cron
          ? computeNextIstRunIso(String(beforeRow.schedule_cron))
          : beforeRow.next_run_at;

      const { data: afterRow, error: updErr } = await supabaseAdmin
        .from('admin_automations')
        .update({
          status: nextStatus,
          next_run_at: nextRunAt,
          updated_at: new Date().toISOString(),
        })
        .eq('id', automationId)
        .select('*')
        .single();

      if (updErr) {
        await answerCallback(callbackQuery?.id, updErr.message, true);
        return true;
      }

      await supabaseAdmin.from('admin_activity_logs').insert({
        actor_id: operator.profileId,
        actor_role: operator.role,
        action: 'toggle_automation',
        target_table: 'admin_automations',
        target_id: automationId,
        before_state: beforeRow,
        after_state: afterRow,
        metadata: { source: 'telegram', is_active: nextActive, telegram_user_id: operator.telegramUserId },
      });

      await answerCallback(callbackQuery?.id, nextActive ? 'Automation activated' : 'Automation paused');
      const { text, keyboard } = await fetchAutomationsAndKeyboard(supabaseAdmin, operator, currentPage);
      if (messageId) {
        await editTelegramHtml(chatId, messageId, text, keyboard);
      }
      return true;
    }

    if (action === 'auto_run') {
      const automationId = String(payload.automationId ?? '');
      await answerCallback(callbackQuery?.id, 'Running saved automation...');

      const runRes = await invokeEdgeEndpoint<{
        run_id?: string;
        status?: string;
        affected_count?: number;
        snapshots_count?: number;
      }>('run-admin-automation', operator.profileId, {
        mode: 'execute_saved',
        automation_id: automationId,
        triggerSource: 'telegram',
      });

      if (!runRes.ok) {
        await sendTelegramHtml(
          chatId,
          `❌ Failed to run automation: ${escapeTelegramHtml(runRes.error)}`,
        );
        return true;
      }

      const runId = String(runRes.data?.run_id ?? '');
      const status = String(runRes.data?.status ?? 'completed');
      if (status === 'awaiting_approval' && runId) {
        await pushTelegramApprovalAlert(supabaseAdmin, runId);
        await sendTelegramHtml(
          chatId,
          `⏳ Automation run <code>${escapeTelegramHtml(runId.slice(0, 8))}</code> paused for Super Admin approval.`,
        );
      } else {
        await sendTelegramHtml(
          chatId,
          `⚡ Automation run <code>${escapeTelegramHtml(runId.slice(0, 8))}</code> finished (${escapeTelegramHtml(status)}) · Affected: <b>${Number(runRes.data?.affected_count ?? 0)}</b>.`,
        );
      }
      return true;
    }
  }

  // 4. Super Admin Approval Callbacks
  if (action === 'appr_yes' || action === 'appr_no') {
    if (operator.role !== 'super_admin') {
      await answerCallback(
        callbackQuery?.id,
        'Forbidden: Only super_admin can approve or reject runs.',
        true,
      );
      return true;
    }

    const runId = String(payload.runId ?? '');
    const decision = action === 'appr_yes' ? 'approve' : 'reject';
    await answerCallback(
      callbackQuery?.id,
      decision === 'approve' ? 'Approving & executing...' : 'Rejecting run...',
    );

    const res = await invokeEdgeEndpoint<{
      run_id?: string;
      status?: string;
      affected_count?: number;
      snapshots_count?: number;
    }>('run-admin-automation', operator.profileId, {
      mode: 'approve_pending_run',
      run_id: runId,
      decision,
      ...(decision === 'reject'
        ? { rejection_reason: `Rejected via Telegram by ${operator.fullName || operator.profileId}` }
        : {}),
    });

    if (!res.ok) {
      if (decision === 'reject' && (res.status === 401 || res.status === 403)) {
        const reason = `Rejected via Telegram by ${operator.fullName || operator.profileId}`;
        await supabaseAdmin
          .from('admin_automation_runs')
          .update({
            status: 'rejected',
            approved_by: operator.profileId,
            error_message: reason,
            completed_at: new Date().toISOString(),
          })
          .eq('id', runId)
          .eq('status', 'awaiting_approval');

        await supabaseAdmin.from('admin_activity_logs').insert({
          actor_id: operator.profileId,
          actor_role: operator.role,
          action: 'reject_automation_run',
          target_table: 'admin_automation_runs',
          target_id: runId,
          before_state: { status: 'awaiting_approval' },
          after_state: { status: 'rejected', reason },
          metadata: { source: 'telegram', telegram_user_id: operator.telegramUserId },
        });
        const rejMsg = `❌ Run <code>${escapeTelegramHtml(runId.slice(0, 8))}</code> rejected by Super Admin.`;
        if (messageId) await editTelegramHtml(chatId, messageId, rejMsg);
        else await sendTelegramHtml(chatId, rejMsg);
        return true;
      }

      await sendTelegramHtml(
        chatId,
        `❌ Approval action failed: ${escapeTelegramHtml(res.error)}`,
      );
      return true;
    }

    const outText =
      decision === 'approve'
        ? `✅ Run <code>${escapeTelegramHtml(runId.slice(0, 8))}</code> approved &amp; executed (${escapeTelegramHtml(res.data?.status ?? 'completed')}) · Affected: <b>${Number(res.data?.affected_count ?? 0)}</b>.`
        : `❌ Run <code>${escapeTelegramHtml(runId.slice(0, 8))}</code> rejected by Super Admin.`;

    if (messageId) await editTelegramHtml(chatId, messageId, outText);
    else await sendTelegramHtml(chatId, outText);
    return true;
  }

  // 5. Two-Step Snapshot Rollback Confirmation Flow
  if (action === 'run_rb_init') {
    const runId = String(payload.runId ?? '');
    const transition = advanceRollbackConfirmationState('initial');

    if (messageId && transition.nextAction && transition.buttonLabel) {
      const keyboard = await compileInlineKeyboard(supabaseAdmin, operator.telegramUserId, [
        [
          {
            text: transition.buttonLabel,
            action: transition.nextAction,
            payload: { runId },
          },
        ],
        [
          {
            text: 'Cancel',
            action: 'run_rb_cancel',
            payload: { runId },
          },
        ],
      ]);
      await editTelegramReplyMarkup(chatId, messageId, keyboard);
    }
    await answerCallback(
      callbackQuery?.id,
      'Tap Confirm Rollback to restore snapshots. This cannot be undone.',
      false,
    );
    return true;
  }

  if (action === 'run_rb_cancel') {
    await answerCallback(callbackQuery?.id, 'Rollback cancelled');
    if (messageId) {
      await editTelegramReplyMarkup(chatId, messageId, []);
    }
    return true;
  }

  if (action === 'run_rb_confirm') {
    const runId = String(payload.runId ?? '');
    const transition = advanceRollbackConfirmationState('confirming');
    if (!transition.shouldExecute) {
      return true;
    }

    await answerCallback(callbackQuery?.id, 'Executing snapshot rollback...');

    let restoredCount = 0;
    const { data: rpcRes, error: rpcErr } = await supabaseAdmin.rpc(
      'admin_rollback_automation_run',
      { p_run_id: runId },
    );

    if (!rpcErr && rpcRes && typeof rpcRes === 'object') {
      restoredCount = Number((rpcRes as { restored_count?: number }).restored_count ?? 0);
    } else if (
      rpcErr &&
      (rpcErr.code === '42501' || /forbidden|admin privileges/i.test(rpcErr.message))
    ) {
      try {
        const fb = await performAuditedRollbackFallback(supabaseAdmin, operator, runId);
        restoredCount = fb.restoredCount;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Rollback failed';
        await sendTelegramHtml(chatId, `❌ Rollback failed: ${escapeTelegramHtml(msg)}`);
        return true;
      }
    } else if (rpcErr) {
      await sendTelegramHtml(chatId, `❌ Rollback failed: ${escapeTelegramHtml(rpcErr.message)}`);
      return true;
    }

    const doneText = `↩️ <b>Rollback Completed</b>\nRun <code>${escapeTelegramHtml(runId.slice(0, 8))}</code> restored <b>${restoredCount}</b> snapshot record(s) and is now marked <code>rolled_back</code>.`;
    if (messageId) {
      await editTelegramHtml(chatId, messageId, doneText);
    } else {
      await sendTelegramHtml(chatId, doneText);
    }
    return true;
  }

  return false;
}
