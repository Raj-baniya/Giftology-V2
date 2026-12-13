import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  History,
  Loader2,
  RotateCcw,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { useToast } from '@/app/providers';
import { useBodyScrollLock } from '@/lib/useBodyScrollLock';
import {
  getRunSnapshots,
  rollbackAutomationRun,
  type AdminAutomationRunRecord,
  type AdminAutomationRunStatus,
  type AdminAutomationSnapshotRecord,
} from '@/services/admin/adminAutomationService';

export interface AutomationRunDrawerProps {
  isOpen: boolean;
  run: AdminAutomationRunRecord | null;
  onClose: () => void;
  onRollbackSuccess?: () => void | Promise<void>;
}

const RUN_STATUS_STYLES: Record<
  AdminAutomationRunStatus,
  { label: string; className: string }
> = {
  completed: {
    label: 'Completed',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  awaiting_approval: {
    label: 'Awaiting Approval',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  approved: {
    label: 'Approved',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  rejected: {
    label: 'Rejected',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  running: {
    label: 'Running',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  dry_run: {
    label: 'Dry Run',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  failed: {
    label: 'Failed',
    className: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  rolled_back: {
    label: 'Rolled Back',
    className: 'border-violet-200 bg-violet-50 text-violet-800',
  },
};

function formatIstDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function SnapshotDiffCard({
  snapshot,
}: {
  snapshot: AdminAutomationSnapshotRecord;
}) {
  const beforeKeys = Object.keys(snapshot.before_state);
  const afterKeys = Object.keys(snapshot.after_state);
  const allKeys = Array.from(new Set([...beforeKeys, ...afterKeys]));

  return (
    <div className="rounded-md border border-[#E2E8F0] bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Database className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold text-[#0F172A]">
            {snapshot.target_table}
          </span>
          <span className="font-mono text-[11px] text-slate-500 truncate">
            {snapshot.target_id}
          </span>
        </div>

        {snapshot.restored_at ? (
          <span className="inline-flex items-center gap-1 rounded-sm border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-800">
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Restored {formatIstDateTime(snapshot.restored_at)}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-sm border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
            Restorable
          </span>
        )}
      </div>

      {allKeys.length > 0 && (
        <div className="divide-y divide-[#E2E8F0] border-b border-[#E2E8F0]">
          {allKeys.map((key) => {
            const beforeVal = snapshot.before_state[key];
            const afterVal = snapshot.after_state[key];
            const changed =
              JSON.stringify(beforeVal) !== JSON.stringify(afterVal);

            return (
              <div
                key={key}
                className="grid grid-cols-1 gap-2 px-3.5 py-2 text-xs sm:grid-cols-12 sm:items-start"
              >
                <div className="sm:col-span-3 font-mono text-[11px] font-medium text-slate-600 break-all">
                  {key}
                </div>
                <div className="sm:col-span-4 rounded bg-rose-50/70 px-2 py-1 font-mono text-[11px] text-rose-800 break-all">
                  <span className="mr-1 select-none text-rose-400">−</span>
                  {beforeVal === undefined ? '—' : JSON.stringify(beforeVal)}
                </div>
                <div
                  className={[
                    'sm:col-span-5 rounded px-2 py-1 font-mono text-[11px] break-all',
                    changed
                      ? 'bg-emerald-50/80 text-emerald-900'
                      : 'bg-slate-50 text-slate-600',
                  ].join(' ')}
                >
                  <span className="mr-1 select-none text-emerald-500">+</span>
                  {afterVal === undefined ? '—' : JSON.stringify(afterVal)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <details className="group bg-[#F8FAFC]/50">
        <summary className="cursor-pointer select-none px-3.5 py-2 text-[11px] font-medium text-slate-500 hover:text-[#0F172A]">
          Raw JSON Before / After
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] p-3.5 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              before_state
            </p>
            <pre className="max-h-48 overflow-auto rounded border border-[#E2E8F0] bg-white p-2.5 font-mono text-[11px] text-slate-700">
              {JSON.stringify(snapshot.before_state, null, 2)}
            </pre>
          </div>
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              after_state
            </p>
            <pre className="max-h-48 overflow-auto rounded border border-[#E2E8F0] bg-white p-2.5 font-mono text-[11px] text-slate-700">
              {JSON.stringify(snapshot.after_state, null, 2)}
            </pre>
          </div>
        </div>
      </details>
    </div>
  );
}

export function AutomationRunDrawer({
  isOpen,
  run,
  onClose,
  onRollbackSuccess,
}: AutomationRunDrawerProps) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [confirmRollback, setConfirmRollback] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    setConfirmRollback(false);
    setIsRollingBack(false);
  }, [run?.id, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const {
    data: snapshots = [],
    isLoading: snapshotsLoading,
    error: snapshotsError,
  } = useQuery({
    queryKey: ['admin', 'automation-snapshots', run?.id],
    queryFn: () => getRunSnapshots(run!.id),
    enabled: Boolean(isOpen && run?.id),
    staleTime: 10_000,
  });

  if (typeof document === 'undefined') {
    return null;
  }

  const restorableSnapshots = snapshots.filter((s) => s.restored_at === null);
  const canRollback =
    Boolean(run) &&
    (run!.status === 'completed' || run!.status === 'failed') &&
    restorableSnapshots.length > 0;

  const statusMeta = run
    ? RUN_STATUS_STYLES[run.status]
    : RUN_STATUS_STYLES.running;

  const handleRollback = async () => {
    if (!run || !canRollback || isRollingBack) return;
    setIsRollingBack(true);
    try {
      const result = await rollbackAutomationRun(run.id);
      showToast({
        title: 'Automation Run Rolled Back',
        description: `Restored ${result.restored_count} snapshot record(s) atomically.`,
        variant: 'success',
      });
      setConfirmRollback(false);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['admin', 'automation-snapshots', run.id],
        }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'automations'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'automation-runs'] }),
      ]);
      await onRollbackSuccess?.();
    } catch (err) {
      showToast({
        title: 'Rollback Failed',
        description:
          err instanceof Error
            ? err.message
            : 'Unable to roll back automation snapshots.',
        variant: 'error',
      });
    } finally {
      setIsRollingBack(false);
    }
  };

  return createPortal(
    <div
      aria-hidden={!isOpen}
      className={[
        'fixed inset-0 z-50 flex justify-end',
        isOpen
          ? 'pointer-events-auto visible'
          : 'pointer-events-none invisible',
      ].join(' ')}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className={[
          'fixed inset-0 bg-[#0F172A]/45 backdrop-blur-[1px] transition-opacity duration-200',
          isOpen ? 'opacity-100' : 'opacity-0',
        ].join(' ')}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Automation Run Inspection Drawer"
        className={[
          'relative z-10 flex h-[100dvh] w-full max-w-2xl flex-col border-l border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] shadow-xl transition-transform duration-200',
          isOpen ? 'translate-x-0' : 'translate-x-full',
        ].join(' ')}
      >
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#E2E8F0] bg-white px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Execution Telemetry & Snapshots
              </span>
              {run && (
                <span
                  className={[
                    'inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-medium',
                    statusMeta.className,
                  ].join(' ')}
                >
                  {statusMeta.label}
                </span>
              )}
            </div>
            <h2 className="truncate text-lg font-semibold tracking-tight text-[#0F172A]">
              {run?.automation_name || 'One-Time AI Automation Run'}
            </h2>
            {run && (
              <p className="font-mono text-[11px] text-slate-500">
                Run ID: {run.id}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspection drawer"
            className="-mr-1.5 flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-transparent text-slate-500 transition-colors hover:border-[#E2E8F0] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {run ? (
            <>
              {/* Summary Grid */}
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-md border border-[#E2E8F0] bg-white p-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Source
                  </p>
                  <p className="mt-1 text-sm font-semibold uppercase text-[#0F172A]">
                    {run.trigger_source}
                  </p>
                </div>
                <div className="rounded-md border border-[#E2E8F0] bg-white p-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Matched
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A]">
                    {run.matched_count}
                  </p>
                </div>
                <div className="rounded-md border border-[#E2E8F0] bg-white p-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Affected
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A]">
                    {run.affected_count}
                  </p>
                </div>
                <div className="rounded-md border border-[#E2E8F0] bg-white p-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Snapshots
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-[#0F172A]">
                    {snapshotsLoading ? '…' : snapshots.length}
                  </p>
                </div>
              </section>

              {/* Timing & Error Callout */}
              <section className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Started: <strong className="text-[#0F172A]">{formatIstDateTime(run.started_at)} IST</strong>
                  </span>
                  <span>
                    Completed: <strong className="text-[#0F172A]">{formatIstDateTime(run.completed_at)}</strong>
                  </span>
                </div>

                {run.error_message && (
                  <div
                    role="alert"
                    className="mt-2 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
                  >
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                    <span>{run.error_message}</span>
                  </div>
                )}
              </section>

              {/* Step Logs Timeline */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    Step Execution Timeline
                  </h3>
                  <span className="text-xs tabular-nums text-slate-500">
                    {run.step_logs.length} step(s)
                  </span>
                </div>

                {run.step_logs.length === 0 ? (
                  <div className="rounded-md border border-[#E2E8F0] bg-white p-4 text-xs text-slate-500">
                    No step execution logs recorded for this run yet.
                  </div>
                ) : (
                  <ol className="space-y-2.5">
                    {run.step_logs.map((step, index) => {
                      const isFailed = step.status === 'failed';
                      const isSkipped = step.status === 'skipped';
                      return (
                        <li
                          key={`${step.step_id}-${index}`}
                          className="rounded-md border border-[#E2E8F0] bg-white p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-semibold tabular-nums text-slate-600">
                                {index + 1}
                              </span>
                              <span className="font-mono text-xs font-semibold text-[#0F172A]">
                                {step.tool}
                              </span>
                              <span className="font-mono text-[11px] text-slate-400">
                                ({step.step_id})
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                                {formatDurationMs(step.duration_ms)}
                              </span>
                              <span
                                className={[
                                  'inline-flex items-center rounded-sm border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
                                  isFailed
                                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                                    : isSkipped
                                      ? 'border-slate-200 bg-slate-100 text-slate-600'
                                      : 'border-emerald-200 bg-emerald-50 text-emerald-700',
                                ].join(' ')}
                              >
                                {step.status}
                              </span>
                            </div>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                            <span className="tabular-nums">
                              Matched:{' '}
                              <strong className="font-semibold text-[#0F172A]">
                                {step.matched}
                              </strong>
                            </span>
                            <span className="tabular-nums">
                              Affected:{' '}
                              <strong className="font-semibold text-[#0F172A]">
                                {step.affected}
                              </strong>
                            </span>
                            {step.note && (
                              <span className="text-slate-500">{step.note}</span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>

              {/* Snapshots & Before/After Diffs */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    Reversible State Snapshots
                  </h3>
                  <span className="text-xs tabular-nums text-slate-500">
                    {restorableSnapshots.length} restorable / {snapshots.length}{' '}
                    total
                  </span>
                </div>

                {snapshotsLoading ? (
                  <div className="flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-white p-4 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Loading before/after snapshots...</span>
                  </div>
                ) : snapshotsError ? (
                  <div className="rounded-md border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
                    {snapshotsError instanceof Error
                      ? snapshotsError.message
                      : 'Failed to load snapshots.'}
                  </div>
                ) : snapshots.length === 0 ? (
                  <div className="rounded-md border border-[#E2E8F0] bg-white p-4 text-xs text-slate-500">
                    No reversible row snapshots were recorded for this run (read-only query, notification, or dry-run).
                  </div>
                ) : (
                  <div className="space-y-3">
                    {snapshots.map((snap) => (
                      <SnapshotDiffCard key={snap.id} snapshot={snap} />
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>

        {/* Sticky Footer with Confirmed Rollback CTA */}
        <footer className="border-t border-[#E2E8F0] bg-white px-5 py-3.5">
          {run?.status === 'rolled_back' ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-violet-800">
                <CheckCircle2 className="h-4 w-4 text-violet-600" aria-hidden="true" />
                <span>All reversible mutations from this run have been rolled back.</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-xs font-medium text-[#0F172A] hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          ) : canRollback ? (
            confirmRollback ? (
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <span>
                    Restore {restorableSnapshots.length} snapshot(s) to their exact before-state?
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRollingBack}
                    onClick={() => void handleRollback()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-rose-600 px-3.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    {isRollingBack ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isRollingBack ? 'Rolling Back...' : 'Confirm Rollback'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isRollingBack}
                    onClick={() => setConfirmRollback(false)}
                    className="min-h-[38px] rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Single-transaction rollback restores{' '}
                  <strong className="font-semibold tabular-nums text-[#0F172A]">
                    {restorableSnapshots.length}
                  </strong>{' '}
                  record(s).
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[38px] rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:bg-slate-100"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRollback(true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-rose-300 bg-rose-50 px-3.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Rollback Changes</span>
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                {run?.status === 'awaiting_approval'
                  ? 'Pending approval runs have not mutated any records yet.'
                  : 'No un-restored snapshots available for rollback.'}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 text-xs font-medium text-[#0F172A] hover:bg-slate-100"
              >
                Close
              </button>
            </div>
          )}
        </footer>
      </aside>
    </div>,
    document.body,
  );
}
