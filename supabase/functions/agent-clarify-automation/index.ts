import { z } from 'npm:zod@3.24.2';
import { checkFinopsBudget, recordAiUsage, requireAdminStaff } from '../_shared/aiFinops.ts';
import { ALLOWLISTED_TOOL_NAMES, AUTOMATION_TOOL_REGISTRY } from '../_shared/automationRegistry.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';

const PREFLIGHT_ESTIMATED_CLARIFY_USD = 0.002;

const ClarifyRequestSchema = z.object({
  prompt: z.string().trim().min(3, 'Prompt must be at least 3 characters.').max(2000),
  round: z.number().int().min(1).max(5).default(1),
  previous_answers: z.record(z.unknown()).default({}),
  use_offline_template: z.boolean().default(false),
});

const QuestionOptionSchema = z.object({
  value: z.string().trim().min(1).max(160),
  label: z.string().trim().min(1).max(160),
});

const ClarificationQuestionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(2).max(240),
  type: z.enum(['single_select', 'multi_select', 'number_input', 'schedule_picker', 'toggle']),
  required: z.boolean().default(true),
  help_text: z.string().trim().max(300).optional(),
  options: z.array(QuestionOptionSchema).max(20).optional(),
  default_value: z.unknown().optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  unit: z.string().trim().max(40).optional(),
});

const ClarifyLlmOutputSchema = z.object({
  questions: z.array(ClarificationQuestionSchema).min(3).max(6),
  needs_followup: z.boolean().default(false),
  followup_hint: z.string().trim().max(240).nullable().optional(),
  intent_summary: z.string().trim().min(4).max(320),
  suggested_name: z.string().trim().min(3).max(120),
});

type ClarificationQuestion = z.infer<typeof ClarificationQuestionSchema>;
type ClarifyLlmOutput = z.infer<typeof ClarifyLlmOutputSchema>;

interface TaxonomyContext {
  categories: Array<{ id: string; name: string; slug: string }>;
  collections: Array<{ id: string; title: string; slug: string; collection_type: string }>;
  giftTags: Array<{ slug: string; label: string; group_type: string }>;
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

async function callClarifyLlm(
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
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nUSER REQUEST:\n${userPrompt}` }] }],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
        },
      }),
    });
    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`Gemini clarify call failed (${res.status}): ${rawText.slice(0, 300)}`);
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
      temperature: 0.25,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`OpenAI-compatible clarify call failed (${res.status}): ${rawText.slice(0, 300)}`);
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

function buildDeterministicClarification(
  prompt: string,
  round: number,
  taxonomy: TaxonomyContext,
): ClarifyLlmOutput {
  const lower = prompt.toLowerCase();

  const collectionOptions =
    taxonomy.collections.length > 0
      ? taxonomy.collections.slice(0, 12).map((c) => ({ value: c.slug, label: c.title }))
      : [{ value: 'all', label: 'All Active Collections' }];

  const categoryOptions =
    taxonomy.categories.length > 0
      ? taxonomy.categories.slice(0, 12).map((c) => ({ value: c.slug, label: c.name }))
      : [{ value: 'all', label: 'All Categories' }];

  const tagOptions =
    taxonomy.giftTags.length > 0
      ? taxonomy.giftTags.slice(0, 16).map((t) => ({ value: t.slug, label: `${t.label} (${t.group_type})` }))
      : [
          { value: 'birthday', label: 'Birthday (occasion)' },
          { value: 'anniversary', label: 'Anniversary (occasion)' },
          { value: 'luxury', label: 'Luxury (interest)' },
        ];

  const scheduleQuestion: ClarificationQuestion = {
    id: 'schedule_cron',
    label: 'When should this automation run (IST)?',
    type: 'schedule_picker',
    required: true,
    help_text: 'Choose manual run-once or an Asia/Kolkata recurring cron cadence.',
    options: [
      { value: 'manual', label: 'Run once manually after preview' },
      { value: '0 21 * * *', label: 'Daily at 9:00 PM IST' },
      { value: '0 10 * * *', label: 'Daily at 10:00 AM IST' },
      { value: '0 10 * * 1', label: 'Every Monday at 10:00 AM IST' },
      { value: '*/30 * * * *', label: 'Every 30 minutes' },
    ],
    default_value: lower.includes('9 pm') || lower.includes('daily') ? '0 21 * * *' : 'manual',
  };

  // 1. Slow-mover discount / pricing rule
  if (
    lower.includes('discount') ||
    lower.includes('slow') ||
    lower.includes('price') ||
    lower.includes('markdown') ||
    lower.includes('clearance')
  ) {
    return {
      intent_summary: 'Identify slow-moving or target variants and apply a floored INR price adjustment.',
      suggested_name: 'Slow-Mover Price Markdown Rule',
      needs_followup: round < 2 && !lower.includes('floor'),
      followup_hint: round < 2 ? 'Confirm target collection and minimum INR floor before dry-run.' : null,
      questions: [
        {
          id: 'target_collection',
          label: 'Which collection should be targeted?',
          type: 'single_select',
          required: false,
          options: [{ value: 'all', label: 'All Catalog Products' }, ...collectionOptions],
          default_value: taxonomy.collections[0]?.slug ?? 'all',
        },
        {
          id: 'slow_mover_days',
          label: 'Lookback window for slow-mover velocity (days)',
          type: 'number_input',
          required: true,
          min: 7,
          max: 365,
          unit: 'days',
          default_value: 45,
        },
        {
          id: 'discount_pct',
          label: 'Discount percentage to apply (%)',
          type: 'number_input',
          required: true,
          min: 1,
          max: 60,
          unit: '%',
          default_value: 15,
        },
        {
          id: 'min_price_floor',
          label: 'Strict minimum price floor (INR)',
          type: 'number_input',
          required: true,
          min: 1,
          max: 100000,
          unit: 'INR',
          help_text: 'No variant price will drop below this INR floor.',
          default_value: 299,
        },
        {
          id: 'set_compare_at_to_previous',
          label: 'Show original price as compare-at strikethrough?',
          type: 'toggle',
          required: false,
          default_value: true,
        },
        scheduleQuestion,
      ],
    };
  }

  // 2. Seasonal pause / collection availability toggle
  if (
    lower.includes('pause') ||
    lower.includes('seasonal') ||
    lower.includes('collection') ||
    lower.includes('diwali') ||
    lower.includes('valentine') ||
    lower.includes('rakhi') ||
    lower.includes('unavailable')
  ) {
    const matchingCol = taxonomy.collections.find((c) => lower.includes(c.slug) || lower.includes(c.title.toLowerCase()));
    return {
      intent_summary: 'Toggle variant availability or status for a seasonal/curated collection.',
      suggested_name: matchingCol ? `Toggle ${matchingCol.title}` : 'Seasonal Collection Availability Rule',
      needs_followup: false,
      followup_hint: null,
      questions: [
        {
          id: 'target_collection',
          label: 'Which collection should be updated?',
          type: 'single_select',
          required: true,
          options: collectionOptions,
          default_value: matchingCol?.slug ?? taxonomy.collections[0]?.slug ?? 'all',
        },
        {
          id: 'availability_action',
          label: 'Availability action',
          type: 'single_select',
          required: true,
          options: [
            { value: 'pause', label: 'Pause variants (set is_available = false)' },
            { value: 'activate', label: 'Activate variants (set is_available = true)' },
          ],
          default_value: lower.includes('activate') || lower.includes('resume') ? 'activate' : 'pause',
        },
        {
          id: 'require_super_admin',
          label: 'Require Super Admin approval before committing?',
          type: 'toggle',
          required: false,
          default_value: false,
        },
        scheduleQuestion,
      ],
    };
  }

  // 3. Gift Finder auto-tagging
  if (lower.includes('tag') || lower.includes('gift finder') || lower.includes('occasion')) {
    return {
      intent_summary: 'Find untagged or targeted products and assign live Gift Finder tags.',
      suggested_name: 'Gift Finder Auto-Tagging Rule',
      needs_followup: false,
      followup_hint: null,
      questions: [
        {
          id: 'target_category',
          label: 'Filter by product category (optional)',
          type: 'single_select',
          required: false,
          options: [{ value: 'all', label: 'All Categories' }, ...categoryOptions],
          default_value: 'all',
        },
        {
          id: 'only_missing_tags',
          label: 'Only target products currently missing Gift Finder tags?',
          type: 'toggle',
          required: false,
          default_value: true,
        },
        {
          id: 'tag_slugs',
          label: 'Select Gift Finder tags to assign',
          type: 'multi_select',
          required: true,
          options: tagOptions,
          default_value: tagOptions.slice(0, 2).map((o) => o.value),
        },
        {
          id: 'relevance_weight',
          label: 'Relevance weight (1-100)',
          type: 'number_input',
          required: true,
          min: 1,
          max: 100,
          default_value: 8,
        },
      ],
    };
  }

  // 4. Daily 9 PM / KPI / Digest / Summary
  if (
    lower.includes('digest') ||
    lower.includes('kpi') ||
    lower.includes('report') ||
    lower.includes('summary') ||
    lower.includes('telegram') ||
    lower.includes('9 pm') ||
    lower.includes('daily')
  ) {
    return {
      intent_summary: 'Aggregate store KPIs (sales, Gift Finder funnel, support) and send a scheduled summary.',
      suggested_name: 'Daily 9 PM IST Executive Digest',
      needs_followup: false,
      followup_hint: null,
      questions: [
        {
          id: 'report_scope',
          label: 'Which KPI metrics should be included?',
          type: 'multi_select',
          required: true,
          options: [
            { value: 'sales', label: 'Sales Revenue, Orders & AOV' },
            { value: 'gift_finder', label: 'Gift Finder Attribution Funnel' },
            { value: 'support', label: 'Support Escalations & SLA Health' },
          ],
          default_value: ['sales', 'gift_finder', 'support'],
        },
        {
          id: 'lookback_days',
          label: 'Lookback window (days)',
          type: 'number_input',
          required: true,
          min: 1,
          max: 90,
          unit: 'days',
          default_value: 1,
        },
        {
          id: 'delivery_channel',
          label: 'Where should the digest be sent?',
          type: 'single_select',
          required: true,
          options: [
            { value: 'telegram_and_in_app', label: 'Telegram Summary + In-App Notification' },
            { value: 'telegram', label: 'Telegram Summary Only' },
            { value: 'in_app', label: 'In-App Admin Notification Only' },
            { value: 'email', label: 'Operations Email Digest' },
          ],
          default_value: 'telegram_and_in_app',
        },
        {
          ...scheduleQuestion,
          default_value: '0 21 * * *',
        },
      ],
    };
  }

  // 5. SEO enrichment
  if (lower.includes('seo') || lower.includes('meta') || lower.includes('description')) {
    return {
      intent_summary: 'Locate products missing SEO metadata and enrich SEO titles, descriptions, and tags via FinOps-gated AI.',
      suggested_name: 'Missing SEO & Gift Tags AI Fill',
      needs_followup: false,
      followup_hint: null,
      questions: [
        {
          id: 'target_category',
          label: 'Which category should be scanned for missing SEO?',
          type: 'single_select',
          required: false,
          options: [{ value: 'all', label: 'All Active Products' }, ...categoryOptions],
          default_value: 'all',
        },
        {
          id: 'overwrite_existing',
          label: 'Overwrite products that already have SEO title/description?',
          type: 'toggle',
          required: false,
          default_value: false,
        },
        {
          id: 'max_items',
          label: 'Maximum products to enrich per run',
          type: 'number_input',
          required: true,
          min: 1,
          max: 50,
          unit: 'products',
          default_value: 20,
        },
        scheduleQuestion,
      ],
    };
  }

  // 6. Orders / Proofs / NDR / Support / Reviews
  if (
    lower.includes('order') ||
    lower.includes('proof') ||
    lower.includes('ndr') ||
    lower.includes('support') ||
    lower.includes('sla') ||
    lower.includes('review') ||
    lower.includes('spam')
  ) {
    return {
      intent_summary: 'Monitor orders, personalization proofs, NDR shipments, or support/review queues and alert or tag matches.',
      suggested_name: 'Operations Triage & Alert Rule',
      needs_followup: false,
      followup_hint: null,
      questions: [
        {
          id: 'ops_domain',
          label: 'Which operational queue should this rule inspect?',
          type: 'single_select',
          required: true,
          options: [
            { value: 'pending_proofs', label: 'Pending Personalization Proofs' },
            { value: 'ndr_orders', label: 'NDR / Stuck Shipments' },
            { value: 'support_sla', label: 'Open Support Escalations (SLA)' },
            { value: 'pending_reviews', label: 'Pending / Low-Rated Reviews' },
          ],
          default_value: lower.includes('ndr')
            ? 'ndr_orders'
            : lower.includes('support') || lower.includes('sla')
              ? 'support_sla'
              : lower.includes('review') || lower.includes('spam')
                ? 'pending_reviews'
                : 'pending_proofs',
        },
        {
          id: 'threshold_hours',
          label: 'Age threshold before triggering action (hours)',
          type: 'number_input',
          required: true,
          min: 1,
          max: 720,
          unit: 'hours',
          default_value: 24,
        },
        {
          id: 'notify_telegram',
          label: 'Send summary alert to Telegram Admin?',
          type: 'toggle',
          required: false,
          default_value: true,
        },
        scheduleQuestion,
      ],
    };
  }

  // 7. Generic ops rule fallback
  return {
    intent_summary: 'Compile a safe allowlisted Giftology automation rule with preview and blast-radius protection.',
    suggested_name: 'Custom Store Automation Rule',
    needs_followup: round < 2,
    followup_hint: round < 2 ? 'Select the target domain and cadence to compile the dry-run.' : null,
    questions: [
      {
        id: 'automation_goal',
        label: 'Primary automation workflow',
        type: 'single_select',
        required: true,
        options: [
          { value: 'catalog_seo', label: 'Catalog SEO & Gift Finder Tagging' },
          { value: 'pricing_markdown', label: 'Slow-Mover Price Adjustment' },
          { value: 'ops_digest', label: 'KPI & Operations Telegram Digest' },
          { value: 'orders_triage', label: 'Pending Proofs & NDR Triage' },
        ],
        default_value: 'ops_digest',
      },
      {
        id: 'target_collection',
        label: 'Optional collection scope',
        type: 'single_select',
        required: false,
        options: [{ value: 'all', label: 'All Collections' }, ...collectionOptions],
        default_value: 'all',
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

    const parsedReq = ClarifyRequestSchema.safeParse(rawBody);
    if (!parsedReq.success) {
      return errorResponse('Invalid clarification request payload.', 422, parsedReq.error.issues);
    }

    const { prompt, round, previous_answers, use_offline_template } = parsedReq.data;

    const [categoriesRes, collectionsRes, giftTagsRes] = await Promise.all([
      supabaseAdmin
        .from('categories')
        .select('id, name, slug')
        .eq('is_active', true)
        .order('sort_order'),
      supabaseAdmin
        .from('collections')
        .select('id, title, slug, collection_type')
        .eq('is_active', true)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('gift_tags')
        .select('slug, label, group_type')
        .eq('is_active', true)
        .order('sort_order'),
    ]);

    if (categoriesRes.error) return errorResponse(categoriesRes.error.message, 500);
    if (collectionsRes.error) return errorResponse(collectionsRes.error.message, 500);
    if (giftTagsRes.error) return errorResponse(giftTagsRes.error.message, 500);

    const taxonomy: TaxonomyContext = {
      categories: (categoriesRes.data ?? []) as TaxonomyContext['categories'],
      collections: (collectionsRes.data ?? []) as TaxonomyContext['collections'],
      giftTags: (giftTagsRes.data ?? []) as TaxonomyContext['giftTags'],
    };

    const llmApiKey = (Deno.env.get('AI_LLM_API_KEY') ?? '').trim();
    const budget = await checkFinopsBudget(supabaseAdmin, PREFLIGHT_ESTIMATED_CLARIFY_USD);

    let result: ClarifyLlmOutput | null = null;
    let usedFallback = false;
    let fallbackReason: string | null = null;

    if (!use_offline_template && llmApiKey && budget.allowed) {
      const allowedToolsForRole = ALLOWLISTED_TOOL_NAMES.filter((name) =>
        (AUTOMATION_TOOL_REGISTRY[name].allowedRoles as readonly string[]).includes(actorRole),
      );

      const systemPrompt = [
        'You are Giftology 2.0 Admin Automation Architect.',
        'Generate 3 to 6 concise, structured clarification questions so an operator can unambiguously compile a safe automation recipe.',
        'Return STRICT JSON ONLY with keys: questions, needs_followup, followup_hint, intent_summary, suggested_name.',
        'Allowed question types: single_select, multi_select, number_input, schedule_picker, toggle.',
        'NEVER mention raw SQL, database tables, or stock quantities (Always-Available inventory policy).',
        round >= 2
          ? 'This is the final clarification pass (round >= 2): you MUST set "needs_followup": false and "followup_hint": null.'
          : 'Set "needs_followup": true ONLY if critical parameters remain ambiguous; max 1 follow-up pass.',
        `ACTOR_ROLE: ${actorRole}`,
        `ALLOWED_TOOLS_FOR_ROLE: ${JSON.stringify(allowedToolsForRole)}`,
        `LIVE_TENANT_TAXONOMY: ${JSON.stringify(taxonomy)}`,
      ].join('\n');

      const userPayload = JSON.stringify({
        prompt,
        round,
        previous_answers,
      });

      try {
        const startedAt = Date.now();
        const llmRes = await callClarifyLlm(llmApiKey, systemPrompt, userPayload);
        const latencyMs = Date.now() - startedAt;

        const candidate = extractJsonObject(llmRes.text);
        const validated = ClarifyLlmOutputSchema.safeParse(candidate);
        if (validated.success) {
          result = validated.data;
          await recordAiUsage(supabaseAdmin, {
            featureDomain: 'admin_agent',
            actorId,
            modelId: llmRes.modelId,
            inputTokens: llmRes.inputTokens,
            outputTokens: llmRes.outputTokens,
            estimatedUsd: llmRes.estimatedUsd,
            latencyMs,
            metadata: { action: 'clarify_automation', round, actorRole },
          });
        } else {
          usedFallback = true;
          fallbackReason = 'LLM output failed schema validation; used deterministic template.';
        }
      } catch (err) {
        usedFallback = true;
        fallbackReason =
          err instanceof Error ? `LLM fallback (${err.message})` : 'LLM call failed; used deterministic template.';
      }
    } else {
      usedFallback = true;
      if (use_offline_template) {
        fallbackReason = 'Offline deterministic template requested.';
      } else if (!llmApiKey) {
        fallbackReason = 'AI_LLM_API_KEY not configured; used deterministic template.';
      } else if (!budget.allowed) {
        fallbackReason = 'Monthly FinOps AI budget cap reached; used deterministic template.';
      }
    }

    if (!result) {
      result = buildDeterministicClarification(prompt, round, taxonomy);
    }

    const finalNeedsFollowup = round >= 2 ? false : result.needs_followup;
    const finalFollowupHint = round >= 2 ? null : (result.followup_hint ?? null);

    return jsonResponse({
      questions: result.questions,
      needs_followup: finalNeedsFollowup,
      followup_hint: finalFollowupHint,
      intent_summary: result.intent_summary,
      suggested_name: result.suggested_name,
      used_fallback: usedFallback,
      fallback_reason: fallbackReason,
      round,
      actor_role: actorRole,
      taxonomy_summary: {
        categories_count: taxonomy.categories.length,
        collections_count: taxonomy.collections.length,
        gift_tags_count: taxonomy.giftTags.length,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(message, 500);
  }
});
