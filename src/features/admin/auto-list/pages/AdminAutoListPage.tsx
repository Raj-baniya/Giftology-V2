import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  DollarSign,
  Film,
  History,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Badge, Skeleton } from '@/design-system';
import { useAuth, useToast } from '@/app/providers';
import { canPerformAction } from '@/features/admin/lib/rbac';
import {
  checkDuplicateIntakeHashes,
  createIntakeItem,
  createIntakeJob,
  getAiFinopsStatus,
  invokeStudioGenerateViews,
  invokeVisionScanProduct,
  listIntakeJobs,
  updateIntakeItem,
  updateIntakeJob,
  uploadRawIntakeImages,
  uploadShowcaseVideo,
  uploadStudioImages,
  type ProductIntakeJob,
} from '@/services/admin/adminIntakeService';
import {
  IntakeDropzone,
  type DuplicateIntakeMatch,
  type StagedProductGroup,
} from '../components/IntakeDropzone';
import {
  RunConfigPanel,
  type RunConfigValue,
} from '../components/RunConfigPanel';
import type { ManifestRow } from '../lib/manifestParser';

type PipelineStageKey =
  | 'upload_raw'
  | 'studio_views'
  | 'showcase_video'
  | 'vision_scan';

interface PipelineProgressState {
  jobId: string;
  currentIndex: number;
  totalGroups: number;
  currentGroupTitle: string;
  stage: PipelineStageKey;
  stageDetail: string;
  overallPct: number;
}

const STAGE_LABELS: Record<PipelineStageKey, string> = {
  upload_raw: '1/4 Uploading Raw Assets',
  studio_views: '2/4 Rendering 4:5 Studio Views',
  showcase_video: '3/4 Encoding MP4 Showcase Video',
  vision_scan: '4/4 Giftology Vision Scan',
};

const JOB_STATUS_BADGE: Record<
  ProductIntakeJob['status'],
  { label: string; variant: 'default' | 'brand' | 'trust' | 'subtle' }
> = {
  queued: { label: 'Queued', variant: 'subtle' },
  queued_for_worker: { label: 'Worker Queued', variant: 'subtle' },
  processing: { label: 'Processing', variant: 'brand' },
  ready_for_review: { label: 'Ready for Review', variant: 'trust' },
  completed: { label: 'Completed', variant: 'trust' },
  failed: { label: 'Failed', variant: 'brand' },
};

export function AdminAutoListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, role } = useAuth();
  const { showToast } = useToast();

  const canEditCatalog = canPerformAction(role ?? '', 'edit_catalog_prices');

  const [groups, setGroups] = useState<StagedProductGroup[]>([]);
  const [manifestRows, setManifestRows] = useState<ManifestRow[]>([]);
  const [runConfig, setRunConfig] = useState<RunConfigValue>({
    processingMode: 'free_local',
    backdrop: 'warm_alabaster',
    videoDurationSec: 0,
  });
  const [progress, setProgress] = useState<PipelineProgressState | null>(null);

  const { data: finops, isLoading: finopsLoading } = useQuery({
    queryKey: ['admin', 'auto-list', 'finops'],
    queryFn: getAiFinopsStatus,
    staleTime: 30_000,
  });

  const { data: recentJobs = [], isLoading: jobsLoading } = useQuery({
    queryKey: ['admin', 'auto-list', 'jobs'],
    queryFn: () => listIntakeJobs(15),
    staleTime: 15_000,
  });

  const missingPriceCount = useMemo(
    () => groups.filter((g) => g.price === null).length,
    [groups],
  );

  const handleCheckDuplicateHashes = async (
    hashes: string[],
  ): Promise<DuplicateIntakeMatch[]> => {
    const matches = await checkDuplicateIntakeHashes(hashes);
    return matches.map((m) => ({
      sha256: m.matched_hash,
      intakeItemId: m.intake_item_id,
      productId: m.committed_product_id,
    }));
  };

  const handleStartRun = async () => {
    if (!canEditCatalog) {
      showToast({
        title: 'Permission required',
        description: 'Catalog Manager or Super Admin role is required to run AI Auto-Lister.',
        variant: 'error',
      });
      return;
    }

    if (groups.length === 0 || progress !== null) return;

    const totalGroups = groups.length;
    let job: ProductIntakeJob | null = null;
    let finopsFallbackNotified = false;
    let visionFallbackNotified = false;
    let videoFallbackNotified = false;

    try {
      job = await createIntakeJob({
        processingMode: runConfig.processingMode,
        backdropPreset: runConfig.backdrop,
        videoDurationSec: runConfig.videoDurationSec,
        totalItems: totalGroups,
        createdBy: user?.id ?? null,
      });

      for (let i = 0; i < totalGroups; i += 1) {
        const group = groups[i];
        if (!group) continue;
        const groupTitle = group.cleanTitleHint || group.groupLabel || `Item ${i + 1}`;
        const basePct = (i / totalGroups) * 100;
        const slicePct = 100 / totalGroups;

        // Stage 1: Upload Raw Assets to private `intake-raw`
        setProgress({
          jobId: job.id,
          currentIndex: i + 1,
          totalGroups,
          currentGroupTitle: groupTitle,
          stage: 'upload_raw',
          stageDetail: `Uploading ${group.images.length} raw image(s) to private intake-raw...`,
          overallPct: Math.round(basePct + slicePct * 0.1),
        });

        const rawFiles = group.images.map((img) => img.file);
        const sourceHashes = group.images.map((img) => img.sha256);
        const rawStoragePaths = await uploadRawIntakeImages({
          jobId: job.id,
          groupId: group.id,
          files: rawFiles,
        });

        const item = await createIntakeItem({
          jobId: job.id,
          sourceHashes,
          rawStoragePaths,
          title: group.cleanTitleHint || null,
          basePrice: group.price,
          compareAtPrice: group.compareAtPrice,
          sku: group.sku,
          weightGrams: group.weightGrams,
          reviewStatus: 'pending',
        });

        // Stage 2: 4:5 Editorial Studio (AI Editorial with FinOps Fallback -> Free Local Studio)
        setProgress({
          jobId: job.id,
          currentIndex: i + 1,
          totalGroups,
          currentGroupTitle: groupTitle,
          stage: 'studio_views',
          stageDetail:
            runConfig.processingMode === 'ai_editorial'
              ? 'Generating AI Editorial 4:5 studio views...'
              : 'Rendering 1200×1500 (4:5) WebP studio views locally ($0)...',
          overallPct: Math.round(basePct + slicePct * 0.35),
        });

        let studioUrls: string[] = [];
        let studioBlobs: Blob[] = [];

        if (runConfig.processingMode === 'ai_editorial') {
          const aiRes = await invokeStudioGenerateViews({
            intakeItemId: item.id,
            backdropPreset: runConfig.backdrop,
            sourceStoragePaths: rawStoragePaths,
            viewsCount: rawFiles.length === 1 ? 3 : rawFiles.length,
          });

          if (!aiRes.fallbackToFreeStudio && aiRes.studioImageUrls.length > 0) {
            studioUrls = aiRes.studioImageUrls;
          } else if (!finopsFallbackNotified) {
            finopsFallbackNotified = true;
            showToast({
              title: 'Degraded to Free Local Studio ($0)',
              description:
                aiRes.reason ??
                'AI Editorial Studio unavailable or FinOps cap reached; using Free Local Studio.',
              variant: 'default',
            });
          }
        }

        if (studioUrls.length === 0) {
          const { processGroupWithLocalStudio } = await import(
            '../lib/localStudioEngine'
          );
          const localMode =
            runConfig.processingMode === 'keep_original'
              ? 'keep_original'
              : 'free_local';

          const outputs = await processGroupWithLocalStudio(rawFiles, {
            mode: localMode,
            backdrop: runConfig.backdrop,
            onProgress: (stageMsg) => {
              setProgress((prev) =>
                prev
                  ? {
                      ...prev,
                      stageDetail: stageMsg,
                    }
                  : prev,
              );
            },
          });

          try {
            studioBlobs = outputs.map((o) => o.blob);
            studioUrls = await uploadStudioImages({
              jobId: job.id,
              itemId: item.id,
              blobs: studioBlobs,
              filePrefix: 'studio',
            });
          } finally {
            for (const out of outputs) {
              URL.revokeObjectURL(out.previewUrl);
            }
          }
        }

        let showcaseVideoUrl: string | null = null;

        // Stage 3: Optional $0 Ken Burns MP4 Showcase Video
        const videoDuration = runConfig.videoDurationSec;
        if (videoDuration !== 0) {
          setProgress({
            jobId: job.id,
            currentIndex: i + 1,
            totalGroups,
            currentGroupTitle: groupTitle,
            stage: 'showcase_video',
            stageDetail: `Encoding ${videoDuration}s 4:5 MP4 showcase video...`,
            overallPct: Math.round(basePct + slicePct * 0.65),
          });

          try {
            if (studioBlobs.length === 0 && studioUrls.length > 0) {
              const fetched: Blob[] = [];
              for (const url of studioUrls.slice(0, 4)) {
                const res = await fetch(url);
                if (res.ok) fetched.push(await res.blob());
              }
              studioBlobs = fetched;
            }

            if (studioBlobs.length > 0) {
              const { generateShowcaseVideo } = await import(
                '../lib/videoAnimator'
              );
              const videoResult = await generateShowcaseVideo(
                studioBlobs,
                videoDuration,
                (pct) => {
                  setProgress((prev) =>
                    prev
                      ? {
                          ...prev,
                          stageDetail: `Encoding ${videoDuration}s MP4 (${pct}%)...`,
                        }
                      : prev,
                  );
                },
              );
              showcaseVideoUrl = await uploadShowcaseVideo({
                jobId: job.id,
                itemId: item.id,
                videoBlob: videoResult.blob,
              });
            }
          } catch (videoErr) {
            if (!videoFallbackNotified) {
              videoFallbackNotified = true;
              showToast({
                title: 'Showcase video skipped',
                description:
                  videoErr instanceof Error
                    ? videoErr.message
                    : 'MP4 encoding unavailable in this browser; continuing with 4:5 studio stills.',
                variant: 'default',
              });
            }
          }
        }

        await updateIntakeItem(item.id, {
          studio_image_urls: studioUrls,
          ...(showcaseVideoUrl ? { showcase_video_url: showcaseVideoUrl } : {}),
        });

        // Stage 4: Giftology-Aware Vision Scan (with graceful fallback when AI key missing)
        setProgress({
          jobId: job.id,
          currentIndex: i + 1,
          totalGroups,
          currentGroupTitle: groupTitle,
          stage: 'vision_scan',
          stageDetail: 'Scanning 4:5 hero view against live Giftology taxonomy...',
          overallPct: Math.round(basePct + slicePct * 0.85),
        });

        const priceSource =
          group.priceSource === 'manifest'
            ? 'csv_manifest'
            : group.priceSource === 'filename'
              ? 'filename_token'
              : null;

        const scanRes = await invokeVisionScanProduct({
          intakeItemId: item.id,
          imageUrls: studioUrls,
          knownPriceMeta: {
            price: group.price,
            compare_at_price: group.compareAtPrice,
            sku: group.sku,
            weight_grams: group.weightGrams,
            source: priceSource,
          },
          sourceHint: groupTitle,
          fallbackTitleHint: groupTitle,
        });

        if (scanRes.fallbackUsed && !visionFallbackNotified) {
          visionFallbackNotified = true;
          showToast({
            title: 'Vision AI fallback to manual taxonomy draft',
            description:
              scanRes.fallbackReason ??
              'Server Vision AI key not configured or FinOps cap reached. Complete category & details in workbench.',
            variant: 'default',
          });
        }

        await updateIntakeJob(job.id, {
          processed_items: i + 1,
        });
      }

      await updateIntakeJob(job.id, {
        status: 'ready_for_review',
        processed_items: totalGroups,
      });

      // Clean up staged object URLs
      for (const g of groups) {
        for (const img of g.images) {
          URL.revokeObjectURL(img.previewUrl);
        }
      }
      setGroups([]);

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'auto-list', 'jobs'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'auto-list', 'finops'] }),
      ]);

      showToast({
        title: `Batch ready for review (${totalGroups} item${totalGroups === 1 ? '' : 's'})`,
        description: 'Opening Split-Screen Review Workbench…',
        variant: 'success',
      });

      navigate(`/admin/catalog/auto-list/${job.id}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Batch processing failed.';
      if (job) {
        try {
          await updateIntakeJob(job.id, {
            status: 'failed',
            error_message: message,
          });
        } catch {
          // ignore secondary status error
        }
      }
      showToast({
        title: 'Auto-List pipeline failed',
        description: message,
        variant: 'error',
      });
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header & FinOps Summary Strip */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#B45D41]">
            Phase 5B · AI Product Studio
          </p>
          <h1 className="text-2xl font-semibold text-[#0F172A] flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-[#B45D41]" aria-hidden="true" />
            AI Product Studio & Auto-Lister
          </h1>
          <p className="max-w-2xl text-sm text-slate-600">
            Drop raw product photos or multi-angle folders with optional CSV/XLSX price sheets.
            Enforces SHA-256 deduplication, 4:5 editorial compositing, zero-guessing price guard,
            and Always-Available stock defaults.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {finopsLoading ? (
            <Skeleton className="h-10 w-52 bg-slate-200" />
          ) : finops ? (
            <div className="flex flex-wrap items-center gap-2 rounded-sm border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs">
              <DollarSign className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <div>
                <p className="font-semibold text-slate-900 tabular-nums">
                  AI Budget: ${finops.remaining_usd.toFixed(2)} / ${finops.monthly_cap_usd.toFixed(2)} left
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  Month spend ${finops.month_spend_usd.toFixed(4)} · {finops.pending_review_items} awaiting review
                </p>
              </div>
            </div>
          ) : null}

          <Badge variant="trust">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Always-Available Stock Policy
          </Badge>
        </div>
      </header>

      {/* Live 4-Stage Pipeline Progress Banner */}
      {progress && (
        <section
          aria-live="polite"
          aria-label="Batch Pipeline Progress"
          className="rounded-sm border border-slate-800 bg-slate-900 p-4 text-slate-100 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-amber-300">
                {STAGE_LABELS[progress.stage]}
              </p>
              <p className="text-sm font-medium text-white">
                Product {progress.currentIndex} of {progress.totalGroups}:{' '}
                <span className="text-amber-200">{progress.currentGroupTitle}</span>
              </p>
            </div>
            <span className="font-mono text-sm font-semibold tabular-nums text-emerald-300">
              {progress.overallPct}%
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{ width: `${Math.max(4, Math.min(100, progress.overallPct))}%` }}
            />
          </div>

          <p className="font-mono text-xs text-slate-300">{progress.stageDetail}</p>
        </section>
      )}

      {/* Step 1: Zero-Token Pre-Flight Dropzone */}
      <section className="rounded-sm border border-[#E2E8F0] bg-white p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#B45D41]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#0F172A]">
              Step 1 · Intake, Magic-Byte Guard & SHA-256 Deduplication
            </h2>
          </div>
          <Badge variant="subtle">0 AI Tokens</Badge>
        </div>

        <IntakeDropzone
          groups={groups}
          onGroupsChange={setGroups}
          manifestRows={manifestRows}
          onManifestChange={(rows) => setManifestRows(rows)}
          onCheckDuplicateHashes={handleCheckDuplicateHashes}
          disabled={progress !== null || !canEditCatalog}
        />
      </section>

      {/* Step 2: Run Configuration Panel ("Ask Owner First") */}
      <RunConfigPanel
        value={runConfig}
        onChange={setRunConfig}
        remainingBudgetUsd={finops?.remaining_usd ?? null}
        monthlyCapUsd={finops?.monthly_cap_usd ?? null}
        stagedGroupCount={groups.length}
        missingPriceCount={missingPriceCount}
        isProcessing={progress !== null}
        onStartRun={handleStartRun}
        startButtonLabel={
          groups.length > 0
            ? `Process ${groups.length} Product${groups.length === 1 ? '' : 's'} into Workbench`
            : 'Stage Photos Above to Begin'
        }
      />

      {/* Recent Intake Jobs History */}
      <section className="rounded-sm border border-[#E2E8F0] bg-white p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#0F172A]">
              Recent Intake Batches
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Open any batch in the Split-Screen Review Workbench
          </span>
        </div>

        {jobsLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full bg-slate-100" />
            <Skeleton className="h-14 w-full bg-slate-100" />
          </div>
        ) : recentJobs.length === 0 ? (
          <div className="rounded-sm border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
            No intake batches created yet. Stage product photos above to start your first AI Studio run.
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0] rounded-sm border border-[#E2E8F0]">
            {recentJobs.map((job) => {
              const badge = JOB_STATUS_BADGE[job.status];
              return (
                <div
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#F8FAFC]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      <span className="font-mono text-xs font-medium text-slate-800">
                        Job {job.id.slice(0, 8)}
                      </span>
                      <span className="text-xs text-slate-500">
                        {job.processing_mode} · {job.backdrop_preset}
                      </span>
                      {job.video_duration_sec > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Film className="h-3 w-3" aria-hidden="true" />
                          {job.video_duration_sec}s MP4
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        {job.processed_items} / {job.total_items} processed
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {new Date(job.created_at).toLocaleString('en-IN')}
                      </span>
                      {job.error_message && (
                        <span className="text-red-700 truncate max-w-md">
                          {job.error_message}
                        </span>
                      )}
                    </div>
                  </div>

                  <Link
                    to={`/admin/catalog/auto-list/${job.id}`}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-sm border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-[#0F172A] hover:bg-slate-50"
                  >
                    Open Workbench
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
