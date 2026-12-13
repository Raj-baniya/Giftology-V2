import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useToast } from '@/app/providers';
import {
  approveOrRejectPendingRun,
  type AdminAutomationRunRecord,
} from '@/services/admin/adminAutomationService';

export interface PendingApprovalsBannerProps {
  pendingRuns: AdminAutomationRunRecord[];
  userRole: string;
  onDecisionComplete?: () => void | Promise<void>;
  onInspectRun?: (run: AdminAutomationRunRecord) => void;
}

function formatIstDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

function readDryRunString(
  summary: Record<string, unknown> | null,
  key: string,
): string | null {
  if (!summary) return null;
  const val = summary[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

function readDryRunBool(
  summary: Record<string, unknown> | null,
  key: string,
): boolean {
  if (!summary) return false;
  return summary[key] === true;
}

export function PendingApprovalsBanner({
  pendingRuns,
  userRole,
  onDecisionComplete,
  onInspectRun,
}: PendingApprovalsBannerProps) {
  const { showToast } = useToast();
  const [busyRunId, setBusyRunId] = useState<string | null>(null);
  const [rejectingRunId, setRejectingRunId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  if (pendingRuns.length === 0) {
    return null;
  }

  const isSuperAdmin = userRole === 'super_admin';

  const handleApprove = async (run: AdminAutomationRunRecord) => {
    if (!isSuperAdmin || busyRunId) return;
    setBusyRunId(run.id);
    try {
      const result = await approveOrRejectPendingRun({
        runId: run.id,
        decision: 'approve',
      });
      showToast({
        title: 'Automation Approved & Executed',
        description:
          result.message ||
          `${result.affected_count} record(s) updated with rollback snapshots.`,
        variant: 'success',
      });
      await onDecisionComplete?.();
    } catch (err) {
      showToast({
        title: 'Approval Failed',
        description:
          err instanceof Error ? err.message : 'Unable to execute pending run.',
        variant: 'error',
      });
    } finally {
      setBusyRunId(null);
    }
  };

  const handleRejectSubmit = async (run: AdminAutomationRunRecord) => {
    if (!isSuperAdmin || busyRunId) return;
    setBusyRunId(run.id);
    try {
      await approveOrRejectPendingRun({
        runId: run.id,
        decision: 'reject',
        rejectionReason: rejectionReason.trim() || undefined,
      });
      showToast({
        title: 'Automation Run Rejected',
        description: 'No catalog, order, or pricing records were modified.',
        variant: 'default',
      });
      setRejectingRunId(null);
      setRejectionReason('');
      await onDecisionComplete?.();
    } catch (err) {
      showToast({
        title: 'Rejection Failed',
        description:
          err instanceof Error ? err.message : 'Unable to reject pending run.',
        variant: 'error',
      });
    } finally {
      setBusyRunId(null);
    }
  };

  return (
    <section
      aria-label="Pending automation approvals"
      className="rounded-md border border-amber-300 bg-amber-50/70 p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-amber-300 bg-white text-amber-700">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Pending Super Admin Approvals
              </h2>
              <span className="inline-flex items-center rounded-sm border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-800">
                {pendingRuns.length} awaiting review
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Runs impacting more than 50 rows or flagged as{' '}
              <span className="font-mono text-[11px] text-[#0F172A]">
                super_admin_required
              </span>{' '}
              are paused prior to database writes.
            </p>
          </div>
        </div>

        {!isSuperAdmin && (
          <div className="rounded-md border border-amber-200 bg-white px-3 py-2 text-xs text-amber-900">
            Super Admin approval required ({userRole} cannot authorize execution).
          </div>
        )}
      </div>

      <div className="space-y-3">
        {pendingRuns.map((run) => {
          const summaryObj =
            run.dry_run_summary && typeof run.dry_run_summary === 'object'
              ? (run.dry_run_summary as Record<string, unknown>)
              : null;
          const plainSummary = readDryRunString(
            summaryObj,
            'plain_english_summary',
          );
          const safetySummary = readDryRunString(
            summaryObj,
            'safety_floors_summary',
          );
          const blastRadiusExceeded =
            readDryRunBool(summaryObj, 'blast_radius_exceeded') ||
            run.affected_count > 50 ||
            run.matched_count > 50;

          const isBusy = busyRunId === run.id;
          const isRejectFormOpen = rejectingRunId === run.id;

          return (
            <div
              key={run.id}
              className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-3"
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#0F172A]">
                      {run.automation_name || 'One-Time AI Automation Run'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-sm border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      {blastRadiusExceeded
                        ? 'Blast Radius > 50 Rows'
                        : 'Super Admin Gate'}
                    </span>
                    <span className="inline-flex items-center rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider text-slate-600">
                      {run.trigger_source}
                    </span>
                  </div>

                  {plainSummary && (
                    <p className="text-xs leading-relaxed text-slate-700">
                      {plainSummary}
                    </p>
                  )}

                  {safetySummary && (
                    <p className="text-[11px] text-slate-500">
                      Safety floor: {safetySummary}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600">
                    <span className="tabular-nums">
                      Matched:{' '}
                      <strong className="font-semibold text-[#0F172A]">
                        {run.matched_count}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      Proposed Writes:{' '}
                      <strong className="font-semibold text-[#0F172A]">
                        {run.affected_count}
                      </strong>
                    </span>
                    <span className="text-slate-500">
                      Queued {formatIstDateTime(run.started_at)} IST
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onInspectRun && (
                    <button
                      type="button"
                      onClick={() => onInspectRun(run)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-100"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Inspect</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!isSuperAdmin || isBusy}
                    onClick={() => void handleApprove(run)}
                    title={
                      isSuperAdmin
                        ? 'Approve and execute this automation run'
                        : 'Super Admin role required'
                    }
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0F172A] px-3.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isBusy && !isRejectFormOpen ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Approve & Execute</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isSuperAdmin || isBusy}
                    onClick={() => {
                      setRejectingRunId((prev) =>
                        prev === run.id ? null : run.id,
                      );
                      setRejectionReason('');
                    }}
                    title={
                      isSuperAdmin
                        ? 'Reject this pending run'
                        : 'Super Admin role required'
                    }
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-3 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>

              {isRejectFormOpen && isSuperAdmin && (
                <div className="border-t border-[#E2E8F0] pt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Optional rejection reason for audit log..."
                    className="min-h-[38px] flex-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:bg-white focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRejectSubmit(run)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-rose-600 px-3.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : null}
                      <span>Confirm Reject</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRejectingRunId(null);
                        setRejectionReason('');
                      }}
                      className="inline-flex min-h-[38px] items-center rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
