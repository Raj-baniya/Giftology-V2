import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { checkFinopsBudget, recordAiUsage, requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';
import {
  extractJsonFromModelText,
  reconcileVisionOutputWithTaxonomy,
  visionScannerRawSchema,
  type KnownPriceMeta,
  type LiveTaxonomy,
} from '../_shared/visionSchema.ts';

interface VisionScanRequest {
  intake_item_id?: string;
  image_urls?: string[];
  known_price_meta?: KnownPriceMeta;
  source_hint?: string;
}

interface EncodedImage {
  mimeType: string;
  base64: string;
}

interface LlmVisionResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}

const PREFLIGHT_ESTIMATED_VISION_USD = 0.005;

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function inferMimeType(pathOrUrl: string, bytes?: Uint8Array): string {
  if (bytes && bytes.length >= 12) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
  }
  const lower = pathOrUrl.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function extractBucketAndPath(urlOrPath: string): { bucket: string; objectPath: string } | null {
  const publicMatch = urlOrPath.match(/\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
  if (publicMatch?.[1] && publicMatch?.[2]) {
    return { bucket: publicMatch[1], objectPath: decodeURIComponent(publicMatch[2]) };
  }
  const cleaned = urlOrPath.replace(/^\/+/, '');
  if (cleaned.startsWith('catalog-media/')) {
    return { bucket: 'catalog-media', objectPath: cleaned.slice('catalog-media/'.length) };
  }
  if (cleaned.startsWith('intake-raw/')) {
    return { bucket: 'intake-raw', objectPath: cleaned.slice('intake-raw/'.length) };
  }
  if (!urlOrPath.startsWith('http://') && !urlOrPath.startsWith('https://')) {
    return { bucket: 'intake-raw', objectPath: cleaned };
  }
  return null;
}

async function loadEncodedImage(
  supabaseAdmin: SupabaseClient,
  urlOrPath: string,
): Promise<EncodedImage> {
  const storageRef = extractBucketAndPath(urlOrPath);
  if (storageRef) {
    const { data, error } = await supabaseAdmin.storage
      .from(storageRef.bucket)
      .download(storageRef.objectPath);
    if (!error && data) {
      const bytes = new Uint8Array(await data.arrayBuffer());
      return {
        mimeType: inferMimeType(storageRef.objectPath, bytes),
        base64: uint8ArrayToBase64(bytes),
      };
    }
  }

  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    const res = await fetch(urlOrPath);
    if (!res.ok) {
      throw new Error(`Failed to fetch product image (${res.status}).`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return {
      mimeType: inferMimeType(urlOrPath, bytes),
      base64: uint8ArrayToBase64(bytes),
    };
  }

  throw new Error(`Unable to load image from "${urlOrPath}".`);
}

function buildVisionSystemPrompt(taxonomy: LiveTaxonomy, sourceHint?: string): string {
  const taxonomyPayload = {
    categories: taxonomy.categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
    subcategories: taxonomy.subcategories.map((s) => ({
      id: s.id,
      category_id: s.category_id,
      name: s.name,
      slug: s.slug,
    })),
    gift_tags: taxonomy.giftTags.map((t) => ({
      slug: t.slug,
      label: t.label,
      group_type: t.group_type,
    })),
    collections: taxonomy.collections.map((c) => ({ slug: c.slug, title: c.title })),
  };

  return [
    'You are Giftology 2.0 Merchandising & Vision AI for an Indian editorial D2C gifting brand.',
    'Analyze the provided 4:5 studio product photo(s) and return STRICT JSON only (no markdown, no extra prose).',
    '',
    'NON-NEGOTIABLE GUARDRAILS:',
    '1. ZERO-GUESSING PRICE POLICY: NEVER guess, estimate, infer, or invent any INR price or compare_at_price. Always set variant "price": null and "compare_at_price": null.',
    '2. ALWAYS-AVAILABLE INVENTORY: Never ask for or output stock quantities.',
    '3. LIVE TAXONOMY LOCK: You MUST choose "category_id" strictly from LIVE_TAXONOMY.categories[].id. You MUST choose "subcategory_id" strictly from LIVE_TAXONOMY.subcategories[].id whose category_id matches your chosen category_id (or null if none fits). You MUST choose "gift_tag_slugs" strictly from LIVE_TAXONOMY.gift_tags[].slug with integer relevance_weight between 1 and 10. You MUST choose "suggested_collection_slugs" strictly from LIVE_TAXONOMY.collections[].slug.',
    '4. EDITORIAL TONE: Warm, tactile, modern Indian luxury gifting copy (concise, concrete materials & gifting use cases).',
    '',
    'REQUIRED JSON SCHEMA:',
    '{',
    '  "title": string,',
    '  "slug": string (kebab-case),',
    '  "category_id": string (exact UUID from LIVE_TAXONOMY.categories),',
    '  "subcategory_id": string | null (exact UUID from LIVE_TAXONOMY.subcategories or null),',
    '  "short_description": string (1-2 sentences, <= 200 chars),',
    '  "long_description": string (2-4 rich editorial sentences),',
    '  "bullet_points": string[] (3-5 concise material/gifting highlights),',
    '  "gift_tag_slugs": Array<{ "slug": string, "relevance_weight": number (integer 1..10) }>,',
    '  "suggested_collection_slugs": string[],',
    '  "is_personalizable": boolean,',
    '  "personalization_schema": { "enabled": boolean, "supports_text": boolean, "text_label"?: string, "max_text_characters"?: number, "engraving_style"?: "laser_wood"|"gold_foil"|"brass_etch"|"linen_stamp", "supports_photo": boolean, "photo_aspect_ratio"?: "1:1"|"4:5", "supports_gift_note": boolean, "max_note_characters"?: number },',
    '  "is_hamper_eligible": boolean,',
    '  "dimensions_care": { "dimensions"?: string, "materials"?: string[], "care_instructions"?: string, "gift_box_included"?: boolean },',
    '  "variants": Array<{ "label": string, "attributes": object, "price": null, "compare_at_price": null, "sku": string | null, "weight_grams": number | null }>,',
    '  "seo_title": string (<= 65 chars),',
    '  "seo_description": string (<= 155 chars),',
    '  "confidence_score": number (0..1)',
    '}',
    '',
    sourceHint ? `SOURCE_ASSET_HINT: ${sourceHint}` : '',
    `LIVE_TAXONOMY: ${JSON.stringify(taxonomyPayload)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function estimateLlmUsd(
  isGemini: boolean,
  inputTokens: number,
  outputTokens: number,
): number {
  // Conservative per-token rates (Gemini 2.5 Flash / GPT-4o-mini tier)
  const inputRatePer1M = isGemini ? 0.15 : 0.15;
  const outputRatePer1M = isGemini ? 0.6 : 0.6;
  const usd = (inputTokens * inputRatePer1M + outputTokens * outputRatePer1M) / 1_000_000;
  return Math.max(0.0001, Math.round(usd * 1_000_000) / 1_000_000);
}

async function callGeminiVision(
  apiKey: string,
  modelId: string,
  prompt: string,
  images: EncodedImage[],
): Promise<LlmVisionResponse> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64,
      },
    });
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    }),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini Vision API failed (${res.status}): ${rawText.slice(0, 400)}`);
  }

  const parsed = JSON.parse(rawText) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
    };
  };

  const text = (parsed.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini Vision API returned empty content.');
  }

  const inputTokens = Number(parsed.usageMetadata?.promptTokenCount ?? 0);
  const outputTokens = Number(parsed.usageMetadata?.candidatesTokenCount ?? 0);

  return {
    text,
    inputTokens,
    outputTokens,
    estimatedUsd: estimateLlmUsd(true, inputTokens, outputTokens),
  };
}

async function callOpenAiCompatibleVision(
  apiKey: string,
  baseUrl: string,
  modelId: string,
  prompt: string,
  images: EncodedImage[],
): Promise<LlmVisionResponse> {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const userContent: Array<Record<string, unknown>> = [
    {
      type: 'text',
      text: 'Inspect these product studio image(s) and return the strict Giftology catalog JSON object.',
    },
    ...images.map((img) => ({
      type: 'image_url',
      image_url: {
        url: `data:${img.mimeType};base64,${img.base64}`,
        detail: 'high',
      },
    })),
  ];

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelId,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: prompt },
        { role: 'user', content: userContent },
      ],
    }),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`Vision LLM API failed (${res.status}): ${rawText.slice(0, 400)}`);
  }

  const parsed = JSON.parse(rawText) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const text = (parsed.choices?.[0]?.message?.content ?? '').trim();
  if (!text) {
    throw new Error('Vision LLM API returned empty message content.');
  }

  const inputTokens = Number(parsed.usage?.prompt_tokens ?? 0);
  const outputTokens = Number(parsed.usage?.completion_tokens ?? 0);

  return {
    text,
    inputTokens,
    outputTokens,
    estimatedUsd: estimateLlmUsd(false, inputTokens, outputTokens),
  };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCors(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405);
  }

  const auth = await requireAdminStaff(req, ['super_admin', 'catalog_manager']);
  if (!auth.ok) {
    return auth.response;
  }

  const { supabaseAdmin, actorId } = auth;

  try {
    const llmApiKey = (Deno.env.get('AI_LLM_API_KEY') ?? '').trim();
    if (!llmApiKey) {
      return errorResponse(
        'AI_LLM_API_KEY secret is not configured in Edge Function environment.',
        503,
        { code: 'MISSING_AI_LLM_API_KEY' },
      );
    }

    let body: VisionScanRequest;
    try {
      body = (await req.json()) as VisionScanRequest;
    } catch {
      return errorResponse('Invalid JSON request body.', 400);
    }

    const intakeItemId =
      typeof body?.intake_item_id === 'string' ? body.intake_item_id.trim() : '';
    if (!intakeItemId) {
      return errorResponse('intake_item_id is required.', 400);
    }

    const budget = await checkFinopsBudget(supabaseAdmin, PREFLIGHT_ESTIMATED_VISION_USD);
    if (!budget.allowed) {
      return errorResponse(
        `Monthly AI FinOps budget cap reached ($${budget.spentUsd.toFixed(2)} / $${budget.monthlyCapUsd.toFixed(2)} USD).`,
        429,
        { code: 'FINOPS_BUDGET_EXCEEDED', budget },
      );
    }

    const { data: intakeItem, error: itemError } = await supabaseAdmin
      .from('product_intake_items')
      .select(
        'id, job_id, raw_storage_paths, studio_image_urls, base_price, compare_at_price, sku, weight_grams',
      )
      .eq('id', intakeItemId)
      .maybeSingle();

    if (itemError) {
      return errorResponse(itemError.message, 500);
    }

    if (!intakeItem) {
      return errorResponse('Intake item not found.', 404);
    }

    const candidateImages =
      Array.isArray(body.image_urls) && body.image_urls.length > 0
        ? body.image_urls
        : Array.isArray(intakeItem.studio_image_urls) && intakeItem.studio_image_urls.length > 0
          ? intakeItem.studio_image_urls
          : Array.isArray(intakeItem.raw_storage_paths)
            ? intakeItem.raw_storage_paths
            : [];

    const imageRefs = candidateImages
      .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      .slice(0, 3);

    if (imageRefs.length === 0) {
      return errorResponse(
        'No studio_image_urls or raw_storage_paths available on intake item for vision scanning.',
        400,
      );
    }

    const [categoriesRes, subcategoriesRes, tagsRes, collectionsRes, encodedImages] =
      await Promise.all([
        supabaseAdmin
          .from('categories')
          .select('id, name, slug, is_active')
          .eq('is_active', true)
          .order('sort_order'),
        supabaseAdmin
          .from('subcategories')
          .select('id, category_id, name, slug, is_active')
          .eq('is_active', true)
          .order('sort_order'),
        supabaseAdmin
          .from('gift_tags')
          .select('id, slug, label, group_type, is_active')
          .eq('is_active', true)
          .order('sort_order'),
        supabaseAdmin
          .from('collections')
          .select('id, slug, title, is_active')
          .eq('is_active', true),
        Promise.all(imageRefs.map((ref) => loadEncodedImage(supabaseAdmin, ref))),
      ]);

    if (categoriesRes.error) return errorResponse(categoriesRes.error.message, 500);
    if (subcategoriesRes.error) return errorResponse(subcategoriesRes.error.message, 500);
    if (tagsRes.error) return errorResponse(tagsRes.error.message, 500);
    if (collectionsRes.error) return errorResponse(collectionsRes.error.message, 500);

    const liveTaxonomy: LiveTaxonomy = {
      categories: categoriesRes.data ?? [],
      subcategories: subcategoriesRes.data ?? [],
      giftTags: tagsRes.data ?? [],
      collections: collectionsRes.data ?? [],
    };

    const provider = (Deno.env.get('AI_LLM_PROVIDER') ?? '').trim().toLowerCase();
    const baseUrl = (Deno.env.get('AI_LLM_BASE_URL') ?? '').trim();
    const isGemini =
      provider === 'gemini' || (!provider && !baseUrl && llmApiKey.startsWith('AIza'));
    const modelId =
      (Deno.env.get('AI_LLM_MODEL') ?? '').trim() ||
      (isGemini ? 'gemini-2.5-flash' : 'gpt-4o-mini');
    const openAiBaseUrl = baseUrl || 'https://api.openai.com/v1';

    const prompt = buildVisionSystemPrompt(liveTaxonomy, body.source_hint);
    const startedAt = Date.now();

    const llmResult = isGemini
      ? await callGeminiVision(llmApiKey, modelId, prompt, encodedImages)
      : await callOpenAiCompatibleVision(
          llmApiKey,
          openAiBaseUrl,
          modelId,
          prompt,
          encodedImages,
        );

    const latencyMs = Date.now() - startedAt;

    await recordAiUsage(supabaseAdmin, {
      featureDomain: 'vision_scanner',
      actorId,
      modelId,
      inputTokens: llmResult.inputTokens,
      outputTokens: llmResult.outputTokens,
      estimatedUsd: llmResult.estimatedUsd,
      latencyMs,
      metadata: {
        intake_item_id: intakeItem.id,
        job_id: intakeItem.job_id,
        images_scanned: encodedImages.length,
        provider: isGemini ? 'gemini' : 'openai_compatible',
      },
    });

    let rawJson: unknown;
    try {
      rawJson = extractJsonFromModelText(llmResult.text);
    } catch {
      return errorResponse('Vision model did not return valid JSON.', 502, {
        code: 'INVALID_VISION_JSON',
      });
    }

    const parsedRaw = visionScannerRawSchema.safeParse(rawJson);
    if (!parsedRaw.success) {
      return errorResponse('Vision model JSON failed strict Zod validation.', 502, {
        code: 'INVALID_VISION_SCHEMA',
        issues: parsedRaw.error.flatten(),
      });
    }

    const resolvedKnownPriceMeta: KnownPriceMeta = {
      price:
        body.known_price_meta?.price !== undefined
          ? body.known_price_meta.price
          : intakeItem.base_price !== null && intakeItem.base_price !== undefined
            ? Number(intakeItem.base_price)
            : null,
      compare_at_price:
        body.known_price_meta?.compare_at_price !== undefined
          ? body.known_price_meta.compare_at_price
          : intakeItem.compare_at_price !== null && intakeItem.compare_at_price !== undefined
            ? Number(intakeItem.compare_at_price)
            : null,
      sku: body.known_price_meta?.sku ?? intakeItem.sku ?? null,
      weight_grams: body.known_price_meta?.weight_grams ?? intakeItem.weight_grams ?? null,
      source:
        body.known_price_meta?.source ??
        (intakeItem.base_price !== null && intakeItem.base_price !== undefined
          ? 'intake_preflight'
          : null),
    };

    const reconciled = reconcileVisionOutputWithTaxonomy(
      parsedRaw.data,
      liveTaxonomy,
      resolvedKnownPriceMeta,
    );

    const baseUpdatePayload = {
      title: reconciled.title,
      slug: reconciled.slug,
      short_description: reconciled.short_description,
      long_description: reconciled.long_description,
      bullet_points: reconciled.bullet_points,
      base_price: reconciled.base_price,
      compare_at_price: reconciled.compare_at_price,
      category_id: reconciled.category_id,
      subcategory_id: reconciled.subcategory_id,
      suggested_tag_slugs: reconciled.suggested_tag_slugs,
      suggested_collection_slugs: reconciled.suggested_collection_slugs,
      is_personalizable: reconciled.is_personalizable,
      personalization_schema: reconciled.personalization_schema,
      is_hamper_eligible: reconciled.is_hamper_eligible,
      dimensions_care: reconciled.dimensions_care,
      variants: reconciled.variants,
      seo_title: reconciled.seo_title,
      seo_description: reconciled.seo_description,
      review_status: reconciled.review_status,
      updated_at: new Date().toISOString(),
    };

    let updateRes = await supabaseAdmin
      .from('product_intake_items')
      .update({
        ...baseUpdatePayload,
        missing_required_fields: reconciled.missing_required_fields,
        confidence_score: reconciled.confidence_score,
      })
      .eq('id', intakeItem.id)
      .select('*')
      .single();

    // Defensive fallback if 0013 columns are not yet migrated in a local environment
    if (updateRes.error?.code === '42703') {
      updateRes = await supabaseAdmin
        .from('product_intake_items')
        .update(baseUpdatePayload)
        .eq('id', intakeItem.id)
        .select('*')
        .single();
    }

    if (updateRes.error) {
      return errorResponse(updateRes.error.message, 500);
    }

    return jsonResponse(
      {
        item: {
          ...updateRes.data,
          missing_required_fields:
            updateRes.data.missing_required_fields ?? reconciled.missing_required_fields,
          confidence_score: updateRes.data.confidence_score ?? reconciled.confidence_score,
        },
        reconciled,
        usage: {
          model_id: modelId,
          input_tokens: llmResult.inputTokens,
          output_tokens: llmResult.outputTokens,
          estimated_usd: llmResult.estimatedUsd,
          latency_ms: latencyMs,
        },
      },
      200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected vision scan error.';
    return errorResponse(message, 500);
  }
});
