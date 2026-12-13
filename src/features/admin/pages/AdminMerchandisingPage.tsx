import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Box,
  CalendarClock,
  FolderKanban,
  Plus,
  SlidersHorizontal,
  Tag,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Input, Modal, Skeleton, Textarea } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  deleteCollection,
  deleteGiftTag,
  deleteHamperTemplate,
  fetchAdminMerchandisingData,
  removeProductGiftTag,
  saveCollectionProductsOrder,
  upsertCollection,
  upsertGiftTag,
  upsertHamperTemplate,
  upsertProductGiftTagWeight,
  type AdminCollection,
  type AdminGiftTag,
  type AdminHamperTemplate,
  type CollectionType,
  type GiftTagGroupType,
} from '@/services/admin/adminMerchandisingService';

type MerchTab = 'tags' | 'weights' | 'collections' | 'hampers';

const TAG_GROUPS: GiftTagGroupType[] = [
  'occasion',
  'recipient',
  'relationship',
  'personality',
  'interest',
  'urgency',
];

const COLLECTION_TYPES: CollectionType[] = [
  'curated',
  'seasonal',
  'limited',
  'budget',
  'premium',
  'last_minute',
];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function fromDatetimeLocalValue(local: string): string | null {
  if (!local.trim()) return null;
  const date = new Date(local);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function AdminMerchandisingPage() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const canEdit = role === 'super_admin' || role === 'catalog_manager';
  const [activeTab, setActiveTab] = useState<MerchTab>('tags');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin', 'merchandising'],
    queryFn: fetchAdminMerchandisingData,
  });

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'merchandising'] });
    await refetch();
  };

  // --- Gift Tag Modal State ---
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<AdminGiftTag | null>(null);
  const [tagLabel, setTagLabel] = useState('');
  const [tagSlug, setTagSlug] = useState('');
  const [tagGroup, setTagGroup] = useState<GiftTagGroupType>('occasion');
  const [tagIcon, setTagIcon] = useState('');
  const [tagSortOrder, setTagSortOrder] = useState('0');
  const [tagActive, setTagActive] = useState(true);
  const [isSavingTag, setIsSavingTag] = useState(false);

  // --- Relevance Weights State ---
  const [selectedWeightProductId, setSelectedWeightProductId] = useState('');
  const [draftWeights, setDraftWeights] = useState<Record<string, number>>({});
  const [newTagIdToAttach, setNewTagIdToAttach] = useState('');
  const [newTagWeight, setNewTagWeight] = useState(50);

  // --- Collections State ---
  const [colModalOpen, setColModalOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<AdminCollection | null>(null);
  const [colTitle, setColTitle] = useState('');
  const [colSlug, setColSlug] = useState('');
  const [colSubtitle, setColSubtitle] = useState('');
  const [colCopy, setColCopy] = useState('');
  const [colBanner, setColBanner] = useState('');
  const [colType, setColType] = useState<CollectionType>('curated');
  const [colStartsAt, setColStartsAt] = useState('');
  const [colEndsAt, setColEndsAt] = useState('');
  const [colActive, setColActive] = useState(true);
  const [isSavingCol, setIsSavingCol] = useState(false);

  const [selectedCollectionId, setSelectedCollectionId] = useState('');
  const [orderedProductIds, setOrderedProductIds] = useState<string[]>([]);
  const [addProductToColId, setAddProductToColId] = useState('');
  const [isSavingOrder, setIsSavingOrder] = useState(false);

  // --- Hamper Template State ---
  const [hamperModalOpen, setHamperModalOpen] = useState(false);
  const [editingHamper, setEditingHamper] = useState<AdminHamperTemplate | null>(null);
  const [hamperTitle, setHamperTitle] = useState('');
  const [hamperSlug, setHamperSlug] = useState('');
  const [hamperDesc, setHamperDesc] = useState('');
  const [hamperBoxUrl, setHamperBoxUrl] = useState('');
  const [hamperBasePrice, setHamperBasePrice] = useState('250');
  const [hamperMinItems, setHamperMinItems] = useState('3');
  const [hamperMaxItems, setHamperMaxItems] = useState('5');
  const [hamperDiscountPct, setHamperDiscountPct] = useState('10');
  const [hamperActive, setHamperActive] = useState(true);
  const [isSavingHamper, setIsSavingHamper] = useState(false);

  useEffect(() => {
    if (!selectedWeightProductId && data?.products.length) {
      setSelectedWeightProductId(data.products[0]?.id ?? '');
    }
    if (!selectedCollectionId && data?.collections.length) {
      setSelectedCollectionId(data.collections[0]?.id ?? '');
    }
  }, [data, selectedWeightProductId, selectedCollectionId]);

  useEffect(() => {
    if (!data || !selectedWeightProductId) return;
    const weights: Record<string, number> = {};
    for (const row of data.productGiftTags) {
      if (row.product_id === selectedWeightProductId) {
        weights[row.tag_id] = row.relevance_weight;
      }
    }
    setDraftWeights(weights);
  }, [data, selectedWeightProductId]);

  useEffect(() => {
    if (!data || !selectedCollectionId) return;
    const items = data.collectionProducts
      .filter((cp) => cp.collection_id === selectedCollectionId)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((cp) => cp.product_id);
    setOrderedProductIds(items);
  }, [data, selectedCollectionId]);

  const tagsById = useMemo(
    () => new Map((data?.giftTags ?? []).map((t) => [t.id, t])),
    [data?.giftTags],
  );
  const productsById = useMemo(
    () => new Map((data?.products ?? []).map((p) => [p.id, p])),
    [data?.products],
  );

  // Handlers: Gift Tags
  const openTagModal = (tag: AdminGiftTag | null) => {
    setEditingTag(tag);
    setTagLabel(tag?.label ?? '');
    setTagSlug(tag?.slug ?? '');
    setTagGroup(tag?.group_type ?? 'occasion');
    setTagIcon(tag?.icon ?? '');
    setTagSortOrder(String(tag?.sort_order ?? 0));
    setTagActive(tag?.is_active ?? true);
    setTagModalOpen(true);
  };

  const handleSaveTag = async () => {
    if (!canEdit || !tagLabel.trim()) return;
    setIsSavingTag(true);
    try {
      await upsertGiftTag({
        id: editingTag?.id,
        label: tagLabel,
        slug: tagSlug || slugify(tagLabel),
        group_type: tagGroup,
        icon: tagIcon || null,
        sort_order: Number(tagSortOrder) || 0,
        is_active: tagActive,
      });
      showToast({
        title: editingTag ? 'Gift tag updated' : 'Gift tag created',
        variant: 'success',
      });
      setTagModalOpen(false);
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Failed to save gift tag',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingTag(false);
    }
  };

  const handleDeleteTag = async (tagId: string) => {
    if (!canEdit) return;
    try {
      await deleteGiftTag(tagId);
      showToast({ title: 'Gift tag deleted', variant: 'success' });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  // Handlers: Relevance Weights
  const handleSaveWeight = async (tagId: string) => {
    if (!canEdit || !selectedWeightProductId) return;
    const weight = draftWeights[tagId] ?? 50;
    try {
      await upsertProductGiftTagWeight(selectedWeightProductId, tagId, weight);
      showToast({
        title: 'Relevance weight saved',
        description: `Weight updated to ${weight}/100`,
        variant: 'success',
      });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Failed to update weight',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  const handleAttachTag = async () => {
    if (!canEdit || !selectedWeightProductId || !newTagIdToAttach) return;
    try {
      await upsertProductGiftTagWeight(
        selectedWeightProductId,
        newTagIdToAttach,
        newTagWeight,
      );
      setNewTagIdToAttach('');
      showToast({ title: 'Tag assigned to product', variant: 'success' });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Failed to assign tag',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  const handleRemoveProductTag = async (tagId: string) => {
    if (!canEdit || !selectedWeightProductId) return;
    try {
      await removeProductGiftTag(selectedWeightProductId, tagId);
      showToast({ title: 'Tag detached from product', variant: 'success' });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Failed to remove tag',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  // Handlers: Collections
  const openCollectionModal = (col: AdminCollection | null) => {
    setEditingCol(col);
    setColTitle(col?.title ?? '');
    setColSlug(col?.slug ?? '');
    setColSubtitle(col?.subtitle ?? '');
    setColCopy(col?.editorial_copy ?? '');
    setColBanner(col?.banner_url ?? '');
    setColType(col?.collection_type ?? 'curated');
    setColStartsAt(toDatetimeLocalValue(col?.starts_at ?? null));
    setColEndsAt(toDatetimeLocalValue(col?.ends_at ?? null));
    setColActive(col?.is_active ?? true);
    setColModalOpen(true);
  };

  const handleSaveCollection = async () => {
    if (!canEdit || !colTitle.trim()) return;
    setIsSavingCol(true);
    try {
      const id = await upsertCollection({
        id: editingCol?.id,
        title: colTitle,
        slug: colSlug || slugify(colTitle),
        subtitle: colSubtitle || null,
        editorial_copy: colCopy || null,
        banner_url: colBanner || null,
        collection_type: colType,
        starts_at: fromDatetimeLocalValue(colStartsAt),
        ends_at: fromDatetimeLocalValue(colEndsAt),
        is_active: colActive,
      });
      setSelectedCollectionId(id);
      setColModalOpen(false);
      showToast({
        title: editingCol ? 'Collection updated' : 'Collection created',
        variant: 'success',
      });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Failed to save collection',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingCol(false);
    }
  };

  const handleMoveCollectionProduct = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= orderedProductIds.length) return;
    const next = [...orderedProductIds];
    const currentItem = next[index];
    const swapItem = next[target];
    if (!currentItem || !swapItem) return;
    next[index] = swapItem;
    next[target] = currentItem;
    setOrderedProductIds(next);
  };

  const handleSaveCollectionOrder = async () => {
    if (!canEdit || !selectedCollectionId) return;
    setIsSavingOrder(true);
    try {
      await saveCollectionProductsOrder(
        selectedCollectionId,
        orderedProductIds.map((pid, idx) => ({ product_id: pid, sort_order: idx })),
      );
      showToast({ title: 'Collection sort order saved', variant: 'success' });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Failed to save sort order',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingOrder(false);
    }
  };

  // Handlers: Hamper Templates
  const openHamperModal = (template: AdminHamperTemplate | null) => {
    setEditingHamper(template);
    setHamperTitle(template?.title ?? '');
    setHamperSlug(template?.slug ?? '');
    setHamperDesc(template?.description ?? '');
    setHamperBoxUrl(template?.box_image_url ?? '');
    setHamperBasePrice(String(template?.base_price ?? 250));
    setHamperMinItems(String(template?.min_items ?? 3));
    setHamperMaxItems(String(template?.max_items ?? 5));
    setHamperDiscountPct(String(template?.bundle_discount_pct ?? 10));
    setHamperActive(template?.is_active ?? true);
    setHamperModalOpen(true);
  };

  const handleSaveHamper = async () => {
    if (!canEdit || !hamperTitle.trim() || !hamperBoxUrl.trim()) {
      showToast({
        title: 'Title and box image URL are required',
        variant: 'error',
      });
      return;
    }
    setIsSavingHamper(true);
    try {
      await upsertHamperTemplate({
        id: editingHamper?.id,
        title: hamperTitle,
        slug: hamperSlug || slugify(hamperTitle),
        description: hamperDesc || null,
        box_image_url: hamperBoxUrl,
        base_price: Number(hamperBasePrice) || 0,
        min_items: Number(hamperMinItems) || 3,
        max_items: Number(hamperMaxItems) || 5,
        bundle_discount_pct: Number(hamperDiscountPct) || 0,
        is_active: hamperActive,
      });
      setHamperModalOpen(false);
      showToast({
        title: editingHamper ? 'Hamper template updated' : 'Hamper template created',
        variant: 'success',
      });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Failed to save hamper template',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingHamper(false);
    }
  };

  const tabs: Array<{ id: MerchTab; label: string; icon: typeof Tag }> = [
    { id: 'tags', label: 'Gift Tags', icon: Tag },
    { id: 'weights', label: 'Relevance Weights (1–100)', icon: SlidersHorizontal },
    { id: 'collections', label: 'Collections & Launch Windows', icon: FolderKanban },
    { id: 'hampers', label: 'Hamper Templates', icon: Box },
  ];

  const assignedTagsForSelectedProduct = useMemo(() => {
    return (data?.productGiftTags ?? []).filter(
      (pt) => pt.product_id === selectedWeightProductId,
    );
  }, [data?.productGiftTags, selectedWeightProductId]);

  const unassignedTagsForSelectedProduct = useMemo(() => {
    const assignedIds = new Set(assignedTagsForSelectedProduct.map((t) => t.tag_id));
    return (data?.giftTags ?? []).filter((t) => !assignedIds.has(t.id));
  }, [data?.giftTags, assignedTagsForSelectedProduct]);

  return (
    <div className="min-h-full bg-[#F8FAFC] text-[#0F172A] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
            Discovery & Gift Finder Studio
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Merchandising Control Center
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Tune occasion tags, 1–100 recommendation weights, scheduled collections, and custom hamper rules.
          </p>
        </div>
        {!canEdit && <Badge variant="subtle">Read-Only ({role})</Badge>}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={[
                'inline-flex min-h-[42px] items-center gap-2 rounded-sm border px-3.5 text-xs font-semibold transition-colors',
                active
                  ? 'border-[#0F172A] bg-[#0F172A] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-slate-50',
              ].join(' ')}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}

      {error && (
        <div className="rounded-sm border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          Failed to load merchandising data:{' '}
          {error instanceof Error ? error.message : 'Unknown error'}
        </div>
      )}

      {!isLoading && !error && data && (
        <>
          {/* TAB 1: Gift Tags */}
          {activeTab === 'tags' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[#0F172A]">
                  Taxonomy ({data.giftTags.length} tags)
                </p>
                {canEdit && (
                  <Button variant="primary" size="sm" onClick={() => openTagModal(null)}>
                    <Plus className="h-4 w-4" />
                    New Gift Tag
                  </Button>
                )}
              </div>

              <div className="overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Label</th>
                      <th className="px-4 py-3 font-semibold">Slug</th>
                      <th className="px-4 py-3 font-semibold">Group</th>
                      <th className="px-4 py-3 font-semibold">Sort</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {data.giftTags.map((tag) => (
                      <tr key={tag.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-[#0F172A]">
                          {tag.icon ? `${tag.icon} ` : ''}
                          {tag.label}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{tag.slug}</td>
                        <td className="px-4 py-2.5">
                          <Badge variant="default">{tag.group_type}</Badge>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums text-slate-600">
                          {tag.sort_order}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant={tag.is_active ? 'trust' : 'subtle'}>
                            {tag.is_active ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-2">
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openTagModal(tag)}
                                className="font-semibold text-[#0F172A] underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteTag(tag.id)}
                                className="font-semibold text-rose-600 hover:underline"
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
            </div>
          )}

          {/* TAB 2: Relevance Weights (1-100) */}
          {activeTab === 'weights' && (
            <div className="space-y-4">
              <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Select Product to Tune
                    </label>
                    <select
                      value={selectedWeightProductId}
                      onChange={(e) => setSelectedWeightProductId(e.target.value)}
                      className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm font-medium text-[#0F172A]"
                    >
                      {data.products.map((prod) => (
                        <option key={prod.id} value={prod.id}>
                          {prod.title} ({prod.status})
                        </option>
                      ))}
                    </select>
                  </div>

                  {canEdit && unassignedTagsForSelectedProduct.length > 0 && (
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="flex-1 min-w-[180px]">
                        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600">
                          Assign New Tag
                        </label>
                        <select
                          value={newTagIdToAttach}
                          onChange={(e) => setNewTagIdToAttach(e.target.value)}
                          className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm"
                        >
                          <option value="">Choose gift tag...</option>
                          {unassignedTagsForSelectedProduct.map((t) => (
                            <option key={t.id} value={t.id}>
                              [{t.group_type}] {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="w-24">
                        <Input
                          label="Weight"
                          type="number"
                          min={1}
                          max={100}
                          value={newTagWeight}
                          onChange={(e) =>
                            setNewTagWeight(
                              Math.min(100, Math.max(1, Number(e.target.value) || 1)),
                            )
                          }
                        />
                      </div>
                      <Button variant="primary" onClick={() => void handleAttachTag()}>
                        Assign
                      </Button>
                    </div>
                  )}
                </div>

                <div className="divide-y divide-[#E2E8F0] rounded-sm border border-[#E2E8F0]">
                  {assignedTagsForSelectedProduct.map((item) => {
                    const tag = tagsById.get(item.tag_id);
                    const weight = draftWeights[item.tag_id] ?? item.relevance_weight;
                    return (
                      <div
                        key={item.tag_id}
                        className="flex flex-wrap items-center justify-between gap-4 bg-white p-3.5"
                      >
                        <div className="min-w-[180px]">
                          <p className="text-sm font-semibold text-[#0F172A]">
                            {tag?.label ?? 'Unknown Tag'}
                          </p>
                          <p className="text-[11px] uppercase tracking-wider text-slate-500">
                            {tag?.group_type ?? 'tag'} · {tag?.slug ?? ''}
                          </p>
                        </div>

                        <div className="flex flex-1 min-w-[220px] items-center gap-3">
                          <input
                            type="range"
                            min={1}
                            max={100}
                            disabled={!canEdit}
                            value={weight}
                            onChange={(e) =>
                              setDraftWeights((prev) => ({
                                ...prev,
                                [item.tag_id]: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-[#0F172A]"
                          />
                          <span className="w-14 text-right font-mono text-sm font-bold tabular-nums text-[#0F172A]">
                            {weight}/100
                          </span>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleSaveWeight(item.tag_id)}
                            >
                              Save
                            </Button>
                            <button
                              type="button"
                              onClick={() => void handleRemoveProductTag(item.tag_id)}
                              className="rounded p-2 text-rose-600 hover:bg-rose-50"
                              title="Detach tag"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {assignedTagsForSelectedProduct.length === 0 && (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No gift tags assigned to this product yet. Assign one above to boost Gift Finder matching.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Collections & Launch Windows */}
          {activeTab === 'collections' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-6">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-[#0F172A]">
                    Curated Collections ({data.collections.length})
                  </p>
                  {canEdit && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => openCollectionModal(null)}
                    >
                      <Plus className="h-4 w-4" />
                      New Collection
                    </Button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {data.collections.map((col) => {
                    const isSelected = selectedCollectionId === col.id;
                    return (
                      <div
                        key={col.id}
                        className={[
                          'rounded-sm border p-3.5 transition-colors',
                          isSelected
                            ? 'border-[#0F172A] bg-white ring-1 ring-[#0F172A]'
                            : 'border-[#E2E8F0] bg-white hover:bg-slate-50',
                        ].join(' ')}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedCollectionId(col.id)}
                            className="text-left flex-1"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-[#0F172A]">
                                {col.title}
                              </span>
                              <Badge variant={col.is_active ? 'trust' : 'subtle'}>
                                {col.is_active ? 'Active' : 'Paused'}
                              </Badge>
                              <Badge variant="default">{col.collection_type}</Badge>
                            </div>
                            <p className="mt-1 font-mono text-[11px] text-slate-500">
                              /collections/{col.slug}
                            </p>
                            {(col.starts_at || col.ends_at) && (
                              <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-slate-600 tabular-nums">
                                <CalendarClock className="h-3.5 w-3.5" />
                                <span>
                                  {col.starts_at
                                    ? new Date(col.starts_at).toLocaleDateString('en-IN')
                                    : 'Now'}{' '}
                                  →{' '}
                                  {col.ends_at
                                    ? new Date(col.ends_at).toLocaleDateString('en-IN')
                                    : 'No End'}
                                </span>
                              </p>
                            )}
                          </button>

                          {canEdit && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openCollectionModal(col)}
                                className="text-xs font-semibold text-[#0F172A] underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void deleteCollection(col.id).then(refreshAll)
                                }
                                className="text-xs font-semibold text-rose-600 hover:underline"
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Sort Order Manager */}
              <div className="space-y-3 lg:col-span-6">
                <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">
                        Collection Product Sort Order
                      </p>
                      <p className="text-xs text-slate-500">
                        Reorder merchandising priority for the selected collection.
                      </p>
                    </div>
                    {canEdit && selectedCollectionId && (
                      <Button
                        variant="primary"
                        size="sm"
                        isLoading={isSavingOrder}
                        onClick={() => void handleSaveCollectionOrder()}
                      >
                        Save Order
                      </Button>
                    )}
                  </div>

                  {canEdit && selectedCollectionId && (
                    <div className="flex gap-2">
                      <select
                        value={addProductToColId}
                        onChange={(e) => setAddProductToColId(e.target.value)}
                        className="min-h-[40px] flex-1 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs"
                      >
                        <option value="">Add product to collection...</option>
                        {data.products
                          .filter((p) => !orderedProductIds.includes(p.id))
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                      </select>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (!addProductToColId) return;
                          setOrderedProductIds((prev) => [...prev, addProductToColId]);
                          setAddProductToColId('');
                        }}
                      >
                        Add
                      </Button>
                    </div>
                  )}

                  <div className="divide-y divide-[#E2E8F0] rounded-sm border border-[#E2E8F0]">
                    {orderedProductIds.map((pid, idx) => {
                      const prod = productsById.get(pid);
                      return (
                        <div
                          key={pid}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 font-mono font-bold tabular-nums text-slate-400">
                              #{idx + 1}
                            </span>
                            <span className="truncate font-semibold text-[#0F172A]">
                              {prod?.title ?? pid}
                            </span>
                          </div>
                          {canEdit && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveCollectionProduct(idx, -1)}
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                aria-label="Move up"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === orderedProductIds.length - 1}
                                onClick={() => handleMoveCollectionProduct(idx, 1)}
                                className="rounded p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                aria-label="Move down"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setOrderedProductIds((prev) =>
                                    prev.filter((id) => id !== pid),
                                  )
                                }
                                className="rounded p-1.5 text-rose-600 hover:bg-rose-50"
                                aria-label="Remove"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {orderedProductIds.length === 0 && (
                      <p className="p-5 text-center text-xs text-slate-500">
                        No products in this collection yet.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Hamper Templates */}
          {activeTab === 'hampers' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[#0F172A]">
                  Hamper Box Foundations ({data.hamperTemplates.length})
                </p>
                {canEdit && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => openHamperModal(null)}
                  >
                    <Plus className="h-4 w-4" />
                    New Hamper Template
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {data.hamperTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex flex-col justify-between rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm text-[#0F172A]">
                            {tpl.title}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {tpl.slug}
                          </p>
                        </div>
                        <Badge variant={tpl.is_active ? 'trust' : 'subtle'}>
                          {tpl.is_active ? 'Active' : 'Paused'}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {tpl.description || 'Custom curated gift hamper box'}
                      </p>
                      <div className="grid grid-cols-3 gap-2 rounded-sm bg-[#F8FAFC] p-2.5 text-xs tabular-nums">
                        <div>
                          <p className="text-[10px] uppercase text-slate-500">Box Fee</p>
                          <p className="font-semibold text-[#0F172A]">
                            {formatINR(tpl.base_price)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-slate-500">Items</p>
                          <p className="font-semibold text-[#0F172A]">
                            {tpl.min_items}–{tpl.max_items}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-slate-500">Discount</p>
                          <p className="font-semibold text-emerald-700">
                            {tpl.bundle_discount_pct}%
                          </p>
                        </div>
                      </div>
                    </div>

                    {canEdit && (
                      <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-2.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openHamperModal(tpl)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            void deleteHamperTemplate(tpl.id).then(refreshAll)
                          }
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Gift Tag Modal */}
      <Modal
        isOpen={tagModalOpen}
        onClose={() => setTagModalOpen(false)}
        title={editingTag ? 'Edit Gift Tag' : 'Create Gift Tag'}
      >
        <div className="space-y-3">
          <Input
            label="Tag Label"
            value={tagLabel}
            onChange={(e) => {
              setTagLabel(e.target.value);
              if (!editingTag) setTagSlug(slugify(e.target.value));
            }}
            placeholder="e.g. Anniversary"
          />
          <Input
            label="Slug"
            value={tagSlug}
            onChange={(e) => setTagSlug(e.target.value)}
            placeholder="anniversary"
          />
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#0F172A]">
              Group Type
            </label>
            <select
              value={tagGroup}
              onChange={(e) => setTagGroup(e.target.value as GiftTagGroupType)}
              className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm"
            >
              {TAG_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Icon / Emoji (Optional)"
              value={tagIcon}
              onChange={(e) => setTagIcon(e.target.value)}
            />
            <Input
              label="Sort Order"
              type="number"
              value={tagSortOrder}
              onChange={(e) => setTagSortOrder(e.target.value)}
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={tagActive}
              onChange={(e) => setTagActive(e.target.checked)}
              className="h-4 w-4 accent-[#0F172A]"
            />
            <span>Active in Discovery & Gift Finder</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setTagModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={isSavingTag}
              onClick={() => void handleSaveTag()}
            >
              Save Tag
            </Button>
          </div>
        </div>
      </Modal>

      {/* Collection Modal */}
      <Modal
        isOpen={colModalOpen}
        onClose={() => setColModalOpen(false)}
        title={editingCol ? 'Edit Collection' : 'New Collection'}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Collection Title"
              value={colTitle}
              onChange={(e) => {
                setColTitle(e.target.value);
                if (!editingCol) setColSlug(slugify(e.target.value));
              }}
            />
            <Input
              label="Slug"
              value={colSlug}
              onChange={(e) => setColSlug(e.target.value)}
            />
            <div>
              <label className="mb-1.5 block text-sm font-medium text-[#0F172A]">
                Collection Type
              </label>
              <select
                value={colType}
                onChange={(e) => setColType(e.target.value as CollectionType)}
                className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm"
              >
                {COLLECTION_TYPES.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Banner URL"
              value={colBanner}
              onChange={(e) => setColBanner(e.target.value)}
              placeholder="https://..."
            />
            <Input
              label="Launch Window Start"
              type="datetime-local"
              value={colStartsAt}
              onChange={(e) => setColStartsAt(e.target.value)}
            />
            <Input
              label="Launch Window End"
              type="datetime-local"
              value={colEndsAt}
              onChange={(e) => setColEndsAt(e.target.value)}
            />
          </div>
          <Input
            label="Subtitle"
            value={colSubtitle}
            onChange={(e) => setColSubtitle(e.target.value)}
          />
          <Textarea
            label="Editorial Copy"
            rows={3}
            value={colCopy}
            onChange={(e) => setColCopy(e.target.value)}
          />
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={colActive}
              onChange={(e) => setColActive(e.target.checked)}
              className="h-4 w-4 accent-[#0F172A]"
            />
            <span>Collection Active</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setColModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={isSavingCol}
              onClick={() => void handleSaveCollection()}
            >
              Save Collection
            </Button>
          </div>
        </div>
      </Modal>

      {/* Hamper Template Modal */}
      <Modal
        isOpen={hamperModalOpen}
        onClose={() => setHamperModalOpen(false)}
        title={editingHamper ? 'Edit Hamper Template' : 'New Hamper Template'}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Template Title"
              value={hamperTitle}
              onChange={(e) => {
                setHamperTitle(e.target.value);
                if (!editingHamper) setHamperSlug(slugify(e.target.value));
              }}
            />
            <Input
              label="Slug"
              value={hamperSlug}
              onChange={(e) => setHamperSlug(e.target.value)}
            />
          </div>
          <Input
            label="Box Image URL *"
            value={hamperBoxUrl}
            onChange={(e) => setHamperBoxUrl(e.target.value)}
            placeholder="https://..."
          />
          <Textarea
            label="Description"
            rows={2}
            value={hamperDesc}
            onChange={(e) => setHamperDesc(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Input
              label="Box Price (₹)"
              type="number"
              min={0}
              value={hamperBasePrice}
              onChange={(e) => setHamperBasePrice(e.target.value)}
            />
            <Input
              label="Min Items"
              type="number"
              min={1}
              value={hamperMinItems}
              onChange={(e) => setHamperMinItems(e.target.value)}
            />
            <Input
              label="Max Items"
              type="number"
              min={1}
              value={hamperMaxItems}
              onChange={(e) => setHamperMaxItems(e.target.value)}
            />
            <Input
              label="Discount (%)"
              type="number"
              min={0}
              max={100}
              value={hamperDiscountPct}
              onChange={(e) => setHamperDiscountPct(e.target.value)}
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={hamperActive}
              onChange={(e) => setHamperActive(e.target.checked)}
              className="h-4 w-4 accent-[#0F172A]"
            />
            <span>Active in Hamper Builder</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setHamperModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={isSavingHamper}
              onClick={() => void handleSaveHamper()}
            >
              Save Template
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
