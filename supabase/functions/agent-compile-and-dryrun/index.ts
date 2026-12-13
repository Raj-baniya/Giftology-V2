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
  type AutomationRecipe,
} from '../_shared/automationRegistry.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';

const PREFLIGHT_ESTIMATED_COMPILE_USD = 0.003;

const CompileDryRunRequestSchema = z
  .object({
    prompt: z.string().trim().min(3).max(2000).optional(),
    answers: z.record(z.unknown()).default({}),
    name: z.string().trim().min(2).max(140).optional(),
    recipe: z.unknown().optional(),
    use_offline_compiler: z.boolean().default(false),
  })
  .refine((v) => Boolean(v.recipe) || Boolean(v.prompt), {
    message: 'Provide either "recipe" or "prompt" to compile and dry-run.',
  });

export interface DryRunDiffRow {
  id: string;
  label: string;
  target_table: string;
  column: string;
  current_value: unknown;
  proposed_value: unknown;
  skipped_reason?: string;
}

interface StepContextEntry {
  ids: string[];
  rows: Array<Record<string, unknown>>;
  reportData?: Record<string, unknown>;
}

interface StepSummary {
  step_id: string;
  tool: string;
  operation: string;
  matched_count: number;
  affected_count: number;
  skipped_count: number;
  sample_rows: Array<Record<string, unknown> | DryRunDiffRow>;
  report_data?: Record<string, unknown>;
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
    throw new Error('Model response did not contain a valid JSON object.');
  }
}

function estimateLlmUsd(inputTokens: number, outputTokens: number): number {
  const usd = (inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000;
  return Math.max(0.0001, Math.round(usd * 1_000_000) / 1_000_000);
}

async function callCompileLlm(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<{
  text: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}> {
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
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nINPUT:\n${userPrompt}` }] }],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      }),
    });
    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`Gemini compile call failed (${res.status}): ${rawText.slice(0, 300)}`);
    }
    const parsed = JSON.parse(rawText) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = (parsed.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
    const inputTokens = Number(parsed.usageMetadata?.promptTokenCount ?? 0);
    const outputTokens = Number(parsed.usageMetadata?.candidatesTokenCount ?? 0);
    return {
      text,
      modelId,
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
      temperature: 0.15,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`OpenAI compile call failed (${res.status}): ${rawText.slice(0, 300)}`);
  }
  const parsed = JSON.parse(rawText) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = (parsed.choices?.[0]?.message?.content ?? '').trim();
  const inputTokens = Number(parsed.usage?.prompt_tokens ?? 0);
  const outputTokens = Number(parsed.usage?.completion_tokens ?? 0);
  return {
    text,
    modelId,
    inputTokens,
    outputTokens,
    estimatedUsd: estimateLlmUsd(inputTokens, outputTokens),
  };
}

function buildTriggerFromAnswers(
  prompt: string,
  answers: Record<string, unknown>,
): AutomationRecipe['trigger'] {
  const scheduleChoice = typeof answers.schedule_cron === 'string' ? answers.schedule_cron.trim() : '';
  if (scheduleChoice && scheduleChoice !== 'manual') {
    return {
      type: 'schedule',
      schedule_cron: scheduleChoice,
      timezone: 'Asia/Kolkata',
    };
  }
  const lower = prompt.toLowerCase();
  if (lower.includes('9 pm') || lower.includes('9pm') || lower.includes('daily')) {
    return {
      type: 'schedule',
      schedule_cron: '0 21 * * *',
      timezone: 'Asia/Kolkata',
    };
  }
  return {
    type: 'manual',
    timezone: 'Asia/Kolkata',
  };
}

function buildDeterministicRecipe(
  prompt: string,
  answers: Record<string, unknown>,
  explicitName: string | undefined,
  collections: Array<{ slug: string; title: string }>,
  giftTags: Array<{ slug: string; label: string }>,
): AutomationRecipe {
  const lower = prompt.toLowerCase();
  const trigger = buildTriggerFromAnswers(prompt, answers);
  const requireSuperAdmin = Boolean(answers.require_super_admin);
  const approvalMode: 'auto' | 'super_admin_required' = requireSuperAdmin
    ? 'super_admin_required'
    : 'auto';

  const targetCollectionRaw =
    typeof answers.target_collection === 'string' ? answers.target_collection.trim() : '';
  const targetCollection =
    targetCollectionRaw && targetCollectionRaw !== 'all' ? targetCollectionRaw : undefined;

  const targetCategoryRaw =
    typeof answers.target_category === 'string' ? answers.target_category.trim() : '';
  const targetCategory =
    targetCategoryRaw && targetCategoryRaw !== 'all' ? targetCategoryRaw : undefined;

  const goal = typeof answers.automation_goal === 'string' ? answers.automation_goal : '';

  // 1. Slow-mover / discount pricing
  if (
    goal === 'pricing_markdown' ||
    lower.includes('discount') ||
    lower.includes('slow') ||
    lower.includes('markdown') ||
    lower.includes('price')
  ) {
    const slowDays = Math.min(365, Math.max(1, Number(answers.slow_mover_days ?? 45) || 45));
    const discountPct = Math.min(80, Math.max(1, Number(answers.discount_pct ?? 15) || 15));
    const minFloor = Math.max(1, Number(answers.min_price_floor ?? 299) || 299);
    const setCompareAt = answers.set_compare_at_to_previous !== false;

    return {
      version: 1,
      name: explicitName || 'Slow-Mover Price Markdown Rule',
      description: `Apply -${discountPct}% markdown to slow-moving variants (last ${slowDays}d) with ₹${minFloor} INR floor.`,
      trigger,
      approval_mode: approvalMode,
      steps: [
        {
          id: 'find_variants',
          tool: 'query_variants_by_sales_or_price',
          params: {
            ...(targetCollection ? { collection_slug: targetCollection } : {}),
            slow_mover_days: slowDays,
            max_units_sold: 2,
            is_available: true,
            limit: 100,
          },
        },
        {
          id: 'apply_markdown',
          tool: 'adjust_variant_prices',
          params: {
            use_matched_from_step: 'find_variants',
            adjustment_type: 'percentage',
            adjustment_value: -discountPct,
            min_price_floor: minFloor,
            set_compare_at_to_previous: setCompareAt,
          },
        },
      ],
    };
  }

  // 2. Seasonal pause / collection availability
  if (
    lower.includes('pause') ||
    lower.includes('seasonal') ||
    lower.includes('diwali') ||
    lower.includes('valentine') ||
    lower.includes('rakhi') ||
    lower.includes('unavailable')
  ) {
    const matchedCol =
      targetCollection ||
      collections.find((c) => lower.includes(c.slug) || lower.includes(c.title.toLowerCase()))?.slug ||
      collections[0]?.slug;
    const isAvailable = answers.availability_action === 'activate' || lower.includes('activate');

    return {
      version: 1,
      name: explicitName || `${isAvailable ? 'Activate' : 'Pause'} Seasonal Collection Variants`,
      description: `${isAvailable ? 'Enable' : 'Pause'} variant availability for collection "${matchedCol ?? 'all'}".`,
      trigger,
      approval_mode: approvalMode,
      steps: [
        {
          id: 'find_products',
          tool: 'query_products',
          params: {
            ...(matchedCol ? { collection_slug: matchedCol } : {}),
            status: 'active',
            limit: 100,
          },
        },
        {
          id: 'toggle_variants',
          tool: 'toggle_variant_availability',
          params: {
            use_matched_from_step: 'find_products',
            is_available: isAvailable,
          },
        },
      ],
    };
  }

  // 3. SEO fill & tags
  if (lower.includes('seo') || lower.includes('meta') || goal === 'catalog_seo') {
    const overwrite = Boolean(answers.overwrite_existing);
    const maxItems = Math.min(50, Math.max(1, Number(answers.max_items ?? 20) || 20));
    return {
      version: 1,
      name: explicitName || 'Missing SEO & Gift Finder Tag Enrichment',
      description: 'Find active products missing SEO metadata and enrich via FinOps-gated AI.',
      trigger,
      approval_mode: approvalMode,
      steps: [
        {
          id: 'find_missing_seo',
          tool: 'query_products',
          params: {
            status: 'active',
            ...(targetCategory ? { category_slug: targetCategory } : {}),
            missing_seo: !overwrite,
            limit: maxItems,
          },
        },
        {
          id: 'enrich_seo',
          tool: 'generate_seo_and_tags_ai',
          params: {
            use_matched_from_step: 'find_missing_seo',
            overwrite_existing: overwrite,
            max_items: maxItems,
          },
        },
      ],
    };
  }

  // 4. Gift Finder tagging
  if (lower.includes('tag') || lower.includes('gift finder') || lower.includes('occasion')) {
    const selectedTags = Array.isArray(answers.tag_slugs)
      ? answers.tag_slugs.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const fallbackSlug = giftTags[0]?.slug ?? 'birthday';
    const tagSlugs = selectedTags.length > 0 ? selectedTags : [fallbackSlug];
    const weight = Math.min(100, Math.max(1, Number(answers.relevance_weight ?? 8) || 8));

    return {
      version: 1,
      name: explicitName || 'Gift Finder Tag Assignment',
      description: `Assign Gift Finder tags (${tagSlugs.join(', ')}) to matched products.`,
      trigger,
      approval_mode: approvalMode,
      steps: [
        {
          id: 'find_products',
          tool: 'query_products',
          params: {
            status: 'active',
            ...(targetCategory ? { category_slug: targetCategory } : {}),
            missing_tags: answers.only_missing_tags !== false,
            limit: 100,
          },
        },
        {
          id: 'assign_tags',
          tool: 'assign_gift_tags',
          params: {
            use_matched_from_step: 'find_products',
            tag_slugs: tagSlugs,
            relevance_weight: weight,
          },
        },
      ],
    };
  }

  // 5. Orders / Proofs / NDR / Support / Reviews triage
  if (
    goal === 'orders_triage' ||
    lower.includes('order') ||
    lower.includes('proof') ||
    lower.includes('ndr') ||
    lower.includes('support') ||
    lower.includes('sla') ||
    lower.includes('review') ||
    lower.includes('spam')
  ) {
    const opsDomain =
      typeof answers.ops_domain === 'string'
        ? answers.ops_domain
        : lower.includes('ndr')
          ? 'ndr_orders'
          : lower.includes('support') || lower.includes('sla')
            ? 'support_sla'
            : lower.includes('review') || lower.includes('spam')
              ? 'pending_reviews'
              : 'pending_proofs';
    const thresholdHours = Math.min(720, Math.max(1, Number(answers.threshold_hours ?? 24) || 24));
    const notifyTelegram = answers.notify_telegram !== false;

    if (opsDomain === 'ndr_orders') {
      return {
        version: 1,
        name: explicitName || 'NDR Shipment Escalation Rule',
        description: `Find orders in NDR status older than ${thresholdHours}h and alert operations.`,
        trigger,
        approval_mode: approvalMode,
        steps: [
          {
            id: 'find_ndr',
            tool: 'query_orders',
            params: {
              fulfillment_status: ['ndr'],
              older_than_hours: thresholdHours,
              limit: 50,
            },
          },
          {
            id: 'alert_ndr',
            tool: 'escalate_ndr_alert',
            params: {
              use_matched_from_step: 'find_ndr',
              notify_telegram: notifyTelegram,
              note: `Automated NDR escalation (>${thresholdHours}h)`,
            },
          },
        ],
      };
    }

    if (opsDomain === 'support_sla') {
      const slaMinutes = thresholdHours * 60;
      return {
        version: 1,
        name: explicitName || 'Support Escalation SLA Reminder',
        description: `Flag support tickets awaiting owner response beyond ${slaMinutes} minutes.`,
        trigger,
        approval_mode: approvalMode,
        steps: [
          {
            id: 'find_escalations',
            tool: 'query_open_support_escalations',
            params: {
              status: ['awaiting_owner'],
              older_than_minutes: slaMinutes,
              limit: 50,
            },
          },
          {
            id: 'send_sla_alert',
            tool: 'send_support_sla_reminder',
            params: {
              use_matched_from_step: 'find_escalations',
              sla_minutes: slaMinutes,
              notify_telegram: notifyTelegram,
            },
          },
        ],
      };
    }

    if (opsDomain === 'pending_reviews') {
      return {
        version: 1,
        name: explicitName || 'Pending Review Moderation & Reply Drafts',
        description: 'Query pending reviews and prepare editorial response drafts.',
        trigger,
        approval_mode: approvalMode,
        steps: [
          {
            id: 'find_reviews',
            tool: 'query_pending_reviews',
            params: {
              moderation_status: 'pending',
              limit: 25,
            },
          },
          {
            id: 'draft_replies',
            tool: 'draft_review_reply',
            params: {
              use_matched_from_step: 'find_reviews',
              tone: 'warm_editorial',
              max_items: 20,
            },
          },
        ],
      };
    }

    return {
      version: 1,
      name: explicitName || 'Pending Proof Customer Reminder',
      description: `Remind customers with pending personalization proofs older than ${thresholdHours}h.`,
      trigger,
      approval_mode: approvalMode,
      steps: [
        {
          id: 'find_pending_proofs',
          tool: 'query_orders',
          params: {
            proof_status: 'pending',
            older_than_hours: thresholdHours,
            limit: 50,
          },
        },
        {
          id: 'remind_customers',
          tool: 'send_proof_reminder_to_customer',
          params: {
            use_matched_from_step: 'find_pending_proofs',
            channel: 'in_app',
          },
        },
      ],
    };
  }

  // 6. Default: KPI / Daily Digest
  const lookbackDays = Math.min(90, Math.max(1, Number(answers.lookback_days ?? 1) || 1));
  const scopes = Array.isArray(answers.report_scope)
    ? answers.report_scope.filter((s): s is string => typeof s === 'string')
    : ['sales', 'gift_finder', 'support'];
  const deliveryChannel =
    typeof answers.delivery_channel === 'string' ? answers.delivery_channel : 'telegram_and_in_app';

  const steps: AutomationRecipe['steps'] = [];
  if (scopes.includes('sales') || scopes.length === 0) {
    steps.push({
      id: 'sales_kpis',
      tool: 'aggregate_sales_kpis',
      params: { days: lookbackDays, include_top_products: true },
    });
  }
  if (scopes.includes('gift_finder')) {
    steps.push({
      id: 'gift_finder_funnel',
      tool: 'aggregate_gift_finder_funnel',
      params: { days: lookbackDays },
    });
  }
  if (scopes.includes('support')) {
    steps.push({
      id: 'support_metrics',
      tool: 'aggregate_support_metrics',
      params: { days: lookbackDays },
    });
  }

  if (deliveryChannel === 'email') {
    steps.push({
      id: 'send_digest_email',
      tool: 'send_email_digest',
      params: {
        subject: `Giftology Store Digest (${lookbackDays}d IST)`,
        include_previous_summary: true,
      },
    });
  } else {
    if (deliveryChannel === 'telegram' || deliveryChannel === 'telegram_and_in_app') {
      steps.push({
        id: 'send_telegram',
        tool: 'send_telegram_summary',
        params: {
          title: `Giftology Store Digest (${lookbackDays}d IST)`,
          include_previous_summary: true,
        },
      });
    }
    if (deliveryChannel === 'in_app' || deliveryChannel === 'telegram_and_in_app') {
      steps.push({
        id: 'send_in_app',
        tool: 'send_admin_notification',
        params: {
          title: `Giftology Store Digest (${lookbackDays}d IST)`,
          include_previous_summary: true,
        },
      });
    }
  }

  return {
    version: 1,
    name: explicitName || 'Store Executive KPI Digest',
    description: 'Aggregate sales, Gift Finder funnel, and support KPIs and send summary alerts.',
    trigger,
    approval_mode: approvalMode,
    steps,
  };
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

async function simulateQueryStep(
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
        .select('id, title, slug, status, is_featured, is_personalizable, is_hamper_eligible, seo_title, seo_description, created_at')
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

      if (qualifying.length === 0) return { ids: [], rows: [] };

      const userIds = qualifying.map(([uid]) => uid);
      const { data: profiles } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, email, loyalty_points_balance')
        .in('id', userIds);

      const profileMap = new Map((profiles ?? []).map((pr) => [String(pr.id), pr]));
      const rows = qualifying.map(([uid, stats]) => {
        const prof = profileMap.get(uid);
        return {
          id: uid,
          full_name: prof?.full_name ?? 'Customer',
          email: prof?.email ?? null,
          loyalty_points_balance: prof?.loyalty_points_balance ?? 0,
          order_count: stats.orderCount,
          total_spend_inr: Math.round(stats.totalSpend * 100) / 100,
        };
      });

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
          .select('id, total_amount, discount_amount, status, created_at')
          .gte('created_at', sinceIso)
          .not('status', 'in', '(pending_payment,cancelled,expired)'),
        supabaseAdmin
          .from('refunds')
          .select('amount, status')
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
        since_ist_iso: sinceIso,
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
        .select('id, total_amount, is_gift')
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
        .select('id, status, created_at')
        .gte('created_at', sinceIso);

      const counts = { ai_handling: 0, awaiting_owner: 0, owner_replied: 0, resolved: 0 };
      for (const c of convos ?? []) {
        const st = String(c.status);
        if (st in counts) {
          counts[st as keyof typeof counts] += 1;
        }
      }
      const reportData = { days, total_conversations: (convos ?? []).length, ...counts };
      return { ids: [], rows: [reportData], reportData };
    }

    default:
      return { ids: [], rows: [] };
  }
}

async function simulateWriteOrNotifyStep(
  supabaseAdmin: SupabaseClient,
  step: ValidatedAutomationStep,
  stepContext: Map<string, StepContextEntry>,
): Promise<{
  matchedCount: number;
  affectedCount: number;
  skippedCount: number;
  diffs: DryRunDiffRow[];
  sampleRows: Array<Record<string, unknown> | DryRunDiffRow>;
}> {
  const p = step.params;
  const diffs: DryRunDiffRow[] = [];
  let matchedCount = 0;
  let affectedCount = 0;
  let skippedCount = 0;

  switch (step.tool) {
    case 'adjust_variant_prices': {
      const variantIds = resolveTargetIds(p, 'variant_ids', stepContext);
      if (variantIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }

      const { data: variants, error } = await supabaseAdmin
        .from('product_variants')
        .select('id, label, sku, price, compare_at_price, products(title)')
        .in('id', variantIds);
      if (error) throw new Error(`Dry-run adjust_variant_prices failed: ${error.message}`);

      const adjType = p.adjustment_type as 'percentage' | 'flat_inr';
      const adjVal = Number(p.adjustment_value);
      const floor = Number(p.min_price_floor);

      for (const row of variants ?? []) {
        matchedCount += 1;
        const currentPrice = Number(row.price ?? 0);
        const calc = computeFlooredVariantPrice(currentPrice, adjType, adjVal, floor);
        const prodRel = row.products as { title?: string } | null;
        const label = `${prodRel?.title ?? 'Product'} — ${row.label} (${row.sku})`;

        if (calc.skipReason) {
          skippedCount += 1;
          diffs.push({
            id: String(row.id),
            label,
            target_table: 'product_variants',
            column: 'price',
            current_value: calc.currentPrice,
            proposed_value: calc.proposedPrice,
            skipped_reason: calc.skipReason,
          });
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(row.id),
            label,
            target_table: 'product_variants',
            column: 'price',
            current_value: calc.currentPrice,
            proposed_value: calc.proposedPrice,
            ...(calc.clampedToFloor
              ? { skipped_reason: `Clamped to min_price_floor ₹${floor}` }
              : {}),
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'toggle_variant_availability': {
      let variantIds = resolveTargetIds(p, 'variant_ids', stepContext);
      const productIds =
        Array.isArray(p.product_ids) && p.product_ids.length > 0
          ? p.product_ids.filter((id): id is string => typeof id === 'string')
          : variantIds.length === 0 && typeof p.use_matched_from_step === 'string'
            ? (stepContext.get(p.use_matched_from_step)?.ids ?? [])
            : [];

      let query = supabaseAdmin
        .from('product_variants')
        .select('id, label, sku, is_available, products(title)');

      if (variantIds.length > 0 && !(Array.isArray(p.product_ids) && p.product_ids.length > 0)) {
        // Note: if use_matched_from_step came from query_products, variantIds holds product IDs!
        const refRows =
          typeof p.use_matched_from_step === 'string'
            ? (stepContext.get(p.use_matched_from_step)?.rows ?? [])
            : [];
        const looksLikeProductRows = refRows.length > 0 && 'slug' in refRows[0]! && !('sku' in refRows[0]!);
        if (looksLikeProductRows) {
          query = query.in('product_id', variantIds);
        } else {
          query = query.in('id', variantIds);
        }
      } else if (productIds.length > 0) {
        query = query.in('product_id', productIds);
      } else {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }

      const { data: variants, error } = await query;
      if (error) throw new Error(`Dry-run toggle_variant_availability failed: ${error.message}`);

      const targetAvail = Boolean(p.is_available);
      for (const row of variants ?? []) {
        matchedCount += 1;
        const prodRel = row.products as { title?: string } | null;
        const label = `${prodRel?.title ?? 'Product'} — ${row.label}`;
        if (Boolean(row.is_available) === targetAvail) {
          skippedCount += 1;
          diffs.push({
            id: String(row.id),
            label,
            target_table: 'product_variants',
            column: 'is_available',
            current_value: row.is_available,
            proposed_value: targetAvail,
            skipped_reason: 'Already in target availability state',
          });
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(row.id),
            label,
            target_table: 'product_variants',
            column: 'is_available',
            current_value: row.is_available,
            proposed_value: targetAvail,
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'update_product_fields': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext);
      if (productIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const fields = (p.fields ?? {}) as Record<string, unknown>;
      const { data: products, error } = await supabaseAdmin
        .from('products')
        .select('id, title, status, is_featured, is_personalizable, is_hamper_eligible, delivery_sla_days, same_day_eligible, seo_title, seo_description, short_description')
        .in('id', productIds);
      if (error) throw new Error(`Dry-run update_product_fields failed: ${error.message}`);

      for (const prod of products ?? []) {
        matchedCount += 1;
        let changed = false;
        for (const [col, proposed] of Object.entries(fields)) {
          const current = (prod as Record<string, unknown>)[col];
          if (current !== proposed) {
            changed = true;
            diffs.push({
              id: String(prod.id),
              label: String(prod.title),
              target_table: 'products',
              column: col,
              current_value: current ?? null,
              proposed_value: proposed,
            });
          }
        }
        if (changed) affectedCount += 1;
        else skippedCount += 1;
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'assign_gift_tags': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext);
      const tagSlugs = Array.isArray(p.tag_slugs) ? (p.tag_slugs as string[]) : [];
      if (productIds.length === 0 || tagSlugs.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const [{ data: products }, { data: tags }, { data: existing }] = await Promise.all([
        supabaseAdmin.from('products').select('id, title').in('id', productIds),
        supabaseAdmin.from('gift_tags').select('id, slug').in('slug', tagSlugs),
        supabaseAdmin.from('product_gift_tags').select('product_id, tag_id').in('product_id', productIds),
      ]);
      const validSlugs = (tags ?? []).map((t) => String(t.slug));
      const existingSet = new Set((existing ?? []).map((e) => `${e.product_id}:${e.tag_id}`));
      const validTagIds = (tags ?? []).map((t) => String(t.id));

      for (const prod of products ?? []) {
        matchedCount += 1;
        const missingTags = validTagIds.filter((tid) => !existingSet.has(`${prod.id}:${tid}`));
        if (missingTags.length === 0) {
          skippedCount += 1;
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(prod.id),
            label: String(prod.title),
            target_table: 'product_gift_tags',
            column: 'tag_slugs',
            current_value: null,
            proposed_value: validSlugs,
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'add_to_collection':
    case 'remove_from_collection': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext);
      const colSlug = String(p.collection_slug ?? '');
      const { data: col } = await supabaseAdmin
        .from('collections')
        .select('id, title')
        .eq('slug', colSlug)
        .maybeSingle();
      if (!col?.id || productIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const [{ data: products }, { data: existing }] = await Promise.all([
        supabaseAdmin.from('products').select('id, title').in('id', productIds),
        supabaseAdmin
          .from('collection_products')
          .select('product_id')
          .eq('collection_id', col.id)
          .in('product_id', productIds),
      ]);
      const existingSet = new Set((existing ?? []).map((e) => String(e.product_id)));
      const isAdd = step.tool === 'add_to_collection';

      for (const prod of products ?? []) {
        matchedCount += 1;
        const inCollection = existingSet.has(String(prod.id));
        if ((isAdd && inCollection) || (!isAdd && !inCollection)) {
          skippedCount += 1;
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(prod.id),
            label: `${prod.title} (${col.title})`,
            target_table: 'collection_products',
            column: 'membership',
            current_value: inCollection ? colSlug : null,
            proposed_value: isAdd ? colSlug : null,
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'generate_seo_and_tags_ai': {
      const productIds = resolveTargetIds(p, 'product_ids', stepContext).slice(
        0,
        Number(p.max_items ?? 20),
      );
      if (productIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const { data: products } = await supabaseAdmin
        .from('products')
        .select('id, title, seo_title, seo_description')
        .in('id', productIds);
      const overwrite = Boolean(p.overwrite_existing);

      for (const prod of products ?? []) {
        matchedCount += 1;
        if (!overwrite && prod.seo_title && prod.seo_description) {
          skippedCount += 1;
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(prod.id),
            label: String(prod.title),
            target_table: 'products',
            column: 'seo_title, seo_description',
            current_value: prod.seo_title ?? '(missing)',
            proposed_value: `[AI-generated SEO & Gift Tags for "${prod.title}"]`,
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'create_or_toggle_coupon': {
      const code = String(p.code ?? '').toUpperCase();
      const action = String(p.action ?? 'upsert');
      const { data: existing } = await supabaseAdmin
        .from('coupons')
        .select('id, code, is_active, discount_type, discount_value')
        .eq('code', code)
        .maybeSingle();

      matchedCount = 1;
      if (action === 'create' && existing) {
        skippedCount = 1;
        diffs.push({
          id: String(existing.id),
          label: code,
          target_table: 'coupons',
          column: 'code',
          current_value: code,
          proposed_value: code,
          skipped_reason: 'Coupon code already exists',
        });
      } else {
        affectedCount = 1;
        diffs.push({
          id: existing?.id ? String(existing.id) : code,
          label: `Coupon ${code}`,
          target_table: 'coupons',
          column: action === 'activate' || action === 'deactivate' ? 'is_active' : 'coupon_config',
          current_value: existing ? { is_active: existing.is_active, discount_value: existing.discount_value } : null,
          proposed_value:
            action === 'deactivate'
              ? { is_active: false }
              : {
                  is_active: true,
                  discount_type: p.discount_type ?? existing?.discount_type ?? 'percentage',
                  discount_value: p.discount_value ?? existing?.discount_value ?? 10,
                },
        });
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs };
    }

    case 'revert_price_snapshot': {
      const runId = String(p.run_id ?? '');
      const { data: snaps } = await supabaseAdmin
        .from('admin_automation_snapshots')
        .select('id, target_table, target_id, before_state, after_state, restored_at')
        .eq('run_id', runId)
        .eq('target_table', 'product_variants');

      for (const s of snaps ?? []) {
        matchedCount += 1;
        if (s.restored_at) {
          skippedCount += 1;
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(s.target_id),
            label: `Variant ${s.target_id}`,
            target_table: 'product_variants',
            column: 'price',
            current_value: (s.after_state as Record<string, unknown>)?.price ?? null,
            proposed_value: (s.before_state as Record<string, unknown>)?.price ?? null,
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'tag_order': {
      const orderIds = resolveTargetIds(p, 'order_ids', stepContext);
      if (orderIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const { data: orders } = await supabaseAdmin
        .from('orders')
        .select('id, order_number, notes')
        .in('id', orderIds);
      const tagMarker = `[tag:${String(p.tag)}]`;

      for (const ord of orders ?? []) {
        matchedCount += 1;
        const currNotes = typeof ord.notes === 'string' ? ord.notes : '';
        if (currNotes.includes(tagMarker)) {
          skippedCount += 1;
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(ord.id),
            label: String(ord.order_number),
            target_table: 'orders',
            column: 'notes',
            current_value: currNotes || null,
            proposed_value: `${currNotes ? `${currNotes} | ` : ''}${tagMarker}${p.note ? ` ${p.note}` : ''}`,
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'flag_spam_reviews': {
      const reviewIds = resolveTargetIds(p, 'review_ids', stepContext);
      if (reviewIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const { data: reviews } = await supabaseAdmin
        .from('reviews')
        .select('id, title, rating, moderation_status')
        .in('id', reviewIds);
      for (const rev of reviews ?? []) {
        matchedCount += 1;
        if (rev.moderation_status === 'rejected') {
          skippedCount += 1;
        } else {
          affectedCount += 1;
          diffs.push({
            id: String(rev.id),
            label: `${rev.title ?? 'Review'} (${rev.rating}★)`,
            target_table: 'reviews',
            column: 'moderation_status',
            current_value: rev.moderation_status,
            proposed_value: 'rejected',
          });
        }
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'draft_review_reply': {
      const reviewIds = resolveTargetIds(p, 'review_ids', stepContext).slice(
        0,
        Number(p.max_items ?? 20),
      );
      if (reviewIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const { data: reviews } = await supabaseAdmin
        .from('reviews')
        .select('id, title, rating')
        .in('id', reviewIds);
      for (const rev of reviews ?? []) {
        matchedCount += 1;
        affectedCount += 1;
        diffs.push({
          id: String(rev.id),
          label: `${rev.title ?? 'Review'} (${rev.rating}★)`,
          target_table: 'reviews',
          column: 'ai_reply_draft',
          current_value: null,
          proposed_value: `[Draft ${String(p.tone ?? 'warm_editorial')} reply]`,
        });
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'award_loyalty_points': {
      const userIds = resolveTargetIds(p, 'user_ids', stepContext);
      if (userIds.length === 0) {
        return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
      }
      const { data: profiles } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, email, loyalty_points_balance')
        .in('id', userIds);
      const delta = Number(p.points_delta ?? 0);
      for (const prof of profiles ?? []) {
        matchedCount += 1;
        affectedCount += 1;
        const curr = Number(prof.loyalty_points_balance ?? 0);
        diffs.push({
          id: String(prof.id),
          label: String(prof.full_name ?? prof.email ?? prof.id),
          target_table: 'profiles',
          column: 'loyalty_points_balance',
          current_value: curr,
          proposed_value: Math.max(0, curr + delta),
        });
      }
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs.slice(0, 10) };
    }

    case 'trigger_product_intake_job': {
      matchedCount = 1;
      affectedCount = 1;
      diffs.push({
        id: 'new_intake_job',
        label: `Product Studio Intake (${String(p.processing_mode ?? 'free_local')})`,
        target_table: 'product_intake_jobs',
        column: 'status',
        current_value: null,
        proposed_value: 'queued',
      });
      return { matchedCount, affectedCount, skippedCount, diffs, sampleRows: diffs };
    }

    case 'send_proof_reminder_to_customer': {
      const orderIds = resolveTargetIds(p, 'order_ids', stepContext);
      matchedCount = orderIds.length;
      affectedCount = orderIds.length;
      return {
        matchedCount,
        affectedCount,
        skippedCount: 0,
        diffs: [],
        sampleRows: orderIds.slice(0, 10).map((id) => ({
          order_id: id,
          channel: p.channel ?? 'in_app',
          action: 'notify_proof_reminder',
        })),
      };
    }

    case 'escalate_ndr_alert':
    case 'send_support_sla_reminder': {
      const key = step.tool === 'escalate_ndr_alert' ? 'order_ids' : 'conversation_ids';
      const ids = resolveTargetIds(p, key, stepContext);
      matchedCount = ids.length;
      affectedCount = ids.length;
      return {
        matchedCount,
        affectedCount,
        skippedCount: 0,
        diffs: [],
        sampleRows: ids.slice(0, 10).map((id) => ({ id, action: step.tool })),
      };
    }

    case 'send_admin_notification':
    case 'send_telegram_summary':
    case 'send_email_digest': {
      matchedCount = 1;
      affectedCount = 1;
      return {
        matchedCount: 1,
        affectedCount: 1,
        skippedCount: 0,
        diffs: [],
        sampleRows: [{ channel: step.tool, title: p.title ?? p.subject ?? 'Summary' }],
      };
    }

    default:
      return { matchedCount: 0, affectedCount: 0, skippedCount: 0, diffs: [], sampleRows: [] };
  }
}

async function runDryRunSimulation(
  supabaseAdmin: SupabaseClient,
  recipe: ValidatedAutomationRecipe,
  actorRole: string,
): Promise<{
  matched_count: number;
  affected_count: number;
  skipped_count: number;
  diffs: DryRunDiffRow[];
  step_summaries: StepSummary[];
  blast_radius: {
    halt_for_approval: boolean;
    reason: string | null;
    affected_count: number;
    threshold: number;
  };
  simulated_at: string;
}> {
  const stepContext = new Map<string, StepContextEntry>();
  const allDiffs: DryRunDiffRow[] = [];
  const stepSummaries: StepSummary[] = [];

  let totalMatched = 0;
  let totalAffected = 0;
  let totalSkipped = 0;

  for (const step of recipe.steps) {
    const toolDef = AUTOMATION_TOOL_REGISTRY[step.tool];
    if (toolDef.operation === 'query') {
      const qRes = await simulateQueryStep(supabaseAdmin, step);
      stepContext.set(step.id, {
        ids: qRes.ids,
        rows: qRes.rows,
        reportData: qRes.reportData,
      });
      stepSummaries.push({
        step_id: step.id,
        tool: step.tool,
        operation: toolDef.operation,
        matched_count: qRes.rows.length,
        affected_count: 0,
        skipped_count: 0,
        sample_rows: qRes.rows.slice(0, 8),
        ...(qRes.reportData ? { report_data: qRes.reportData } : {}),
      });
    } else {
      const wRes = await simulateWriteOrNotifyStep(supabaseAdmin, step, stepContext);
      totalMatched += wRes.matchedCount;
      totalAffected += wRes.affectedCount;
      totalSkipped += wRes.skippedCount;
      allDiffs.push(...wRes.diffs);
      stepSummaries.push({
        step_id: step.id,
        tool: step.tool,
        operation: toolDef.operation,
        matched_count: wRes.matchedCount,
        affected_count: wRes.affectedCount,
        skipped_count: wRes.skippedCount,
        sample_rows: wRes.sampleRows,
      });
    }
  }

  const blast = evaluateBlastRadius(totalAffected, actorRole, recipe.approval_mode, false);

  return {
    matched_count: totalMatched,
    affected_count: totalAffected,
    skipped_count: totalSkipped,
    diffs: allDiffs.slice(0, 200),
    step_summaries: stepSummaries,
    blast_radius: {
      halt_for_approval: blast.haltForApproval,
      reason: blast.reason,
      affected_count: blast.affectedCount,
      threshold: blast.threshold,
    },
    simulated_at: new Date().toISOString(),
  };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const auth = await requireAdminStaff(req, ['super_admin', 'operations', 'catalog_manager', 'support']);
  if (!auth.ok) {
    return auth.response;
  }

  const { supabaseAdmin, actorId, role: actorRole } = auth;

  try {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return errorResponse('Invalid JSON request body.', 400);
    }

    const parsedReq = CompileDryRunRequestSchema.safeParse(rawBody);
    if (!parsedReq.success) {
      return errorResponse('Invalid compile/dry-run request payload.', 422, parsedReq.error.issues);
    }

    const { prompt, answers, name, recipe: rawRecipeInput, use_offline_compiler } = parsedReq.data;

    let candidateRecipe: unknown = rawRecipeInput;
    let usedFallback = false;
    let fallbackReason: string | null = null;

    if (!candidateRecipe && prompt) {
      const [collectionsRes, giftTagsRes] = await Promise.all([
        supabaseAdmin.from('collections').select('slug, title').eq('is_active', true),
        supabaseAdmin.from('gift_tags').select('slug, label').eq('is_active', true),
      ]);
      const collections = (collectionsRes.data ?? []) as Array<{ slug: string; title: string }>;
      const giftTags = (giftTagsRes.data ?? []) as Array<{ slug: string; label: string }>;

      const llmApiKey = (Deno.env.get('AI_LLM_API_KEY') ?? '').trim();
      const budget = await checkFinopsBudget(supabaseAdmin, PREFLIGHT_ESTIMATED_COMPILE_USD);

      if (!use_offline_compiler && llmApiKey && budget.allowed) {
        const allowedToolSpecs = Object.values(AUTOMATION_TOOL_REGISTRY)
          .filter((t) => (t.allowedRoles as readonly string[]).includes(actorRole))
          .map((t) => ({
            name: t.name,
            domain: t.domain,
            operation: t.operation,
            description: t.description,
          }));

        const systemPrompt = [
          'You are Giftology 2.0 Automation Recipe Compiler.',
          'Compile the user prompt + Q&A answers into a STRICT JSON AutomationRecipe:',
          '{ "version": 1, "name": string, "description": string, "trigger": { "type": "manual"|"schedule"|"event", "schedule_cron"?: string, "event_name"?: string, "timezone": "Asia/Kolkata" }, "approval_mode": "auto"|"super_admin_required", "steps": [{ "id": string, "tool": string, "params": object }] }',
          'RULES:',
          '1. Use ONLY tools from ALLOWED_TOOLS.',
          '2. Never emit raw SQL or stock_quantity.',
          '3. For adjust_variant_prices, ALWAYS set numeric min_price_floor >= 1 (INR).',
          '4. Chain query -> write steps using "use_matched_from_step": "<previous_step_id>".',
          `ALLOWED_TOOLS: ${JSON.stringify(allowedToolSpecs)}`,
          `LIVE_COLLECTIONS: ${JSON.stringify(collections)}`,
          `LIVE_GIFT_TAGS: ${JSON.stringify(giftTags)}`,
        ].join('\n');

        try {
          const startedAt = Date.now();
          const llmRes = await callCompileLlm(
            llmApiKey,
            systemPrompt,
            JSON.stringify({ prompt, answers, preferred_name: name }),
          );
          const latencyMs = Date.now() - startedAt;
          const llmParsed = extractJsonObject(llmRes.text);
          const checkValid = validateRecipeAgainstRegistry(llmParsed, actorRole);

          await recordAiUsage(supabaseAdmin, {
            featureDomain: 'admin_agent',
            actorId,
            modelId: llmRes.modelId,
            inputTokens: llmRes.inputTokens,
            outputTokens: llmRes.outputTokens,
            estimatedUsd: llmRes.estimatedUsd,
            latencyMs,
            metadata: { action: 'compile_automation', valid: checkValid.ok, actorRole },
          });

          if (checkValid.ok) {
            candidateRecipe = checkValid.recipe;
          } else {
            usedFallback = true;
            fallbackReason = `LLM recipe failed validation (${checkValid.errors[0] ?? 'invalid'}); used deterministic compiler.`;
          }
        } catch (err) {
          usedFallback = true;
          fallbackReason =
            err instanceof Error
              ? `LLM compile fallback (${err.message})`
              : 'LLM compile failed; used deterministic compiler.';
        }
      } else {
        usedFallback = true;
        fallbackReason = use_offline_compiler
          ? 'Offline deterministic compiler requested.'
          : !llmApiKey
            ? 'AI_LLM_API_KEY not configured; used deterministic compiler.'
            : 'Monthly FinOps AI budget cap reached; used deterministic compiler.';
      }

      if (!candidateRecipe) {
        candidateRecipe = buildDeterministicRecipe(prompt, answers, name, collections, giftTags);
      }
    }

    const validation = validateRecipeAgainstRegistry(candidateRecipe, actorRole);
    if (!validation.ok) {
      return errorResponse(
        validation.rbacDenied
          ? 'RBAC parity check denied one or more tools for your role.'
          : 'Automation recipe validation failed.',
        validation.status,
        { errors: validation.errors, rbac_denied: validation.rbacDenied },
      );
    }

    const preview = await runDryRunSimulation(supabaseAdmin, validation.recipe, actorRole);

    return jsonResponse({
      recipe: validation.recipe,
      preview,
      used_fallback: usedFallback,
      fallback_reason: fallbackReason,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
