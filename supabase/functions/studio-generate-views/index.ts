import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { checkFinopsBudget, recordAiUsage, requireAdminStaff } from '../_shared/aiFinops.ts';
import { errorResponse, handleCors, jsonResponse } from '../_shared/cors.ts';

interface StudioGenerateRequest {
  intake_item_id?: string;
  backdrop_preset?: string;
  source_storage_paths?: string[];
  views_count?: number;
  preservation_notes?: string;
}

interface LoadedImage {
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
}

interface GeneratedImageResult {
  bytes: Uint8Array;
  mimeType: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}

const ESTIMATED_USD_PER_VIEW = 0.04;

const BACKDROP_DESCRIPTIONS: Record<string, string> = {
  warm_alabaster: 'Warm Alabaster (#FAF8F5), soft matte warm cream studio surface with subtle editorial warmth',
  crisp_white: 'Crisp Studio White (#FFFFFF), clean pure studio sweep with gentle natural diffusion',
  soft_linen: 'Soft Linen (#F2ECE4), warm textured organic neutral studio backdrop',
};

const SINGLE_PHOTO_VIEW_DIRECTIVES = [
  'View 1 (Centered Hero Shot): Center the complete product upright with a generous 12% outer safe margin, clean studio key lighting, and a realistic soft elliptical contact shadow directly beneath its base.',
  'View 2 (Macro Detail Focus): Frame a closer editorial composition highlighting craftsmanship, surface texture, engravings, or material finish while maintaining 4:5 portrait framing and crisp legibility.',
  'View 3 (Framed Gift Showcase): Present the product slightly stepped back (~85% scale) with balanced editorial breathing room and soft ambient gift-studio lighting on the chosen backdrop.',
];

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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

function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

async function loadSourceImage(
  supabaseAdmin: SupabaseClient,
  pathOrUrl: string,
): Promise<LoadedImage> {
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
    const res = await fetch(pathOrUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch source image URL (${res.status}).`);
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const mimeType = inferMimeType(pathOrUrl, bytes);
    return { bytes, mimeType, filename: `source.${extensionForMime(mimeType)}` };
  }

  let bucket = 'intake-raw';
  let objectPath = pathOrUrl.replace(/^\/+/, '');
  if (objectPath.startsWith('catalog-media/')) {
    bucket = 'catalog-media';
    objectPath = objectPath.slice('catalog-media/'.length);
  } else if (objectPath.startsWith('intake-raw/')) {
    objectPath = objectPath.slice('intake-raw/'.length);
  }

  const { data, error } = await supabaseAdmin.storage.from(bucket).download(objectPath);
  if (error || !data) {
    throw new Error(`Failed to download "${objectPath}" from ${bucket}: ${error?.message ?? 'empty'}`);
  }

  const bytes = new Uint8Array(await data.arrayBuffer());
  const mimeType = inferMimeType(objectPath, bytes);
  const filename = objectPath.split('/').pop() || `source.${extensionForMime(mimeType)}`;
  return { bytes, mimeType, filename };
}

function buildPreservationPrompt(
  backdropPreset: string,
  viewDirective: string,
  preservationNotes?: string,
): string {
  const backdropDescription =
    BACKDROP_DESCRIPTIONS[backdropPreset] ?? BACKDROP_DESCRIPTIONS.warm_alabaster!;

  const lines = [
    'Create a standardized 4:5 portrait (1200x1500 aesthetic) luxury D2C gifting studio photograph of the exact product in the reference image.',
    `Backdrop requirement: Replace only the background with ${backdropDescription}.`,
    'STRICT PRODUCT PRESERVATION PROTOCOL: Preserve the exact product geometry, proportions, materials, colors, engraved text, monogramming, printed typography, labels, and brand logos with 100% fidelity. Never alter, re-spell, blur, or invent text, logos, or product details.',
    'Lighting & composition: Maintain a minimum 12% outer safe margin, clean softbox editorial lighting, natural tonal balance, and a realistic grounded soft contact shadow beneath the product.',
    viewDirective,
  ];

  if (preservationNotes && preservationNotes.trim()) {
    lines.push(`Additional preservation note: ${preservationNotes.trim()}`);
  }

  return lines.join('\n');
}

async function callGeminiImageEdit(
  apiKey: string,
  modelId: string,
  sourceImage: LoadedImage,
  prompt: string,
): Promise<GeneratedImageResult> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: sourceImage.mimeType,
                data: uint8ArrayToBase64(sourceImage.bytes),
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: {
          aspectRatio: '4:5',
        },
      },
    }),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini image edit API failed (${res.status}): ${rawText.slice(0, 400)}`);
  }

  const parsed = JSON.parse(rawText) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { mimeType?: string; data?: string };
        }>;
      };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
    };
  };

  const parts = parsed.candidates?.[0]?.content?.parts ?? [];
  const imagePart = parts.find((part) => part.inlineData?.data);
  if (!imagePart?.inlineData?.data) {
    throw new Error('Gemini image edit response did not contain generated image data.');
  }

  const mimeType = imagePart.inlineData.mimeType || 'image/png';
  const bytes = base64ToUint8Array(imagePart.inlineData.data);
  const inputTokens = Number(parsed.usageMetadata?.promptTokenCount ?? 0);
  const outputTokens = Number(parsed.usageMetadata?.candidatesTokenCount ?? 0);

  return {
    bytes,
    mimeType,
    inputTokens,
    outputTokens,
    estimatedUsd: ESTIMATED_USD_PER_VIEW,
  };
}

async function callOpenAiImageEdit(
  apiKey: string,
  endpoint: string,
  modelId: string,
  sourceImage: LoadedImage,
  prompt: string,
): Promise<GeneratedImageResult> {
  const form = new FormData();
  const blobBytes = new Uint8Array(sourceImage.bytes);
  const blob = new Blob([blobBytes.buffer], { type: sourceImage.mimeType });
  form.append('image', blob, sourceImage.filename);
  form.append('model', modelId);
  form.append('prompt', prompt);
  form.append('n', '1');
  form.append('size', '1024x1536');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`Image Edit API failed (${res.status}): ${rawText.slice(0, 400)}`);
  }

  const parsed = JSON.parse(rawText) as {
    data?: Array<{ b64_json?: string; url?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };

  const first = parsed.data?.[0];
  let bytes: Uint8Array;
  let mimeType = 'image/png';

  if (first?.b64_json) {
    bytes = base64ToUint8Array(first.b64_json);
  } else if (first?.url) {
    const imgRes = await fetch(first.url);
    if (!imgRes.ok) {
      throw new Error(`Failed to download generated image from provider URL (${imgRes.status}).`);
    }
    bytes = new Uint8Array(await imgRes.arrayBuffer());
    mimeType = inferMimeType(first.url, bytes);
  } else {
    throw new Error('Image Edit API returned neither b64_json nor url.');
  }

  return {
    bytes,
    mimeType,
    inputTokens: Number(parsed.usage?.input_tokens ?? 0),
    outputTokens: Number(parsed.usage?.output_tokens ?? 0),
    estimatedUsd: ESTIMATED_USD_PER_VIEW,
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
    let body: StudioGenerateRequest;
    try {
      body = (await req.json()) as StudioGenerateRequest;
    } catch {
      return errorResponse('Invalid JSON request body.', 400);
    }

    const intakeItemId =
      typeof body?.intake_item_id === 'string' ? body.intake_item_id.trim() : '';
    if (!intakeItemId) {
      return errorResponse('intake_item_id is required.', 400);
    }

    const backdropPreset =
      typeof body?.backdrop_preset === 'string' && body.backdrop_preset.trim()
        ? body.backdrop_preset.trim()
        : 'warm_alabaster';
    const preservationNotes =
      typeof body?.preservation_notes === 'string' ? body.preservation_notes : undefined;

    const imageStudioKey = (Deno.env.get('AI_IMAGE_STUDIO_API_KEY') ?? '').trim();
    if (!imageStudioKey) {
      return jsonResponse(
        {
          fallback_to_free_studio: true,
          reason:
            'AI_IMAGE_STUDIO_API_KEY secret is not configured; falling back to Free Local Studio.',
        },
        200,
      );
    }

    const { data: intakeItem, error: itemError } = await supabaseAdmin
      .from('product_intake_items')
      .select('id, job_id, raw_storage_paths, studio_image_urls')
      .eq('id', intakeItemId)
      .maybeSingle();

    if (itemError) {
      return errorResponse(itemError.message, 500);
    }

    if (!intakeItem) {
      return errorResponse('Intake item not found.', 404);
    }

    const rawPaths = Array.isArray(body.source_storage_paths) && body.source_storage_paths.length > 0
      ? body.source_storage_paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : Array.isArray(intakeItem.raw_storage_paths)
        ? intakeItem.raw_storage_paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        : [];

    if (rawPaths.length === 0) {
      return errorResponse('Intake item has no raw_storage_paths to process.', 400);
    }

    const requestedViews =
      typeof body.views_count === 'number' && Number.isFinite(body.views_count)
        ? Math.min(4, Math.max(1, Math.round(body.views_count)))
        : rawPaths.length === 1
          ? 3
          : Math.min(4, rawPaths.length);

    const estimatedTotalCostUsd = Math.round(requestedViews * ESTIMATED_USD_PER_VIEW * 1_000_000) / 1_000_000;
    const budget = await checkFinopsBudget(supabaseAdmin, estimatedTotalCostUsd);
    if (!budget.allowed) {
      return jsonResponse(
        {
          fallback_to_free_studio: true,
          reason: `Monthly AI FinOps budget cap reached ($${budget.spentUsd.toFixed(2)} / $${budget.monthlyCapUsd.toFixed(2)} USD). Falling back to Free Local Studio.`,
          budget,
        },
        200,
      );
    }

    const provider = (Deno.env.get('AI_IMAGE_STUDIO_PROVIDER') ?? '').trim().toLowerCase();
    const customEndpoint = (Deno.env.get('AI_IMAGE_STUDIO_ENDPOINT') ?? '').trim();
    const isGemini =
      provider === 'gemini' || (!provider && !customEndpoint && imageStudioKey.startsWith('AIza'));
    const modelId =
      (Deno.env.get('AI_IMAGE_STUDIO_MODEL') ?? '').trim() ||
      (isGemini ? 'gemini-2.5-flash-image' : 'gpt-image-1');
    const openAiEndpoint = customEndpoint || 'https://api.openai.com/v1/images/edits';

    const loadedSources: LoadedImage[] = [];
    for (const path of rawPaths.slice(0, 4)) {
      loadedSources.push(await loadSourceImage(supabaseAdmin, path));
    }

    const studioImageUrls: string[] = [];
    const storagePaths: string[] = [];
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalEstimatedUsd = 0;
    const startedAt = Date.now();
    const runTimestamp = Date.now();

    for (let idx = 0; idx < requestedViews; idx += 1) {
      const source = loadedSources.length === 1
        ? loadedSources[0]!
        : loadedSources[idx % loadedSources.length]!;
      const viewDirective = loadedSources.length === 1
        ? SINGLE_PHOTO_VIEW_DIRECTIVES[idx] ?? SINGLE_PHOTO_VIEW_DIRECTIVES[0]!
        : `Angle ${idx + 1}: Harmonize lighting, backdrop, and grounded contact shadow consistently across all product angles.`;
      const prompt = buildPreservationPrompt(backdropPreset, viewDirective, preservationNotes);

      let generated: GeneratedImageResult;
      try {
        generated = isGemini
          ? await callGeminiImageEdit(imageStudioKey, modelId, source, prompt)
          : await callOpenAiImageEdit(imageStudioKey, openAiEndpoint, modelId, source, prompt);
      } catch (apiErr) {
        const reason =
          apiErr instanceof Error ? apiErr.message : 'AI Image Studio request failed.';
        if (studioImageUrls.length === 0) {
          return jsonResponse(
            {
              fallback_to_free_studio: true,
              reason: `AI Editorial Studio unavailable (${reason}). Falling back to Free Local Studio.`,
            },
            200,
          );
        }
        break;
      }

      const ext = extensionForMime(generated.mimeType);
      const objectPath = `studio/${intakeItem.job_id}/${intakeItem.id}/ai-view-${idx + 1}-${runTimestamp}.${ext}`;

      const { error: uploadError } = await supabaseAdmin.storage
        .from('catalog-media')
        .upload(objectPath, generated.bytes, {
          contentType: generated.mimeType,
          upsert: true,
        });

      if (uploadError) {
        throw new Error(`Failed to upload studio image to catalog-media: ${uploadError.message}`);
      }

      const { data: publicUrlData } = supabaseAdmin.storage
        .from('catalog-media')
        .getPublicUrl(objectPath);

      studioImageUrls.push(publicUrlData.publicUrl);
      storagePaths.push(objectPath);
      totalInputTokens += generated.inputTokens;
      totalOutputTokens += generated.outputTokens;
      totalEstimatedUsd += generated.estimatedUsd;
    }

    const latencyMs = Date.now() - startedAt;

    if (studioImageUrls.length > 0) {
      await recordAiUsage(supabaseAdmin, {
        featureDomain: 'product_studio',
        actorId,
        modelId,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        estimatedUsd: totalEstimatedUsd,
        latencyMs,
        metadata: {
          intake_item_id: intakeItem.id,
          job_id: intakeItem.job_id,
          backdrop_preset: backdropPreset,
          views_generated: studioImageUrls.length,
          storage_paths: storagePaths,
        },
      });

      const { error: updateError } = await supabaseAdmin
        .from('product_intake_items')
        .update({
          studio_image_urls: studioImageUrls,
          updated_at: new Date().toISOString(),
        })
        .eq('id', intakeItem.id);

      if (updateError) {
        return errorResponse(updateError.message, 500);
      }
    }

    return jsonResponse(
      {
        fallback_to_free_studio: false,
        intake_item_id: intakeItem.id,
        studio_image_urls: studioImageUrls,
        storage_paths: storagePaths,
        views_generated: studioImageUrls.length,
        model_id: modelId,
        estimated_usd: Math.round(totalEstimatedUsd * 1_000_000) / 1_000_000,
        latency_ms: latencyMs,
      },
      200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected studio view generation error.';
    return errorResponse(message, 500);
  }
});
