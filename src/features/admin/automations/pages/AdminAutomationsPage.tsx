import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  CalendarClock,
  CheckCircle2,
  Eye,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Workflow,
  Zap,
} from 'lucide-react';
import { useAuth, useToast } from '@/app/providers';
import { Skeleton } from '@/design-system';
import { describeIstCron } from '@/features/admin/automations/lib/automationSchemas';
import { AutomationRunDrawer } from '@/features/admin/automations/components/AutomationRunDrawer';
import { PendingApprovalsBanner } from '@/features/admin/automations/components/PendingApprovalsBanner';
import {
  executeSavedAutomation,
  listAutomationRuns,
  listAutomations,
  listPendingApprovalRuns,
  toggleAutomationStatus,
  type AdminAutomationRecord,
  type AdminAutomationRunRecord,
  type AdminAutomationRunStatus,
} from '@/services/admin/adminAutomationService';

export interface AdminAutomationsPageProps {
  onOpenAgentBar?: () => void;
}

const AUTOMATIONS_QUERY_KEY = ['admin', 'automations'] as const;
const AUTOMATION_RUNS_QUERY_KEY = ['admin', 'automation-runs'] as const;
const PENDING_APPROVALS_QUERY_KEY = [
  'admin',
  'automation-pending-approvals',
] as const;

const RUN_STATUS_BADGE: Record<
  AdminAutomationRunStatus,
  { label: string; className: string }
> = {
  completed: {
    label: 'completed',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  awaiting_approval: {
    label: 'awaiting_approval',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  approved: {
    label: 'approved',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  rejected: {
    label: 'rejected',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  running: {
    label: 'running',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  dry_run: {
    label: 'dry_run',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  failed: {
    label: 'failed',
    className: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  rolled_back: {
    label: 'rolled_back',
    className: 'border-violet-200 bg-violet-50 text-violet-800',
  },
};

function formatIstShort(iso: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

function renderTriggerBadge(automation: AdminAutomationRecord) {
  if (automation.trigger_type === 'schedule') {
    const label = automation.schedule_cron
      ? describeIstCron(automation.schedule_cron)
      : 'Schedule · IST';
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1 rounded-sm border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800">
          <CalendarClock className="h-3 w-3" aria-hidden="true" />
          Schedule · IST
        </span>
        <p className="text-[11px] text-slate-500">{label}</p>
      </div>
    );
  }

  if (automation.trigger_type === 'event') {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
        <Zap className="h-3 w-3" aria-hidden="true" />
        Event · {automation.event_name ?? 'custom'}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-slate-700">
      <Play className="h-3 w-3" aria-hidden="true" />
      Manual
    </span>
  );
}

export function AdminAutomationsPage({
  onOpenAgentBar,
}: AdminAutomationsPageProps) {
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    const telegramSessionId = searchParams.get('telegramSessionId')?.trim();
    if (!telegramSessionId) return;
    window.dispatchEvent(
      new CustomEvent('giftology:open-agent-bar', {
        detail: { telegramSessionId },
      }),
    );
    const next = new URLSearchParams(searchParams);
    next.delete('telegramSessionId');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>(
    'all',
  );
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [runningAutomationId, setRunningAutomationId] = useState<string | null>(
    null,
  );
  const [selectedRun, setSelectedRun] =
    useState<AdminAutomationRunRecord | null>(null);

  const {
    data: automations = [],
    isLoading: automationsLoading,
    isFetching: automationsFetching,
    error: automationsError,
  } = useQuery({
    queryKey: AUTOMATIONS_QUERY_KEY,
    queryFn: listAutomations,
    staleTime: 15_000,
  });

  const {
    data: runs = [],
    isLoading: runsLoading,
    isFetching: runsFetching,
    error: runsError,
  } = useQuery({
    queryKey: AUTOMATION_RUNS_QUERY_KEY,
    queryFn: () => listAutomationRuns(40),
    staleTime: 15_000,
  });

  const {
    data: pendingRuns = [],
    isFetching: pendingFetching,
  } = useQuery({
    queryKey: PENDING_APPROVALS_QUERY_KEY,
    queryFn: listPendingApprovalRuns,
    staleTime: 15_000,
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: AUTOMATIONS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: AUTOMATION_RUNS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: PENDING_APPROVALS_QUERY_KEY }),
    ]);
  };

  const handleOpenAgentBar = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('giftology:open-agent-bar'));
    }
    onOpenAgentBar?.();
  };

  const latestRunByAutomationId = useMemo(() => {
    const map = new Map<string, AdminAutomationRunRecord>();
    for (const run of runs) {
      if (run.automation_id && !map.has(run.automation_id)) {
        map.set(run.automation_id, run);
      }
    }
    return map;
  }, [runs]);

  const filteredAutomations = useMemo(() => {
    return automations.filter((item) => {
      if (item.status === 'archived') return false;
      if (statusFilter === 'active') return item.status === 'active';
      if (statusFilter === 'paused') return item.status === 'paused';
      return true;
    });
  }, [automations, statusFilter]);

  const kpis = useMemo(() => {
    const activeRules = automations.filter((a) => a.status === 'active').length;
    const pausedRules = automations.filter((a) => a.status === 'paused').length;
    const rolledBackCount = runs.filter(
      (r) => r.status === 'rolled_back',
    ).length;
    return {
      activeRules,
      pausedRules,
      pendingApprovals: pendingRuns.length,
      recentRuns: runs.length,
      rolledBackCount,
    };
  }, [automations, pendingRuns.length, runs]);

  const handleToggleStatus = async (automation: AdminAutomationRecord) => {
    if (togglingId) return;
    const nextActive = automation.status !== 'active';
    setTogglingId(automation.id);
    try {
      await toggleAutomationStatus(automation.id, nextActive);
      showToast({
        title: nextActive ? 'Automation Activated' : 'Automation Paused',
        description: `${automation.name} is now ${nextActive ? 'ACTIVE' : 'PAUSED'}.`,
        variant: 'success',
      });
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Status Toggle Failed',
        description:
          err instanceof Error
            ? err.message
            : 'Unable to update automation status.',
        variant: 'error',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleRunNow = async (automation: AdminAutomationRecord) => {
    if (runningAutomationId) return;
    setRunningAutomationId(automation.id);
    try {
      const result = await executeSavedAutomation(automation.id);
      if (result.status === 'awaiting_approval') {
        showToast({
          title: 'Queued for Super Admin Approval',
          description:
            result.message ||
            `${result.affected_count} proposed rows require Super Admin confirmation.`,
          variant: 'default',
        });
      } else if (result.status === 'failed') {
        showToast({
          title: 'Automation Run Failed',
          description: result.message || 'Check run telemetry for details.',
          variant: 'error',
        });
      } else {
        showToast({
          title: 'Automation Executed',
          description:
            result.message ||
            `${result.affected_count} row(s) updated (${result.snapshots_written} snapshot(s) saved).`,
          variant: 'success',
        });
      }
      await refreshAll();
    } catch (err) {
      showToast({
        title: 'Execution Failed',
        description:
          err instanceof Error
            ? err.message
            : 'Unable to execute automation rule.',
        variant: 'error',
      });
    } finally {
      setRunningAutomationId(null);
    }
  };

  const activeSelectedRun = useMemo(() => {
    if (!selectedRun) return null;
    return runs.find((r) => r.id === selectedRun.id) ?? selectedRun;
  }, [runs, selectedRun]);

  const isRefreshing = automationsFetching || runsFetching || pendingFetching;

  return (
    <div className="space-y-6 text-[#0F172A]">
      {/* Page Header */}
      <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#0F172A] text-white">
              <Workflow className="h-4 w-4" aria-hidden="true" />
            </span>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Phase 5C · Dynamic Operations Engine
            </p>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A] sm:text-2xl">
            Automations & Rollback Ledger
          </h1>
          <p className="text-xs text-slate-600 sm:text-sm">
            Manage IST schedules, transactional event rules, Super Admin blast-radius gates, and atomic snapshot rollbacks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={isRefreshing}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-3.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={['h-3.5 w-3.5', isRefreshing ? 'animate-spin' : ''].join(
                ' ',
              )}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAgentBar}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#0F172A] px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2"
          >
            <Bot className="h-4 w-4" aria-hidden="true" />
            <span>Open AI Agent Bar</span>
            <kbd className="hidden rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 sm:inline-block">
              Cmd+J
            </kbd>
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <section
        aria-label="Automation summary KPIs"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="rounded-md border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Active Rules</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#0F172A]">
            {automationsLoading ? '—' : kpis.activeRules}
          </p>
          <p className="mt-1 text-[11px] tabular-nums text-slate-500">
            {kpis.pausedRules} paused rule(s)
          </p>
        </div>

        <div
          className={[
            'rounded-md border p-4',
            kpis.pendingApprovals > 0
              ? 'border-amber-300 bg-amber-50/50'
              : 'border-[#E2E8F0] bg-white',
          ].join(' ')}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pending Approvals</span>
            <ShieldAlert
              className={[
                'h-4 w-4',
                kpis.pendingApprovals > 0 ? 'text-amber-600' : 'text-slate-400',
              ].join(' ')}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#0F172A]">
            {kpis.pendingApprovals}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {kpis.pendingApprovals > 0
              ? 'Requires Super Admin review'
              : 'No gated runs queued'}
          </p>
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Recent Runs</span>
            <Sparkles className="h-4 w-4 text-sky-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#0F172A]">
            {runsLoading ? '—' : kpis.recentRuns}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Latest 40 execution records
          </p>
        </div>

        <div className="rounded-md border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Rolled Back</span>
            <RotateCcw className="h-4 w-4 text-violet-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#0F172A]">
            {runsLoading ? '—' : kpis.rolledBackCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Atomic snapshot restorations
          </p>
        </div>
      </section>

      {/* Pending Approvals Banner */}
      <PendingApprovalsBanner
        pendingRuns={pendingRuns}
        userRole={role}
        onDecisionComplete={refreshAll}
        onInspectRun={(run) => setSelectedRun(run)}
      />

      {/* Saved Automations Section */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Saved Automation Rules
            </h2>
            <p className="text-xs text-slate-500">
              Toggle active IST schedules/event listeners or trigger an immediate manual run.
            </p>
          </div>

          <div
            role="group"
            aria-label="Filter automations by status"
            className="inline-flex rounded-md border border-[#E2E8F0] bg-white p-0.5"
          >
            {(['all', 'active', 'paused'] as const).map((filterKey) => (
              <button
                key={filterKey}
                type="button"
                onClick={() => setStatusFilter(filterKey)}
                className={[
                  'min-h-[32px] rounded px-3 text-xs font-medium capitalize transition-colors',
                  statusFilter === filterKey
                    ? 'bg-[#0F172A] text-white'
                    : 'text-slate-600 hover:text-[#0F172A]',
                ].join(' ')}
              >
                {filterKey}
              </button>
            ))}
          </div>
        </div>

        {automationsError && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"
          >
            {automationsError instanceof Error
              ? automationsError.message
              : 'Failed to load saved automations.'}
          </div>
        )}

        {automationsLoading ? (
          <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-white p-4">
            <Skeleton className="h-10 w-full bg-slate-200" />
            <Skeleton className="h-10 w-full bg-slate-200" />
            <Skeleton className="h-10 w-full bg-slate-200" />
          </div>
        ) : filteredAutomations.length === 0 ? (
          <div className="rounded-md border border-[#E2E8F0] bg-white p-8 text-center space-y-3">
            <p className="text-sm font-medium text-[#0F172A]">
              No {statusFilter === 'all' ? '' : `${statusFilter} `}automation rules found
            </p>
            <p className="mx-auto max-w-md text-xs text-slate-500">
              Press <span className="font-mono text-[#0F172A]">Cmd+J</span> or open the AI Agent Bar to describe a workflow in plain English, preview the dry-run diff, and save it here.
            </p>
            <button
              type="button"
              onClick={handleOpenAgentBar}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#0F172A] px-3.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Create Automation with AI</span>
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Triage Cards */}
            <div className="grid grid-cols-1 gap-3 lg:hidden">
              {filteredAutomations.map((auto) => {
                const isActive = auto.status === 'active';
                const latestRun = latestRunByAutomationId.get(auto.id);
                const isToggling = togglingId === auto.id;
                const isRunning = runningAutomationId === auto.id;

                return (
                  <article
                    key={auto.id}
                    className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[#0F172A]">
                          {auto.name}
                        </h3>
                        {auto.description && (
                          <p className="mt-1 text-xs text-slate-600">
                            {auto.description}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => void handleToggleStatus(auto)}
                        className={[
                          'shrink-0 rounded-sm border px-2.5 py-1 text-[11px] font-semibold tracking-wider transition-colors',
                          isActive
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-slate-100 text-slate-600',
                        ].join(' ')}
                      >
                        {isToggling ? 'Saving…' : isActive ? 'ACTIVE' : 'PAUSED'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {renderTriggerBadge(auto)}
                      <span
                        className={[
                          'inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-medium',
                          auto.approval_mode === 'super_admin_required'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-600',
                        ].join(' ')}
                      >
                        {auto.approval_mode === 'super_admin_required'
                          ? 'Super Admin Gate'
                          : 'Auto <= 50 rows'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3 text-xs">
                      <div className="text-slate-500">
                        Last run:{' '}
                        <span className="font-medium text-[#0F172A]">
                          {formatIstShort(
                            latestRun?.started_at ?? auto.last_run_at,
                          )}
                        </span>
                        {latestRun && (
                          <span className="ml-1.5 text-[11px] text-slate-500">
                            ({latestRun.status})
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => void handleRunNow(auto)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:bg-slate-100 disabled:opacity-50"
                      >
                        {isRunning ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Run Now</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Sticky-Header Table */}
            <div className="hidden lg:block overflow-x-auto rounded-md border border-[#E2E8F0] bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Automation Rule</th>
                    <th className="px-4 py-3">Trigger</th>
                    <th className="px-4 py-3">Approval Gate</th>
                    <th className="px-4 py-3">Last Run (IST)</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredAutomations.map((auto) => {
                    const isActive = auto.status === 'active';
                    const latestRun = latestRunByAutomationId.get(auto.id);
                    const isToggling = togglingId === auto.id;
                    const isRunning = runningAutomationId === auto.id;

                    return (
                      <tr
                        key={auto.id}
                        className="transition-colors hover:bg-[#F8FAFC]/80"
                      >
                        <td className="px-4 py-3.5 align-top max-w-sm">
                          <p className="font-semibold text-[#0F172A]">
                            {auto.name}
                          </p>
                          {auto.description && (
                            <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                              {auto.description}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top whitespace-nowrap">
                          {renderTriggerBadge(auto)}
                        </td>
                        <td className="px-4 py-3.5 align-top whitespace-nowrap">
                          <span
                            className={[
                              'inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-medium',
                              auto.approval_mode === 'super_admin_required'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-600',
                            ].join(' ')}
                          >
                            {auto.approval_mode === 'super_admin_required'
                              ? 'super_admin_required'
                              : 'auto (<= 50 rows)'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-top whitespace-nowrap">
                          <p className="tabular-nums text-[#0F172A]">
                            {formatIstShort(
                              latestRun?.started_at ?? auto.last_run_at,
                            )}
                          </p>
                          {latestRun && (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Outcome: {latestRun.status}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-top whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => void handleToggleStatus(auto)}
                            aria-pressed={isActive}
                            className={[
                              'inline-flex min-h-[30px] items-center gap-1.5 rounded-sm border px-2.5 text-[11px] font-semibold tracking-wider transition-colors',
                              isActive
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200',
                            ].join(' ')}
                          >
                            <span
                              className={[
                                'h-1.5 w-1.5 rounded-full',
                                isActive ? 'bg-emerald-600' : 'bg-slate-400',
                              ].join(' ')}
                            />
                            {isToggling
                              ? 'UPDATING...'
                              : isActive
                                ? 'ACTIVE'
                                : 'PAUSED'}
                          </button>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={() => void handleRunNow(auto)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50 disabled:opacity-50"
                          >
                            {isRunning ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{isRunning ? 'Running...' : 'Run Now'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Recent Execution Runs Section */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">
            Recent Execution Runs
          </h2>
          <p className="text-xs text-slate-500">
            Inspect step-by-step telemetry, review before/after snapshots, or roll back completed mutations.
          </p>
        </div>

        {runsError && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"
          >
            {runsError instanceof Error
              ? runsError.message
              : 'Failed to load execution runs.'}
          </div>
        )}

        {runsLoading ? (
          <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-white p-4">
            <Skeleton className="h-10 w-full bg-slate-200" />
            <Skeleton className="h-10 w-full bg-slate-200" />
            <Skeleton className="h-10 w-full bg-slate-200" />
          </div>
        ) : runs.length === 0 ? (
          <div className="rounded-md border border-[#E2E8F0] bg-white p-6 text-center text-xs text-slate-500">
            No automation runs recorded yet.
          </div>
        ) : (
          <>
            {/* Mobile Run Cards */}
            <div className="grid grid-cols-1 gap-3 lg:hidden">
              {runs.map((run) => {
                const badge = RUN_STATUS_BADGE[run.status];
                return (
                  <article
                    key={run.id}
                    className="rounded-md border border-[#E2E8F0] bg-white p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#0F172A]">
                          {run.automation_name || 'One-Time AI Automation'}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          {run.id.slice(0, 8)} · {run.trigger_source}
                        </p>
                      </div>
                      <span
                        className={[
                          'inline-flex shrink-0 items-center rounded-sm border px-2 py-0.5 text-[11px] font-medium',
                          badge.className,
                        ].join(' ')}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="tabular-nums">
                        Matched {run.matched_count} · Affected{' '}
                        <strong className="text-[#0F172A]">
                          {run.affected_count}
                        </strong>
                      </span>
                      <span className="tabular-nums text-[11px] text-slate-500">
                        {formatIstShort(run.started_at)}
                      </span>
                    </div>

                    <div className="border-t border-[#E2E8F0] pt-2.5">
                      <button
                        type="button"
                        onClick={() => setSelectedRun(run)}
                        className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:bg-slate-100"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Inspect & Rollback</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Sticky-Header Runs Table */}
            <div className="hidden lg:block overflow-x-auto rounded-md border border-[#E2E8F0] bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Automation / Run</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3 text-right">Matched</th>
                    <th className="px-4 py-3 text-right">Affected</th>
                    <th className="px-4 py-3">Started (IST)</th>
                    <th className="px-4 py-3 text-right">Telemetry</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {runs.map((run) => {
                    const badge = RUN_STATUS_BADGE[run.status];
                    return (
                      <tr
                        key={run.id}
                        className="transition-colors hover:bg-[#F8FAFC]/80"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={[
                              'inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-medium',
                              badge.className,
                            ].join(' ')}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#0F172A]">
                            {run.automation_name || 'One-Time AI Automation'}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400">
                            {run.id}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider text-slate-600">
                            {run.trigger_source}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {run.matched_count}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                          {run.affected_count}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap tabular-nums text-slate-600">
                          {formatIstShort(run.started_at)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedRun(run)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Inspect & Rollback</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Run Detail & Snapshot Rollback Drawer */}
      <AutomationRunDrawer
        isOpen={Boolean(activeSelectedRun)}
        run={activeSelectedRun}
        onClose={() => setSelectedRun(null)}
        onRollbackSuccess={refreshAll}
      />
    </div>
  );
}
