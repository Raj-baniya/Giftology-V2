import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { z } from 'npm:zod@3.24.2';
import { checkFinopsBudget, recordAiUsage, requireAdminStaff } from '../_shared/aiFinops.ts';
import {
  computeFlooredVariantPrice,
  evaluateBlastRadius,
  IST_OFFSET_MS,
  validateRecipeAgainstRegistry,
  type ValidatedAutomationRecipe,
  type ValidatedAutomationStep,
} from '../_shared/automationGuards.ts';
import {
  AUTOMATION_TOOL_REGISTRY,
  STAFF_ROLES,
  type StaffRole,
} from '../_shared/automationRegistry.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import { constantTimeEqual } from '../_shared/razorpay.ts';
import { createSupabaseAdmin } from '../_shared/supabaseAdmin.ts';
import { pushTelegramApprovalAlert } from '../_shared/telegramAgentHandler.ts';

const RunAutomationRequestSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('run_once'),
    recipe: z.unknown(),
    dryRunSummary: z.record(z.unknown()).optional(),
    triggerSource: z.enum(['manual', 'schedule', 'event', 'telegram']).default('manual'),
  }),
  z.object({
    mode: z.literal('execute_saved'),
    automation_id: z.string().uuid(),
    triggerSource: z.enum(['manual', 'schedule', 'event', 'telegram']).default('manual'),
  }),
  z.object({
    mode: z.literal('approve_pending_run'),
    run_id: z.string().uuid(),
    decision: z.enum(['approve', 'reject']),
    rejection_reason: z.string().trim().max(400).optional(),
  }),
]);

interface StepContextEntry {
  ids: string[];
  rows: Array<Record<string, unknown>>;
  reportData?: Record<string, unknown>;
}

interface StepLogEntry {
  step_id: string;
  tool: string;
  operation: string;
  status: 'completed' | 'skipped' | 'failed';
  matched_count: number;
  affected_count: number;
  skipped_count: number;
  duration_ms: number;
  summary: string;
  data?: Record<string, unknown>;
}

interface SnapshotInsertRow {
  run_id: string;
  target_table: string;
  target_id: string;
  before_state: Record<string, unknown>;
  after_state: Record<string, unknown>;
}

function isInternalServiceRequest(req: Request): boolean {
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';

  const authHeader = req.headers.get('authorization') ?? '';
  if (serviceRoleKey && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (constantTimeEqual(token, serviceRoleKey)) {
      return true;
    }
  }

  const headerCronSecret = req.headers.get('x-cron-secret')?.trim() ?? '';
  if (cronSecret && headerCronSecret && constantTimeEqual(headerCronSecret, cronSecret)) {
    return true;
  }

  return false;
}

function resolveTargetIds(
  params: Record<string, unknown>,
  explicitKey: string,
  stepContext: Map<string, StepContextEntry>,
): string[] {
  const explicit = params[explicitKey];
  if (Array.isArray(explicit) && explicit.length > 0) {
    return explicit.filter((id): id is string => typeof id === 'string');
  }
  const refStep = typeof params.use_matched_from_step === 'string' ? params.use_matched_from_step : '';
  if (refStep) {
    return stepContext.get(refStep)?.ids ?? [];
  }
  return [];
}

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('AI response did not contain valid JSON.');
  }
}

async function callSimpleTextAi(
  promptText: string,
): Promise<{ text: string; modelId: string; inputTokens: number; outputTokens: number; estimatedUsd: number } | null> {
  const apiKey = (Deno.env.get('AI_LLM_API_KEY') ?? '').trim();
  if (!apiKey) return null;

  const provider = (Deno.env.get('AI_LLM_PROVIDER') ?? '').trim().toLowerCase();
  const baseUrl = (Deno.env.get('AI_LLM_BASE_URL') ?? '').trim();
  const isGemini = provider === 'gemini' || (!provider && !baseUrl && apiKey.startsWith('AIza'));
  const modelId =
    (Deno.env.get('AI_LLM_MODEL') ?? '').trim() ||
    (isGemini ? 'gemini-2.5-flash' : 'gpt-4o-mini');

  if (isGemini) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) return null;
    const parsed = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = (parsed.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
    const inputTokens = Number(parsed.usageMetadata?.promptTokenCount ?? 0);
    const outputTokens = Number(parsed.usageMetadata?.candidatesTokenCount ?? 0);
    const usd = Math.max(0.0001, Math.round(((inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000) * 1_000_000) / 1_000_000);
    return { text, modelId, inputTokens, outputTokens, estimatedUsd: usd };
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
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: promptText }],
    }),
  });
  if (!res.ok) return null;
  const parsed = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = (parsed.choices?.[0]?.message?.content ?? '').trim();
  const inputTokens = Number(parsed.usage?.prompt_tokens ?? 0);
  const outputTokens = Number(parsed.usage?.completion_tokens ?? 0);
  const usd = Math.max(0.0001, Math.round(((inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000) * 1_000_000) / 1_000_000);
  return { text, modelId, inputTokens, outputTokens, estimatedUsd: usd };
}

async function sendTelegramMessageIfConfigured(
  supabaseAdmin: SupabaseClient,
  text: string,
): Promise<{ sentCount: number; mode: 'live' | 'offline_stub' }> {
  const botToken = (Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '').trim();
  const { data: authUsers } = await supabaseAdmin
    .from('telegram_authorized_users')
    .select('telegram_user_id')
    .eq('is_active', true);

  const chatIds = (authUsers ?? []).map((u) => Number(u.telegram_user_id)).filter((id) => Number.isFinite(id));
  if (!botToken || chatIds.length === 0) {
    return { sentCount: 0, mode: 'offline_stub' };
  }

  let sentCount = 0;
  for (const chatId of chatIds) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: text.slice(0, 4000),
          parse_mode: 'HTML',
        }),
      });
      if (res.ok) sentCount += 1;
    } catch {
      // Continue dispatching to remaining authorized chats
    }
  }
  return { sentCount, mode: 'live' };
}

async function executeQueryStep(
  supabaseAdmin: SupabaseClient,
  step: ValidatedAutomationStep,
): Promise<StepContextEntry & { reportData?: Record<string, unknown> }> {
  const p = step.params;

  switch (step.tool) {
    case 'query_products': {
      let collectionProductIds: string[] | null = null;
      if (typeof p.collection_slug === 'string') {
        const { data: col } = await supabaseAdmin
          .from('collections')
          .select('id')
          .eq('slug', p.collection_slug)
          .maybeSingle();
        if (!col?.id) return { ids: [], rows: [] };
        const { data: colProds } = await supabaseAdmin
          .from('collection_products')
          .select('product_id')
          .eq('collection_id', col.id);
        collectionProductIds = (colProds ?? []).map((r) => String(r.product_id));
        if (collectionProductIds.length === 0) return { ids: [], rows: [] };
      }

      let categoryId: string | null = null;
      if (typeof p.category_slug === 'string') {
        const { data: cat } = await supabaseAdmin
          .from('categories')
          .select('id')
          .eq('slug', p.category_slug)
          .maybeSingle();
        if (!cat?.id) return { ids: [], rows: [] };
        categoryId = String(cat.id);
      }

      let query = supabaseAdmin
        .from('products')
        .select('id, title, slug, status, is_featured, is_personalizable, is_hamper_eligible, seo_title, seo_description, short_description, created_at')
        .order('created_at', { ascending: false })
        .limit(Number(p.limit ?? 100));

      if (typeof p.status === 'string') query = query.eq('status', p.status);
      if (categoryId) query = query.eq('category_id', categoryId);
      if (collectionProductIds) query = query.in('id', collectionProductIds);
      if (typeof p.is_featured === 'boolean') query = query.eq('is_featured', p.is_featured);
      if (typeof p.is_personalizable === 'boolean') query = query.eq('is_personalizable', p.is_personalizable);
      if (typeof p.is_hamper_eligible === 'boolean') query = query.eq('is_hamper_eligible', p.is_hamper_eligible);
      if (typeof p.search === 'string') query = query.ilike('title', `%${p.search}%`);
      if (typeof p.created_before_days === 'number') {
        const cutoff = new Date(Date.now() - p.created_before_days * 86_400_000).toISOString();
        query = query.lte('created_at', cutoff);
      }

      const { data: products, error } = await query;
      if (error) throw new Error(`query_products failed: ${error.message}`);

      let rows = (products ?? []) as Array<Record<string, unknown>>;
      if (p.missing_seo === true) {
        rows = rows.filter((r) => !r.seo_title || !r.seo_description);
      }
      if (p.missing_tags === true && rows.length > 0) {
        const prodIds = rows.map((r) => String(r.id));
        const { data: tagged } = await supabaseAdmin
          .from('product_gift_tags')
          .select('product_id')
          .in('product_id', prodIds);
        const taggedSet = new Set((tagged ?? []).map((t) => String(t.product_id)));
        rows = rows.filter((r) => !taggedSet.has(String(r.id)));
      }

      return { ids: rows.map((r) => String(r.id)), rows };
    }

    case 'query_variants_by_sales_or_price': {
      let collectionProductIds: string[] | null = null;
      if (typeof p.collection_slug === 'string') {
        const { data: col } = await supabaseAdmin
          .from('collections')
          .select('id')
          .eq('slug', p.collection_slug)
          .maybeSingle();
        if (!col?.id) return { ids: [], rows: [] };
        const { data: colProds } = await supabaseAdmin
          .from('collection_products')
          .select('product_id')
          .eq('collection_id', col.id);
        collectionProductIds = (colProds ?? []).map((r) => String(r.product_id));
        if (collectionProductIds.length === 0) return { ids: [], rows: [] };
      }

      let categoryId: string | null = null;
      if (typeof p.category_slug === 'string') {
        const { data: cat } = await supabaseAdmin
          .from('categories')
          .select('id')
          .eq('slug', p.category_slug)
          .maybeSingle();
        if (!cat?.id) return { ids: [], rows: [] };
        categoryId = String(cat.id);
      }

      let query = supabaseAdmin
        .from('product_variants')
        .select('id, product_id, label, sku, price, compare_at_price, is_available, products!inner(id, title, status, category_id)')
        .order('price', { ascending: false })
        .limit(Number(p.limit ?? 100));

      if (typeof p.min_price === 'number') query = query.gte('price', p.min_price);
      if (typeof p.max_price === 'number') query = query.lte('price', p.max_price);
      if (typeof p.is_available === 'boolean') query = query.eq('is_available', p.is_available);
      if (collectionProductIds) query = query.in('product_id', collectionProductIds);
      if (categoryId) query = query.eq('products.category_id', categoryId);

      const { data: variants, error } = await query;
      if (error) throw new Error(`query_variants_by_sales_or_price failed: ${error.message}`);

      let rows = (variants ?? []) as Array<Record<string, unknown>>;
      if ((typeof p.slow_mover_days === 'number' || typeof p.max_units_sold === 'number') && rows.length > 0) {
        const days = typeof p.slow_mover_days === 'number' ? p.slow_mover_days : 30;
        const maxUnits = typeof p.max_units_sold === 'number' ? p.max_units_sold : 2;
        const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
        const variantIds = rows.map((r) => String(r.id));

        const { data: orderItems } = await supabaseAdmin
          .from('order_items')
          .select('variant_id, quantity, orders!inner(status, created_at)')
          .in('variant_id', variantIds)
          .gte('orders.created_at', sinceIso)
          .not('orders.status', 'in', '(pending_payment,cancelled,expired)');

        const salesByVariant = new Map<string, number>();
        for (const item of orderItems ?? []) {
          const vid = typeof item.variant_id === 'string' ? item.variant_id : '';
          if (!vid) continue;
          salesByVariant.set(vid, (salesByVariant.get(vid) ?? 0) + Number(item.quantity ?? 0));
        }

        rows = rows
          .map((r) => ({ ...r, units_sold: salesByVariant.get(String(r.id)) ?? 0 }))
          .filter((r) => Number(r.units_sold) <= maxUnits);
      }

      return { ids: rows.map((r) => String(r.id)), rows };
    }

    case 'query_orders': {
      let query = supabaseAdmin
        .from('orders')
        .select('id, order_number, user_id, status, fulfillment_status, is_gift, total_amount, notes, created_at')
        .order('created_at', { ascending: false })
        .limit(Number(p.limit ?? 100));

      if (Array.isArray(p.status) && p.status.length > 0) query = query.in('status', p.status);
      if (Array.isArray(p.fulfillment_status) && p.fulfillment_status.length > 0) {
        query = query.in('fulfillment_status', p.fulfillment_status);
      }
      if (typeof p.is_gift === 'boolean') query = query.eq('is_gift', p.is_gift);
      if (typeof p.older_than_hours === 'number') {
        const cutoff = new Date(Date.now() - p.older_than_hours * 3_600_000).toISOString();
        query = query.lte('created_at', cutoff);
      }

      const { data: orders, error } = await query;
      if (error) throw new Error(`query_orders failed: ${error.message}`);
      let rows = (orders ?? []) as Array<Record<string, unknown>>;

      if (typeof p.proof_status === 'string' && rows.length > 0) {
        const orderIds = rows.map((r) => String(r.id));
        const { data: items } = await supabaseAdmin
          .from('order_items')
          .select('id, order_id')
          .in('order_id', orderIds);
        const itemIds = (items ?? []).map((i) => String(i.id));
        if (itemIds.length === 0) return { ids: [], rows: [] };
        const { data: proofs } = await supabaseAdmin
          .from('gift_personalizations')
          .select('order_item_id, proof_status')
          .in('order_item_id', itemIds)
          .eq('proof_status', p.proof_status);
        const matchingItemIds = new Set((proofs ?? []).map((pr) => String(pr.order_item_id)));
        const matchingOrderIds = new Set(
          (items ?? []).filter((i) => matchingItemIds.has(String(i.id))).map((i) => String(i.order_id)),
        );
        rows = rows.filter((r) => matchingOrderIds.has(String(r.id)));
      }

      return { ids: rows.map((r) => String(r.id)), rows };
    }

    case 'query_open_support_escalations': {
      const statuses =
        Array.isArray(p.status) && p.status.length > 0
          ? (p.status as string[])
          : ['awaiting_owner', 'ai_handling'];
      let query = supabaseAdmin
        .from('support_conversations')
        .select('id, ticket_code, status, customer_name, ai_summary, last_customer_msg_at, created_at')
        .in('status', statuses)
        .order('created_at', { ascending: true })
        .limit(Number(p.limit ?? 100));

      if (typeof p.older_than_minutes === 'number') {
        const cutoff = new Date(Date.now() - p.older_than_minutes * 60_000).toISOString();
        query = query.lte('created_at', cutoff);
      }

      const { data, error } = await query;
      if (error) throw new Error(`query_open_support_escalations failed: ${error.message}`);
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      return { ids: rows.map((r) => String(r.id)), rows };
    }

    case 'query_pending_reviews': {
      let query = supabaseAdmin
        .from('reviews')
        .select('id, product_id, user_id, rating, title, body, is_verified_purchase, moderation_status, created_at')
        .eq('moderation_status', String(p.moderation_status ?? 'pending'))
        .order('created_at', { ascending: false })
        .limit(Number(p.limit ?? 100));

      if (typeof p.min_rating === 'number') query = query.gte('rating', p.min_rating);
      if (typeof p.max_rating === 'number') query = query.lte('rating', p.max_rating);
      if (typeof p.is_verified_purchase === 'boolean') {
        query = query.eq('is_verified_purchase', p.is_verified_purchase);
      }

      const { data, error } = await query;
      if (error) throw new Error(`query_pending_reviews failed: ${error.message}`);
      const rows = (data ?? []) as Array<Record<string, unknown>>;
      return { ids: rows.map((r) => String(r.id)), rows };
    }

    case 'query_top_customers': {
      const lookbackDays = Number(p.lookback_days ?? 90);
      const minOrders = Number(p.min_orders ?? 2);
      const minSpend = Number(p.min_total_spend ?? 0);
      const limit = Number(p.limit ?? 50);
      const sinceIso = new Date(Date.now() - lookbackDays * 86_400_000).toISOString();

      const { data: orders, error } = await supabaseAdmin
        .from('orders')
        .select('user_id, total_amount')
        .not('user_id', 'is', null)
        .gte('created_at', sinceIso)
        .not('status', 'in', '(pending_payment,cancelled,expired)');

      if (error) throw new Error(`query_top_customers failed: ${error.message}`);
      const agg = new Map<string, { orderCount: number; totalSpend: number }>();
      for (const ord of orders ?? []) {
        const uid = typeof ord.user_id === 'string' ? ord.user_id : '';
        if (!uid) continue;
        const curr = agg.get(uid) ?? { orderCount: 0, totalSpend: 0 };
        curr.orderCount += 1;
        curr.totalSpend += Number(ord.total_amount ?? 0);
        agg.set(uid, curr);
      }
      const qualifying = Array.from(agg.entries())
        .filter(([, stats]) => stats.orderCount >= minOrders && stats.totalSpend >= minSpend)
        .sort((a, b) => b[1].totalSpend - a[1].totalSpend)
        .slice(0, limit);

      const userIds = qualifying.map(([uid]) => uid);
      const rows = qualifying.map(([uid, stats]) => ({
        id: uid,
        order_count: stats.orderCount,
        total_spend_inr: Math.round(stats.totalSpend * 100) / 100,
      }));
      return { ids: userIds, rows };
    }

    case 'aggregate_sales_kpis': {
      const days = Number(p.days ?? 1);
      const istNow = new Date(Date.now() + IST_OFFSET_MS);
      const startIstUtc =
        Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() - (days - 1)) -
        IST_OFFSET_MS;
      const sinceIso = new Date(startIstUtc).toISOString();

      const [{ data: orders }, { data: refunds }] = await Promise.all([
        supabaseAdmin
          .from('orders')
          .select('id, total_amount, discount_amount')
          .gte('created_at', sinceIso)
          .not('status', 'in', '(pending_payment,cancelled,expired)'),
        supabaseAdmin
          .from('refunds')
          .select('amount')
          .gte('created_at', sinceIso)
          .in('status', ['processed', 'pending']),
      ]);

      const orderRows = orders ?? [];
      const gross = orderRows.reduce(
        (acc, o) => acc + Number(o.total_amount ?? 0) + Number(o.discount_amount ?? 0),
        0,
      );
      const netBeforeRefunds = orderRows.reduce((acc, o) => acc + Number(o.total_amount ?? 0), 0);
      const refundTotal = (refunds ?? []).reduce((acc, r) => acc + Number(r.amount ?? 0), 0);
      const netRevenue = Math.max(0, Math.round((netBeforeRefunds - refundTotal) * 100) / 100);
      const aov = orderRows.length > 0 ? Math.round((netRevenue / orderRows.length) * 100) / 100 : 0;

      const reportData = {
        days,
        orders_count: orderRows.length,
        gross_revenue_inr: Math.round(gross * 100) / 100,
        net_revenue_inr: netRevenue,
        refunds_inr: Math.round(refundTotal * 100) / 100,
        aov_inr: aov,
      };
      return { ids: [], rows: [reportData], reportData };
    }

    case 'aggregate_gift_finder_funnel': {
      const days = Number(p.days ?? 7);
      const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
      const { data: orders } = await supabaseAdmin
        .from('orders')
        .select('id')
        .gte('created_at', sinceIso)
        .not('status', 'in', '(pending_payment,cancelled,expired)');

      const orderIds = (orders ?? []).map((o) => String(o.id));
      let attributedCount = 0;
      if (orderIds.length > 0) {
        const { data: items } = await supabaseAdmin
          .from('order_items')
          .select('order_id, product_id')
          .in('order_id', orderIds);
        const productIds = Array.from(
          new Set((items ?? []).map((i) => i.product_id).filter((id): id is string => Boolean(id))),
        );
        if (productIds.length > 0) {
          const { data: tagged } = await supabaseAdmin
            .from('product_gift_tags')
            .select('product_id')
            .in('product_id', productIds);
          const taggedProducts = new Set((tagged ?? []).map((t) => String(t.product_id)));
          const attributedOrders = new Set(
            (items ?? [])
              .filter((i) => i.product_id && taggedProducts.has(String(i.product_id)))
              .map((i) => String(i.order_id)),
          );
          attributedCount = attributedOrders.size;
        }
      }
      const totalOrders = orderIds.length;
      const ratePct = totalOrders > 0 ? Math.round((attributedCount / totalOrders) * 1000) / 10 : 0;
      const reportData = {
        days,
        total_orders: totalOrders,
        gift_tagged_orders: attributedCount,
        attribution_rate_pct: ratePct,
      };
      return { ids: [], rows: [reportData], reportData };
    }

    case 'aggregate_support_metrics': {
      const days = Number(p.days ?? 7);
      const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
      const { data: convos } = await supabaseAdmin
        .from('support_conversations')
        .select('id, status')
        .gte('created_at', sinceIso);

      const counts = { ai_handling: 0, awaiting_owner: 0, owner_replied: 0, resolved: 0 };
      for (const c of convos ?? []) {
        const st = String(c.status);
        if (st in counts) counts[st as keyof typeof counts] += 1;
      }
      const reportData = { days, total_conversations: (convos ?? []).length, ...counts };
      return { ids: [], rows: [reportData], reportData };
    }

    default:
      return { ids: [], rows: [] };
  }
}

async function estimatePlannedStepImpact(
  supabaseAdmin: SupabaseClient,
  step: ValidatedAutomationStep,
  stepContext: Map<string, StepContextEntry>,
): Promise<{ matchedCount: number; affectedCount: number }> {
  const p = step.params;
  switch (step.tool) {
    case 'adjust_variant_prices': {
      const ids = resolveTargetIds(p, 'variant_ids', stepContext);
      if (ids.length === 0) return { matchedCount: 0, affectedCount: 0 };
      const { data: variants } = await supabaseAdmin
        .from('product_variants')
        .select('id, price')
        .in('id', ids);
      let affected = 0;
      for (const v of variants ?? []) {
        const calc = computeFlooredVariantPrice(
          Number(v.price ?? 0),
          p.adjustment_type as 'percentage' | 'flat_inr',
          Number(p.adjustment_value),
          Number(p.min_price_floor),
        );
        if (!calc.skipReason) affected += 1;
      }
      return { matchedCount: (variants ?? []).length, affectedCount: affected };
    }
    case 'toggle_variant_availability': {
      let variantIds = resolveTargetIds(p, 'variant_ids', stepContext);
      const productIds = Array.isArray(p.product_ids) ? (p.product_ids as string[]) : [];
      const refRows =
        typeof p.use_matched_from_step === 'string'
          ? (stepContext.get(p.use_matched_from_step)?.rows ?? [])
          : [];
      const isProductRef = refRows.length > 0 && 'slug' in refRows[0]! && !('sku' in refRows[0]!);
      let query = supabaseAdmin.from('product_variants').select('id, is_available');
      if (productIds.length > 0) query = query.in('product_id', productIds);
      else if (isProductRef && variantIds.length > 0) query = query.in('product_id', variantIds);
      else if (variantIds.length > 0) query = query.in('id', variantIds);
      else return { matchedCount: 0, affectedCount: 0 };

      const { data: variants } = await query;
      const targetAvail = Boolean(p.is_available);
      const affected = (variants ?? []).filter((v) => Boolean(v.is_available) !== targetAvail).length;
      return { matchedCount: (variants ?? []).length, affectedCount: affected };
    }
    case 'update_product_fields':
    case 'assign_gift_tags':
    case 'add_to_collection':
    case 'remove_from_collection': {
      const ids = resolveTargetIds(p, 'product_ids', stepContext);
      return { matchedCount: ids.length, affectedCount: ids.length };
    }
    case 'generate_seo_and_tags_ai': {
      const ids = resolveTargetIds(p, 'product_ids', stepContext).slice(0, Number(p.max_items ?? 20));
      return { matchedCount: ids.length, affectedCount: ids.length };
    }
    case 'tag_order':
    case 'send_proof_reminder_to_customer':
    case 'escalate_ndr_alert': {
      const ids = resolveTargetIds(p, 'order_ids', stepContext);
      return { matchedCount: ids.length, affectedCount: ids.length };
    }
    case 'flag_spam_reviews': {
      const ids = resolveTargetIds(p, 'review_ids', stepContext);
      return { matchedCount: ids.length, affectedCount: ids.length };
    }
    case 'draft_review_reply': {
      const ids = resolveTargetIds(p, 'review_ids', stepContext).slice(0, Number(p.max_items ?? 20));
      return { matchedCount: ids.length, affectedCount: ids.length };
    }
    case 'award_loyalty_points': {
      const ids = resolveTargetIds(p, 'user_ids', stepContext);
      return { matchedCount: ids.length, affectedCount: ids.length };
    }
    case 'send_support_sla_reminder': {
      const ids = resolveTargetIds(p, 'conversation_ids', stepContext);
      return { matchedCount: ids.length, affectedCount: ids.length };
    }
    case 'revert_price_snapshot': {
      const { count } = await supabaseAdmin
        .from('admin_automation_snapshots')
        .select('id', { count: 'exact', head: true })
        .eq('run_id', String(p.run_id))
        .eq('target_table', 'product_variants')
        .is('restored_at', null);
      const c = Number(count ?? 0);
      return { matchedCount: c, affectedCount: c };
    }
    default:
      return { matchedCount: 1, affectedCount: 1 };
  }
}

function buildPreviousReportsSummary(stepContext: Map<string, StepContextEntry>): string {
  const sections: string[] = [];
  for (const [stepId, ctx] of stepContext.entries()) {
    if (ctx.reportData) {
      sections.push(`${stepId}: ${JSON.stringify(ctx.reportData)}`);
    } else if (ctx.rows.length > 0) {
      sections.push(`${stepId}: ${ctx.rows.length} matched records`);
    }
  }
  return sections.join('\n') || 'Completed successfully with no pending items.';
}

async function executeMutationOrNotifyStep(
  supabaseAdmin: SupabaseClient,
  runId: string,
  actorId: string | null,
  step: ValidatedAutomationStep,
  stepContext: Map<string, StepContextEntry>,
): Promise<{
  matchedCount: number;
  affectedCount: number;
  skippedCount: number;
  snapshots: SnapshotInsertRow[];
  summary: string;
  data?: Record<string, unknown>;
}> {
  const p = step.params;
  const snapshots: SnapshotInsertRow[] = [];
  let matchedCount = 0;
  let affectedCount = 0;
  let skippedCount = 0;

  switch (step.tool) {
    case 'adjust_variant_prices': {
      const variantIds = resolveTargetIds(p, 'variant_ids', stepContext);
      if (variantIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No target variants.' };
      }

      const { data: variants, error } = await supabaseAdmin
        .from('product_variants')
        .select('id, price, compare_at_price')
        .in('id', variantIds);
      if (error) throw new Error(`adjust_variant_prices query failed: ${error.message}`);

      const adjType = p.adjustment_type as 'percentage' | 'flat_inr';
      const adjVal = Number(p.adjustment_value);
      const floor = Number(p.min_price_floor);
      const setCompareAt = p.set_compare_at_to_previous !== false;

      for (const row of variants ?? []) {
        matchedCount += 1;
        const calc = computeFlooredVariantPrice(Number(row.price ?? 0), adjType, adjVal, floor);
        if (calc.skipReason) {
          skippedCount += 1;
          continue;
        }

        const nextCompareAt =
          setCompareAt && calc.proposedPrice < calc.currentPrice
            ? calc.currentPrice
            : row.compare_at_price;

        const { error: updErr } = await supabaseAdmin
          .from('product_variants')
          .update({
            price: calc.proposedPrice,
            compare_at_price: nextCompareAt,
            updated_at: new Date().toISOString(),
          })
          .eq('id', row.id);

        if (updErr) throw new Error(`adjust_variant_prices update failed: ${updErr.message}`);

        affectedCount += 1;
        snapshots.push({
          run_id: runId,
          target_table: 'product_variants',
          target_id: String(row.id),
          before_state: { price: calc.currentPrice, compare_at_price: row.compare_at_price },
          after_state: { price: calc.proposedPrice, compare_at_price: nextCompareAt },
        });
      }

      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Updated ${affectedCount} variant prices (skipped ${skippedCount}, floor ₹${floor}).`,
      };
    }

    case 'revert_price_snapshot': {
      const targetRunId = String(p.run_id);
      const { data: snaps, error } = await supabaseAdmin
        .from('admin_automation_snapshots')
        .select('id, target_id, before_state, restored_at')
        .eq('run_id', targetRunId)
        .eq('target_table', 'product_variants')
        .is('restored_at', null);

      if (error) throw new Error(`revert_price_snapshot query failed: ${error.message}`);

      for (const snap of snaps ?? []) {
        matchedCount += 1;
        const before = (snap.before_state ?? {}) as Record<string, unknown>;
        const prevPrice = Number(before.price);
        if (!Number.isFinite(prevPrice) || prevPrice < 0) {
          skippedCount += 1;
          continue;
        }
        const { error: updErr } = await supabaseAdmin
          .from('product_variants')
          .update({
            price: prevPrice,
            compare_at_price: before.compare_at_price ?? null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', snap.target_id);
        if (updErr) throw new Error(`revert_price_snapshot update failed: ${updErr.message}`);

        await supabaseAdmin
          .from('admin_automation_snapshots')
          .update({
            restored_at: new Date().toISOString(),
            restored_by: actorId,
          })
          .eq('id', snap.id);

        affectedCount += 1;
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Reverted ${affectedCount} variant prices from snapshot run ${targetRunId}.`,
      };
    }

    case 'toggle_variant_availability': {
      let variantIds = resolveTargetIds(p, 'variant_ids', stepContext);
      const productIds = Array.isArray(p.product_ids) ? (p.product_ids as string[]) : [];
      const refRows =
        typeof p.use_matched_from_step === 'string'
          ? (stepContext.get(p.use_matched_from_step)?.rows ?? [])
          : [];
      const isProductRef = refRows.length > 0 && 'slug' in refRows[0]! && !('sku' in refRows[0]!);

      let query = supabaseAdmin.from('product_variants').select('id, is_available');
      if (productIds.length > 0) query = query.in('product_id', productIds);
      else if (isProductRef && variantIds.length > 0) query = query.in('product_id', variantIds);
      else if (variantIds.length > 0) query = query.in('id', variantIds);
      else return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No target variants.' };

      const { data: variants, error } = await query;
      if (error) throw new Error(`toggle_variant_availability query failed: ${error.message}`);

      const targetAvail = Boolean(p.is_available);
      for (const v of variants ?? []) {
        matchedCount += 1;
        if (Boolean(v.is_available) === targetAvail) {
          skippedCount += 1;
          continue;
        }
        const { error: updErr } = await supabaseAdmin
          .from('product_variants')
          .update({ is_available: targetAvail, updated_at: new Date().toISOString() })
          .eq('id', v.id);
        if (updErr) throw new Error(`toggle_variant_availability update failed: ${updErr.message}`);
        affectedCount += 1;
        snapshots.push({
          run_id: runId,
          target_table: 'product_variants',
          target_id: String(v.id),
          before_state: { is_available: Boolean(v.is_available) },
          after_state: { is_available: targetAvail },
        });
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Set is_available=${targetAvail} on ${affectedCount} variants (Always-Available policy).`,
      };
    }

    case 'update_product_fields': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext);
      if (productIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No target products.' };
      }
      const fields = (p.fields ?? {}) as Record<string, unknown>;
      const { data: products, error } = await supabaseAdmin
        .from('products')
        .select('id, status, is_featured, is_personalizable, is_hamper_eligible, delivery_sla_days, same_day_eligible, seo_title, seo_description, short_description')
        .in('id', productIds);
      if (error) throw new Error(`update_product_fields query failed: ${error.message}`);

      for (const prod of products ?? []) {
        matchedCount += 1;
        const beforeState: Record<string, unknown> = {};
        const afterState: Record<string, unknown> = {};
        let hasDiff = false;
        for (const [k, v] of Object.entries(fields)) {
          const prev = (prod as Record<string, unknown>)[k];
          if (prev !== v) {
            hasDiff = true;
            beforeState[k] = prev ?? null;
            afterState[k] = v;
          }
        }
        if (!hasDiff) {
          skippedCount += 1;
          continue;
        }
        const { error: updErr } = await supabaseAdmin
          .from('products')
          .update({ ...afterState, updated_at: new Date().toISOString() })
          .eq('id', prod.id);
        if (updErr) throw new Error(`update_product_fields update failed: ${updErr.message}`);
        affectedCount += 1;
        snapshots.push({
          run_id: runId,
          target_table: 'products',
          target_id: String(prod.id),
          before_state: beforeState,
          after_state: afterState,
        });
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Updated merchandising fields on ${affectedCount} products.`,
      };
    }

    case 'assign_gift_tags': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext);
      const tagSlugs = Array.isArray(p.tag_slugs) ? (p.tag_slugs as string[]) : [];
      const weight = Number(p.relevance_weight ?? 7);
      if (productIds.length === 0 || tagSlugs.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No products or tag slugs.' };
      }

      const { data: tags } = await supabaseAdmin.from('gift_tags').select('id, slug').in('slug', tagSlugs);
      const tagIds = (tags ?? []).map((t) => String(t.id));
      if (tagIds.length === 0) {
        return { matchedCount: productIds.length, affectedCount: 0, skippedCount: productIds.length, snapshots, summary: 'No matching live gift_tags found.' };
      }

      const { data: existingLinks } = await supabaseAdmin
        .from('product_gift_tags')
        .select('product_id, tag_id')
        .in('product_id', productIds);
      const existingByProd = new Map<string, string[]>();
      for (const l of existingLinks ?? []) {
        const pid = String(l.product_id);
        const list = existingByProd.get(pid) ?? [];
        list.push(String(l.tag_id));
        existingByProd.set(pid, list);
      }

      for (const pid of productIds) {
        matchedCount += 1;
        const prevTagIds = existingByProd.get(pid) ?? [];
        const toInsert = tagIds.filter((tid) => !prevTagIds.includes(tid));
        if (toInsert.length === 0) {
          skippedCount += 1;
          continue;
        }
        const { error: insErr } = await supabaseAdmin.from('product_gift_tags').upsert(
          toInsert.map((tid) => ({ product_id: pid, tag_id: tid, relevance_weight: weight })),
          { onConflict: 'product_id,tag_id' },
        );
        if (insErr) throw new Error(`assign_gift_tags upsert failed: ${insErr.message}`);
        affectedCount += 1;
        snapshots.push({
          run_id: runId,
          target_table: 'product_gift_tags',
          target_id: pid,
          before_state: { product_id: pid, tag_ids: prevTagIds },
          after_state: { product_id: pid, tag_ids: Array.from(new Set([...prevTagIds, ...toInsert])) },
        });
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Assigned Gift Finder tags to ${affectedCount} products.`,
      };
    }

    case 'add_to_collection':
    case 'remove_from_collection': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext);
      const colSlug = String(p.collection_slug);
      const { data: col } = await supabaseAdmin
        .from('collections')
        .select('id')
        .eq('slug', colSlug)
        .maybeSingle();
      if (!col?.id || productIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'Collection or products not found.' };
      }

      const { data: existing } = await supabaseAdmin
        .from('collection_products')
        .select('product_id, sort_order')
        .eq('collection_id', col.id)
        .in('product_id', productIds);
      const existingMap = new Map((existing ?? []).map((e) => [String(e.product_id), Number(e.sort_order ?? 0)]));
      const isAdd = step.tool === 'add_to_collection';
      const sortOrder = Number(p.sort_order ?? 0);

      for (const pid of productIds) {
        matchedCount += 1;
        const alreadyIn = existingMap.has(pid);
        if ((isAdd && alreadyIn) || (!isAdd && !alreadyIn)) {
          skippedCount += 1;
          continue;
        }
        if (isAdd) {
          const { error: insErr } = await supabaseAdmin
            .from('collection_products')
            .upsert({ collection_id: col.id, product_id: pid, sort_order: sortOrder }, { onConflict: 'collection_id,product_id' });
          if (insErr) throw new Error(`add_to_collection failed: ${insErr.message}`);
          affectedCount += 1;
          snapshots.push({
            run_id: runId,
            target_table: 'collection_products',
            target_id: pid,
            before_state: { collection_id: col.id, product_id: pid, in_collection: false },
            after_state: { collection_id: col.id, product_id: pid, in_collection: true, sort_order: sortOrder },
          });
        } else {
          const { error: delErr } = await supabaseAdmin
            .from('collection_products')
            .delete()
            .eq('collection_id', col.id)
            .eq('product_id', pid);
          if (delErr) throw new Error(`remove_from_collection failed: ${delErr.message}`);
          affectedCount += 1;
          snapshots.push({
            run_id: runId,
            target_table: 'collection_products',
            target_id: pid,
            before_state: { collection_id: col.id, product_id: pid, in_collection: true, sort_order: existingMap.get(pid) ?? 0 },
            after_state: { collection_id: col.id, product_id: pid, in_collection: false },
          });
        }
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `${isAdd ? 'Added' : 'Removed'} ${affectedCount} products ${isAdd ? 'to' : 'from'} collection "${colSlug}".`,
      };
    }

    case 'generate_seo_and_tags_ai': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext).slice(0, Number(p.max_items ?? 20));
      if (productIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No target products for SEO.' };
      }

      const budget = await checkFinopsBudget(supabaseAdmin, productIds.length * 0.001);
      if (!budget.allowed) {
        throw new Error(
          `Monthly FinOps AI cap reached ($${budget.spentUsd.toFixed(2)} / $${budget.monthlyCapUsd.toFixed(2)} USD).`,
        );
      }

      const [{ data: products }, { data: liveTags }] = await Promise.all([
        supabaseAdmin
          .from('products')
          .select('id, title, short_description, seo_title, seo_description')
          .in('id', productIds),
        supabaseAdmin.from('gift_tags').select('id, slug, label').eq('is_active', true),
      ]);

      const overwrite = Boolean(p.overwrite_existing);
      const tagMap = new Map((liveTags ?? []).map((t) => [String(t.slug), String(t.id)]));

      for (const prod of products ?? []) {
        matchedCount += 1;
        if (!overwrite && prod.seo_title && prod.seo_description) {
          skippedCount += 1;
          continue;
        }

        let nextSeoTitle = `${String(prod.title).slice(0, 48)} | Giftology`;
        let nextSeoDesc =
          typeof prod.short_description === 'string' && prod.short_description.trim().length > 0
            ? prod.short_description.trim().slice(0, 155)
            : `Curated luxury gift ${String(prod.title)} with thoughtful packaging & express India delivery from Giftology.`;
        let suggestedSlugs: string[] = [];

        const startedAt = Date.now();
        const aiPrompt = [
          'Generate strict JSON { "seo_title": string (<=60 chars), "seo_description": string (<=155 chars), "tag_slugs": string[] } for this Giftology India product.',
          `Product: ${JSON.stringify({ title: prod.title, short_description: prod.short_description })}`,
          `Allowed tag_slugs: ${JSON.stringify(Array.from(tagMap.keys()))}`,
        ].join('\n');

        const aiRes = await callSimpleTextAi(aiPrompt);
        if (aiRes) {
          await recordAiUsage(supabaseAdmin, {
            featureDomain: 'admin_agent',
            actorId,
            modelId: aiRes.modelId,
            inputTokens: aiRes.inputTokens,
            outputTokens: aiRes.outputTokens,
            estimatedUsd: aiRes.estimatedUsd,
            latencyMs: Date.now() - startedAt,
            metadata: { tool: 'generate_seo_and_tags_ai', product_id: prod.id },
          });
          try {
            const parsed = extractJsonObject(aiRes.text) as Record<string, unknown>;
            if (typeof parsed.seo_title === 'string' && parsed.seo_title.trim()) {
              nextSeoTitle = parsed.seo_title.trim().slice(0, 160);
            }
            if (typeof parsed.seo_description === 'string' && parsed.seo_description.trim()) {
              nextSeoDesc = parsed.seo_description.trim().slice(0, 320);
            }
            if (Array.isArray(parsed.tag_slugs)) {
              suggestedSlugs = parsed.tag_slugs.filter((s): s is string => typeof s === 'string' && tagMap.has(s));
            }
          } catch {
            // Keep deterministic SEO fallback
          }
        }

        const { error: updErr } = await supabaseAdmin
          .from('products')
          .update({
            seo_title: nextSeoTitle,
            seo_description: nextSeoDesc,
            updated_at: new Date().toISOString(),
          })
          .eq('id', prod.id);
        if (updErr) throw new Error(`generate_seo_and_tags_ai update failed: ${updErr.message}`);

        if (suggestedSlugs.length > 0) {
          await supabaseAdmin.from('product_gift_tags').upsert(
            suggestedSlugs.slice(0, 5).map((slug) => ({
              product_id: prod.id,
              tag_id: tagMap.get(slug)!,
              relevance_weight: 7,
            })),
            { onConflict: 'product_id,tag_id' },
          );
        }

        affectedCount += 1;
        snapshots.push({
          run_id: runId,
          target_table: 'products',
          target_id: String(prod.id),
          before_state: { seo_title: prod.seo_title ?? null, seo_description: prod.seo_description ?? null },
          after_state: { seo_title: nextSeoTitle, seo_description: nextSeoDesc },
        });
      }

      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Enriched SEO & tags for ${affectedCount} products.`,
      };
    }

    case 'trigger_product_intake_job': {
      const paths = Array.isArray(p.raw_storage_paths) ? (p.raw_storage_paths as string[]) : [];
      const { data: job, error } = await supabaseAdmin
        .from('product_intake_jobs')
        .insert({
          created_by: actorId,
          source_channel: 'web_admin',
          processing_mode: String(p.processing_mode ?? 'free_local'),
          backdrop_preset: String(p.backdrop_preset ?? 'warm_alabaster'),
          status: 'queued',
          total_items: paths.length,
        })
        .select('id')
        .single();
      if (error) throw new Error(`trigger_product_intake_job failed: ${error.message}`);

      return {
        matchedCount: 1,
        affectedCount: 1,
        skippedCount: 0,
        snapshots,
        summary: `Queued product intake job ${job.id}.`,
        data: { job_id: job.id },
      };
    }

    case 'create_or_toggle_coupon': {
      const code = String(p.code).toUpperCase();
      const action = String(p.action);
      matchedCount = 1;
      const { data: existing } = await supabaseAdmin
        .from('coupons')
        .select('*')
        .eq('code', code)
        .maybeSingle();

      if (action === 'create' && existing) {
        return {
          matchedCount: 1,
          affectedCount: 0,
          skippedCount: 1,
          snapshots,
          summary: `Coupon ${code} already exists; skipped creation.`,
        };
      }

      if ((action === 'activate' || action === 'deactivate') && !existing) {
        return {
          matchedCount: 1,
          affectedCount: 0,
          skippedCount: 1,
          snapshots,
          summary: `Coupon ${code} not found to ${action}.`,
        };
      }

      if (existing) {
        const nextActive = action === 'deactivate' ? false : true;
        const updates: Record<string, unknown> = {
          is_active: nextActive,
          updated_at: new Date().toISOString(),
        };
        if (action === 'upsert') {
          if (p.discount_type) updates.discount_type = p.discount_type;
          if (typeof p.discount_value === 'number') updates.discount_value = p.discount_value;
          if (typeof p.min_order_amount === 'number') updates.min_order_amount = p.min_order_amount;
          if (p.max_discount_amount !== undefined) updates.max_discount_amount = p.max_discount_amount;
          if (p.usage_limit !== undefined) updates.usage_limit = p.usage_limit;
        }
        const { error: updErr } = await supabaseAdmin.from('coupons').update(updates).eq('id', existing.id);
        if (updErr) throw new Error(`create_or_toggle_coupon update failed: ${updErr.message}`);
        affectedCount = 1;
        snapshots.push({
          run_id: runId,
          target_table: 'coupons',
          target_id: String(existing.id),
          before_state: { is_active: existing.is_active, discount_value: existing.discount_value },
          after_state: updates,
        });
      } else {
        const expiresAt =
          typeof p.expires_in_days === 'number'
            ? new Date(Date.now() + p.expires_in_days * 86_400_000).toISOString()
            : null;
        const payload = {
          code,
          discount_type: String(p.discount_type ?? 'percentage'),
          discount_value: Number(p.discount_value ?? 10),
          min_order_amount: Number(p.min_order_amount ?? 0),
          max_discount_amount: p.max_discount_amount ?? null,
          usage_limit: p.usage_limit ?? null,
          expires_at: expiresAt,
          is_active: true,
        };
        const { data: created, error: insErr } = await supabaseAdmin
          .from('coupons')
          .insert(payload)
          .select('id')
          .single();
        if (insErr) throw new Error(`create_or_toggle_coupon insert failed: ${insErr.message}`);
        affectedCount = 1;
        snapshots.push({
          run_id: runId,
          target_table: 'coupons',
          target_id: String(created.id),
          before_state: { existed: false },
          after_state: payload,
        });
      }

      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Coupon ${code} (${action}) applied.`,
      };
    }

    case 'tag_order': {
      const orderIds = resolveTargetIds(p, 'order_ids', stepContext);
      if (orderIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No target orders.' };
      }
      const { data: orders, error } = await supabaseAdmin
        .from('orders')
        .select('id, notes')
        .in('id', orderIds);
      if (error) throw new Error(`tag_order query failed: ${error.message}`);

      const tagMarker = `[tag:${String(p.tag)}]`;
      for (const ord of orders ?? []) {
        matchedCount += 1;
        const prevNotes = typeof ord.notes === 'string' ? ord.notes : '';
        if (prevNotes.includes(tagMarker)) {
          skippedCount += 1;
          continue;
        }
        const nextNotes = `${prevNotes ? `${prevNotes} | ` : ''}${tagMarker}${p.note ? ` ${p.note}` : ''}`;
        const { error: updErr } = await supabaseAdmin
          .from('orders')
          .update({ notes: nextNotes, updated_at: new Date().toISOString() })
          .eq('id', ord.id);
        if (updErr) throw new Error(`tag_order update failed: ${updErr.message}`);
        affectedCount += 1;
        snapshots.push({
          run_id: runId,
          target_table: 'orders',
          target_id: String(ord.id),
          before_state: { notes: prevNotes || null },
          after_state: { notes: nextNotes },
        });
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Tagged ${affectedCount} orders with ${tagMarker}.`,
      };
    }

    case 'send_proof_reminder_to_customer': {
      const orderIds = resolveTargetIds(p, 'order_ids', stepContext);
      if (orderIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No orders for proof reminder.' };
      }
      const { data: orders } = await supabaseAdmin
        .from('orders')
        .select('id, order_number, user_id')
        .in('id', orderIds);
      const channel = String(p.channel ?? 'in_app');
      const template =
        typeof p.message_template === 'string' && p.message_template.trim()
          ? p.message_template.trim()
          : 'Your gift personalization proof is ready for review. Please approve so we can dispatch your order on time.';

      for (const ord of orders ?? []) {
        matchedCount += 1;
        if (!ord.user_id) {
          skippedCount += 1;
          continue;
        }
        const { error: insErr } = await supabaseAdmin.from('notifications').insert({
          user_id: ord.user_id,
          channel,
          title: `Proof Review Needed: ${ord.order_number}`,
          body: template,
          link_url: `/orders/${ord.id}`,
        });
        if (!insErr) affectedCount += 1;
        else skippedCount += 1;
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Sent ${affectedCount} proof reminder notifications.`,
      };
    }

    case 'escalate_ndr_alert':
    case 'send_support_sla_reminder':
    case 'send_admin_notification': {
      const targetRoles: readonly StaffRole[] =
        Array.isArray(p.target_roles) && p.target_roles.length > 0
          ? (p.target_roles as StaffRole[])
          : step.tool === 'escalate_ndr_alert'
            ? ['super_admin', 'operations']
            : step.tool === 'send_support_sla_reminder'
              ? ['super_admin', 'operations', 'support']
              : STAFF_ROLES;

      const { data: staff } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .in('role', [...targetRoles]);

      const title =
        typeof p.title === 'string'
          ? p.title
          : step.tool === 'escalate_ndr_alert'
            ? 'NDR Shipment Escalation Alert'
            : 'Support SLA Escalation Reminder';

      let body =
        typeof p.body === 'string' && p.body.trim()
          ? p.body.trim()
          : '';
      if (!body || p.include_previous_summary !== false) {
        const summaryText = buildPreviousReportsSummary(stepContext);
        body = body ? `${body}\n\n${summaryText}` : summaryText;
      }

      const staffIds = (staff ?? []).map((s) => String(s.id));
      matchedCount = staffIds.length;
      for (const uid of staffIds) {
        const { error: insErr } = await supabaseAdmin.from('notifications').insert({
          user_id: uid,
          channel: 'in_app',
          title: title.slice(0, 160),
          body: body.slice(0, 1500),
          link_url: typeof p.link_url === 'string' ? p.link_url : '/admin',
        });
        if (!insErr) affectedCount += 1;
      }

      if (p.notify_telegram === true) {
        await sendTelegramMessageIfConfigured(supabaseAdmin, `<b>${title}</b>\n${body}`);
      }

      return {
        matchedCount,
        affectedCount,
        skippedCount: Math.max(0, matchedCount - affectedCount),
        snapshots,
        summary: `Delivered ${affectedCount} in-app admin alerts.`,
      };
    }

    case 'flag_spam_reviews': {
      const reviewIds = resolveTargetIds(p, 'review_ids', stepContext);
      if (reviewIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No target reviews.' };
      }
      const { data: reviews, error } = await supabaseAdmin
        .from('reviews')
        .select('id, moderation_status')
        .in('id', reviewIds);
      if (error) throw new Error(`flag_spam_reviews query failed: ${error.message}`);

      for (const rev of reviews ?? []) {
        matchedCount += 1;
        if (rev.moderation_status === 'rejected') {
          skippedCount += 1;
          continue;
        }
        const { error: updErr } = await supabaseAdmin
          .from('reviews')
          .update({ moderation_status: 'rejected' })
          .eq('id', rev.id);
        if (updErr) throw new Error(`flag_spam_reviews update failed: ${updErr.message}`);
        affectedCount += 1;
        snapshots.push({
          run_id: runId,
          target_table: 'reviews',
          target_id: String(rev.id),
          before_state: { moderation_status: rev.moderation_status },
          after_state: { moderation_status: 'rejected', reason: p.reason ?? null },
        });
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Flagged and rejected ${affectedCount} spam reviews.`,
      };
    }

    case 'draft_review_reply': {
      const reviewIds = resolveTargetIds(p, 'review_ids', stepContext).slice(0, Number(p.max_items ?? 20));
      if (reviewIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No reviews for reply drafting.' };
      }
      const budget = await checkFinopsBudget(supabaseAdmin, reviewIds.length * 0.0008);
      if (!budget.allowed) {
        throw new Error(
          `Monthly FinOps AI cap reached ($${budget.spentUsd.toFixed(2)} / $${budget.monthlyCapUsd.toFixed(2)} USD).`,
        );
      }

      const { data: reviews } = await supabaseAdmin
        .from('reviews')
        .select('id, rating, title, body')
        .in('id', reviewIds);

      const drafts: Array<{ review_id: string; draft_reply: string }> = [];
      const tone = String(p.tone ?? 'warm_editorial');

      for (const rev of reviews ?? []) {
        matchedCount += 1;
        let reply =
          Number(rev.rating) >= 4
            ? 'Thank you so much for gifting with Giftology! We are delighted this piece brought joy.'
            : 'Thank you for sharing candid feedback. Our concierge team would love to make this right for you.';

        const startedAt = Date.now();
        const aiRes = await callSimpleTextAi(
          `Draft a concise ${tone} brand reply (max 2 sentences) in strict JSON { "reply": string } for this customer review: ${JSON.stringify(rev)}`,
        );
        if (aiRes) {
          await recordAiUsage(supabaseAdmin, {
            featureDomain: 'admin_agent',
            actorId,
            modelId: aiRes.modelId,
            inputTokens: aiRes.inputTokens,
            outputTokens: aiRes.outputTokens,
            estimatedUsd: aiRes.estimatedUsd,
            latencyMs: Date.now() - startedAt,
            metadata: { tool: 'draft_review_reply', review_id: rev.id },
          });
          try {
            const parsed = extractJsonObject(aiRes.text) as Record<string, unknown>;
            if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
              reply = parsed.reply.trim();
            }
          } catch {
            // Keep deterministic fallback reply
          }
        }
        affectedCount += 1;
        drafts.push({ review_id: String(rev.id), draft_reply: reply });
      }

      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Drafted ${affectedCount} editorial review replies.`,
        data: { drafts },
      };
    }

    case 'award_loyalty_points': {
      const userIds = resolveTargetIds(p, 'user_ids', stepContext);
      const delta = Number(p.points_delta);
      const reason = String(p.reason);
      if (userIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, snapshots, summary: 'No target customers.' };
      }

      const { data: profiles, error } = await supabaseAdmin
        .from('profiles')
        .select('id, loyalty_points_balance')
        .in('id', userIds);
      if (error) throw new Error(`award_loyalty_points query failed: ${error.message}`);

      for (const prof of profiles ?? []) {
        matchedCount += 1;
        const prev = Number(prof.loyalty_points_balance ?? 0);
        const next = Math.max(0, prev + delta);
        const { error: updErr } = await supabaseAdmin
          .from('profiles')
          .update({ loyalty_points_balance: next, updated_at: new Date().toISOString() })
          .eq('id', prof.id);
        if (updErr) throw new Error(`award_loyalty_points profile update failed: ${updErr.message}`);

        await supabaseAdmin.from('loyalty_transactions').insert({
          user_id: prof.id,
          points_delta: delta,
          transaction_type: 'admin_adjustment',
          description: reason,
          actor_id: actorId,
        });
        affectedCount += 1;
      }
      return {
        matchedCount,
        affectedCount,
        skippedCount,
        snapshots,
        summary: `Adjusted loyalty points (${delta > 0 ? `+${delta}` : delta}) for ${affectedCount} customers.`,
      };
    }

    case 'send_telegram_summary': {
      const title = String(p.title ?? 'Giftology Automation Summary');
      const customMsg = typeof p.custom_message === 'string' ? p.custom_message : '';
      const summaryBody = p.include_previous_summary !== false ? buildPreviousReportsSummary(stepContext) : '';
      const text = `<b>${title}</b>\n${[customMsg, summaryBody].filter(Boolean).join('\n\n')}`;
      const res = await sendTelegramMessageIfConfigured(supabaseAdmin, text);
      return {
        matchedCount: 1,
        affectedCount: 1,
        skippedCount: 0,
        snapshots,
        summary:
          res.mode === 'live'
            ? `Sent Telegram summary to ${res.sentCount} authorized chat(s).`
            : 'Telegram bot token or authorized chat not configured; summary recorded in step logs.',
        data: { telegram_mode: res.mode, sent_count: res.sentCount },
      };
    }

    case 'send_email_digest': {
      const subject = String(p.subject ?? 'Giftology Digest');
      const summaryBody = p.include_previous_summary !== false ? buildPreviousReportsSummary(stepContext) : '';
      const body = [p.custom_body, summaryBody].filter(Boolean).join('\n\n');
      const recipients = Array.isArray(p.recipient_emails) ? (p.recipient_emails as string[]) : [];
      const resendKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();

      if (resendKey && recipients.length > 0) {
        const fromAddr = (Deno.env.get('DIGEST_FROM_EMAIL') ?? 'ops@giftology.in').trim();
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddr,
            to: recipients,
            subject,
            text: body,
          }),
        });
      }

      return {
        matchedCount: Math.max(1, recipients.length),
        affectedCount: 1,
        skippedCount: 0,
        snapshots,
        summary: resendKey && recipients.length > 0
          ? `Sent email digest "${subject}" to ${recipients.length} recipient(s).`
          : `Prepared email digest "${subject}" (recorded in run metrics).`,
        data: { subject, recipients_count: recipients.length },
      };
    }

    default:
      return {
        matchedCount: 0,
        affectedCount: 0,
        skippedCount: 1,
        snapshots,
        summary: `Unsupported tool ${step.tool}`,
      };
  }
}

async function executeValidatedRecipe(params: {
  supabaseAdmin: SupabaseClient;
  recipe: ValidatedAutomationRecipe;
  actorId: string | null;
  actorRole: string;
  automationId: string | null;
  triggerSource: 'manual' | 'schedule' | 'event' | 'telegram';
  existingRunId?: string | null;
  alreadyApprovedBySuperAdmin: boolean;
  dryRunSummary?: Record<string, unknown>;
}): Promise<{
  statusCode: number;
  body: Record<string, unknown>;
}> {
  const {
    supabaseAdmin,
    recipe,
    actorId,
    actorRole,
    automationId,
    triggerSource,
    existingRunId,
    alreadyApprovedBySuperAdmin,
    dryRunSummary,
  } = params;

  const stepContext = new Map<string, StepContextEntry>();
  const stepLogs: StepLogEntry[] = [];

  // Phase 1: Execute query steps (read-only) & estimate planned mutations
  let plannedMatched = 0;
  let plannedAffected = 0;

  for (const step of recipe.steps) {
    const toolDef = AUTOMATION_TOOL_REGISTRY[step.tool];
    if (toolDef.operation !== 'query') continue;

    const started = Date.now();
    const qRes = await executeQueryStep(supabaseAdmin, step);
    stepContext.set(step.id, {
      ids: qRes.ids,
      rows: qRes.rows,
      reportData: qRes.reportData,
    });
    stepLogs.push({
      step_id: step.id,
      tool: step.tool,
      operation: toolDef.operation,
      status: 'completed',
      matched_count: qRes.rows.length,
      affected_count: 0,
      skipped_count: 0,
      duration_ms: Date.now() - started,
      summary: `Matched ${qRes.rows.length} record(s).`,
      ...(qRes.reportData ? { data: qRes.reportData } : {}),
    });
  }

  for (const step of recipe.steps) {
    const toolDef = AUTOMATION_TOOL_REGISTRY[step.tool];
    if (toolDef.operation === 'query') continue;
    const impact = await estimatePlannedStepImpact(supabaseAdmin, step, stepContext);
    plannedMatched += impact.matchedCount;
    plannedAffected += impact.affectedCount;
  }

  // Phase 2: Blast-radius circuit breaker & Super Admin approval gate BEFORE any DB write
  const blast = evaluateBlastRadius(
    plannedAffected,
    actorRole,
    recipe.approval_mode,
    alreadyApprovedBySuperAdmin,
  );

  const mergedSummary: Record<string, unknown> = {
    ...(dryRunSummary ?? {}),
    recipe,
    planned_matched: plannedMatched,
    planned_affected: plannedAffected,
    blast_radius: blast,
  };

  if (blast.haltForApproval) {
    if (existingRunId) {
      await supabaseAdmin
        .from('admin_automation_runs')
        .update({
          status: 'awaiting_approval',
          matched_count: plannedMatched,
          affected_count: plannedAffected,
          dry_run_summary: mergedSummary,
          step_logs: stepLogs,
        })
        .eq('id', existingRunId);

      try {
        await pushTelegramApprovalAlert(supabaseAdmin, existingRunId);
      } catch {
        // Non-fatal alert push failure should never block blast-radius halt
      }

      return {
        statusCode: 202,
        body: {
          run_id: existingRunId,
          status: 'awaiting_approval',
          matched_count: plannedMatched,
          affected_count: plannedAffected,
          reason: blast.reason,
          dry_run_summary: mergedSummary,
        },
      };
    }

    const { data: runRow, error: runInsErr } = await supabaseAdmin
      .from('admin_automation_runs')
      .insert({
        automation_id: automationId,
        triggered_by: actorId,
        trigger_source: triggerSource,
        status: 'awaiting_approval',
        matched_count: plannedMatched,
        affected_count: plannedAffected,
        dry_run_summary: mergedSummary,
        step_logs: stepLogs,
      })
      .select('id')
      .single();

    if (runInsErr) {
      throw new Error(`Failed to record awaiting_approval run: ${runInsErr.message}`);
    }

    try {
      await pushTelegramApprovalAlert(supabaseAdmin, runRow.id);
    } catch {
      // Non-fatal alert push failure should never block blast-radius halt
    }

    return {
      statusCode: 202,
      body: {
        run_id: runRow.id,
        status: 'awaiting_approval',
        matched_count: plannedMatched,
        affected_count: plannedAffected,
        reason: blast.reason,
        dry_run_summary: mergedSummary,
      },
    };
  }

  // Phase 3: Create/update running record & execute write/notify steps
  let runId = existingRunId ?? '';
  if (runId) {
    await supabaseAdmin
      .from('admin_automation_runs')
      .update({
        status: 'running',
        approved_by: alreadyApprovedBySuperAdmin ? actorId : null,
      })
      .eq('id', runId);
  } else {
    const { data: runRow, error: runInsErr } = await supabaseAdmin
      .from('admin_automation_runs')
      .insert({
        automation_id: automationId,
        triggered_by: actorId,
        trigger_source: triggerSource,
        status: 'running',
        matched_count: plannedMatched,
        affected_count: 0,
        dry_run_summary: mergedSummary,
      })
      .select('id')
      .single();
    if (runInsErr) throw new Error(`Failed to create automation run: ${runInsErr.message}`);
    runId = String(runRow.id);
  }

  const allSnapshots: SnapshotInsertRow[] = [];
  let totalAffected = 0;
  let totalSkipped = 0;
  let totalMatched = plannedMatched;

  try {
    for (const step of recipe.steps) {
      const toolDef = AUTOMATION_TOOL_REGISTRY[step.tool];
      if (toolDef.operation === 'query') continue;

      const started = Date.now();
      const execRes = await executeMutationOrNotifyStep(
        supabaseAdmin,
        runId,
        actorId,
        step,
        stepContext,
      );

      totalAffected += execRes.affectedCount;
      totalSkipped += execRes.skippedCount;
      if (execRes.matchedCount > 0 && plannedMatched === 0) {
        totalMatched += execRes.matchedCount;
      }
      allSnapshots.push(...execRes.snapshots);

      stepLogs.push({
        step_id: step.id,
        tool: step.tool,
        operation: toolDef.operation,
        status: execRes.affectedCount === 0 && execRes.skippedCount > 0 ? 'skipped' : 'completed',
        matched_count: execRes.matchedCount,
        affected_count: execRes.affectedCount,
        skipped_count: execRes.skippedCount,
        duration_ms: Date.now() - started,
        summary: execRes.summary,
        ...(execRes.data ? { data: execRes.data } : {}),
      });
    }

    if (allSnapshots.length > 0) {
      const { error: snapErr } = await supabaseAdmin
        .from('admin_automation_snapshots')
        .insert(allSnapshots);
      if (snapErr) {
        throw new Error(`Failed to persist rollback snapshots: ${snapErr.message}`);
      }
    }

    const completedAt = new Date().toISOString();
    const resultMetrics = {
      matched_count: totalMatched,
      affected_count: totalAffected,
      skipped_count: totalSkipped,
      snapshots_recorded: allSnapshots.length,
      steps_completed: stepLogs.length,
    };

    await supabaseAdmin
      .from('admin_automation_runs')
      .update({
        status: 'completed',
        matched_count: totalMatched,
        affected_count: totalAffected,
        result_metrics: resultMetrics,
        step_logs: stepLogs,
        completed_at: completedAt,
      })
      .eq('id', runId);

    if (automationId) {
      await supabaseAdmin
        .from('admin_automations')
        .update({ last_run_at: completedAt, updated_at: completedAt })
        .eq('id', automationId);
    }

    await supabaseAdmin.from('admin_activity_logs').insert({
      actor_id: actorId,
      actor_role: actorRole,
      action: 'execute_admin_automation',
      target_table: automationId ? 'admin_automations' : 'admin_automation_runs',
      target_id: automationId ?? runId,
      before_state: null,
      after_state: resultMetrics,
      metadata: {
        run_id: runId,
        automation_name: recipe.name,
        trigger_source: triggerSource,
        already_approved_by_super_admin: alreadyApprovedBySuperAdmin,
      },
    });

    return {
      statusCode: 200,
      body: {
        run_id: runId,
        status: 'completed',
        matched_count: totalMatched,
        affected_count: totalAffected,
        skipped_count: totalSkipped,
        snapshots_count: allSnapshots.length,
        result_metrics: resultMetrics,
        step_logs: stepLogs,
        completed_at: completedAt,
      },
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Automation execution failed';
    await supabaseAdmin
      .from('admin_automation_runs')
      .update({
        status: 'failed',
        error_message: errMsg,
        step_logs: stepLogs,
        completed_at: new Date().toISOString(),
      })
      .eq('id', runId);

    return {
      statusCode: 500,
      body: {
        run_id: runId,
        status: 'failed',
        error: errMsg,
        step_logs: stepLogs,
      },
    };
  }
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const parsedReq = RunAutomationRequestSchema.safeParse(rawBody);
  if (!parsedReq.success) {
    return errorResponse('Invalid run-admin-automation payload.', 422, parsedReq.error.issues);
  }

  const payload = parsedReq.data;

  try {
    // -------------------------------------------------------------------------
    // Mode 1: run_once (requires authenticated staff JWT)
    // -------------------------------------------------------------------------
    if (payload.mode === 'run_once') {
      const auth = await requireAdminStaff(req, ['super_admin', 'operations', 'catalog_manager', 'support']);
      if (!auth.ok) return auth.response;

      const validation = validateRecipeAgainstRegistry(payload.recipe, auth.role);
      if (!validation.ok) {
        return errorResponse(
          validation.rbacDenied
            ? 'RBAC parity check denied one or more tools for your role.'
            : 'Automation recipe validation failed.',
          validation.status,
          { errors: validation.errors, rbac_denied: validation.rbacDenied },
        );
      }

      const result = await executeValidatedRecipe({
        supabaseAdmin: auth.supabaseAdmin,
        recipe: validation.recipe,
        actorId: auth.actorId,
        actorRole: auth.role,
        automationId: null,
        triggerSource: payload.triggerSource,
        alreadyApprovedBySuperAdmin: false,
        dryRunSummary: payload.dryRunSummary,
      });

      return jsonResponse(result.body, result.statusCode);
    }

    // -------------------------------------------------------------------------
    // Mode 2: execute_saved (staff JWT OR internal scheduler/service_role)
    // -------------------------------------------------------------------------
    if (payload.mode === 'execute_saved') {
      const isInternal = isInternalServiceRequest(req);
      let supabaseAdmin: SupabaseClient;
      let callerActorId: string | null = null;
      let callerRole: string | null = null;

      if (isInternal) {
        supabaseAdmin = createSupabaseAdmin();
      } else {
        const auth = await requireAdminStaff(req, ['super_admin', 'operations', 'catalog_manager', 'support']);
        if (!auth.ok) return auth.response;
        supabaseAdmin = auth.supabaseAdmin;
        callerActorId = auth.actorId;
        callerRole = auth.role;
      }

      const { data: automation, error: autoErr } = await supabaseAdmin
        .from('admin_automations')
        .select('id, name, created_by, recipe, status, approval_mode')
        .eq('id', payload.automation_id)
        .maybeSingle();

      if (autoErr) return errorResponse(autoErr.message, 500);
      if (!automation) return errorResponse('Saved automation not found.', 404);
      if (automation.status === 'archived') {
        return errorResponse('Cannot execute an archived automation.', 422);
      }

      if (!automation.created_by) {
        return errorResponse('Forbidden: saved automation lacks a valid created_by owner for RBAC parity.', 403);
      }

      const { data: ownerProfile, error: ownerErr } = await supabaseAdmin
        .from('profiles')
        .select('id, role')
        .eq('id', automation.created_by)
        .maybeSingle();

      if (ownerErr) return errorResponse(ownerErr.message, 500);
      const ownerRole = typeof ownerProfile?.role === 'string' ? ownerProfile.role : 'customer';

      // Enforce RBAC parity against automation creator's role
      const ownerValidation = validateRecipeAgainstRegistry(automation.recipe, ownerRole);
      if (!ownerValidation.ok) {
        return errorResponse(
          ownerValidation.rbacDenied
            ? `RBAC parity violation: creator role "${ownerRole}" is not permitted to run this recipe.`
            : 'Saved automation recipe failed validation.',
          ownerValidation.status,
          { errors: ownerValidation.errors, rbac_denied: ownerValidation.rbacDenied },
        );
      }

      // If triggered manually by a staff JWT caller, also enforce caller's own RBAC parity
      if (callerRole && callerRole !== ownerRole) {
        const callerValidation = validateRecipeAgainstRegistry(automation.recipe, callerRole);
        if (!callerValidation.ok) {
          return errorResponse(
            callerValidation.rbacDenied
              ? `RBAC parity violation: your role "${callerRole}" is not permitted to execute all tools in this automation.`
              : 'Saved automation recipe failed validation.',
            callerValidation.status,
            { errors: callerValidation.errors, rbac_denied: callerValidation.rbacDenied },
          );
        }
      }

      const effectiveRecipe: ValidatedAutomationRecipe = {
        ...ownerValidation.recipe,
        approval_mode:
          automation.approval_mode === 'super_admin_required'
            ? 'super_admin_required'
            : ownerValidation.recipe.approval_mode,
      };

      const result = await executeValidatedRecipe({
        supabaseAdmin,
        recipe: effectiveRecipe,
        actorId: callerActorId ?? String(automation.created_by),
        actorRole: callerRole ?? ownerRole,
        automationId: String(automation.id),
        triggerSource: payload.triggerSource,
        alreadyApprovedBySuperAdmin: false,
      });

      return jsonResponse(result.body, result.statusCode);
    }

    // -------------------------------------------------------------------------
    // Mode 3: approve_pending_run (strictly super_admin)
    // -------------------------------------------------------------------------
    const auth = await requireAdminStaff(req, ['super_admin']);
    if (!auth.ok) return auth.response;

    const { supabaseAdmin, actorId, role: actorRole } = auth;
    const { data: pendingRun, error: runErr } = await supabaseAdmin
      .from('admin_automation_runs')
      .select('id, automation_id, trigger_source, status, dry_run_summary')
      .eq('id', payload.run_id)
      .maybeSingle();

    if (runErr) return errorResponse(runErr.message, 500);
    if (!pendingRun) return errorResponse('Automation run not found.', 404);
    if (pendingRun.status !== 'awaiting_approval') {
      return errorResponse(
        `Run is in status "${pendingRun.status}" and cannot be approved/rejected.`,
        409,
      );
    }

    if (payload.decision === 'reject') {
      const rejectedAt = new Date().toISOString();
      const reason = payload.rejection_reason || 'Rejected by Super Admin.';
      await supabaseAdmin
        .from('admin_automation_runs')
        .update({
          status: 'rejected',
          approved_by: actorId,
          error_message: reason,
          completed_at: rejectedAt,
        })
        .eq('id', pendingRun.id);

      await supabaseAdmin.from('admin_activity_logs').insert({
        actor_id: actorId,
        actor_role: actorRole,
        action: 'reject_automation_run',
        target_table: 'admin_automation_runs',
        target_id: pendingRun.id,
        before_state: { status: 'awaiting_approval' },
        after_state: { status: 'rejected', reason },
      });

      return jsonResponse({
        run_id: pendingRun.id,
        status: 'rejected',
        reason,
        completed_at: rejectedAt,
      });
    }

    // Approve & execute
    let rawRecipe: unknown = (pendingRun.dry_run_summary as Record<string, unknown> | null)?.recipe;
    if (!rawRecipe && pendingRun.automation_id) {
      const { data: autoRow } = await supabaseAdmin
        .from('admin_automations')
        .select('recipe')
        .eq('id', pendingRun.automation_id)
        .maybeSingle();
      rawRecipe = autoRow?.recipe;
    }

    if (!rawRecipe) {
      return errorResponse('Unable to resolve recipe for pending automation run.', 422);
    }

    const validation = validateRecipeAgainstRegistry(rawRecipe, actorRole);
    if (!validation.ok) {
      return errorResponse('Pending run recipe failed validation.', validation.status, {
        errors: validation.errors,
      });
    }

    const result = await executeValidatedRecipe({
      supabaseAdmin,
      recipe: validation.recipe,
      actorId,
      actorRole,
      automationId: pendingRun.automation_id ? String(pendingRun.automation_id) : null,
      triggerSource: (pendingRun.trigger_source as 'manual' | 'schedule' | 'event' | 'telegram') ?? 'manual',
      existingRunId: String(pendingRun.id),
      alreadyApprovedBySuperAdmin: true,
      dryRunSummary: (pendingRun.dry_run_summary as Record<string, unknown>) ?? undefined,
    });

    return jsonResponse(result.body, result.statusCode);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
