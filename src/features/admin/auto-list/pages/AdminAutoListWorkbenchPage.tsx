import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Layers,
  Sparkles,
} from 'lucide-react';
import { Badge, Button, Skeleton } from '@/design-system';
import { useAuth, useToast } from '@/app/providers';
import { canPerformAction } from '@/features/admin/lib/rbac';
import {
  commitIntakeItemToCatalog,
  commitReadyIntakeJobAsDrafts,
  fetchIntakeTaxonomy,
  getIntakeJobWithItems,
  getSignedRawImageUrls,
  invokeStudioGenerateViews,
  updateIntakeItem,
  uploadStudioImages,
  type IntakeBackdropPreset,
  type IntakeItemReviewStatus,
  type ProductIntakeItem,
  type UpdateIntakeItemPatch,
} from '@/services/admin/adminIntakeService';
import { WorkbenchItemCard } from '../components/WorkbenchItemCard';

type StatusFilter = 'all' | 'needs_input' | 'ready' | 'committed' | 'skipped';

function normalizeBackdropPreset(raw: string): IntakeBackdropPreset {
  if (raw === 'studio_white' || raw === 'crisp_white') return 'studio_white';
  if (raw === 'soft_linen') return 'soft_linen';
  return 'warm_alabaster';
}

export function AdminAutoListWorkbenchPage() {
  const { jobId = '' } = useParams<{ jobId: string }>();
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const canEditCatalog = canPerformAction(role ?? '', 'edit_catalog_prices');

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [regeneratingItemId, setRegeneratingItemId] = useState<string | null>(null);
  const [batchCommitting, setBatchCommitting] = useState(false);

  const {
    data: jobBundle,
    isLoading: jobLoading,
    error: jobError,
    refetch: refetchJob,
  } = useQuery({
    queryKey: ['admin', 'auto-list', 'job', jobId],
    queryFn: () => getIntakeJobWithItems(jobId),
    enabled: Boolean(jobId),
  });

  const { data: taxonomy, isLoading: taxLoading } = useQuery({
    queryKey: ['admin', 'auto-list', 'taxonomy'],
    queryFn: fetchIntakeTaxonomy,
    staleTime: 60_000,
  });

  const items = jobBundle?.items ?? [];
  const job = jobBundle?.job ?? null;

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'needs_input') {
        return item.review_status === 'needs_input' || item.review_status === 'pending';
      }
      if (statusFilter === 'ready') return item.review_status === 'ready';
      if (statusFilter === 'committed') {
        return item.review_status === 'draft_saved' || item.review_status === 'published';
      }
      if (statusFilter === 'skipped') {
        return item.review_status === 'skipped' || item.review_status === 'archived';
      }
      return true;
    });
  }, [items, statusFilter]);

  const activeIndex = useMemo(() => {
    if (filteredItems.length === 0) return -1;
    if (selectedItemId) {
      const idx = filteredItems.findIndex((i) => i.id === selectedItemId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [filteredItems, selectedItemId]);

  const activeItem = activeIndex >= 0 ? filteredItems[activeIndex] ?? null : null;

  const { data: signedRawUrls = [] } = useQuery({
    queryKey: ['admin', 'auto-list', 'raw-urls', activeItem?.id, activeItem?.raw_storage_paths],
    queryFn: () => getSignedRawImageUrls(activeItem?.raw_storage_paths ?? []),
    enabled: Boolean(activeItem && activeItem.raw_storage_paths.length > 0),
    staleTime: 45 * 60 * 1000,
  });

  const counts = useMemo(() => {
    const readyCount = items.filter(
      (i) => i.review_status === 'ready' && !i.committed_product_id,
    ).length;
    const needsInputCount = items.filter(
      (i) => i.review_status === 'needs_input' || i.review_status === 'pending',
    ).length;
    const committedCount = items.filter(
      (i) => i.review_status === 'draft_saved' || i.review_status === 'published',
    ).length;
    const skippedCount = items.filter(
      (i) => i.review_status === 'skipped' || i.review_status === 'archived',
    ).length;
    return {
      total: items.length,
      readyCount,
      needsInputCount,
      committedCount,
      skippedCount,
    };
  }, [items]);

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'auto-list', 'job', jobId] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'auto-list', 'jobs'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'auto-list', 'finops'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'catalog'] }),
    ]);
    await refetchJob();
  };

  const handlePatchItem = async (
    itemId: string,
    patch: UpdateIntakeItemPatch,
  ): Promise<ProductIntakeItem> => {
    setBusyItemId(itemId);
    try {
      const updated = await updateIntakeItem(itemId, patch);
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'auto-list', 'job', jobId],
      });
      showToast({
        title: 'Changes saved',
        description: 'Intake draft updated.',
        variant: 'success',
      });
      return updated;
    } catch (err) {
      showToast({
        title: 'Failed to save changes',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
      throw err;
    } finally {
      setBusyItemId(null);
    }
  };

  const handleCommitItem = async (
    itemId: string,
    latestPatch: UpdateIntakeItemPatch,
    targetStatus: 'draft' | 'active',
  ) => {
    if (!canEditCatalog) return;
    setBusyItemId(itemId);
    try {
      await updateIntakeItem(itemId, latestPatch);
      const productId = await commitIntakeItemToCatalog(itemId, targetStatus);
      await refreshAll();

      showToast({
        title:
          targetStatus === 'active'
            ? 'Published Live to Catalog'
            : 'Saved to Catalog as Draft',
        description: `Product ${productId.slice(0, 8)} committed atomically (Always-Available stock, audit logged).`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title:
          targetStatus === 'active'
            ? 'Live publish blocked'
            : 'Save as draft failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBusyItemId(null);
    }
  };

  const handleSkipItem = async (itemId: string) => {
    if (!canEditCatalog) return;
    setBusyItemId(itemId);
    try {
      await updateIntakeItem(itemId, { review_status: 'skipped' });
      await refreshAll();
      showToast({
        title: 'Item skipped',
        description: 'Removed from active publish queue.',
        variant: 'default',
      });
    } catch (err) {
      showToast({
        title: 'Failed to skip item',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBusyItemId(null);
    }
  };

  const handleRegenerateImages = async (item: ProductIntakeItem) => {
    if (!canEditCatalog || !job) return;
    setRegeneratingItemId(item.id);

    try {
      const backdrop = normalizeBackdropPreset(job.backdrop_preset);

      if (
        job.processing_mode === 'ai_editorial' &&
        item.raw_storage_paths.length > 0
      ) {
        const edgeRes = await invokeStudioGenerateViews({
          intakeItemId: item.id,
          backdropPreset: backdrop,
          sourceStoragePaths: item.raw_storage_paths,
          viewsCount: item.raw_storage_paths.length === 1 ? 3 : item.raw_storage_paths.length,
        });

        if (!edgeRes.fallbackToFreeStudio && edgeRes.studioImageUrls.length > 0) {
          await refreshAll();
          showToast({
            title: 'AI Studio views regenerated',
            description: `${edgeRes.studioImageUrls.length} editorial views updated.`,
            variant: 'success',
          });
          return;
        }

        showToast({
          title: 'Using Free Local Studio',
          description:
            edgeRes.reason ?? 'AI Studio unavailable; regenerating locally at $0.',
          variant: 'default',
        });
      }

      const rawUrls =
        signedRawUrls.length > 0 && activeItem?.id === item.id
          ? signedRawUrls
          : await getSignedRawImageUrls(item.raw_storage_paths);

      if (rawUrls.length === 0) {
        throw new Error('No raw source files available for regeneration.');
      }

      const rawFiles: File[] = [];
      for (let i = 0; i < rawUrls.length; i += 1) {
        const url = rawUrls[i];
        if (!url) continue;
        const response = await fetch(url);
        if (!response.ok) continue;
        const blob = await response.blob();
        rawFiles.push(
          new File([blob], `source-${i + 1}.jpg`, {
            type: blob.type || 'image/jpeg',
          }),
        );
      }

      if (rawFiles.length === 0) {
        throw new Error('Could not download raw images for local regeneration.');
      }

      const { processGroupWithLocalStudio } = await import(
        '../lib/localStudioEngine'
      );
      const localMode =
        job.processing_mode === 'keep_original' ? 'keep_original' : 'free_local';

      const views = await processGroupWithLocalStudio(rawFiles, {
        mode: localMode,
        backdrop,
      });

      try {
        const uploadedUrls = await uploadStudioImages({
          jobId: item.job_id,
          itemId: item.id,
          blobs: views.map((v) => v.blob),
          filePrefix: 'regen',
        });

        await updateIntakeItem(item.id, { studio_image_urls: uploadedUrls });
        await refreshAll();

        showToast({
          title: 'Studio views regenerated',
          description: `${uploadedUrls.length} standardized 4:5 WebP views saved.`,
          variant: 'success',
        });
      } finally {
        for (const v of views) {
          URL.revokeObjectURL(v.previewUrl);
        }
      }
    } catch (err) {
      showToast({
        title: 'Regeneration failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setRegeneratingItemId(null);
    }
  };

  const handleBatchApproveReadyDrafts = async () => {
    if (!canEditCatalog || !jobId || counts.readyCount === 0) return;
    setBatchCommitting(true);
    try {
      const result = await commitReadyIntakeJobAsDrafts(jobId);
      await refreshAll();
      showToast({
        title: `Committed ${result.committed_count} ready item(s) as Draft`,
        description:
          result.skipped_count > 0
            ? `${result.skipped_count} item(s) still require input or were skipped.`
            : 'All ready items moved to Catalog Drafts.',
        variant: result.committed_count > 0 ? 'success' : 'default',
      });
    } catch (err) {
      showToast({
        title: 'Batch draft commit failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setBatchCommitting(false);
    }
  };

  const statusDotClass = (status: IntakeItemReviewStatus) => {
    if (status === 'ready') return 'bg-emerald-500';
    if (status === 'published') return 'bg-emerald-700';
    if (status === 'draft_saved') return 'bg-slate-600';
    if (status === 'needs_input' || status === 'pending') return 'bg-red-500';
    return 'bg-slate-300';
  };

  if (jobLoading || taxLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-full bg-slate-200" />
        <Skeleton className="h-[540px] w-full bg-slate-200" />
      </div>
    );
  }

  if (jobError || !job || !taxonomy) {
    return (
      <div className="rounded-sm border border-red-200 bg-red-50 p-6 space-y-3">
        <h1 className="text-lg font-semibold text-red-900">
          Intake batch not found
        </h1>
        <p className="text-sm text-red-800">
          {jobError instanceof Error
            ? jobError.message
            : 'The requested intake job could not be loaded.'}
        </p>
        <Link
          to="/admin/catalog/auto-list"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-sm border border-[#E2E8F0] bg-white px-4 text-xs font-medium text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to AI Product Studio
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Workbench Top Header */}
      <header className="rounded-sm border border-[#E2E8F0] bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/admin/catalog/auto-list"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Intake Studio
              </Link>
              <span className="text-slate-300">/</span>
              <span className="font-mono text-xs text-slate-500">
                Job {job.id.slice(0, 8)}
              </span>
            </div>

            <h1 className="text-xl font-semibold text-[#0F172A] flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#B45D41]" aria-hidden="true" />
              Split-Screen Review Workbench
            </h1>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <Badge variant="subtle">Mode: {job.processing_mode}</Badge>
              <Badge variant="subtle">Backdrop: {job.backdrop_preset}</Badge>
              {job.video_duration_sec > 0 && (
                <Badge variant="subtle">Video: {job.video_duration_sec}s</Badge>
              )}
              <span className="tabular-nums">
                {counts.total} items · {counts.readyCount} ready · {counts.needsInputCount} needs input · {counts.committedCount} committed
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="primary"
              size="md"
              disabled={!canEditCatalog || counts.readyCount === 0 || batchCommitting}
              isLoading={batchCommitting}
              onClick={handleBatchApproveReadyDrafts}
            >
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              Approve All Ready as Draft ({counts.readyCount})
            </Button>
          </div>
        </div>

        {/* Status Filters & Item Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${counts.total})` },
                { id: 'needs_input', label: `Needs Input (${counts.needsInputCount})` },
                { id: 'ready', label: `Ready (${counts.readyCount})` },
                { id: 'committed', label: `Committed (${counts.committedCount})` },
                { id: 'skipped', label: `Skipped (${counts.skippedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.id);
                  setSelectedItemId(null);
                }}
                className={[
                  'min-h-[36px] rounded-sm border px-3 text-xs font-medium transition-colors',
                  statusFilter === tab.id
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:bg-slate-100',
                ].join(' ')}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredItems.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={activeIndex <= 0}
                onClick={() => {
                  const prev = filteredItems[activeIndex - 1];
                  if (prev) setSelectedItemId(prev.id);
                }}
                aria-label="Previous product item"
              >
                <ChevronLeft className="h-4 w-4" />
                Prev
              </Button>
              <span className="px-2 text-xs font-medium tabular-nums text-slate-600">
                {activeIndex + 1} / {filteredItems.length}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={activeIndex >= filteredItems.length - 1}
                onClick={() => {
                  const next = filteredItems[activeIndex + 1];
                  if (next) setSelectedItemId(next.id);
                }}
                aria-label="Next product item"
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {/* Item Pill Strip */}
        {filteredItems.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {filteredItems.map((entry, idx) => {
              const isSelected = activeItem?.id === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setSelectedItemId(entry.id)}
                  className={[
                    'inline-flex shrink-0 min-h-[38px] items-center gap-2 rounded-sm border px-3 text-xs transition-colors',
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white font-medium'
                      : 'border-[#E2E8F0] bg-white text-slate-700 hover:bg-slate-50',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'h-2 w-2 rounded-full',
                      statusDotClass(entry.review_status),
                    ].join(' ')}
                    aria-hidden="true"
                  />
                  <span className="max-w-[160px] truncate">
                    #{idx + 1} {entry.title?.trim() || 'Untitled Item'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Active Split-Screen Workbench Item Card */}
      {activeItem ? (
        <WorkbenchItemCard
          key={activeItem.id}
          item={activeItem}
          rawImageUrls={signedRawUrls}
          taxonomy={taxonomy}
          canEditCatalog={canEditCatalog}
          isBusy={busyItemId === activeItem.id || batchCommitting}
          isRegenerating={regeneratingItemId === activeItem.id}
          onPatchItem={handlePatchItem}
          onCommitItem={handleCommitItem}
          onRegenerateImages={handleRegenerateImages}
          onSkipItem={handleSkipItem}
        />
      ) : (
        <div className="rounded-sm border border-dashed border-[#E2E8F0] bg-white p-10 text-center space-y-2">
          <Layers className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-800">
            No items match this filter
          </p>
          <p className="text-xs text-slate-500">
            Switch status filters above or start a new intake batch in AI Product Studio.
          </p>
        </div>
      )}
    </div>
  );
}
