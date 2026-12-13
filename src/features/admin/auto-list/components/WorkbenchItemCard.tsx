import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Film,
  Gift,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Wand2,
} from 'lucide-react';
import { Badge, Button, Input, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import type {
  IntakeTaxonomyData,
  ProductIntakeItem,
  SuggestedTagEntry,
  UpdateIntakeItemPatch,
} from '@/services/admin/adminIntakeService';
import { SeoSnippetPreview } from './SeoSnippetPreview';

export interface WorkbenchItemCardProps {
  item: ProductIntakeItem;
  rawImageUrls: string[];
  taxonomy: IntakeTaxonomyData;
  canEditCatalog: boolean;
  isBusy?: boolean;
  isRegenerating?: boolean;
  onPatchItem: (itemId: string, patch: UpdateIntakeItemPatch) => Promise<ProductIntakeItem | void>;
  onCommitItem: (
    itemId: string,
    latestPatch: UpdateIntakeItemPatch,
    targetStatus: 'draft' | 'active',
  ) => Promise<void>;
  onRegenerateImages: (item: ProductIntakeItem) => Promise<void>;
  onSkipItem: (itemId: string) => Promise<void>;
}

function slugifyLocal(text: string): string {
  return (
    text
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || ''
  );
}

const REVIEW_STATUS_BADGE: Record<
  ProductIntakeItem['review_status'],
  { label: string; variant: 'default' | 'brand' | 'trust' | 'subtle' }
> = {
  pending: { label: 'Pending Scan', variant: 'subtle' },
  needs_input: { label: 'Needs Input', variant: 'brand' },
  ready: { label: 'Ready to Commit', variant: 'trust' },
  draft_saved: { label: 'Saved as Draft', variant: 'default' },
  published: { label: 'Published Live', variant: 'trust' },
  skipped: { label: 'Skipped', variant: 'subtle' },
  archived: { label: 'Archived', variant: 'subtle' },
};

export function WorkbenchItemCard({
  item,
  rawImageUrls,
  taxonomy,
  canEditCatalog,
  isBusy = false,
  isRegenerating = false,
  onPatchItem,
  onCommitItem,
  onRegenerateImages,
  onSkipItem,
}: WorkbenchItemCardProps) {
  // Local controlled draft state synchronized when switching items
  const [title, setTitle] = useState(item.title ?? '');
  const [slug, setSlug] = useState(item.slug ?? '');
  const [shortDescription, setShortDescription] = useState(item.short_description ?? '');
  const [longDescription, setLongDescription] = useState(item.long_description ?? '');
  const [bulletText, setBulletText] = useState(item.bullet_points.join('\n'));
  const [basePriceStr, setBasePriceStr] = useState(
    item.base_price !== null && item.base_price !== undefined ? String(item.base_price) : '',
  );
  const [compareAtPriceStr, setCompareAtPriceStr] = useState(
    item.compare_at_price !== null && item.compare_at_price !== undefined
      ? String(item.compare_at_price)
      : '',
  );
  const [sku, setSku] = useState(item.sku ?? '');
  const [weightGramsStr, setWeightGramsStr] = useState(
    item.weight_grams !== null && item.weight_grams !== undefined
      ? String(item.weight_grams)
      : '250',
  );
  const [categoryId, setCategoryId] = useState(item.category_id ?? '');
  const [subcategoryId, setSubcategoryId] = useState(item.subcategory_id ?? '');
  const [suggestedTags, setSuggestedTags] = useState<SuggestedTagEntry[]>(
    item.suggested_tag_slugs,
  );
  const [suggestedCollections, setSuggestedCollections] = useState<string[]>(
    item.suggested_collection_slugs,
  );
  const [isPersonalizable, setIsPersonalizable] = useState(item.is_personalizable);
  const [supportsText, setSupportsText] = useState(
    Boolean(item.personalization_schema?.supports_text ?? item.is_personalizable),
  );
  const [supportsPhoto, setSupportsPhoto] = useState(
    Boolean(item.personalization_schema?.supports_photo ?? false),
  );
  const [textLabel, setTextLabel] = useState(
    typeof item.personalization_schema?.text_label === 'string'
      ? item.personalization_schema.text_label
      : 'Custom Name / Engraving',
  );
  const [isHamperEligible, setIsHamperEligible] = useState(item.is_hamper_eligible);
  const [dimensionsText, setDimensionsText] = useState(
    typeof item.dimensions_care?.dimensions === 'string'
      ? item.dimensions_care.dimensions
      : '',
  );
  const [careText, setCareText] = useState(
    typeof item.dimensions_care?.care === 'string'
      ? item.dimensions_care.care
      : typeof item.dimensions_care?.care_instructions === 'string'
        ? item.dimensions_care.care_instructions
        : '',
  );
  const [seoTitle, setSeoTitle] = useState(item.seo_title ?? '');
  const [seoDescription, setSeoDescription] = useState(item.seo_description ?? '');
  const [studioUrls, setStudioUrls] = useState<string[]>(item.studio_image_urls);

  // Left-pane preview state
  const [previewMode, setPreviewMode] = useState<'studio' | 'raw'>('studio');
  const [activeIndex, setActiveIndex] = useState(0);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [selectedTagToAdd, setSelectedTagToAdd] = useState('');
  const [isDirty, setIsDirty] = useState(false);

  // Re-sync local state when item id or external studio URLs/status change
  useEffect(() => {
    setTitle(item.title ?? '');
    setSlug(item.slug ?? '');
    setShortDescription(item.short_description ?? '');
    setLongDescription(item.long_description ?? '');
    setBulletText(item.bullet_points.join('\n'));
    setBasePriceStr(
      item.base_price !== null && item.base_price !== undefined ? String(item.base_price) : '',
    );
    setCompareAtPriceStr(
      item.compare_at_price !== null && item.compare_at_price !== undefined
        ? String(item.compare_at_price)
        : '',
    );
    setSku(item.sku ?? '');
    setWeightGramsStr(
      item.weight_grams !== null && item.weight_grams !== undefined
        ? String(item.weight_grams)
        : '250',
    );
    setCategoryId(item.category_id ?? '');
    setSubcategoryId(item.subcategory_id ?? '');
    setSuggestedTags(item.suggested_tag_slugs);
    setSuggestedCollections(item.suggested_collection_slugs);
    setIsPersonalizable(item.is_personalizable);
    setSupportsText(
      Boolean(item.personalization_schema?.supports_text ?? item.is_personalizable),
    );
    setSupportsPhoto(Boolean(item.personalization_schema?.supports_photo ?? false));
    setTextLabel(
      typeof item.personalization_schema?.text_label === 'string'
        ? item.personalization_schema.text_label
        : 'Custom Name / Engraving',
    );
    setIsHamperEligible(item.is_hamper_eligible);
    setDimensionsText(
      typeof item.dimensions_care?.dimensions === 'string'
        ? item.dimensions_care.dimensions
        : '',
    );
    setCareText(
      typeof item.dimensions_care?.care === 'string'
        ? item.dimensions_care.care
        : typeof item.dimensions_care?.care_instructions === 'string'
          ? item.dimensions_care.care_instructions
          : '',
    );
    setSeoTitle(item.seo_title ?? '');
    setSeoDescription(item.seo_description ?? '');
    setStudioUrls(item.studio_image_urls);
    setActiveIndex(0);
    setIsDirty(false);
  }, [item.id, item.updated_at]);

  const parsedPrice = useMemo(() => {
    const trimmed = basePriceStr.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.round(num * 100) / 100;
  }, [basePriceStr]);

  const parsedCompareAtPrice = useMemo(() => {
    const trimmed = compareAtPriceStr.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.round(num * 100) / 100;
  }, [compareAtPriceStr]);

  const parsedWeightGrams = useMemo(() => {
    const trimmed = weightGramsStr.trim();
    if (!trimmed) return 250;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return 250;
    return Math.round(num);
  }, [weightGramsStr]);

  const missingPrice = parsedPrice === null;
  const missingTitle = title.trim().length === 0;
  const missingCategory = categoryId.trim().length === 0;

  const missingFields = useMemo(() => {
    const list: string[] = [];
    if (missingTitle) list.push('title');
    if (missingCategory) list.push('category_id');
    if (missingPrice) list.push('price');
    return list;
  }, [missingTitle, missingCategory, missingPrice]);

  const canPublishLive =
    canEditCatalog &&
    !missingTitle &&
    !missingCategory &&
    !missingPrice &&
    item.review_status !== 'published' &&
    item.review_status !== 'skipped' &&
    item.review_status !== 'archived';

  const isLockedCommitted =
    item.review_status === 'published' ||
    item.review_status === 'skipped' ||
    item.review_status === 'archived';

  const filteredSubcategories = useMemo(
    () => taxonomy.subcategories.filter((sc) => sc.category_id === categoryId),
    [taxonomy.subcategories, categoryId],
  );

  const availableTagsToAdd = useMemo(() => {
    const selected = new Set(suggestedTags.map((t) => t.slug));
    return taxonomy.giftTags.filter((gt) => !selected.has(gt.slug));
  }, [taxonomy.giftTags, suggestedTags]);

  const giftTagLabelMap = useMemo(
    () => new Map(taxonomy.giftTags.map((gt) => [gt.slug, gt])),
    [taxonomy.giftTags],
  );

  const buildPatch = (): UpdateIntakeItemPatch => {
    const bullets = bulletText
      .split('\n')
      .map((b) => b.trim())
      .filter(Boolean);

    const nextSlug = slug.trim() || slugifyLocal(title);
    const nextReviewStatus =
      item.review_status === 'draft_saved' ||
      item.review_status === 'published' ||
      item.review_status === 'skipped' ||
      item.review_status === 'archived'
        ? item.review_status
        : missingFields.length === 0
          ? 'ready'
          : 'needs_input';

    return {
      studio_image_urls: studioUrls,
      title: title.trim() || null,
      slug: nextSlug || null,
      short_description: shortDescription.trim() || null,
      long_description: longDescription.trim() || null,
      bullet_points: bullets,
      base_price: parsedPrice,
      compare_at_price: parsedCompareAtPrice,
      sku: sku.trim() || null,
      weight_grams: parsedWeightGrams,
      category_id: categoryId || null,
      subcategory_id: subcategoryId || null,
      suggested_tag_slugs: suggestedTags,
      suggested_collection_slugs: suggestedCollections,
      is_personalizable: isPersonalizable,
      personalization_schema: isPersonalizable
        ? {
            ...item.personalization_schema,
            enabled: true,
            supports_text: supportsText,
            supports_photo: supportsPhoto,
            text_label: textLabel.trim() || 'Custom Name / Engraving',
            max_text_characters: Number(item.personalization_schema?.max_text_characters ?? 24),
            supports_gift_note: true,
          }
        : {},
      is_hamper_eligible: isHamperEligible,
      dimensions_care: {
        ...item.dimensions_care,
        ...(dimensionsText.trim() ? { dimensions: dimensionsText.trim() } : {}),
        ...(careText.trim() ? { care: careText.trim() } : {}),
      },
      variants: [
        {
          label: 'Standard',
          attributes: {},
          price: parsedPrice,
          compare_at_price: parsedCompareAtPrice,
          sku: sku.trim() || null,
          weight_grams: parsedWeightGrams,
          is_available: true,
          track_inventory: false,
        },
      ],
      seo_title: seoTitle.trim() || null,
      seo_description: seoDescription.trim() || null,
      missing_required_fields: missingFields,
      review_status: nextReviewStatus,
    };
  };

  const handleSaveFieldEdits = async () => {
    if (!canEditCatalog || isLockedCommitted) return;
    await onPatchItem(item.id, buildPatch());
    setIsDirty(false);
  };

  // Media strip actions
  const persistMediaOrder = async (nextUrls: string[], nextActiveIndex = 0) => {
    setStudioUrls(nextUrls);
    setActiveIndex(Math.max(0, Math.min(nextActiveIndex, nextUrls.length - 1)));
    setIsDirty(false);
    await onPatchItem(item.id, { studio_image_urls: nextUrls });
  };

  const handlePromoteToHero = async (idx: number) => {
    if (idx <= 0 || idx >= studioUrls.length || !canEditCatalog || isLockedCommitted) return;
    const target = studioUrls[idx];
    if (!target) return;
    const reordered = [target, ...studioUrls.filter((_, i) => i !== idx)];
    await persistMediaOrder(reordered, 0);
  };

  const handleDeleteView = async (idx: number) => {
    if (studioUrls.length <= 1 || !canEditCatalog || isLockedCommitted) return;
    const nextUrls = studioUrls.filter((_, i) => i !== idx);
    await persistMediaOrder(nextUrls, Math.min(activeIndex, nextUrls.length - 1));
  };

  const handleDragStart = (idx: number) => {
    setDraggedIdx(idx);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  };

  const handleDrop = async (targetIdx: number) => {
    if (
      draggedIdx === null ||
      draggedIdx === targetIdx ||
      !canEditCatalog ||
      isLockedCommitted
    ) {
      setDraggedIdx(null);
      return;
    }
    const next = [...studioUrls];
    const [moved] = next.splice(draggedIdx, 1);
    if (!moved) {
      setDraggedIdx(null);
      return;
    }
    next.splice(targetIdx, 0, moved);
    setDraggedIdx(null);
    await persistMediaOrder(next, targetIdx);
  };

  const handleAddTag = () => {
    if (!selectedTagToAdd) return;
    if (suggestedTags.some((t) => t.slug === selectedTagToAdd)) return;
    setSuggestedTags((prev) => [
      ...prev,
      { slug: selectedTagToAdd, relevance_weight: 7 },
    ]);
    setSelectedTagToAdd('');
    setIsDirty(true);
  };

  const handleUpdateTagWeight = (tagSlug: string, weight: number) => {
    const clamped = Math.min(100, Math.max(1, Math.round(weight)));
    setSuggestedTags((prev) =>
      prev.map((t) => (t.slug === tagSlug ? { ...t, relevance_weight: clamped } : t)),
    );
    setIsDirty(true);
  };

  const handleRemoveTag = (tagSlug: string) => {
    setSuggestedTags((prev) => prev.filter((t) => t.slug !== tagSlug));
    setIsDirty(true);
  };

  const handleToggleCollection = (colSlug: string) => {
    setSuggestedCollections((prev) =>
      prev.includes(colSlug) ? prev.filter((s) => s !== colSlug) : [...prev, colSlug],
    );
    setIsDirty(true);
  };

  const displayedUrls = previewMode === 'raw' ? rawImageUrls : studioUrls;
  const activeUrl = displayedUrls[activeIndex] ?? displayedUrls[0] ?? null;
  const statusMeta = REVIEW_STATUS_BADGE[item.review_status];

  return (
    <article className="rounded-sm border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
      {/* Top Item Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
          {item.confidence_score !== null && (
            <Badge variant="subtle">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              AI Confidence {Math.round(item.confidence_score * 100)}%
            </Badge>
          )}
          <Badge variant="trust" title="Always-Available Policy enforced">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Always-Available Stock (Default)
          </Badge>
          {isDirty && !isLockedCommitted && (
            <span className="text-xs font-medium text-amber-700">
              Unsaved edits
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {item.committed_product_id && (
            <Link
              to="/admin/catalog"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-slate-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              View in Catalog
              <ExternalLink className="h-3 w-3 text-slate-400" aria-hidden="true" />
            </Link>
          )}
          {isDirty && !isLockedCommitted && canEditCatalog && (
            <Button
              variant="subtle"
              size="sm"
              disabled={isBusy}
              onClick={handleSaveFieldEdits}
            >
              Save Edits
            </Button>
          )}
        </div>
      </header>

      {/* Split-Screen Workbench Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT PANE: Visual Canvas & Media Strip */}
        <section
          aria-label="Visual Studio Canvas and Media Strip"
          className="border-b border-[#E2E8F0] bg-[#FAF8F5]/60 p-4 sm:p-6 lg:col-span-5 lg:border-b-0 lg:border-r space-y-4"
        >
          {/* Before (Raw) vs After (4:5 Studio) Toggle */}
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Image Comparison Mode"
              className="inline-flex rounded-sm border border-[#E2E8F0] bg-white p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === 'studio'}
                onClick={() => {
                  setPreviewMode('studio');
                  setActiveIndex(0);
                }}
                className={[
                  'min-h-[36px] rounded-sm px-3 text-xs font-medium transition-colors',
                  previewMode === 'studio'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900',
                ].join(' ')}
              >
                After · 4:5 Studio ({studioUrls.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === 'raw'}
                onClick={() => {
                  setPreviewMode('raw');
                  setActiveIndex(0);
                }}
                className={[
                  'min-h-[36px] rounded-sm px-3 text-xs font-medium transition-colors',
                  previewMode === 'raw'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900',
                ].join(' ')}
              >
                Before · Raw ({rawImageUrls.length})
              </button>
            </div>

            <Button
              variant="secondary"
              size="sm"
              disabled={isBusy || isRegenerating || !canEditCatalog || isLockedCommitted}
              isLoading={isRegenerating}
              onClick={() => onRegenerateImages(item)}
              title="Re-run 4:5 studio processing from raw source"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Regenerate
            </Button>
          </div>

          {/* Primary 4:5 Visual Canvas */}
          <div className="relative aspect-[4/5] w-full overflow-hidden rounded-sm border border-[#E2E8F0] bg-[#FAF8F5] flex items-center justify-center">
            {activeUrl ? (
              <img
                src={activeUrl}
                alt={title || 'Staged gift preview'}
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 px-4 text-center text-slate-500">
                <ImageIcon className="h-8 w-8 text-slate-400" aria-hidden="true" />
                <p className="text-xs">
                  {previewMode === 'raw'
                    ? 'Signed raw preview unavailable for this item.'
                    : 'No studio views generated yet.'}
                </p>
              </div>
            )}
            <div className="pointer-events-none absolute left-2.5 top-2.5">
              <span className="inline-flex items-center rounded-sm bg-slate-900/80 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                {previewMode === 'raw'
                  ? `Raw Intake #${activeIndex + 1}`
                  : activeIndex === 0
                    ? 'Primary Hero (4:5)'
                    : `Studio View #${activeIndex + 1}`}
              </span>
            </div>
          </div>

          {/* Draggable / Reorderable Studio Media Strip */}
          {previewMode === 'studio' && studioUrls.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium">
                  Media Strip (drag or promote to set Primary Hero)
                </span>
                <span className="tabular-nums text-[11px] text-slate-500">
                  {studioUrls.length} views
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                {studioUrls.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    draggable={canEditCatalog && !isLockedCommitted}
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={handleDragOver}
                    onDrop={() => handleDrop(idx)}
                    className={[
                      'group relative rounded-sm border bg-white p-1 transition-all',
                      activeIndex === idx
                        ? 'border-slate-900 ring-1 ring-slate-900'
                        : 'border-[#E2E8F0] hover:border-slate-400',
                    ].join(' ')}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      className="block w-full aspect-[4/5] overflow-hidden rounded-sm bg-[#FAF8F5]"
                      aria-label={`Select studio view ${idx + 1}`}
                    >
                      <img
                        src={url}
                        alt={`Studio view ${idx + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </button>

                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-600">
                        <GripVertical className="h-3 w-3 text-slate-400" aria-hidden="true" />
                        {idx === 0 ? 'Hero' : `#${idx + 1}`}
                      </span>

                      <div className="flex items-center gap-0.5">
                        {idx > 0 && canEditCatalog && !isLockedCommitted && (
                          <button
                            type="button"
                            onClick={() => handlePromoteToHero(idx)}
                            title="Promote to Primary Hero"
                            aria-label={`Promote view ${idx + 1} to primary hero`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {studioUrls.length > 1 && canEditCatalog && !isLockedCommitted && (
                          <button
                            type="button"
                            onClick={() => handleDeleteView(idx)}
                            title="Delete view"
                            aria-label={`Delete view ${idx + 1}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Raw strip thumbnails when in raw mode */}
          {previewMode === 'raw' && rawImageUrls.length > 1 && (
            <div className="grid grid-cols-4 gap-2">
              {rawImageUrls.map((url, idx) => (
                <button
                  key={`${url}-${idx}`}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={[
                    'aspect-[4/5] overflow-hidden rounded-sm border bg-white p-0.5',
                    activeIndex === idx
                      ? 'border-slate-900 ring-1 ring-slate-900'
                      : 'border-[#E2E8F0]',
                  ].join(' ')}
                >
                  <img
                    src={url}
                    alt={`Raw intake ${idx + 1}`}
                    className="h-full w-full object-cover rounded-sm"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Inline MP4 Showcase Video Preview */}
          {item.showcase_video_url && (
            <div className="rounded-sm border border-[#E2E8F0] bg-white p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <Film className="h-3.5 w-3.5 text-[#B45D41]" aria-hidden="true" />
                  Ken Burns 4:5 Showcase Video (MP4)
                </span>
                <span className="text-[11px] text-emerald-700">Ready</span>
              </div>
              <video
                src={item.showcase_video_url}
                controls
                loop
                muted
                playsInline
                preload="metadata"
                className="w-full max-h-72 rounded-sm bg-black object-contain"
              />
            </div>
          )}
        </section>

        {/* RIGHT PANE: Giftology Taxonomy, Pricing & SEO Form Controls */}
        <section
          aria-label="Product Metadata and Giftology Taxonomy Controls"
          className="p-4 sm:p-6 lg:col-span-7 space-y-5"
        >
          {/* High-Contrast Missing Required Fields Alert */}
          {missingFields.length > 0 && !isLockedCommitted && (
            <div
              role="alert"
              className="rounded-sm border-2 border-red-600 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 flex items-start gap-2.5"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Required before Live Publish: {missingFields.join(', ')}
                </p>
                <p className="text-red-800">
                  Zero-Guessing Price Guard: Missing prices are never synthesized by AI. Enter a verified INR selling price below.
                </p>
              </div>
            </div>
          )}

          {/* Title & Slug */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Input
                label="Product Title *"
                value={title}
                disabled={isLockedCommitted || !canEditCatalog}
                error={missingTitle ? 'Title is required to publish live' : undefined}
                placeholder="e.g., Engraved Rosewood Keepsake Box"
                onChange={(e) => {
                  setTitle(e.target.value);
                  setIsDirty(true);
                }}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-ink">
                  URL Slug
                </label>
                {!isLockedCommitted && canEditCatalog && (
                  <button
                    type="button"
                    onClick={() => {
                      setSlug(slugifyLocal(title));
                      setIsDirty(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B45D41] hover:underline"
                  >
                    <Wand2 className="h-3 w-3" aria-hidden="true" />
                    Auto from title
                  </button>
                )}
              </div>
              <input
                type="text"
                value={slug}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder="engraved-rosewood-keepsake-box"
                onChange={(e) => {
                  setSlug(e.target.value);
                  setIsDirty(true);
                }}
                className="min-h-[44px] w-full rounded-sm border border-hairline bg-surface px-3.5 py-2.5 text-[16px] font-mono text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink disabled:bg-subtle disabled:text-muted"
              />
            </div>
          </div>

          {/* Pricing, SKU & Weight (NO STOCK INPUTS!) */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div
              className={[
                'rounded-sm p-2.5 transition-colors',
                missingPrice
                  ? 'border-2 border-red-600 bg-red-50/70 ring-1 ring-red-500'
                  : 'border border-[#E2E8F0] bg-[#F8FAFC]',
              ].join(' ')}
            >
              <label
                htmlFor={`price-${item.id}`}
                className={[
                  'block text-xs font-semibold mb-1',
                  missingPrice ? 'text-red-800' : 'text-slate-700',
                ].join(' ')}
              >
                Selling Price (₹) *
              </label>
              <input
                id={`price-${item.id}`}
                type="number"
                min="0"
                step="1"
                value={basePriceStr}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder="Required"
                onChange={(e) => {
                  setBasePriceStr(e.target.value);
                  setIsDirty(true);
                }}
                className={[
                  'min-h-[44px] w-full rounded-sm border bg-white px-3 text-[16px] font-semibold tabular-nums focus:outline-none focus:ring-1',
                  missingPrice
                    ? 'border-red-600 text-red-900 placeholder:text-red-400 focus:ring-red-600'
                    : 'border-hairline text-ink focus:border-ink focus:ring-ink',
                ].join(' ')}
              />
              {missingPrice ? (
                <p className="mt-1 text-[11px] font-semibold text-red-700">
                  Missing Price (null)
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  Display: {formatINR(parsedPrice ?? 0)}
                </p>
              )}
            </div>

            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <label
                htmlFor={`mrp-${item.id}`}
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Compare-at MRP (₹)
              </label>
              <input
                id={`mrp-${item.id}`}
                type="number"
                min="0"
                step="1"
                value={compareAtPriceStr}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder="Optional"
                onChange={(e) => {
                  setCompareAtPriceStr(e.target.value);
                  setIsDirty(true);
                }}
                className="min-h-[44px] w-full rounded-sm border border-hairline bg-white px-3 text-[16px] tabular-nums text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
              />
            </div>

            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <label
                htmlFor={`sku-${item.id}`}
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                SKU
              </label>
              <input
                id={`sku-${item.id}`}
                type="text"
                value={sku}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder="Auto if blank"
                onChange={(e) => {
                  setSku(e.target.value);
                  setIsDirty(true);
                }}
                className="min-h-[44px] w-full rounded-sm border border-hairline bg-white px-3 text-[16px] font-mono text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
              />
            </div>

            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              <label
                htmlFor={`weight-${item.id}`}
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Weight (grams)
              </label>
              <input
                id={`weight-${item.id}`}
                type="number"
                min="0"
                step="10"
                value={weightGramsStr}
                disabled={isLockedCommitted || !canEditCatalog}
                onChange={(e) => {
                  setWeightGramsStr(e.target.value);
                  setIsDirty(true);
                }}
                className="min-h-[44px] w-full rounded-sm border border-hairline bg-white px-3 text-[16px] tabular-nums text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink"
              />
            </div>
          </div>

          {/* Live Category & Subcategory Selectors */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor={`cat-${item.id}`}
                className="block text-sm font-medium text-ink"
              >
                Category *
              </label>
              <select
                id={`cat-${item.id}`}
                value={categoryId}
                disabled={isLockedCommitted || !canEditCatalog}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setSubcategoryId('');
                  setIsDirty(true);
                }}
                className={[
                  'min-h-[44px] w-full rounded-sm border bg-surface px-3 text-[16px] text-ink focus:outline-none focus:ring-1',
                  missingCategory
                    ? 'border-red-600 focus:ring-red-600'
                    : 'border-hairline focus:border-ink focus:ring-ink',
                ].join(' ')}
              >
                <option value="">Select category…</option>
                {taxonomy.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.is_active ? '' : ' (Inactive)'}
                  </option>
                ))}
              </select>
              {missingCategory && (
                <p className="text-xs font-medium text-red-700">
                  Category foreign key required to publish
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`subcat-${item.id}`}
                className="block text-sm font-medium text-ink"
              >
                Subcategory
              </label>
              <select
                id={`subcat-${item.id}`}
                value={subcategoryId}
                disabled={isLockedCommitted || !canEditCatalog || !categoryId}
                onChange={(e) => {
                  setSubcategoryId(e.target.value);
                  setIsDirty(true);
                }}
                className="min-h-[44px] w-full rounded-sm border border-hairline bg-surface px-3 text-[16px] text-ink focus:border-ink focus:outline-none focus:ring-1 focus:ring-ink disabled:bg-subtle disabled:text-muted"
              >
                <option value="">None / General</option>
                {filteredSubcategories.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Descriptions & Bullet Points */}
          <div className="space-y-3">
            <Textarea
              label="Short Editorial Summary"
              rows={2}
              value={shortDescription}
              disabled={isLockedCommitted || !canEditCatalog}
              placeholder="Concise 1–2 sentence gifting hook shown above the fold…"
              onChange={(e) => {
                setShortDescription(e.target.value);
                setIsDirty(true);
              }}
            />
            <Textarea
              label="Long Description"
              rows={3}
              value={longDescription}
              disabled={isLockedCommitted || !canEditCatalog}
              placeholder="Detailed craftsmanship, gifting occasions, and tactile materials…"
              onChange={(e) => {
                setLongDescription(e.target.value);
                setIsDirty(true);
              }}
            />
            <Textarea
              label="Bullet Points (one per line)"
              rows={3}
              value={bulletText}
              disabled={isLockedCommitted || !canEditCatalog}
              placeholder="Handcrafted solid wood finish&#10;Includes complimentary gift box&#10;Ships within 24 hours"
              onChange={(e) => {
                setBulletText(e.target.value);
                setIsDirty(true);
              }}
            />
          </div>

          {/* Gift Finder Tags with Relevance Weight Sliders */}
          <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
                <Tag className="h-4 w-4 text-[#B45D41]" aria-hidden="true" />
                Gift Finder Tags & Relevance Weights
              </div>

              {!isLockedCommitted && canEditCatalog && (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Add Gift Finder tag"
                    value={selectedTagToAdd}
                    onChange={(e) => setSelectedTagToAdd(e.target.value)}
                    className="min-h-[38px] rounded-sm border border-[#E2E8F0] bg-white px-2.5 text-xs text-slate-800"
                  >
                    <option value="">Add tag…</option>
                    {availableTagsToAdd.map((gt) => (
                      <option key={gt.slug} value={gt.slug}>
                        {gt.label} ({gt.group_type})
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!selectedTagToAdd}
                    onClick={handleAddTag}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </Button>
                </div>
              )}
            </div>

            {suggestedTags.length === 0 ? (
              <p className="text-xs text-slate-500">
                No Gift Finder tags linked yet. Add occasion, recipient, or personality tags to boost Gift Finder matching.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {suggestedTags.map((tagEntry) => {
                  const meta = giftTagLabelMap.get(tagEntry.slug);
                  return (
                    <div
                      key={tagEntry.slug}
                      className="rounded-sm border border-[#E2E8F0] bg-white px-3 py-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-slate-900">
                            {meta?.label ?? tagEntry.slug}
                          </p>
                          <p className="text-[10px] uppercase tracking-wider text-slate-500">
                            {meta?.group_type ?? 'tag'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums text-xs font-semibold text-[#B45D41]">
                            w:{tagEntry.relevance_weight}
                          </span>
                          {!isLockedCommitted && canEditCatalog && (
                            <button
                              type="button"
                              onClick={() => handleRemoveTag(tagEntry.slug)}
                              aria-label={`Remove tag ${meta?.label ?? tagEntry.slug}`}
                              className="text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={100}
                        value={tagEntry.relevance_weight}
                        disabled={isLockedCommitted || !canEditCatalog}
                        aria-label={`Relevance weight for ${meta?.label ?? tagEntry.slug}`}
                        onChange={(e) =>
                          handleUpdateTagWeight(tagEntry.slug, Number(e.target.value))
                        }
                        className="w-full accent-[#B45D41]"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Curated Collections */}
          {taxonomy.collections.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-sm font-medium text-ink">
                <Layers className="h-4 w-4 text-slate-500" aria-hidden="true" />
                Curated Collections
              </div>
              <div className="flex flex-wrap gap-2">
                {taxonomy.collections.map((col) => {
                  const selected = suggestedCollections.includes(col.slug);
                  return (
                    <button
                      key={col.slug}
                      type="button"
                      disabled={isLockedCommitted || !canEditCatalog}
                      onClick={() => handleToggleCollection(col.slug)}
                      className={[
                        'min-h-[36px] rounded-sm border px-3 text-xs font-medium transition-colors',
                        selected
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-50',
                      ].join(' ')}
                    >
                      {col.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Personalization, Hamper & Dimensions/Care */}
          <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-sm border border-[#E2E8F0] bg-white px-3 py-2">
                <span className="flex items-center gap-2 text-xs font-medium text-slate-800">
                  <Sparkles className="h-4 w-4 text-[#B45D41]" aria-hidden="true" />
                  Personalizable Gift
                </span>
                <input
                  type="checkbox"
                  checked={isPersonalizable}
                  disabled={isLockedCommitted || !canEditCatalog}
                  onChange={(e) => {
                    setIsPersonalizable(e.target.checked);
                    setIsDirty(true);
                  }}
                  className="h-4 w-4 accent-[#B45D41]"
                />
              </label>

              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-sm border border-[#E2E8F0] bg-white px-3 py-2">
                <span className="flex items-center gap-2 text-xs font-medium text-slate-800">
                  <Gift className="h-4 w-4 text-[#1E4D3B]" aria-hidden="true" />
                  Hamper Builder Eligible
                </span>
                <input
                  type="checkbox"
                  checked={isHamperEligible}
                  disabled={isLockedCommitted || !canEditCatalog}
                  onChange={(e) => {
                    setIsHamperEligible(e.target.checked);
                    setIsDirty(true);
                  }}
                  className="h-4 w-4 accent-[#1E4D3B]"
                />
              </label>
            </div>

            {isPersonalizable && (
              <div className="grid grid-cols-1 gap-3 rounded-sm border border-[#E2E8F0] bg-white p-3 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={supportsText}
                    disabled={isLockedCommitted || !canEditCatalog}
                    onChange={(e) => {
                      setSupportsText(e.target.checked);
                      setIsDirty(true);
                    }}
                    className="h-4 w-4 accent-[#B45D41]"
                  />
                  Supports Engraving / Text
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={supportsPhoto}
                    disabled={isLockedCommitted || !canEditCatalog}
                    onChange={(e) => {
                      setSupportsPhoto(e.target.checked);
                      setIsDirty(true);
                    }}
                    className="h-4 w-4 accent-[#B45D41]"
                  />
                  Supports Photo Upload
                </label>
                <input
                  type="text"
                  value={textLabel}
                  disabled={isLockedCommitted || !canEditCatalog}
                  placeholder="Engraving field label"
                  onChange={(e) => {
                    setTextLabel(e.target.value);
                    setIsDirty(true);
                  }}
                  className="min-h-[38px] rounded-sm border border-hairline px-2.5 text-xs text-ink"
                />
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Dimensions"
                value={dimensionsText}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder="e.g., 18 x 12 x 7 cm"
                onChange={(e) => {
                  setDimensionsText(e.target.value);
                  setIsDirty(true);
                }}
              />
              <Input
                label="Care Instructions"
                value={careText}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder="e.g., Wipe gently with a dry soft cloth"
                onChange={(e) => {
                  setCareText(e.target.value);
                  setIsDirty(true);
                }}
              />
            </div>
          </div>

          {/* SEO Metadata & Live Google SERP Preview */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="SEO Title"
                value={seoTitle}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder={title || 'SEO page title (<= 60 chars)'}
                onChange={(e) => {
                  setSeoTitle(e.target.value);
                  setIsDirty(true);
                }}
              />
              <Input
                label="SEO Meta Description"
                value={seoDescription}
                disabled={isLockedCommitted || !canEditCatalog}
                placeholder="Meta description for Google search (<= 160 chars)"
                onChange={(e) => {
                  setSeoDescription(e.target.value);
                  setIsDirty(true);
                }}
              />
            </div>

            <SeoSnippetPreview
              title={title}
              slug={slug || slugifyLocal(title)}
              seoTitle={seoTitle}
              seoDescription={seoDescription}
              shortDescription={shortDescription}
            />
          </div>
        </section>
      </div>

      {/* Bottom Sticky Action Bar */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={isBusy || isRegenerating || !canEditCatalog || isLockedCommitted}
            isLoading={isRegenerating}
            onClick={() => onRegenerateImages(item)}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Regenerate Images
          </Button>

          <Button
            variant="ghost"
            size="sm"
            disabled={isBusy || !canEditCatalog || isLockedCommitted}
            onClick={() => onSkipItem(item.id)}
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
            Skip
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {item.review_status !== 'draft_saved' && (
            <Button
              variant="secondary"
              size="md"
              disabled={isBusy || !canEditCatalog || isLockedCommitted}
              onClick={() => onCommitItem(item.id, buildPatch(), 'draft')}
            >
              Save as Draft
            </Button>
          )}

          <Button
            variant="primary"
            size="md"
            disabled={isBusy || !canPublishLive}
            onClick={() => onCommitItem(item.id, buildPatch(), 'active')}
            title={
              canPublishLive
                ? 'Publish product live to storefront'
                : 'Requires valid price, category, and title'
            }
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {item.review_status === 'draft_saved'
              ? 'Promote Draft & Publish Live'
              : 'Publish Live'}
          </Button>
        </div>
      </footer>
    </article>
  );
}
