import { type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  answerTelegramCallbackQuery,
  callTelegramBotMethod,
  createNonceButton,
  downloadTelegramFileBytes,
  editTelegramMessageText,
  escapeTelegramHtml,
  getTelegramFileInfo,
  sendTelegramMediaGroup,
  sendTelegramMessage,
  type TelegramInlineKeyboardButton,
  type TelegramInlineKeyboardMarkup,
} from './telegramApi.ts';
import type { CanonicalStaffRole } from './telegramAuth.ts';
import {
  computeSha256Hex,
  detectMagicBytesMime,
  parseCaptionShorthand,
  parseInrPriceReply,
  slugifyProductTitle,
  type SupportedImageMime,
} from './telegramIntakeParsers.ts';
import type {
  TelegramDocument,
  TelegramHandlerContext,
  TelegramPhotoSize,
} from './telegramRouter.ts';
import { extractTelegramZipArchive, MAX_ZIP_ARCHIVE_BYTES } from './telegramZipSandbox.ts';

interface IntakeJobRow {
  id: string;
  created_by: string | null;
  source_channel: string;
  processing_mode: 'free_local' | 'ai_editorial' | 'keep_original';
  backdrop_preset: string;
  video_duration_sec: number;
  status: string;
  total_items: number;
  processed_items: number;
}

interface IntakeItemRow {
  id: string;
  job_id: string;
  source_hashes: string[];
  raw_storage_paths: string[];
  studio_image_urls: string[];
  showcase_video_url: string | null;
  title: string | null;
  slug: string | null;
  base_price: number | null;
  compare_at_price: number | null;
  sku: string | null;
  weight_grams: number | null;
  category_id: string | null;
  variants: unknown;
  review_status: string;
  committed_product_id: string | null;
  missing_required_fields: string[];
  awaiting_field: string | null;
  telegram_chat_id: number | null;
  telegram_user_id: number | null;
}

interface DuplicateHashMatch {
  matchedHash: string;
  intakeItemId: string | null;
  committedProductId: string | null;
}

interface MediaBufferRow {
  id: string;
  media_group_id: string;
  telegram_user_id: number;
  chat_id: number;
  file_id: string;
  caption: string | null;
  intake_batch_id: string | null;
  processed: boolean;
  created_at: string;
}

export interface FlushMediaGroupsResult {
  groupsScanned: number;
  groupsFlushed: number;
  itemsCreated: number;
  duplicatesSkipped: number;
  errors: string[];
}

const IMAGE_EXT_BY_MIME: Record<SupportedImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const WORKER_ONLINE_WINDOW_MS = 30_000;
const MEDIA_GROUP_SETTLE_MS = 3_000;

function getPublicSiteUrl(): string | null {
  const raw = (
    Deno.env.get('PUBLIC_SITE_URL') ??
    Deno.env.get('SITE_URL') ??
    Deno.env.get('APP_URL') ??
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  if (raw.startsWith('https://')) {
    return raw;
  }
  return null;
}

function buildAdminLinkText(path: string): string {
  const base = getPublicSiteUrl();
  return base ? `${base}${path}` : path;
}

function canRunProductIntake(role: CanonicalStaffRole): boolean {
  return role === 'super_admin' || role === 'catalog_manager';
}

function isZipDocument(doc: TelegramDocument | undefined): boolean {
  if (!doc) return false;
  const mime = (doc.mime_type ?? '').toLowerCase();
  const name = (doc.file_name ?? '').toLowerCase();
  return (
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'multipart/x-zip' ||
    name.endsWith('.zip')
  );
}

function isImageDocument(doc: TelegramDocument | undefined): boolean {
  if (!doc) return false;
  const mime = (doc.mime_type ?? '').toLowerCase();
  const name = (doc.file_name ?? '').toLowerCase();
  return (
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp' ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.png') ||
    name.endsWith('.webp')
  );
}

function pickHighestResPhotoFileId(photos: TelegramPhotoSize[] | undefined): string | null {
  if (!photos || photos.length === 0) {
    return null;
  }

  let best = photos[photos.length - 1];
  let bestScore = -1;
  for (const photo of photos) {
    const score = photo.file_size ?? (photo.width ?? 0) * (photo.height ?? 0);
    if (score >= bestScore) {
      bestScore = score;
      best = photo;
    }
  }

  return best?.file_id ?? null;
}

function formatInr(amount: number): string {
  return `₹${Number(amount).toLocaleString('en-IN', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

async function sendSingleTelegramPhoto(
  chatId: number,
  photoUrl: string,
  caption?: string,
): Promise<void> {
  try {
    await callTelegramBotMethod('sendPhoto', {
      chat_id: chatId,
      photo: photoUrl,
      ...(caption ? { caption, parse_mode: 'HTML' } : {}),
    });
  } catch {
    // Non-fatal: summary card with actions still delivers cleanly
  }
}

async function downloadTelegramFileById(
  fileId: string,
  maxBytes = MAX_ZIP_ARCHIVE_BYTES,
): Promise<Uint8Array> {
  const fileInfo = await getTelegramFileInfo(fileId);
  if (!fileInfo.file_path) {
    throw new Error('Telegram file metadata did not include a file_path.');
  }
  return downloadTelegramFileBytes(fileInfo.file_path, maxBytes);
}

async function findDuplicateHashes(
  supabaseAdmin: SupabaseClient,
  hashes: string[],
): Promise<Map<string, DuplicateHashMatch>> {
  const matches = new Map<string, DuplicateHashMatch>();
  const uniqueHashes = Array.from(new Set(hashes.filter(Boolean)));
  if (uniqueHashes.length === 0) {
    return matches;
  }

  const { data: rpcRows, error: rpcError } = await supabaseAdmin.rpc(
    'check_duplicate_intake_hashes',
    { p_hashes: uniqueHashes },
  );

  if (!rpcError && Array.isArray(rpcRows)) {
    for (const row of rpcRows as Array<{
      intake_item_id?: string | null;
      committed_product_id?: string | null;
      matched_hash?: string | null;
    }>) {
      if (typeof row.matched_hash === 'string' && !matches.has(row.matched_hash)) {
        matches.set(row.matched_hash, {
          matchedHash: row.matched_hash,
          intakeItemId: row.intake_item_id ?? null,
          committedProductId: row.committed_product_id ?? null,
        });
      }
    }
  }

  const remaining = uniqueHashes.filter((h) => !matches.has(h));
  if (remaining.length > 0) {
    const { data: mediaRows } = await supabaseAdmin
      .from('product_media')
      .select('product_id, source_hash')
      .in('source_hash', remaining);

    if (Array.isArray(mediaRows)) {
      for (const row of mediaRows as Array<{
        product_id?: string | null;
        source_hash?: string | null;
      }>) {
        if (typeof row.source_hash === 'string' && !matches.has(row.source_hash)) {
          matches.set(row.source_hash, {
            matchedHash: row.source_hash,
            intakeItemId: null,
            committedProductId: row.product_id ?? null,
          });
        }
      }
    }
  }

  return matches;
}

function formatDuplicateNotice(matches: DuplicateHashMatch[]): string {
  const first = matches[0];
  if (!first) return 'Duplicate image detected.';

  const links: string[] = [];
  if (first.committedProductId) {
    links.push(
      `Product: ${escapeTelegramHtml(buildAdminLinkText(`/admin/products/${first.committedProductId}`))}`,
    );
  }
  if (first.intakeItemId) {
    links.push(`Intake Item: <code>${escapeTelegramHtml(first.intakeItemId)}</code>`);
  }

  return [
    '♻️ <b>Duplicate Media Detected (0 AI tokens burned)</b>',
    'This image already exists in your catalog/intake pipeline.',
    ...links,
  ].join('\n');
}

async function uploadRawBytesToIntakeBucket(
  supabaseAdmin: SupabaseClient,
  jobId: string,
  bytes: Uint8Array,
  mimeType: SupportedImageMime,
): Promise<string> {
  const ext = IMAGE_EXT_BY_MIME[mimeType];
  const objectPath = `telegram/${jobId}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabaseAdmin.storage
    .from('intake-raw')
    .upload(objectPath, bytes, {
      contentType: mimeType,
      upsert: true,
    });

  if (error) {
    throw new Error(`Failed to upload raw intake image: ${error.message}`);
  }

  return objectPath;
}

async function promoteRawImagesToCatalogMedia(
  supabaseAdmin: SupabaseClient,
  jobId: string,
  itemId: string,
  rawPaths: string[],
): Promise<string[]> {
  const urls: string[] = [];
  const timestamp = Date.now();

  for (let i = 0; i < rawPaths.length; i += 1) {
    const rawPath = rawPaths[i];
    if (!rawPath) continue;

    const { data, error } = await supabaseAdmin.storage
      .from('intake-raw')
      .download(rawPath);
    if (error || !data) continue;

    const bytes = new Uint8Array(await data.arrayBuffer());
    const mime = detectMagicBytesMime(bytes) ?? 'image/jpeg';
    const ext = IMAGE_EXT_BY_MIME[mime];
    const destPath = `studio/${jobId}/${itemId}/raw-view-${i + 1}-${timestamp}.${ext}`;

    const { error: uploadErr } = await supabaseAdmin.storage
      .from('catalog-media')
      .upload(destPath, bytes, {
        contentType: mime,
        upsert: true,
      });

    if (uploadErr) continue;

    const { data: pub } = supabaseAdmin.storage
      .from('catalog-media')
      .getPublicUrl(destPath);
    if (pub?.publicUrl) {
      urls.push(pub.publicUrl);
    }
  }

  return urls;
}

async function buildSetupPromptMessage(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  job: IntakeJobRow,
  summaryPrefix?: string,
): Promise<{ text: string; replyMarkup: TelegramInlineKeyboardMarkup }> {
  const mark = (selected: boolean, label: string): string =>
    selected ? `✓ ${label}` : label;

  const row1: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.processing_mode === 'free_local', 'Free Studio $0'),
      'intake_mode',
      { jobId: job.id, mode: 'free_local' },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.processing_mode === 'ai_editorial', 'AI Editorial'),
      'intake_mode',
      { jobId: job.id, mode: 'ai_editorial' },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.processing_mode === 'keep_original', 'Raw 4:5'),
      'intake_mode',
      { jobId: job.id, mode: 'keep_original' },
    ),
  ];

  const row2: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.backdrop_preset === 'warm_alabaster', 'Alabaster #FAF8F5'),
      'intake_bg',
      { jobId: job.id, bg: 'warm_alabaster' },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.backdrop_preset === 'studio_white', 'Pure White #FFFFFF'),
      'intake_bg',
      { jobId: job.id, bg: 'studio_white' },
    ),
  ];

  const row3: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.video_duration_sec === 0, 'No Video'),
      'intake_vid',
      { jobId: job.id, sec: 0 },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.video_duration_sec === 5, '5s Spin'),
      'intake_vid',
      { jobId: job.id, sec: 5 },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.video_duration_sec === 8, '8s Reel'),
      'intake_vid',
      { jobId: job.id, sec: 8 },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      mark(job.video_duration_sec === 10, '10s'),
      'intake_vid',
      { jobId: job.id, sec: 10 },
    ),
  ];

  const row4: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '▶️ Start Processing',
      'intake_run',
      { jobId: job.id },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '❌ Cancel',
      'intake_cancel',
      { jobId: job.id },
    ),
  ];

  const modeLabels: Record<string, string> = {
    free_local: 'Free Studio $0 (Local/VPS Worker)',
    ai_editorial: 'AI Editorial (Cloud Studio)',
    keep_original: 'Raw 4:5 (No AI Edit)',
  };
  const bgLabel =
    job.backdrop_preset === 'studio_white' ? 'Pure White (#FFFFFF)' : 'Alabaster (#FAF8F5)';
  const videoLabel = job.video_duration_sec > 0 ? `${job.video_duration_sec}s Showcase` : 'No Video';

  const lines = [
    summaryPrefix ?? null,
    '🎨 <b>Product Studio Setup — Choose Processing Options</b>',
    `• Items staged: <b>${job.total_items}</b>`,
    `• Mode: <b>${escapeTelegramHtml(modeLabels[job.processing_mode] ?? job.processing_mode)}</b>`,
    `• Backdrop: <b>${escapeTelegramHtml(bgLabel)}</b>`,
    `• Video: <b>${escapeTelegramHtml(videoLabel)}</b>`,
    '',
    'Adjust presets below or tap <b>▶️ Start Processing</b>.',
  ].filter((line): line is string => line !== null);

  return {
    text: lines.join('\n'),
    replyMarkup: { inline_keyboard: [row1, row2, row3, row4] },
  };
}

async function sendSetupPrompt(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  chatId: number,
  job: IntakeJobRow,
  summaryPrefix?: string,
): Promise<void> {
  const { text, replyMarkup } = await buildSetupPromptMessage(
    supabaseAdmin,
    telegramUserId,
    job,
    summaryPrefix,
  );
  await sendTelegramMessage(chatId, text, {
    parse_mode: 'HTML',
    reply_markup: replyMarkup,
  });
}

async function invokeStudioOrFallback(
  supabaseAdmin: SupabaseClient,
  profileId: string,
  job: IntakeJobRow,
  item: IntakeItemRow,
  effectiveMode: 'ai_editorial' | 'keep_original',
): Promise<string[]> {
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();

  if (effectiveMode === 'ai_editorial' && supabaseUrl && serviceRoleKey) {
    try {
      const studioBackdrop =
        job.backdrop_preset === 'studio_white' ? 'crisp_white' : job.backdrop_preset;
      const res = await fetch(`${supabaseUrl}/functions/v1/studio-generate-views`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          'x-actor-profile-id': profileId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          intake_item_id: item.id,
          backdrop_preset: studioBackdrop,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          fallback_to_free_studio?: boolean;
          studio_image_urls?: string[];
        };
        if (
          !data.fallback_to_free_studio &&
          Array.isArray(data.studio_image_urls) &&
          data.studio_image_urls.length > 0
        ) {
          return data.studio_image_urls;
        }
      }
    } catch {
      // Fall back cleanly to promoting raw photos to catalog-media
    }
  }

  const promotedUrls = await promoteRawImagesToCatalogMedia(
    supabaseAdmin,
    job.id,
    item.id,
    item.raw_storage_paths ?? [],
  );

  if (promotedUrls.length > 0) {
    await supabaseAdmin
      .from('product_intake_items')
      .update({
        studio_image_urls: promotedUrls,
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id);
  }

  return promotedUrls;
}

async function invokeVisionOrFallback(
  supabaseAdmin: SupabaseClient,
  profileId: string,
  item: IntakeItemRow,
): Promise<IntakeItemRow> {
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();

  let visionSucceeded = false;

  if (supabaseUrl && serviceRoleKey) {
    try {
      const res = await fetch(`${supabaseUrl}/functions/v1/vision-scan-product`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          'x-actor-profile-id': profileId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          intake_item_id: item.id,
          source_hint: item.title ?? undefined,
          known_price_meta: {
            price: item.base_price,
            compare_at_price: item.compare_at_price,
            sku: item.sku,
            weight_grams: item.weight_grams,
            source: item.base_price !== null ? 'intake_preflight' : null,
          },
        }),
      });

      if (res.ok) {
        visionSucceeded = true;
      }
    } catch {
      visionSucceeded = false;
    }
  }

  const { data: latestItem } = await supabaseAdmin
    .from('product_intake_items')
    .select('*')
    .eq('id', item.id)
    .single();

  const current = (latestItem ?? item) as IntakeItemRow;

  if (!visionSucceeded) {
    const title = current.title?.trim() || 'Untitled Gift Item';
    const missing: string[] = [];
    if (!current.title?.trim()) missing.push('title');
    if (!current.category_id) missing.push('category_id');
    if (current.base_price === null || current.base_price < 0) missing.push('price');

    const fallbackVariants =
      Array.isArray(current.variants) && current.variants.length > 0
        ? current.variants
        : [
            {
              label: 'Standard',
              attributes: {},
              price: current.base_price,
              compare_at_price: current.compare_at_price,
              sku: current.sku,
              weight_grams: current.weight_grams ?? 250,
              is_available: true,
              track_inventory: false,
            },
          ];

    const { data: updatedFallback } = await supabaseAdmin
      .from('product_intake_items')
      .update({
        title,
        slug: current.slug ?? slugifyProductTitle(title),
        variants: fallbackVariants,
        missing_required_fields: missing,
        review_status: missing.length > 0 ? 'needs_input' : 'ready',
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id)
      .select('*')
      .single();

    if (updatedFallback) {
      return updatedFallback as IntakeItemRow;
    }
  } else if (item.title && item.title.trim().length > 0 && current.title !== item.title.trim()) {
    const preservedTitle = item.title.trim();
    const { data: preserved } = await supabaseAdmin
      .from('product_intake_items')
      .update({
        title: preservedTitle,
        slug: slugifyProductTitle(preservedTitle),
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id)
      .select('*')
      .single();
    if (preserved) {
      return preserved as IntakeItemRow;
    }
  }

  return current;
}

async function promptForMissingPrice(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  chatId: number,
  item: IntakeItemRow,
): Promise<void> {
  await supabaseAdmin
    .from('product_intake_items')
    .update({ awaiting_field: null })
    .eq('telegram_user_id', telegramUserId)
    .not('awaiting_field', 'is', null);

  await supabaseAdmin
    .from('product_intake_items')
    .update({
      awaiting_field: 'price',
      review_status: 'needs_input',
      updated_at: new Date().toISOString(),
    })
    .eq('id', item.id);

  const displayTitle = item.title?.trim() || 'Untitled Gift Item';
  const buttons: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '📝 Save Draft',
      'intake_commit',
      { itemId: item.id, targetStatus: 'draft' },
    ),
    await createNonceButton(
      supabaseAdmin,
      telegramUserId,
      '⏭️ Skip',
      'intake_skip',
      { itemId: item.id },
    ),
  ];

  const text = [
    '💰 <b>Missing Retail Price</b>',
    `Missing Retail Price for <b>${escapeTelegramHtml(displayTitle)}</b>.`,
    'Reply with retail price in ₹ (e.g. <code>499</code>) or tap [Save Draft].',
  ].join('\n');

  await sendTelegramMessage(chatId, text, {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [buttons] },
  });
}

async function advanceToNextMissingPriceItem(
  supabaseAdmin: SupabaseClient,
  telegramUserId: number,
  chatId: number,
  jobId: string,
): Promise<void> {
  const { data: nextItems } = await supabaseAdmin
    .from('product_intake_items')
    .select('*')
    .eq('job_id', jobId)
    .is('base_price', null)
    .in('review_status', ['pending', 'needs_input'])
    .order('created_at', { ascending: true })
    .limit(1);

  const nextItem = (nextItems?.[0] ?? null) as IntakeItemRow | null;
  if (nextItem) {
    await promptForMissingPrice(supabaseAdmin, telegramUserId, chatId, nextItem);
  }
}

export async function sendIntakePreviewCard(
  ctx: TelegramHandlerContext,
  item: IntakeItemRow,
  batchSize = 1,
): Promise<void> {
  const chatId =
    item.telegram_chat_id ??
    ctx.message?.chat.id ??
    ctx.callbackQuery?.message?.chat.id ??
    ctx.operator.telegramUserId;

  const studioUrls = Array.isArray(item.studio_image_urls)
    ? item.studio_image_urls.filter((u): u is string => typeof u === 'string' && u.length > 0)
    : [];

  const title = item.title?.trim() || 'Untitled Gift Item';

  if (studioUrls.length >= 2) {
    try {
      await sendTelegramMediaGroup(
        chatId,
        studioUrls.slice(0, 10).map((url, idx) => ({
          type: 'photo',
          media: url,
          ...(idx === 0 ? { caption: `${title} — Studio 4:5 Preview` } : {}),
        })),
      );
    } catch {
      // Non-fatal: summary card still delivers
    }
  } else if (studioUrls.length === 1 && studioUrls[0]) {
    await sendSingleTelegramPhoto(
      chatId,
      studioUrls[0],
      `${escapeTelegramHtml(title)} — Studio 4:5 Preview`,
    );
  }

  let categoryName = 'Unassigned';
  if (item.category_id) {
    const { data: cat } = await ctx.supabaseAdmin
      .from('categories')
      .select('name')
      .eq('id', item.category_id)
      .maybeSingle();
    const row = cat as { name?: string } | null;
    if (row?.name) {
      categoryName = row.name;
    }
  }

  const priceDisplay =
    item.base_price !== null && item.base_price !== undefined
      ? formatInr(Number(item.base_price))
      : 'Missing (Draft Only)';
  const skuDisplay = item.sku?.trim() || 'Auto-generated';
  const statusDisplay =
    item.review_status === 'ready' ? 'Ready to Publish' : 'Needs Input (Draft Eligible)';

  const row1: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      '🚀 Publish Live',
      'intake_commit',
      { itemId: item.id, targetStatus: 'active' },
    ),
    await createNonceButton(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      '📝 Save Draft',
      'intake_commit',
      { itemId: item.id, targetStatus: 'draft' },
    ),
  ];

  const row2: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      '✏️ Edit Price',
      'intake_edit_price',
      { itemId: item.id },
    ),
    await createNonceButton(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      '✏️ Edit Title',
      'intake_edit_title',
      { itemId: item.id },
    ),
  ];

  const row3: TelegramInlineKeyboardButton[] = [
    await createNonceButton(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      '🔄 Regenerate',
      'intake_regen',
      { itemId: item.id },
    ),
    await createNonceButton(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      '⏭️ Skip',
      'intake_skip',
      { itemId: item.id },
    ),
  ];

  const keyboardRows: TelegramInlineKeyboardButton[][] = [row1, row2, row3];
  const siteUrl = getPublicSiteUrl();
  if (batchSize > 1 && siteUrl) {
    keyboardRows.push([
      {
        text: '🌐 Open Admin Batch View',
        url: `${siteUrl}/admin/catalog/auto-list/${item.job_id}`,
      },
    ]);
  }

  const summaryLines = [
    '📦 <b>Catalog Preview Card</b>',
    `• <b>Title:</b> ${escapeTelegramHtml(title)}`,
    `• <b>SKU:</b> <code>${escapeTelegramHtml(skuDisplay)}</code>`,
    `• <b>Base Price:</b> <b>${escapeTelegramHtml(priceDisplay)}</b>`,
    `• <b>Category:</b> ${escapeTelegramHtml(categoryName)}`,
    '• <b>Availability:</b> Always-Available (track_inventory = false)',
    `• <b>Status:</b> ${escapeTelegramHtml(statusDisplay)}`,
    `• <b>Studio Photos:</b> ${studioUrls.length}`,
  ];

  if (batchSize > 1 && !siteUrl) {
    summaryLines.push(
      `• <b>Batch View:</b> <code>${escapeTelegramHtml(`/admin/catalog/auto-list/${item.job_id}`)}</code>`,
    );
  }

  await sendTelegramMessage(chatId, summaryLines.join('\n'), {
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: keyboardRows },
  });
}

async function runCloudIntakeJob(
  ctx: TelegramHandlerContext,
  job: IntakeJobRow,
  chatId: number,
  effectiveMode: 'ai_editorial' | 'keep_original',
): Promise<void> {
  await ctx.supabaseAdmin
    .from('product_intake_jobs')
    .update({
      status: 'processing',
      processing_mode: effectiveMode,
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id);

  const { data: itemsData, error: itemsErr } = await ctx.supabaseAdmin
    .from('product_intake_items')
    .select('*')
    .eq('job_id', job.id)
    .not('review_status', 'in', '(skipped,archived)')
    .order('created_at', { ascending: true });

  if (itemsErr || !itemsData || itemsData.length === 0) {
    await ctx.supabaseAdmin
      .from('product_intake_jobs')
      .update({ status: 'failed', error_message: 'No active intake items found in job.' })
      .eq('id', job.id);
    await sendTelegramMessage(chatId, '⚠️ No active items found to process for this job.');
    return;
  }

  const items = itemsData as IntakeItemRow[];
  const updatedItems: IntakeItemRow[] = [];
  let processedCount = 0;

  for (const item of items) {
    await invokeStudioOrFallback(
      ctx.supabaseAdmin,
      ctx.operator.profileId,
      job,
      item,
      effectiveMode,
    );
    const updatedItem = await invokeVisionOrFallback(
      ctx.supabaseAdmin,
      ctx.operator.profileId,
      item,
    );
    updatedItems.push(updatedItem);
    processedCount += 1;
  }

  await ctx.supabaseAdmin
    .from('product_intake_jobs')
    .update({
      status: 'ready_for_review',
      processed_items: processedCount,
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id);

  const batchSize = updatedItems.length;
  let promptedMissingPrice = false;

  for (const updatedItem of updatedItems) {
    if (updatedItem.base_price === null || updatedItem.base_price === undefined) {
      if (!promptedMissingPrice) {
        promptedMissingPrice = true;
        await promptForMissingPrice(
          ctx.supabaseAdmin,
          ctx.operator.telegramUserId,
          chatId,
          updatedItem,
        );
      }
      continue;
    }

    await sendIntakePreviewCard(ctx, updatedItem, batchSize);
  }
}

async function handleSingleImageIntake(
  ctx: TelegramHandlerContext,
  chatId: number,
  fileId: string,
  caption: string | undefined,
): Promise<void> {
  const bytes = await downloadTelegramFileById(fileId, MAX_ZIP_ARCHIVE_BYTES);
  const mime = detectMagicBytesMime(bytes);

  if (!mime) {
    await sendTelegramMessage(
      chatId,
      '❌ Unsupported or invalid image bytes. Please upload a valid JPEG, PNG, or WebP photo.',
    );
    return;
  }

  const sha256 = await computeSha256Hex(bytes);
  const duplicateMap = await findDuplicateHashes(ctx.supabaseAdmin, [sha256]);
  const existing = duplicateMap.get(sha256);

  if (existing) {
    await sendTelegramMessage(chatId, formatDuplicateNotice([existing]), {
      parse_mode: 'HTML',
    });
    return;
  }

  const parsed = parseCaptionShorthand(caption);

  const { data: jobRow, error: jobErr } = await ctx.supabaseAdmin
    .from('product_intake_jobs')
    .insert({
      created_by: ctx.operator.profileId,
      source_channel: 'telegram',
      processing_mode: 'free_local',
      backdrop_preset: 'warm_alabaster',
      video_duration_sec: 0,
      status: 'queued',
      total_items: 1,
      processed_items: 0,
    })
    .select('*')
    .single();

  if (jobErr || !jobRow) {
    throw new Error(`Failed to create intake job: ${jobErr?.message ?? 'unknown error'}`);
  }

  const job = jobRow as IntakeJobRow;
  const rawPath = await uploadRawBytesToIntakeBucket(ctx.supabaseAdmin, job.id, bytes, mime);

  const missingFields = parsed.price === null ? ['price'] : [];
  const { error: itemErr } = await ctx.supabaseAdmin
    .from('product_intake_items')
    .insert({
      job_id: job.id,
      raw_storage_paths: [rawPath],
      source_hashes: [sha256],
      title: parsed.title,
      slug: parsed.title ? slugifyProductTitle(parsed.title) : null,
      base_price: parsed.price,
      sku: parsed.sku,
      review_status: 'pending',
      missing_required_fields: missingFields,
      telegram_chat_id: chatId,
      telegram_user_id: ctx.operator.telegramUserId,
    });

  if (itemErr) {
    throw new Error(`Failed to create intake item: ${itemErr.message}`);
  }

  const prefix = parsed.title
    ? `✅ Staged <b>${escapeTelegramHtml(parsed.title)}</b>${parsed.price !== null ? ` (${formatInr(parsed.price)})` : ''}.`
    : '✅ Photo staged for catalog intake.';

  await sendSetupPrompt(
    ctx.supabaseAdmin,
    ctx.operator.telegramUserId,
    chatId,
    job,
    prefix,
  );
}

async function handleZipArchiveIntake(
  ctx: TelegramHandlerContext,
  chatId: number,
  doc: TelegramDocument,
): Promise<void> {
  if (typeof doc.file_size === 'number' && doc.file_size > MAX_ZIP_ARCHIVE_BYTES) {
    await sendTelegramMessage(
      chatId,
      `❌ ZIP archive exceeds the ${MAX_ZIP_ARCHIVE_BYTES / (1024 * 1024)} MB maximum limit.`,
    );
    return;
  }

  const zipBytes = await downloadTelegramFileById(doc.file_id, MAX_ZIP_ARCHIVE_BYTES);

  let extracted;
  try {
    extracted = await extractTelegramZipArchive(zipBytes);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Invalid ZIP archive.';
    await sendTelegramMessage(chatId, `❌ ZIP archive rejected: ${escapeTelegramHtml(reason)}`, {
      parse_mode: 'HTML',
    });
    return;
  }

  if (extracted.products.length === 0) {
    await sendTelegramMessage(
      chatId,
      '⚠️ No valid JPEG, PNG, or WebP product images were found inside the ZIP archive.',
    );
    return;
  }

  const allHashes: string[] = [];
  for (const product of extracted.products) {
    for (const img of product.images) {
      allHashes.push(img.sha256);
    }
  }

  const duplicateMap = await findDuplicateHashes(ctx.supabaseAdmin, allHashes);
  let skippedDuplicates = 0;

  const uniqueProducts = extracted.products
    .map((product) => {
      const uniqueImages = product.images.filter((img) => {
        if (duplicateMap.has(img.sha256)) {
          skippedDuplicates += 1;
          return false;
        }
        return true;
      });
      return {
        ...product,
        images: uniqueImages,
      };
    })
    .filter((product) => product.images.length > 0);

  if (uniqueProducts.length === 0) {
    await sendTelegramMessage(
      chatId,
      `♻️ All ${skippedDuplicates} image(s) in the archive already exist in your catalog (0 AI tokens burned).`,
    );
    return;
  }

  const { data: jobRow, error: jobErr } = await ctx.supabaseAdmin
    .from('product_intake_jobs')
    .insert({
      created_by: ctx.operator.profileId,
      source_channel: 'telegram',
      processing_mode: 'free_local',
      backdrop_preset: 'warm_alabaster',
      video_duration_sec: 0,
      status: 'queued',
      total_items: uniqueProducts.length,
      processed_items: 0,
    })
    .select('*')
    .single();

  if (jobErr || !jobRow) {
    throw new Error(`Failed to create batch intake job: ${jobErr?.message ?? 'unknown error'}`);
  }

  const job = jobRow as IntakeJobRow;

  for (const product of uniqueProducts) {
    const rawPaths: string[] = [];
    const sourceHashes: string[] = [];

    for (const img of product.images) {
      const path = await uploadRawBytesToIntakeBucket(
        ctx.supabaseAdmin,
        job.id,
        img.bytes,
        img.mimeType,
      );
      rawPaths.push(path);
      sourceHashes.push(img.sha256);
    }

    const { error: itemErr } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .insert({
        job_id: job.id,
        raw_storage_paths: rawPaths,
        source_hashes: sourceHashes,
        title: product.title,
        slug: slugifyProductTitle(product.title),
        base_price: product.base_price,
        compare_at_price: product.compare_at_price,
        sku: product.sku,
        weight_grams: product.weight_grams ?? 250,
        review_status: 'pending',
        missing_required_fields: product.base_price === null ? ['price'] : [],
        telegram_chat_id: chatId,
        telegram_user_id: ctx.operator.telegramUserId,
      });

    if (itemErr) {
      throw new Error(`Failed to insert batch item "${product.title}": ${itemErr.message}`);
    }
  }

  const summaryPrefix = `📦 Unpacked <b>${uniqueProducts.length}</b> product(s) from archive, skipped <b>${skippedDuplicates}</b> duplicate(s).`;
  await sendSetupPrompt(
    ctx.supabaseAdmin,
    ctx.operator.telegramUserId,
    chatId,
    job,
    summaryPrefix,
  );
}

/**
 * Handles incoming Telegram photos, image documents, media groups, and ZIP archives
 * for Phase 5B product auto-listing intake.
 */
export async function handleTelegramProductIntake(
  ctx: TelegramHandlerContext,
): Promise<boolean> {
  const message = ctx.message ?? ctx.update.message;
  if (!message) return false;

  const chatId = message.chat.id;

  if (!canRunProductIntake(ctx.operator.role)) {
    await sendTelegramMessage(
      chatId,
      '🔒 Product intake is restricted to Super Admin and Catalog Manager accounts.',
    );
    return true;
  }

  if (message.media_group_id) {
    const mediaFileId =
      pickHighestResPhotoFileId(message.photo) ??
      (isImageDocument(message.document) ? message.document?.file_id ?? null : null);

    if (!mediaFileId) {
      await sendTelegramMessage(
        chatId,
        '⚠️ Album frame ignored because it is not a supported JPEG/PNG/WebP image.',
      );
      return true;
    }

    const { data: existingGroupRows } = await ctx.supabaseAdmin
      .from('telegram_media_buffer')
      .select('id')
      .eq('media_group_id', message.media_group_id)
      .limit(1);

    const isFirstFrame = !existingGroupRows || existingGroupRows.length === 0;

    const { error: bufferErr } = await ctx.supabaseAdmin
      .from('telegram_media_buffer')
      .insert({
        media_group_id: message.media_group_id,
        telegram_user_id: ctx.operator.telegramUserId,
        chat_id: chatId,
        file_id: mediaFileId,
        caption: message.caption ?? null,
        processed: false,
      });

    if (bufferErr) {
      throw new Error(`Failed to buffer media group frame: ${bufferErr.message}`);
    }

    if (isFirstFrame) {
      await sendTelegramMessage(
        chatId,
        '📸 Album detected — buffering all photo angles (3s window) before setup…',
      );

      const edgeRuntime = (
        globalThis as { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } }
      ).EdgeRuntime;
      if (typeof edgeRuntime?.waitUntil === 'function') {
        const groupId = message.media_group_id;
        edgeRuntime.waitUntil(
          new Promise<void>((resolve) => setTimeout(resolve, MEDIA_GROUP_SETTLE_MS + 400))
            .then(() =>
              flushPendingTelegramMediaGroups(ctx.supabaseAdmin, {
                mediaGroupId: groupId,
                ignoreSettleWindow: true,
              }),
            )
            .catch(() => undefined),
        );
      }
    }
    return true;
  }

  if (isZipDocument(message.document) && message.document) {
    await handleZipArchiveIntake(ctx, chatId, message.document);
    return true;
  }

  const singleFileId =
    pickHighestResPhotoFileId(message.photo) ??
    (isImageDocument(message.document) ? message.document?.file_id ?? null : null);

  if (!singleFileId) {
    await sendTelegramMessage(
      chatId,
      '⚠️ Unsupported file type. Send a JPEG/PNG/WebP product photo, album, or a .zip archive (<= 20 MB).',
    );
    return true;
  }

  await handleSingleImageIntake(ctx, chatId, singleFileId, message.caption);
  return true;
}

/**
 * Handles nonce-protected inline callback actions for Telegram product intake:
 * `intake_mode`, `intake_bg`, `intake_vid`, `intake_run`, `intake_cloud`,
 * `intake_cancel`, `intake_commit`, `intake_edit_price`, `intake_edit_title`,
 * `intake_regen`, and `intake_skip`.
 */
export async function handleTelegramIntakeCallback(
  ctx: TelegramHandlerContext,
): Promise<void> {
  const callbackQuery = ctx.callbackQuery ?? ctx.update.callback_query;
  const action = ctx.nonceAction ?? '';
  const payload = ctx.noncePayload ?? {};
  const chatId = callbackQuery?.message?.chat.id ?? ctx.operator.telegramUserId;
  const messageId = callbackQuery?.message?.message_id;

  if (!canRunProductIntake(ctx.operator.role)) {
    if (callbackQuery?.id) {
      await answerTelegramCallbackQuery(
        callbackQuery.id,
        'Restricted to Super Admin / Catalog Manager.',
        true,
      );
    }
    return;
  }

  if (callbackQuery?.id) {
    await answerTelegramCallbackQuery(callbackQuery.id);
  }

  const jobId = typeof payload.jobId === 'string' ? payload.jobId : '';
  const itemId = typeof payload.itemId === 'string' ? payload.itemId : '';

  if (action === 'intake_mode' || action === 'intake_bg' || action === 'intake_vid') {
    if (!jobId) return;

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (action === 'intake_mode' && typeof payload.mode === 'string') {
      if (
        payload.mode === 'free_local' ||
        payload.mode === 'ai_editorial' ||
        payload.mode === 'keep_original'
      ) {
        patch.processing_mode = payload.mode;
      }
    } else if (action === 'intake_bg' && typeof payload.bg === 'string') {
      if (payload.bg === 'warm_alabaster' || payload.bg === 'studio_white') {
        patch.backdrop_preset = payload.bg;
      }
    } else if (action === 'intake_vid' && typeof payload.sec === 'number') {
      if ([0, 5, 8, 10, 15].includes(payload.sec)) {
        patch.video_duration_sec = payload.sec;
      }
    }

    const { data: updatedJob } = await ctx.supabaseAdmin
      .from('product_intake_jobs')
      .update(patch)
      .eq('id', jobId)
      .select('*')
      .single();

    if (!updatedJob) return;

    const { text, replyMarkup } = await buildSetupPromptMessage(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      updatedJob as IntakeJobRow,
    );

    if (messageId) {
      await editTelegramMessageText(chatId, messageId, text, {
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    } else {
      await sendTelegramMessage(chatId, text, {
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    }
    return;
  }

  if (action === 'intake_cancel') {
    if (!jobId) return;

    await ctx.supabaseAdmin
      .from('product_intake_items')
      .update({
        review_status: 'skipped',
        awaiting_field: null,
        updated_at: new Date().toISOString(),
      })
      .eq('job_id', jobId)
      .in('review_status', ['pending', 'needs_input', 'ready']);

    await ctx.supabaseAdmin
      .from('product_intake_jobs')
      .update({
        status: 'completed',
        error_message: 'Cancelled via Telegram',
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId);

    const cancelText = '❌ Intake job cancelled.';
    if (messageId) {
      await editTelegramMessageText(chatId, messageId, cancelText);
    } else {
      await sendTelegramMessage(chatId, cancelText);
    }
    return;
  }

  if (action === 'intake_run' || action === 'intake_cloud') {
    if (!jobId) return;

    const { data: jobRow } = await ctx.supabaseAdmin
      .from('product_intake_jobs')
      .select('*')
      .eq('id', jobId)
      .single();

    if (!jobRow) {
      await sendTelegramMessage(chatId, '⚠️ Intake job not found.');
      return;
    }

    const job = jobRow as IntakeJobRow;

    if (
      action === 'intake_run' &&
      (job.processing_mode === 'free_local' || job.video_duration_sec > 0)
    ) {
      const onlineCutoffIso = new Date(Date.now() - WORKER_ONLINE_WINDOW_MS).toISOString();
      const { data: workers } = await ctx.supabaseAdmin
        .from('worker_heartbeats')
        .select('worker_id, status, last_seen_at')
        .gte('last_seen_at', onlineCutoffIso)
        .limit(1);

      if (workers && workers.length > 0) {
        await ctx.supabaseAdmin
          .from('product_intake_jobs')
          .update({
            status: 'queued_for_worker',
            updated_at: new Date().toISOString(),
          })
          .eq('id', job.id);

        const workerId = String(
          (workers[0] as { worker_id?: string }).worker_id ?? 'media_studio',
        );
        const workerMsg =
          '🖥️ <b>Queued for $0 Local/VPS Media Worker</b>\n' +
          `Job <code>${escapeTelegramHtml(job.id)}</code> has been dispatched to worker <code>${escapeTelegramHtml(workerId)}</code>.`;

        if (messageId) {
          await editTelegramMessageText(chatId, messageId, workerMsg, {
            parse_mode: 'HTML',
          });
        } else {
          await sendTelegramMessage(chatId, workerMsg, { parse_mode: 'HTML' });
        }
        return;
      }

      const offlineButtons: TelegramInlineKeyboardButton[] = [
        await createNonceButton(
          ctx.supabaseAdmin,
          ctx.operator.telegramUserId,
          '☁️ Switch to Cloud AI',
          'intake_cloud',
          { jobId: job.id },
        ),
      ];

      const siteUrl = getPublicSiteUrl();
      const webAdminPath = `/admin/catalog/auto-list/${job.id}`;
      if (siteUrl) {
        offlineButtons.push({
          text: '🌐 Review in Web Admin',
          url: `${siteUrl}${webAdminPath}`,
        });
      }

      const cancelBtn = await createNonceButton(
        ctx.supabaseAdmin,
        ctx.operator.telegramUserId,
        '❌ Cancel',
        'intake_cancel',
        { jobId: job.id },
      );

      const offlineText = [
        '⚠️ <b>Local/VPS Media Worker Offline</b>',
        'No active worker heartbeat detected in the last 30 seconds.',
        siteUrl ? '' : `Web Admin: <code>${escapeTelegramHtml(webAdminPath)}</code>`,
        'Switch to Cloud AI (images only, no video) or review in Web Admin.',
      ]
        .filter(Boolean)
        .join('\n');

      const keyboard: TelegramInlineKeyboardMarkup = {
        inline_keyboard: [offlineButtons, [cancelBtn]],
      };

      if (messageId) {
        await editTelegramMessageText(chatId, messageId, offlineText, {
          parse_mode: 'HTML',
          reply_markup: keyboard,
        });
      } else {
        await sendTelegramMessage(chatId, offlineText, {
          parse_mode: 'HTML',
          reply_markup: keyboard,
        });
      }
      return;
    }

    const effectiveMode: 'ai_editorial' | 'keep_original' =
      job.processing_mode === 'keep_original' && action !== 'intake_cloud'
        ? 'keep_original'
        : 'ai_editorial';

    if (messageId) {
      await editTelegramMessageText(
        chatId,
        messageId,
        '⏳ Processing product photos & running Vision metadata scan…',
      );
    } else {
      await sendTelegramMessage(
        chatId,
        '⏳ Processing product photos & running Vision metadata scan…',
      );
    }

    await runCloudIntakeJob(ctx, job, chatId, effectiveMode);
    return;
  }

  if (action === 'intake_commit') {
    if (!itemId) return;
    const targetStatus = payload.targetStatus === 'active' ? 'active' : 'draft';

    const { data: itemRow } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .select('*')
      .eq('id', itemId)
      .single();

    if (!itemRow) {
      await sendTelegramMessage(chatId, '⚠️ Intake item not found.');
      return;
    }

    const item = itemRow as IntakeItemRow;

    if (targetStatus === 'active') {
      if (item.base_price === null || item.base_price === undefined || item.base_price < 0) {
        await promptForMissingPrice(
          ctx.supabaseAdmin,
          ctx.operator.telegramUserId,
          chatId,
          item,
        );
        return;
      }
      if (!item.category_id) {
        await sendTelegramMessage(
          chatId,
          '⚠️ Cannot publish live without a category. Tap <b>Save Draft</b> or complete category assignment in Web Admin.',
          { parse_mode: 'HTML' },
        );
        return;
      }
    }

    const { data: productId, error: commitErr } = await ctx.supabaseAdmin.rpc(
      'commit_intake_item_to_catalog',
      {
        p_intake_item_id: itemId,
        p_target_status: targetStatus,
      },
    );

    if (commitErr) {
      await sendTelegramMessage(
        chatId,
        `❌ Failed to commit item: ${escapeTelegramHtml(commitErr.message)}`,
        { parse_mode: 'HTML' },
      );
      return;
    }

    await ctx.supabaseAdmin
      .from('product_intake_items')
      .update({ awaiting_field: null })
      .eq('id', itemId);

    const statusText = targetStatus === 'active' ? '🚀 Published Live' : '📝 Saved as Draft';
    const productLink = buildAdminLinkText(`/admin/products/${String(productId ?? '')}`);
    await sendTelegramMessage(
      chatId,
      `${statusText}: <b>${escapeTelegramHtml(item.title ?? 'Untitled Gift Draft')}</b>\nProduct: <code>${escapeTelegramHtml(productLink)}</code>`,
      { parse_mode: 'HTML' },
    );

    await advanceToNextMissingPriceItem(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      chatId,
      item.job_id,
    );
    return;
  }

  if (action === 'intake_edit_price' || action === 'intake_edit_title') {
    if (!itemId) return;

    const field = action === 'intake_edit_title' ? 'title' : 'price';

    await ctx.supabaseAdmin
      .from('product_intake_items')
      .update({ awaiting_field: null })
      .eq('telegram_user_id', ctx.operator.telegramUserId)
      .not('awaiting_field', 'is', null);

    const { data: itemRow } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .update({
        awaiting_field: field,
        updated_at: new Date().toISOString(),
      })
      .eq('id', itemId)
      .select('id, title')
      .single();

    if (!itemRow) return;
    const displayTitle = (itemRow as { title?: string | null }).title ?? 'Untitled Gift Item';

    const promptText =
      field === 'price'
        ? `✏️ Reply with the new retail price in ₹ for <b>${escapeTelegramHtml(displayTitle)}</b> (e.g. <code>499</code>).`
        : `✏️ Reply with the new product title for <b>${escapeTelegramHtml(displayTitle)}</b>.`;

    await sendTelegramMessage(chatId, promptText, { parse_mode: 'HTML' });
    return;
  }

  if (action === 'intake_regen') {
    if (!itemId) return;

    const { data: itemRow } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .select('*')
      .eq('id', itemId)
      .single();

    if (!itemRow) return;
    const item = itemRow as IntakeItemRow;

    const { data: jobRow } = await ctx.supabaseAdmin
      .from('product_intake_jobs')
      .select('*')
      .eq('id', item.job_id)
      .single();

    if (!jobRow) return;
    const job = jobRow as IntakeJobRow;

    await sendTelegramMessage(chatId, '🔄 Regenerating studio assets & metadata…');

    const effectiveMode: 'ai_editorial' | 'keep_original' =
      job.processing_mode === 'keep_original' ? 'keep_original' : 'ai_editorial';

    await invokeStudioOrFallback(
      ctx.supabaseAdmin,
      ctx.operator.profileId,
      job,
      item,
      effectiveMode,
    );
    const refreshed = await invokeVisionOrFallback(
      ctx.supabaseAdmin,
      ctx.operator.profileId,
      item,
    );

    if (refreshed.base_price === null) {
      await promptForMissingPrice(
        ctx.supabaseAdmin,
        ctx.operator.telegramUserId,
        chatId,
        refreshed,
      );
    } else {
      await sendIntakePreviewCard(ctx, refreshed, job.total_items);
    }
    return;
  }

  if (action === 'intake_skip') {
    if (!itemId) return;

    const { data: skippedRow } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .update({
        review_status: 'skipped',
        awaiting_field: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', itemId)
      .select('id, job_id, title')
      .single();

    if (!skippedRow) return;
    const skipped = skippedRow as { id: string; job_id: string; title: string | null };

    const { count: remainingCount } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .select('id', { count: 'exact', head: true })
      .eq('job_id', skipped.job_id)
      .in('review_status', ['pending', 'needs_input', 'ready']);

    if ((remainingCount ?? 0) === 0) {
      await ctx.supabaseAdmin
        .from('product_intake_jobs')
        .update({ status: 'completed', updated_at: new Date().toISOString() })
        .eq('id', skipped.job_id);
    }

    await sendTelegramMessage(
      chatId,
      `⏭️ Skipped <b>${escapeTelegramHtml(skipped.title ?? 'Untitled Gift Item')}</b>.`,
      { parse_mode: 'HTML' },
    );

    await advanceToNextMissingPriceItem(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      chatId,
      skipped.job_id,
    );
  }
}

/**
 * Handles conversational text replies when an intake item is awaiting a field
 * (`price` or `title`) from `operator.telegramUserId`.
 * Returns true if an active awaiting intake reply was handled, false otherwise.
 */
export async function handleTelegramActiveIntakeReply(
  ctx: TelegramHandlerContext,
): Promise<boolean> {
  const message = ctx.message ?? ctx.update.message;
  const text = message?.text?.trim();
  if (!message || !text) {
    return false;
  }

  const chatId = message.chat.id;

  const { data: activeRows } = await ctx.supabaseAdmin
    .from('product_intake_items')
    .select('*')
    .eq('telegram_user_id', ctx.operator.telegramUserId)
    .not('awaiting_field', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(1);

  const activeItem = (activeRows?.[0] ?? null) as IntakeItemRow | null;
  if (!activeItem || !activeItem.awaiting_field) {
    return false;
  }

  if (!canRunProductIntake(ctx.operator.role)) {
    await sendTelegramMessage(
      chatId,
      '🔒 Product intake replies require Super Admin or Catalog Manager permissions.',
    );
    return true;
  }

  if (activeItem.awaiting_field === 'price') {
    const parsedPrice = parseInrPriceReply(text);
    if (parsedPrice === null) {
      const buttons: TelegramInlineKeyboardButton[] = [
        await createNonceButton(
          ctx.supabaseAdmin,
          ctx.operator.telegramUserId,
          '📝 Save Draft',
          'intake_commit',
          { itemId: activeItem.id, targetStatus: 'draft' },
        ),
        await createNonceButton(
          ctx.supabaseAdmin,
          ctx.operator.telegramUserId,
          '⏭️ Skip',
          'intake_skip',
          { itemId: activeItem.id },
        ),
      ];

      await sendTelegramMessage(
        chatId,
        '⚠️ Please reply with a valid positive INR price (e.g. <code>499</code>, <code>Rs 499</code>, or <code>₹1,299.50</code>), or tap [Save Draft].',
        {
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [buttons] },
        },
      );
      return true;
    }

    const existingVariants = Array.isArray(activeItem.variants)
      ? (activeItem.variants as Array<Record<string, unknown>>)
      : [];

    const updatedVariants =
      existingVariants.length > 0
        ? existingVariants.map((variant) => ({
            ...variant,
            price: parsedPrice,
            is_available: true,
            track_inventory: false,
          }))
        : [
            {
              label: 'Standard',
              attributes: {},
              price: parsedPrice,
              compare_at_price: activeItem.compare_at_price,
              sku: activeItem.sku,
              weight_grams: activeItem.weight_grams ?? 250,
              is_available: true,
              track_inventory: false,
            },
          ];

    const nextMissing = (activeItem.missing_required_fields ?? []).filter(
      (field) => field !== 'price',
    );
    const nextReviewStatus =
      activeItem.category_id && nextMissing.length === 0 ? 'ready' : 'needs_input';

    const { data: updatedRow, error: updateErr } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .update({
        base_price: parsedPrice,
        awaiting_field: null,
        missing_required_fields: nextMissing,
        review_status: nextReviewStatus,
        variants: updatedVariants,
        updated_at: new Date().toISOString(),
      })
      .eq('id', activeItem.id)
      .select('*')
      .single();

    if (updateErr || !updatedRow) {
      throw new Error(`Failed to update item price: ${updateErr?.message ?? 'unknown error'}`);
    }

    const { count: batchCount } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .select('id', { count: 'exact', head: true })
      .eq('job_id', activeItem.job_id);

    await sendIntakePreviewCard(ctx, updatedRow as IntakeItemRow, batchCount ?? 1);

    await advanceToNextMissingPriceItem(
      ctx.supabaseAdmin,
      ctx.operator.telegramUserId,
      chatId,
      activeItem.job_id,
    );
    return true;
  }

  if (activeItem.awaiting_field === 'title') {
    const nextTitle = text.trim();
    if (nextTitle.length < 2) {
      await sendTelegramMessage(
        chatId,
        '⚠️ Please reply with a product title of at least 2 characters.',
      );
      return true;
    }

    const nextMissing = (activeItem.missing_required_fields ?? []).filter(
      (field) => field !== 'title',
    );
    const nextReviewStatus =
      activeItem.category_id &&
      activeItem.base_price !== null &&
      nextMissing.length === 0
        ? 'ready'
        : 'needs_input';

    const { data: updatedRow, error: updateErr } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .update({
        title: nextTitle,
        slug: slugifyProductTitle(nextTitle),
        awaiting_field: null,
        missing_required_fields: nextMissing,
        review_status: nextReviewStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', activeItem.id)
      .select('*')
      .single();

    if (updateErr || !updatedRow) {
      throw new Error(`Failed to update item title: ${updateErr?.message ?? 'unknown error'}`);
    }

    const { count: batchCount } = await ctx.supabaseAdmin
      .from('product_intake_items')
      .select('id', { count: 'exact', head: true })
      .eq('job_id', activeItem.job_id);

    await sendIntakePreviewCard(ctx, updatedRow as IntakeItemRow, batchCount ?? 1);
    return true;
  }

  return false;
}

/**
 * Consolidates settled `telegram_media_buffer` groups into multi-photo
 * `product_intake_items` rows, runs SHA-256 deduplication, and sends the
 * Setup Prompt ("Ask Owner First") to each group's chat.
 */
export async function flushPendingTelegramMediaGroups(
  supabaseAdmin: SupabaseClient,
  options: { mediaGroupId?: string; ignoreSettleWindow?: boolean } = {},
): Promise<FlushMediaGroupsResult> {
  const result: FlushMediaGroupsResult = {
    groupsScanned: 0,
    groupsFlushed: 0,
    itemsCreated: 0,
    duplicatesSkipped: 0,
    errors: [],
  };

  let query = supabaseAdmin
    .from('telegram_media_buffer')
    .select('*')
    .eq('processed', false)
    .order('created_at', { ascending: true });

  if (options.mediaGroupId) {
    query = query.eq('media_group_id', options.mediaGroupId);
  } else if (!options.ignoreSettleWindow) {
    const cutoffIso = new Date(Date.now() - MEDIA_GROUP_SETTLE_MS).toISOString();
    query = query.lte('created_at', cutoffIso);
  }

  const { data: bufferedRows, error: queryErr } = await query.limit(200);
  if (queryErr) {
    throw new Error(`Failed to query telegram_media_buffer: ${queryErr.message}`);
  }

  const rows = (bufferedRows ?? []) as MediaBufferRow[];
  if (rows.length === 0) {
    return result;
  }

  const groupsById = new Map<string, MediaBufferRow[]>();
  for (const row of rows) {
    const list = groupsById.get(row.media_group_id) ?? [];
    list.push(row);
    groupsById.set(row.media_group_id, list);
  }

  for (const [mediaGroupId, groupRows] of groupsById.entries()) {
    result.groupsScanned += 1;

    if (!options.ignoreSettleWindow) {
      const latestCreatedAt = groupRows.reduce((maxMs, row) => {
        const ms = Date.parse(row.created_at);
        return Number.isFinite(ms) && ms > maxMs ? ms : maxMs;
      }, 0);
      if (latestCreatedAt > Date.now() - MEDIA_GROUP_SETTLE_MS) {
        continue;
      }
    }

    const { data: claimedData, error: claimErr } = await supabaseAdmin
      .from('telegram_media_buffer')
      .update({ processed: true })
      .eq('media_group_id', mediaGroupId)
      .eq('processed', false)
      .select('*')
      .order('created_at', { ascending: true });

    if (claimErr) {
      result.errors.push(`Group ${mediaGroupId}: ${claimErr.message}`);
      continue;
    }

    const claimed = (claimedData ?? []) as MediaBufferRow[];
    if (claimed.length === 0) {
      continue;
    }

    const primary = claimed[0]!;
    const chatId = primary.chat_id;
    const telegramUserId = primary.telegram_user_id;

    try {
      const { data: authUser } = await supabaseAdmin
        .from('telegram_authorized_users')
        .select('profile_id, is_active, profiles!inner(id, role)')
        .eq('telegram_user_id', telegramUserId)
        .eq('is_active', true)
        .maybeSingle();

      const profileRecord = authUser as {
        profile_id?: string;
        profiles?: { role?: CanonicalStaffRole } | Array<{ role?: CanonicalStaffRole }>;
      } | null;

      const profileRole = Array.isArray(profileRecord?.profiles)
        ? profileRecord?.profiles[0]?.role
        : profileRecord?.profiles?.role;

      if (
        !profileRecord?.profile_id ||
        !profileRole ||
        !canRunProductIntake(profileRole)
      ) {
        await sendTelegramMessage(
          chatId,
          '🔒 Album intake rejected: operator is not authorized as Super Admin or Catalog Manager.',
        );
        continue;
      }

      const downloadedFrames: Array<{
        bytes: Uint8Array;
        mime: SupportedImageMime;
        sha256: string;
      }> = [];

      for (const frame of claimed.slice(0, 10)) {
        const bytes = await downloadTelegramFileById(frame.file_id, MAX_ZIP_ARCHIVE_BYTES);
        const mime = detectMagicBytesMime(bytes);
        if (!mime) continue;
        const sha256 = await computeSha256Hex(bytes);
        downloadedFrames.push({ bytes, mime, sha256 });
      }

      if (downloadedFrames.length === 0) {
        await sendTelegramMessage(
          chatId,
          '⚠️ No valid JPEG, PNG, or WebP frames were found in that album.',
        );
        continue;
      }

      const duplicateMap = await findDuplicateHashes(
        supabaseAdmin,
        downloadedFrames.map((f) => f.sha256),
      );

      const uniqueFrames = downloadedFrames.filter((frame) => {
        if (duplicateMap.has(frame.sha256)) {
          result.duplicatesSkipped += 1;
          return false;
        }
        return true;
      });

      const firstCaption = claimed.find(
        (r) => typeof r.caption === 'string' && r.caption.trim(),
      )?.caption;
      const parsed = parseCaptionShorthand(firstCaption);

      if (uniqueFrames.length === 0) {
        const matches = Array.from(duplicateMap.values());
        await sendTelegramMessage(chatId, formatDuplicateNotice(matches), {
          parse_mode: 'HTML',
        });
        result.groupsFlushed += 1;
        continue;
      }

      const { data: jobRow, error: jobErr } = await supabaseAdmin
        .from('product_intake_jobs')
        .insert({
          created_by: profileRecord.profile_id,
          source_channel: 'telegram',
          processing_mode: 'free_local',
          backdrop_preset: 'warm_alabaster',
          video_duration_sec: 0,
          status: 'queued',
          total_items: 1,
          processed_items: 0,
        })
        .select('*')
        .single();

      if (jobErr || !jobRow) {
        throw new Error(`Failed to create album intake job: ${jobErr?.message ?? 'unknown'}`);
      }

      const job = jobRow as IntakeJobRow;
      const rawPaths: string[] = [];
      const sourceHashes: string[] = [];

      for (const frame of uniqueFrames) {
        const path = await uploadRawBytesToIntakeBucket(
          supabaseAdmin,
          job.id,
          frame.bytes,
          frame.mime,
        );
        rawPaths.push(path);
        sourceHashes.push(frame.sha256);
      }

      const { error: itemErr } = await supabaseAdmin
        .from('product_intake_items')
        .insert({
          job_id: job.id,
          raw_storage_paths: rawPaths,
          source_hashes: sourceHashes,
          title: parsed.title,
          slug: parsed.title ? slugifyProductTitle(parsed.title) : null,
          base_price: parsed.price,
          sku: parsed.sku,
          review_status: 'pending',
          missing_required_fields: parsed.price === null ? ['price'] : [],
          telegram_chat_id: chatId,
          telegram_user_id: telegramUserId,
        });

      if (itemErr) {
        throw new Error(`Failed to insert album intake item: ${itemErr.message}`);
      }

      await supabaseAdmin
        .from('telegram_media_buffer')
        .update({ intake_batch_id: job.id })
        .eq('media_group_id', mediaGroupId);

      const skippedInGroup = downloadedFrames.length - uniqueFrames.length;
      const prefixLines = [
        `📸 Grouped <b>${uniqueFrames.length}</b> photo angle(s) into 1 product item.`,
        skippedInGroup > 0
          ? `♻️ Skipped <b>${skippedInGroup}</b> duplicate frame(s) via SHA-256.`
          : null,
      ].filter((line): line is string => line !== null);

      await sendSetupPrompt(
        supabaseAdmin,
        telegramUserId,
        chatId,
        job,
        prefixLines.join('\n'),
      );

      result.groupsFlushed += 1;
      result.itemsCreated += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected media group flush error.';
      result.errors.push(`Group ${mediaGroupId}: ${message}`);
    }
  }

  return result;
}
