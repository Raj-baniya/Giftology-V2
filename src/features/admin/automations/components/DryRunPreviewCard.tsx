import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Loader2,
  PauseCircle,
  Play,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { formatINR } from '@/lib/formatters';
import type {
  AutomationRecipe,
  DryRunDiffRow,
  DryRunPreview,
  RunAutomationResponse,
} from '../lib/automationSchemas';

export interface DryRunPreviewCardProps {
  recipe: AutomationRecipe;
  preview: DryRunPreview;
  actorRole?: string;
  isRunning?: boolean;
  isSaving?: boolean;
  lastRunResult?: RunAutomationResponse | null;
  onRunOnce: () => void;
  onSaveActive: () => void;
  onSavePaused: () => void;
  onRefineAnswers: () => void;
}

const COLLAPSED_DIFF_LIMIT = 8;

function formatCellValue(
  value: DryRunDiffRow['current_value'],
  column: string,
): string {
  if (value === null || value === undefined) {
    return '—';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? value.join(', ') : '—';
  }
  if (typeof value === 'number') {
    if (column.toLowerCase().includes('price')) {
      return formatINR(value);
    }
    return String(value);
  }
  return value;
}

export function DryRunPreviewCard({
  recipe,
  preview,
  actorRole,
  isRunning = false,
  isSaving = false,
  lastRunResult = null,
  onRunOnce,
  onSaveActive,
  onSavePaused,
  onRefineAnswers,
}: DryRunPreviewCardProps) {
  const [isTableExpanded, setIsTableExpanded] = useState(
    preview.diffs.length <= COLLAPSED_DIFF_LIMIT,
  );

  const isBusy = isRunning || isSaving;
  const visibleDiffs = isTableExpanded
    ? preview.diffs
    : preview.diffs.slice(0, COLLAPSED_DIFF_LIMIT);

  return (
    <div className="space-y-4">
      {/* Recipe Title + Summary Card */}
      <div className="rounded-md border border-[#E2E8F0] bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Compiled Automation Recipe · v{recipe.version}
            </span>
            <h3 className="mt-0.5 text-sm font-semibold text-[#0F172A]">
              {recipe.name}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#0F172A]">
              <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>{preview.trigger_summary}</span>
            </span>

            {preview.estimated_ai_cost_usd > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium tabular-nums text-slate-700">
                <Coins className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Est. AI ${preview.estimated_ai_cost_usd.toFixed(4)}</span>
              </span>
            )}
          </div>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-slate-700">
          {preview.plain_english_summary}
        </p>

        {/* Safety Floors & Counts Badge */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-3">
          <span className="inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-emerald-900">
            {preview.safety_floors_summary ||
              `${preview.matched_count} matched · ${preview.affected_count} affected · ${preview.skipped_count} skipped`}
          </span>

          <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium tabular-nums text-slate-600">
            Steps: {recipe.steps.map((s) => s.tool).join(' → ')}
          </span>
        </div>
      </div>

      {/* High-visibility Blast Radius / Super Admin Guard Banner */}
      {(preview.blast_radius_exceeded || preview.requires_super_admin_approval) && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-amber-300 bg-amber-50 p-3.5 text-amber-950"
        >
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
            aria-hidden="true"
          />
          <div className="space-y-1 text-xs">
            <p className="font-semibold">
              {preview.blast_radius_exceeded
                ? 'Blast-Radius Guard Triggered (> 50 rows)'
                : 'Super Admin Confirmation Required'}
            </p>
            <p className="leading-relaxed text-amber-900">
              {preview.blast_radius_exceeded
                ? `This automation touches ${preview.affected_count} records, exceeding the 50-row safety limit. Running now will pause in awaiting_approval until a Super Admin confirms.`
                : 'This automation uses a privileged approval gate and will require Super Admin confirmation before executing writes.'}
              {actorRole && actorRole !== 'super_admin' && (
                <span className="ml-1 font-semibold">
                  (Current role: {actorRole})
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Last Run Feedback Banner */}
      {lastRunResult && (
        <div
          role="status"
          className={[
            'flex items-start gap-2.5 rounded-md border p-3.5 text-xs',
            lastRunResult.status === 'completed' ||
            lastRunResult.status === 'approved'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : lastRunResult.status === 'awaiting_approval'
                ? 'border-amber-200 bg-amber-50 text-amber-950'
                : 'border-rose-200 bg-rose-50 text-rose-950',
          ].join(' ')}
        >
          {lastRunResult.status === 'completed' ||
          lastRunResult.status === 'approved' ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
              aria-hidden="true"
            />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold uppercase tracking-wide">
                Run Status: {lastRunResult.status.replace('_', ' ')}
              </span>
              <span className="font-mono text-[11px] tabular-nums opacity-80">
                matched {lastRunResult.matched_count} · affected{' '}
                {lastRunResult.affected_count} · snapshots{' '}
                {lastRunResult.snapshots_written}
              </span>
            </div>
            <p>{lastRunResult.message}</p>
          </div>
        </div>
      )}

      {/* Tabular Before/After Diff Preview */}
      <div className="overflow-hidden rounded-md border border-[#E2E8F0] bg-white">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
          <span className="text-xs font-semibold text-[#0F172A]">
            Dry-Run Diff Preview ({preview.diffs.length} rows)
          </span>
          {preview.diffs.length > COLLAPSED_DIFF_LIMIT && (
            <button
              type="button"
              onClick={() => setIsTableExpanded((prev) => !prev)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
            >
              {isTableExpanded ? (
                <>
                  <span>Collapse</span>
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              ) : (
                <>
                  <span>Show all {preview.diffs.length}</span>
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          )}
        </div>

        {preview.diffs.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-slate-500">
            No row-level mutations simulated for this preview (query/report digest or zero matching rows).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-2">ID / Item</th>
                  <th className="px-3 py-2">Column</th>
                  <th className="px-3 py-2">Current</th>
                  <th className="px-3 py-2">Proposed</th>
                  <th className="px-3 py-2">Status / Skipped reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {visibleDiffs.map((row) => {
                  const isSkipped = Boolean(row.skipped_reason);
                  return (
                    <tr
                      key={`${row.id}-${row.column}`}
                      className={isSkipped ? 'bg-slate-50/70' : 'bg-white'}
                    >
                      <td className="px-3 py-2 font-medium text-[#0F172A]">
                        <div className="max-w-[200px] truncate">{row.label}</div>
                        <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {row.target_table} · {row.id}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                        {row.column}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-600">
                        {formatCellValue(row.current_value, row.column)}
                      </td>
                      <td
                        className={[
                          'px-3 py-2 font-semibold tabular-nums',
                          isSkipped ? 'text-slate-400' : 'text-[#0F172A]',
                        ].join(' ')}
                      >
                        {formatCellValue(row.proposed_value, row.column)}
                      </td>
                      <td className="px-3 py-2">
                        {isSkipped ? (
                          <span className="inline-flex rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                            {row.skipped_reason}
                          </span>
                        ) : (
                          <span className="inline-flex rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            Ready
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Control Actions */}
      <div className="flex flex-col gap-2 border-t border-[#E2E8F0] pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <button
          type="button"
          disabled={isBusy}
          onClick={onRefineAnswers}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F8FAFC] disabled:opacity-50"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Refine Answers</span>
        </button>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            disabled={isBusy}
            onClick={onRunOnce}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-4 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-slate-100 disabled:opacity-50"
          >
            {isRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Run Once Now</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onSavePaused}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save as Paused Draft</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onSaveActive}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md bg-[#0F172A] px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2 disabled:opacity-50"
          >
            {isSaving && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            )}
            <span>Save &amp; Activate Automation</span>
          </button>
        </div>
      </div>
    </div>
  );
}
