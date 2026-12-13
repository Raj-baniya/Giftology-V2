import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ImagePlus,
  Layers,
  Package,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, Input, Modal, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import {
  parsePersonalizationSchema,
  type PersonalizationSchemaConfig,
} from '@/lib/personalizationSchema';
import {
  addProductMediaByUrl,
  deleteAdminVariant,
  deleteProductMedia,
  setPrimaryProductMedia,
  toggleVariantAvailability,
  updateProductPersonalizationSchema,
  uploadProductMedia,
  upsertAdminProduct,
  upsertAdminVariant,
  type AdminCategory,
  type AdminProduct,
  type AdminProductVariant,
  type AdminSubcategory,
} from '@/services/admin/adminCatalogService';
import { useToast } from '@/app/providers/ToastProvider';
import { PersonalizationSchemaBuilder } from './PersonalizationSchemaBuilder';

export type ProductEditorInitialTab =
  | 'details'
  | 'variants'
  | 'media'
  | 'personalization';

export interface ProductEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: AdminProduct | null;
  categories: AdminCategory[];
  subcategories: AdminSubcategory[];
  initialTab?: ProductEditorInitialTab;
  readOnly?: boolean;
  onSaved: () => Promise<void> | void;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const DEFAULT_SCHEMA: PersonalizationSchemaConfig = parsePersonalizationSchema({}, false);

export function ProductEditorModal({
  isOpen,
  onClose,
  product,
  categories,
  subcategories,
  initialTab = 'details',
  readOnly = false,
  onSaved,
}: ProductEditorModalProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<ProductEditorInitialTab>(initialTab);
  const [isSaving, setIsSaving] = useState(false);

  // Product form state
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [categoryId, setCategoryId] = useState<string>('');
  const [subcategoryId, setSubcategoryId] = useState<string>('');
  const [status, setStatus] = useState<'draft' | 'active' | 'archived'>('active');
  const [shortDescription, setShortDescription] = useState('');
  const [longDescription, setLongDescription] = useState('');
  const [deliverySlaDays, setDeliverySlaDays] = useState<number>(2);
  const [sameDayEligible, setSameDayEligible] = useState(false);
  const [isHamperEligible, setIsHamperEligible] = useState(false);
  const [isFeatured, setIsFeatured] = useState(false);
  const [giftBoxPreviewUrl, setGiftBoxPreviewUrl] = useState('');
  const [showcaseVideoUrl, setShowcaseVideoUrl] = useState('');
  const [schemaConfig, setSchemaConfig] =
    useState<PersonalizationSchemaConfig>(DEFAULT_SCHEMA);

  // Initial variant state (for new product creation)
  const [initVarLabel, setInitVarLabel] = useState('Standard');
  const [initVarSku, setInitVarSku] = useState('');
  const [initVarPrice, setInitVarPrice] = useState<string>('999');
  const [initVarComparePrice, setInitVarComparePrice] = useState<string>('');
  const [initVarWeight, setInitVarWeight] = useState<string>('350');
  const [initVarAvailable, setInitVarAvailable] = useState(true);
  const [initStockOpen, setInitStockOpen] = useState(false);
  const [initTrackInventory, setInitTrackInventory] = useState(false);
  const [initStockQty, setInitStockQty] = useState<string>('0');

  // Variant editor state (for existing product)
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [varLabel, setVarLabel] = useState('Standard');
  const [varSku, setVarSku] = useState('');
  const [varPrice, setVarPrice] = useState<string>('999');
  const [varComparePrice, setVarComparePrice] = useState<string>('');
  const [varWeight, setVarWeight] = useState<string>('350');
  const [varAvailable, setVarAvailable] = useState(true);
  const [varStockOpen, setVarStockOpen] = useState(false);
  const [varTrackInventory, setVarTrackInventory] = useState(false);
  const [varStockQty, setVarStockQty] = useState<string>('0');
  const [varLowStockThreshold, setVarLowStockThreshold] = useState<string>('5');

  // Media gallery state
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [mediaAltInput, setMediaAltInput] = useState('');
  const [mediaTypeInput, setMediaTypeInput] = useState<
    'image' | 'packaging_preview' | 'video'
  >('image');
  const [mediaIsPrimary, setMediaIsPrimary] = useState(false);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    if (product) {
      setTitle(product.title);
      setSlug(product.slug);
      setSlugTouched(true);
      setCategoryId(product.category_id ?? '');
      setSubcategoryId(product.subcategory_id ?? '');
      setStatus(product.status);
      setShortDescription(product.short_description ?? '');
      setLongDescription(product.long_description ?? '');
      setDeliverySlaDays(product.delivery_sla_days);
      setSameDayEligible(product.same_day_eligible);
      setIsHamperEligible(product.is_hamper_eligible);
      setIsFeatured(product.is_featured);
      setGiftBoxPreviewUrl(product.gift_box_preview_url ?? '');
      setShowcaseVideoUrl(product.showcase_video_url ?? '');
      setSchemaConfig(
        parsePersonalizationSchema(product.personalization_schema, product.is_personalizable),
      );
      setEditingVariantId(null);
      setVarLabel('Standard');
      setVarSku('');
      setVarPrice('999');
      setVarComparePrice('');
      setVarWeight('350');
      setVarAvailable(true);
      setVarStockOpen(false);
      setVarTrackInventory(false);
      setVarStockQty('0');
      setVarLowStockThreshold('5');
    } else {
      setTitle('');
      setSlug('');
      setSlugTouched(false);
      setCategoryId(categories[0]?.id ?? '');
      setSubcategoryId('');
      setStatus('active');
      setShortDescription('');
      setLongDescription('');
      setDeliverySlaDays(2);
      setSameDayEligible(false);
      setIsHamperEligible(false);
      setIsFeatured(false);
      setGiftBoxPreviewUrl('');
      setShowcaseVideoUrl('');
      setSchemaConfig(DEFAULT_SCHEMA);
      setInitVarLabel('Standard');
      setInitVarSku('');
      setInitVarPrice('999');
      setInitVarComparePrice('');
      setInitVarWeight('350');
      setInitVarAvailable(true);
      setInitStockOpen(false);
      setInitTrackInventory(false);
      setInitStockQty('0');
    }
  }, [isOpen, product, initialTab, categories]);

  const filteredSubcategories = useMemo(
    () => subcategories.filter((sub) => !categoryId || sub.category_id === categoryId),
    [subcategories, categoryId],
  );

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugify(nextTitle));
    }
  };

  const handleSaveProduct = async () => {
    if (readOnly) return;
    if (!title.trim() || !slug.trim()) {
      showToast({
        title: 'Title and slug are required',
        variant: 'error',
      });
      return;
    }

    if (!product && (!initVarSku.trim() || Number(initVarPrice) < 0)) {
      showToast({
        title: 'Initial variant SKU and valid price are required',
        variant: 'error',
      });
      return;
    }

    setIsSaving(true);
    try {
      await upsertAdminProduct({
        id: product?.id,
        title,
        slug,
        category_id: categoryId || null,
        subcategory_id: subcategoryId || null,
        short_description: shortDescription || null,
        long_description: longDescription || null,
        status,
        is_featured: isFeatured,
        is_personalizable: schemaConfig.enabled,
        personalization_schema: schemaConfig,
        delivery_sla_days: deliverySlaDays,
        same_day_eligible: sameDayEligible,
        is_hamper_eligible: isHamperEligible,
        gift_box_preview_url: giftBoxPreviewUrl || null,
        showcase_video_url: showcaseVideoUrl || null,
        initialVariant: product
          ? undefined
          : {
              label: initVarLabel || 'Standard',
              sku: initVarSku,
              price: Number(initVarPrice) || 0,
              compare_at_price: initVarComparePrice ? Number(initVarComparePrice) : null,
              weight_grams: initVarWeight ? Number(initVarWeight) : 250,
              is_available: initVarAvailable,
              track_inventory: initTrackInventory,
              stock_quantity: initTrackInventory ? Number(initStockQty) || 0 : 0,
            },
      });
      showToast({
        title: product ? 'Product updated' : 'Product created',
        description: `${title} saved and logged to audit trail.`,
        variant: 'success',
      });
      await onSaved();
      onClose();
    } catch (err) {
      showToast({
        title: 'Failed to save product',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSelectVariantForEdit = (variant: AdminProductVariant) => {
    setEditingVariantId(variant.id);
    setVarLabel(variant.label);
    setVarSku(variant.sku);
    setVarPrice(String(variant.price));
    setVarComparePrice(
      variant.compare_at_price !== null ? String(variant.compare_at_price) : '',
    );
    setVarWeight(variant.weight_grams !== null ? String(variant.weight_grams) : '250');
    setVarAvailable(variant.is_available);
    setVarTrackInventory(variant.track_inventory);
    setVarStockQty(String(variant.stock_quantity));
    setVarLowStockThreshold(String(variant.low_stock_threshold));
    setVarStockOpen(variant.track_inventory);
  };

  const handleSaveVariant = async () => {
    if (readOnly || !product) return;
    if (!varSku.trim()) {
      showToast({ title: 'Variant SKU is required', variant: 'error' });
      return;
    }
    setIsSaving(true);
    try {
      await upsertAdminVariant({
        id: editingVariantId ?? undefined,
        product_id: product.id,
        label: varLabel || 'Standard',
        sku: varSku,
        price: Number(varPrice) || 0,
        compare_at_price: varComparePrice ? Number(varComparePrice) : null,
        weight_grams: varWeight ? Number(varWeight) : 250,
        is_available: varAvailable,
        track_inventory: varTrackInventory,
        stock_quantity: varTrackInventory ? Number(varStockQty) || 0 : 0,
        low_stock_threshold: Number(varLowStockThreshold) || 5,
      });
      showToast({
        title: editingVariantId ? 'Variant updated' : 'Variant added',
        variant: 'success',
      });
      setEditingVariantId(null);
      setVarSku('');
      await onSaved();
    } catch (err) {
      showToast({
        title: 'Failed to save variant',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickToggleVariant = async (variant: AdminProductVariant) => {
    if (readOnly) return;
    try {
      await toggleVariantAvailability(variant.id, !variant.is_available);
      showToast({
        title: !variant.is_available ? 'Variant set Available' : 'Variant Paused',
        description: `${variant.sku} updated immediately.`,
        variant: 'success',
      });
      await onSaved();
    } catch (err) {
      showToast({
        title: 'Availability toggle failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  const handleDeleteVariant = async (variantId: string) => {
    if (readOnly) return;
    try {
      await deleteAdminVariant(variantId);
      showToast({ title: 'Variant removed', variant: 'success' });
      await onSaved();
    } catch (err) {
      showToast({
        title: 'Could not delete variant',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file || !product || readOnly) return;
    setIsUploadingMedia(true);
    try {
      await uploadProductMedia(product.id, file, {
        mediaType: mediaTypeInput,
        isPrimary: mediaIsPrimary || product.media.length === 0,
        altText: mediaAltInput || product.title,
        sortOrder: product.media.length,
      });
      showToast({ title: 'Media uploaded to catalog-media', variant: 'success' });
      setMediaAltInput('');
      await onSaved();
    } catch (err) {
      showToast({
        title: 'Media upload failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsUploadingMedia(false);
    }
  };

  const handleAddMediaUrl = async () => {
    if (!product || !mediaUrlInput.trim() || readOnly) return;
    setIsUploadingMedia(true);
    try {
      await addProductMediaByUrl(product.id, mediaUrlInput, {
        mediaType: mediaTypeInput,
        isPrimary: mediaIsPrimary || product.media.length === 0,
        altText: mediaAltInput || product.title,
        sortOrder: product.media.length,
      });
      setMediaUrlInput('');
      setMediaAltInput('');
      showToast({ title: 'Media URL added', variant: 'success' });
      await onSaved();
    } catch (err) {
      showToast({
        title: 'Failed to add media URL',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsUploadingMedia(false);
    }
  };

  const handleSavePersonalizationOnly = async () => {
    if (!product || readOnly) return;
    setIsSaving(true);
    try {
      await updateProductPersonalizationSchema(
        product.id,
        schemaConfig.enabled,
        schemaConfig,
      );
      showToast({
        title: 'Personalization schema saved',
        variant: 'success',
      });
      await onSaved();
    } catch (err) {
      showToast({
        title: 'Failed to save schema',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const tabs: Array<{
    id: ProductEditorInitialTab;
    label: string;
    icon: typeof Package;
    disabled?: boolean;
  }> = [
    { id: 'details', label: 'Core Details & Pricing', icon: Package },
    { id: 'variants', label: 'Variants & Availability', icon: Layers, disabled: !product },
    { id: 'media', label: 'Media Gallery', icon: ImagePlus, disabled: !product },
    { id: 'personalization', label: 'Personalization Studio', icon: Sparkles },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={product ? `Edit Product — ${product.title}` : 'New Catalog Product'}
      description="Always-Available Policy: products default to continuous availability (track_inventory = false)."
      maxWidthClass="max-w-5xl"
    >
      <div className="space-y-5">
        {/* Modal Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-[#E2E8F0] pb-3">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={tab.disabled}
                onClick={() => setActiveTab(tab.id)}
                className={[
                  'inline-flex min-h-[40px] items-center gap-2 rounded-sm border px-3 text-xs font-semibold transition-colors',
                  active
                    ? 'border-[#0F172A] bg-[#0F172A] text-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-slate-100',
                  tab.disabled ? 'cursor-not-allowed opacity-45' : '',
                ].join(' ')}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Core Details & Pricing */}
        {activeTab === 'details' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Product Title"
                value={title}
                disabled={readOnly}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="e.g. Engraved Walnut Keepsake Box"
              />
              <Input
                label="URL Slug"
                value={slug}
                disabled={readOnly}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                placeholder="engraved-walnut-keepsake-box"
              />
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#0F172A]">
                  Category
                </label>
                <select
                  value={categoryId}
                  disabled={readOnly}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                    setSubcategoryId('');
                  }}
                  className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#0F172A]">
                  Subcategory
                </label>
                <select
                  value={subcategoryId}
                  disabled={readOnly}
                  onChange={(e) => setSubcategoryId(e.target.value)}
                  className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
                >
                  <option value="">None</option>
                  {filteredSubcategories.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[#0F172A]">
                  Catalog Status
                </label>
                <select
                  value={status}
                  disabled={readOnly}
                  onChange={(e) =>
                    setStatus(e.target.value as 'draft' | 'active' | 'archived')
                  }
                  className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
                >
                  <option value="active">Active (Live on Storefront)</option>
                  <option value="draft">Draft (Hidden)</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <Input
                label="Delivery SLA (Days)"
                type="number"
                min={0}
                max={30}
                value={deliverySlaDays}
                disabled={readOnly}
                onChange={(e) =>
                  setDeliverySlaDays(Math.max(0, Number(e.target.value) || 0))
                }
              />
              <Input
                label="Gift Box Preview URL"
                value={giftBoxPreviewUrl}
                disabled={readOnly}
                onChange={(e) => setGiftBoxPreviewUrl(e.target.value)}
                placeholder="https://.../gift-box-preview.jpg"
              />
              <Input
                label="Showcase Video URL"
                value={showcaseVideoUrl}
                disabled={readOnly}
                onChange={(e) => setShowcaseVideoUrl(e.target.value)}
                placeholder="https://.../showcase.mp4"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={sameDayEligible}
                  disabled={readOnly}
                  onChange={(e) => setSameDayEligible(e.target.checked)}
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Same-Day Dispatch Eligible</span>
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={isHamperEligible}
                  disabled={readOnly}
                  onChange={(e) => setIsHamperEligible(e.target.checked)}
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Hamper Builder Eligible</span>
              </label>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  disabled={readOnly}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="h-4 w-4 accent-[#0F172A]"
                />
                <span>Featured on Homepage</span>
              </label>
            </div>

            <Textarea
              label="Short Editorial Summary"
              rows={2}
              value={shortDescription}
              disabled={readOnly}
              onChange={(e) => setShortDescription(e.target.value)}
              placeholder="Concise gifting hook shown on cards and quick-view..."
            />
            <Textarea
              label="Full Product Story"
              rows={3}
              value={longDescription}
              disabled={readOnly}
              onChange={(e) => setLongDescription(e.target.value)}
              placeholder="Craftsmanship notes, materials, dimensions, and packaging details..."
            />

            {/* Primary Variant Section for New Products */}
            {!product && (
              <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-[#0F172A]">
                    Primary SKU & Pricing
                  </p>
                  <Badge variant="trust">Always-Available Default</Badge>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                  <Input
                    label="Variant Label"
                    value={initVarLabel}
                    onChange={(e) => setInitVarLabel(e.target.value)}
                  />
                  <Input
                    label="SKU *"
                    value={initVarSku}
                    onChange={(e) => setInitVarSku(e.target.value.toUpperCase())}
                    placeholder="GIFT-WN-001"
                  />
                  <Input
                    label="Price (₹)"
                    type="number"
                    min={0}
                    value={initVarPrice}
                    onChange={(e) => setInitVarPrice(e.target.value)}
                  />
                  <Input
                    label="Compare At (₹)"
                    type="number"
                    min={0}
                    value={initVarComparePrice}
                    onChange={(e) => setInitVarComparePrice(e.target.value)}
                    placeholder="Optional"
                  />
                  <Input
                    label="Weight (grams)"
                    type="number"
                    min={0}
                    value={initVarWeight}
                    onChange={(e) => setInitVarWeight(e.target.value)}
                  />
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={initVarAvailable}
                    onChange={(e) => setInitVarAvailable(e.target.checked)}
                    className="h-4 w-4 accent-[#0F172A]"
                  />
                  <span>Available for immediate purchase</span>
                </label>

                {/* Collapsible Limited-Edition Stock Limit (collapsed & OFF by default) */}
                <div className="rounded-sm border border-[#E2E8F0] bg-white">
                  <button
                    type="button"
                    onClick={() => setInitStockOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span className="flex items-center gap-1.5">
                      {initStockOpen ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                      Limited-Edition Stock Limit
                    </span>
                    <Badge variant={initTrackInventory ? 'brand' : 'subtle'}>
                      {initTrackInventory ? 'Capped Drop ON' : 'OFF (Always Available)'}
                    </Badge>
                  </button>
                  {initStockOpen && (
                    <div className="border-t border-[#E2E8F0] p-3 space-y-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A]">
                        <input
                          type="checkbox"
                          checked={initTrackInventory}
                          onChange={(e) => setInitTrackInventory(e.target.checked)}
                          className="h-4 w-4 accent-[#0F172A]"
                        />
                        <span>
                          Enable hard stock cap (<code>track_inventory = true</code>)
                        </span>
                      </label>
                      {initTrackInventory && (
                        <div className="max-w-xs">
                          <Input
                            label="Stock Quantity"
                            type="number"
                            min={0}
                            value={initStockQty}
                            onChange={(e) => setInitStockQty(e.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {!readOnly && (
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={onClose}>
                  Cancel
                </Button>
                <Button variant="primary" isLoading={isSaving} onClick={handleSaveProduct}>
                  {product ? 'Save Product Changes' : 'Create Product'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Variants & Availability */}
        {activeTab === 'variants' && product && (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-sm border border-[#E2E8F0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-slate-600 uppercase tracking-wider">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">SKU</th>
                    <th className="px-3 py-2.5 font-semibold">Variant</th>
                    <th className="px-3 py-2.5 font-semibold">Price</th>
                    <th className="px-3 py-2.5 font-semibold">Weight</th>
                    <th className="px-3 py-2.5 font-semibold">Policy</th>
                    <th className="px-3 py-2.5 font-semibold">Availability</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] bg-white">
                  {product.variants.map((variant) => (
                    <tr key={variant.id}>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#0F172A]">
                        {variant.sku}
                      </td>
                      <td className="px-3 py-2.5 text-[#0F172A]">{variant.label}</td>
                      <td className="px-3 py-2.5 tabular-nums font-medium text-[#0F172A]">
                        {formatINR(variant.price)}
                        {variant.compare_at_price !== null && (
                          <span className="ml-1.5 text-slate-400 line-through">
                            {formatINR(variant.compare_at_price)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-600">
                        {variant.weight_grams ?? 250}g
                      </td>
                      <td className="px-3 py-2.5">
                        {variant.track_inventory ? (
                          <Badge variant="brand">
                            Cap: {variant.stock_quantity}
                          </Badge>
                        ) : (
                          <Badge variant="subtle">Always Available</Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => void handleQuickToggleVariant(variant)}
                          className={[
                            'inline-flex min-h-[32px] items-center rounded-sm border px-2.5 text-xs font-semibold transition-colors',
                            variant.is_available
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100',
                          ].join(' ')}
                        >
                          {variant.is_available ? 'Available' : 'Paused'}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right space-x-2">
                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSelectVariantForEdit(variant)}
                              className="text-xs font-semibold text-[#0F172A] underline"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteVariant(variant.id)}
                              className="text-xs font-semibold text-rose-600 hover:underline"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!readOnly && (
              <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-[#0F172A]">
                    {editingVariantId ? 'Edit Variant' : 'Add New Variant'}
                  </p>
                  {editingVariantId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingVariantId(null);
                        setVarSku('');
                        setVarTrackInventory(false);
                        setVarStockOpen(false);
                      }}
                      className="text-xs font-medium text-slate-600 underline"
                    >
                      Switch to Add New
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                  <Input
                    label="Label"
                    value={varLabel}
                    onChange={(e) => setVarLabel(e.target.value)}
                  />
                  <Input
                    label="SKU *"
                    value={varSku}
                    onChange={(e) => setVarSku(e.target.value.toUpperCase())}
                    placeholder="SKU-CODE"
                  />
                  <Input
                    label="Price (₹)"
                    type="number"
                    min={0}
                    value={varPrice}
                    onChange={(e) => setVarPrice(e.target.value)}
                  />
                  <Input
                    label="Compare At (₹)"
                    type="number"
                    min={0}
                    value={varComparePrice}
                    onChange={(e) => setVarComparePrice(e.target.value)}
                  />
                  <Input
                    label="Weight (g)"
                    type="number"
                    min={0}
                    value={varWeight}
                    onChange={(e) => setVarWeight(e.target.value)}
                  />
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={varAvailable}
                    onChange={(e) => setVarAvailable(e.target.checked)}
                    className="h-4 w-4 accent-[#0F172A]"
                  />
                  <span>Variant is Available (1-click toggleable anytime)</span>
                </label>

                {/* Collapsible Limited-Edition Stock Limit (collapsed & OFF by default) */}
                <div className="rounded-sm border border-[#E2E8F0] bg-white">
                  <button
                    type="button"
                    onClick={() => setVarStockOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span className="flex items-center gap-1.5">
                      {varStockOpen ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                      Limited-Edition Stock Limit
                    </span>
                    <Badge variant={varTrackInventory ? 'brand' : 'subtle'}>
                      {varTrackInventory ? 'Capped Drop ON' : 'OFF (Always Available)'}
                    </Badge>
                  </button>
                  {varStockOpen && (
                    <div className="border-t border-[#E2E8F0] p-3 space-y-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A]">
                        <input
                          type="checkbox"
                          checked={varTrackInventory}
                          onChange={(e) => setVarTrackInventory(e.target.checked)}
                          className="h-4 w-4 accent-[#0F172A]"
                        />
                        <span>
                          Enable hard stock cap (<code>track_inventory = true</code>)
                        </span>
                      </label>
                      {varTrackInventory && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-w-md">
                          <Input
                            label="Stock Quantity"
                            type="number"
                            min={0}
                            value={varStockQty}
                            onChange={(e) => setVarStockQty(e.target.value)}
                          />
                          <Input
                            label="Low Stock Alert Threshold"
                            type="number"
                            min={0}
                            value={varLowStockThreshold}
                            onChange={(e) => setVarLowStockThreshold(e.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <Button variant="primary" isLoading={isSaving} onClick={handleSaveVariant}>
                    <Plus className="h-4 w-4" />
                    {editingVariantId ? 'Update Variant' : 'Add Variant'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Media Gallery */}
        {activeTab === 'media' && product && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {product.media.map((item) => (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-sm border border-[#E2E8F0] bg-white"
                >
                  <div className="relative aspect-square bg-[#F8FAFC]">
                    {item.media_type === 'video' ? (
                      <video
                        src={item.url}
                        className="h-full w-full object-cover"
                        muted
                        playsInline
                      />
                    ) : (
                      <img
                        src={item.url}
                        alt={item.alt_text || product.title}
                        className="h-full w-full object-cover"
                      />
                    )}
                    {item.is_primary && (
                      <span className="absolute left-2 top-2 rounded-sm bg-[#0F172A] px-2 py-0.5 text-[10px] font-semibold uppercase text-white">
                        Primary
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 p-2 text-[11px]">
                    <Badge variant="subtle">{item.media_type}</Badge>
                    {!readOnly && (
                      <div className="flex items-center gap-1">
                        {!item.is_primary && (
                          <button
                            type="button"
                            title="Set Primary"
                            onClick={() =>
                              void setPrimaryProductMedia(product.id, item.id).then(onSaved)
                            }
                            className="rounded p-1 text-slate-600 hover:bg-slate-100"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Delete Media"
                          onClick={() =>
                            void deleteProductMedia(item.id).then(onSaved)
                          }
                          className="rounded p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {product.media.length === 0 && (
                <div className="col-span-full rounded-sm border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
                  No media uploaded yet. Upload images to <code>catalog-media</code> or add a URL below.
                </div>
              )}
            </div>

            {!readOnly && (
              <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                <p className="text-sm font-semibold text-[#0F172A]">
                  Upload to <code>catalog-media</code> or Add Media URL
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#0F172A]">
                      Media Type
                    </label>
                    <select
                      value={mediaTypeInput}
                      onChange={(e) =>
                        setMediaTypeInput(
                          e.target.value as 'image' | 'packaging_preview' | 'video',
                        )
                      }
                      className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm"
                    >
                      <option value="image">Product Image</option>
                      <option value="packaging_preview">Gift Box / Packaging Preview</option>
                      <option value="video">Showcase Video</option>
                    </select>
                  </div>
                  <Input
                    label="Alt Text"
                    value={mediaAltInput}
                    onChange={(e) => setMediaAltInput(e.target.value)}
                    placeholder="Walnut box with satin ribbon"
                  />
                  <div className="flex items-end">
                    <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A]">
                      <input
                        type="checkbox"
                        checked={mediaIsPrimary}
                        onChange={(e) => setMediaIsPrimary(e.target.checked)}
                        className="h-4 w-4 accent-[#0F172A]"
                      />
                      <span>Set as Primary Thumbnail</span>
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-sm border border-[#0F172A] bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-slate-800">
                    <Upload className="h-4 w-4" />
                    <span>{isUploadingMedia ? 'Uploading...' : 'Upload File'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,video/mp4"
                      disabled={isUploadingMedia}
                      className="hidden"
                      onChange={(e) =>
                        void handleFileUpload(e.target.files?.[0] ?? null)
                      }
                    />
                  </label>

                  <div className="flex flex-1 min-w-[240px] items-end gap-2">
                    <Input
                      label="Or Paste Media URL"
                      value={mediaUrlInput}
                      onChange={(e) => setMediaUrlInput(e.target.value)}
                      placeholder="https://..."
                    />
                    <Button
                      variant="secondary"
                      isLoading={isUploadingMedia}
                      onClick={() => void handleAddMediaUrl()}
                    >
                      Add URL
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Personalization Studio */}
        {activeTab === 'personalization' && (
          <PersonalizationSchemaBuilder
            value={schemaConfig}
            onChange={setSchemaConfig}
            readOnly={readOnly}
            isSaving={isSaving}
            onSaveSchema={
              product ? () => void handleSavePersonalizationOnly() : undefined
            }
          />
        )}
      </div>
    </Modal>
  );
}
