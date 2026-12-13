import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Edit3,
  PauseCircle,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { Badge, Button, Input, Skeleton } from '@/design-system';
import { formatINR } from '@/lib/formatters';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  fetchAdminCatalogData,
  toggleVariantAvailability,
  type AdminProduct,
  type AdminProductVariant,
} from '@/services/admin/adminCatalogService';
import {
  ProductEditorModal,
  type ProductEditorInitialTab,
} from '../components/catalog/ProductEditorModal';

export function AdminCatalogPage() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const canManageCatalog = role === 'super_admin' || role === 'catalog_manager';

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'archived'>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'paused'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [togglingVariantId, setTogglingVariantId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<AdminProduct | null>(null);
  const [modalInitialTab, setModalInitialTab] =
    useState<ProductEditorInitialTab>('details');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin', 'catalog'],
    queryFn: fetchAdminCatalogData,
  });

  const categoriesById = useMemo(
    () => new Map((data?.categories ?? []).map((c) => [c.id, c.name])),
    [data?.categories],
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data?.products ?? []).filter((product) => {
      if (statusFilter !== 'all' && product.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && product.category_id !== categoryFilter) return false;

      if (availabilityFilter !== 'all') {
        const hasAvailable = product.variants.some((v) => v.is_available);
        const hasPaused = product.variants.some((v) => !v.is_available);
        if (availabilityFilter === 'available' && !hasAvailable) return false;
        if (availabilityFilter === 'paused' && !hasPaused) return false;
      }

      if (!q) return true;
      const matchesProduct =
        product.title.toLowerCase().includes(q) ||
        product.slug.toLowerCase().includes(q);
      const matchesSku = product.variants.some((v) =>
        v.sku.toLowerCase().includes(q),
      );
      return matchesProduct || matchesSku;
    });
  }, [data?.products, searchQuery, statusFilter, availabilityFilter, categoryFilter]);

  const metrics = useMemo(() => {
    const products = data?.products ?? [];
    const allVariants = products.flatMap((p) => p.variants);
    return {
      totalProducts: products.length,
      totalVariants: allVariants.length,
      availableVariants: allVariants.filter((v) => v.is_available).length,
      pausedVariants: allVariants.filter((v) => !v.is_available).length,
      cappedDrops: allVariants.filter((v) => v.track_inventory).length,
    };
  }, [data?.products]);

  const handleRefresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'catalog'] });
    await refetch();
  };

  const handleToggleVariant = async (variant: AdminProductVariant) => {
    if (!canManageCatalog) return;
    setTogglingVariantId(variant.id);
    try {
      const nextState = await toggleVariantAvailability(
        variant.id,
        !variant.is_available,
      );
      showToast({
        title: nextState ? 'Variant Available' : 'Variant Paused',
        description: `${variant.sku} is now ${nextState ? 'live for purchase' : 'paused'} (audit logged).`,
        variant: 'success',
      });
      await handleRefresh();
    } catch (err) {
      showToast({
        title: 'Availability toggle failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setTogglingVariantId(null);
    }
  };

  const openEditor = (
    product: AdminProduct | null,
    tab: ProductEditorInitialTab = 'details',
  ) => {
    setSelectedProduct(product);
    setModalInitialTab(tab);
    setModalOpen(true);
  };

  return (
    <div className="min-h-full bg-[#F8FAFC] text-[#0F172A] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
            Catalog & Availability Control
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Product & Variant Studio
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            1-click Available/Paused switching with Always-Available defaults (<code>track_inventory = false</code>).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!canManageCatalog && (
            <Badge variant="subtle">Read-Only ({role})</Badge>
          )}
          {canManageCatalog && (
            <Button variant="primary" onClick={() => openEditor(null, 'details')}>
              <Plus className="h-4 w-4" />
              New Product
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Products
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {metrics.totalProducts}
          </p>
        </div>
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Active SKUs
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {metrics.totalVariants}
          </p>
        </div>
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-700">
            Available
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
            {metrics.availableVariants}
          </p>
        </div>
        <div className="rounded-sm border border-[#E2E8F0] bg-white p-3.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-amber-700">
            Paused
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700">
            {metrics.pausedVariants}
          </p>
        </div>
        <div className="col-span-2 rounded-sm border border-[#E2E8F0] bg-white p-3.5 sm:col-span-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Capped Drops
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {metrics.cappedDrops}
          </p>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-sm border border-[#E2E8F0] bg-white p-3.5 sm:grid-cols-12">
        <div className="relative sm:col-span-5">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by product title, slug, or SKU..."
            className="pl-9"
          />
        </div>
        <div className="sm:col-span-2">
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as 'all' | 'active' | 'draft' | 'archived',
              )
            }
            className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            value={availabilityFilter}
            onChange={(e) =>
              setAvailabilityFilter(
                e.target.value as 'all' | 'available' | 'paused',
              )
            }
            className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
          >
            <option value="all">All Availability</option>
            <option value="available">Has Available SKUs</option>
            <option value="paused">Has Paused SKUs</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A]"
          >
            <option value="all">All Categories</option>
            {(data?.categories ?? []).map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Loading / Error */}
      {isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}

      {error && (
        <div className="rounded-sm border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          Failed to load catalog: {error instanceof Error ? error.message : 'Unknown error'}
        </div>
      )}

      {/* Desktop Sticky Table */}
      {!isLoading && !error && (
        <>
          <div className="hidden overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white lg:block">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Product</th>
                  <th className="px-4 py-3 font-semibold">Category & SLA</th>
                  <th className="px-4 py-3 font-semibold">Variants & 1-Click Availability</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredProducts.map((product) => {
                  const primaryImg =
                    product.media.find((m) => m.is_primary)?.url ??
                    product.media[0]?.url ??
                    null;

                  return (
                    <tr key={product.id} className="align-top hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-3">
                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-sm border border-[#E2E8F0] bg-[#F8FAFC]">
                            {primaryImg ? (
                              <img
                                src={primaryImg}
                                alt={product.title}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[10px] text-slate-400">
                                No Img
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 space-y-1">
                            <p className="font-semibold text-sm text-[#0F172A]">
                              {product.title}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              /{product.slug}
                            </p>
                            <div className="flex flex-wrap gap-1">
                              <Badge
                                variant={
                                  product.status === 'active' ? 'trust' : 'subtle'
                                }
                              >
                                {product.status}
                              </Badge>
                              {product.is_personalizable && (
                                <Badge variant="brand">Personalizable</Badge>
                              )}
                              {product.is_hamper_eligible && (
                                <Badge variant="default">Hamper</Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 space-y-1">
                        <p className="font-medium text-[#0F172A]">
                          {product.category_id
                            ? (categoriesById.get(product.category_id) ?? '—')
                            : 'Uncategorized'}
                        </p>
                        <p className="tabular-nums text-slate-600">
                          SLA: {product.delivery_sla_days}d
                          {product.same_day_eligible ? ' · Same-Day' : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <div className="space-y-1.5">
                          {product.variants.map((variant) => {
                            const isBusy = togglingVariantId === variant.id;
                            return (
                              <div
                                key={variant.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-semibold text-[#0F172A]">
                                    {variant.sku}
                                  </span>
                                  <span className="text-slate-600">
                                    ({variant.label})
                                  </span>
                                  <span className="tabular-nums font-semibold text-[#0F172A]">
                                    {formatINR(variant.price)}
                                  </span>
                                  {variant.track_inventory ? (
                                    <Badge variant="brand">
                                      Cap {variant.stock_quantity}
                                    </Badge>
                                  ) : (
                                    <span className="text-[11px] text-slate-500">
                                      Always-Available
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  disabled={!canManageCatalog || isBusy}
                                  onClick={() => void handleToggleVariant(variant)}
                                  className={[
                                    'inline-flex min-h-[30px] items-center gap-1.5 rounded-sm border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50',
                                    variant.is_available
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                      : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100',
                                  ].join(' ')}
                                >
                                  {variant.is_available ? (
                                    <>
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      <span>Available</span>
                                    </>
                                  ) : (
                                    <>
                                      <PauseCircle className="h-3.5 w-3.5" />
                                      <span>Paused</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            );
                          })}
                          {product.variants.length === 0 && (
                            <span className="text-slate-400">No variants configured</span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openEditor(product, 'details')}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            {canManageCatalog ? 'Edit' : 'View'}
                          </Button>
                          <button
                            type="button"
                            onClick={() => openEditor(product, 'personalization')}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#0F172A]"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>Schema Builder</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                      No products match your current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile / Handheld Warehouse Cards */}
          <div className="space-y-3 lg:hidden">
            {filteredProducts.map((product) => (
              <div
                key={product.id}
                className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-sm text-[#0F172A]">
                      {product.title}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {product.category_id
                        ? (categoriesById.get(product.category_id) ?? 'Catalog')
                        : 'Uncategorized'}{' '}
                      · SLA {product.delivery_sla_days}d
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openEditor(product, 'details')}
                  >
                    {canManageCatalog ? 'Edit' : 'View'}
                  </Button>
                </div>

                <div className="space-y-2">
                  {product.variants.map((variant) => (
                    <div
                      key={variant.id}
                      className="flex items-center justify-between gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-[#0F172A]">
                          {variant.sku}
                        </p>
                        <p className="text-xs text-slate-600 tabular-nums">
                          {variant.label} · {formatINR(variant.price)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canManageCatalog || togglingVariantId === variant.id}
                        onClick={() => void handleToggleVariant(variant)}
                        className={[
                          'min-h-[40px] rounded-sm border px-3 text-xs font-semibold',
                          variant.is_available
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-amber-300 bg-amber-50 text-amber-800',
                        ].join(' ')}
                      >
                        {variant.is_available ? 'Available' : 'Paused'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <ProductEditorModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        product={selectedProduct}
        categories={data?.categories ?? []}
        subcategories={data?.subcategories ?? []}
        initialTab={modalInitialTab}
        readOnly={!canManageCatalog}
        onSaved={handleRefresh}
      />
    </div>
  );
}
