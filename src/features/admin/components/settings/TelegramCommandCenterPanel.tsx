import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  Cpu,
  Link2,
  Lock,
  Power,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Badge, Button, Input, Skeleton } from '@/design-system';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  getTelegramCommandStatus,
  manageTelegramAuthorizedUser,
  testTelegramWebhookPing,
  updateTelegramAlertPreferences,
  type TelegramAlertPreferences,
  type TelegramAuthorizedOperatorRow,
  type TelegramTestPingResult,
} from '@/services/admin/adminTelegramService';

const DEFAULT_ALERT_PREFS: TelegramAlertPreferences = {
  critical_system_errors: true,
  blast_radius_approvals: true,
  support_escalations: true,
  daily_morning_summary: true,
};

interface AlertToggleMeta {
  key: keyof TelegramAlertPreferences;
  label: string;
  description: string;
}

const ALERT_TOGGLES: AlertToggleMeta[] = [
  {
    key: 'critical_system_errors',
    label: 'Critical System Errors',
    description: 'Immediate alerts when Edge Functions, payment webhooks, or cron jobs fail.',
  },
  {
    key: 'blast_radius_approvals',
    label: 'Blast-Radius Approvals (>50 rows)',
    description: 'Send nonce-protected Approve / Reject cards to Super Admins on halted automation runs.',
  },
  {
    key: 'support_escalations',
    label: 'Phase 5E Support Escalations',
    description: 'Relay customer tickets requiring owner judgment directly into Telegram threads.',
  },
  {
    key: 'daily_morning_summary',
    label: 'Daily Morning Summary (IST)',
    description: 'Morning digest covering yesterday’s INR revenue, pending proofs, and unclaimed claims.',
  },
];

function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= 0) return 'Never';
  try {
    return `${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(parsed)} IST`;
  } catch {
    return parsed.toISOString();
  }
}

export function TelegramCommandCenterPanel() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const isSuperAdmin = role === 'super_admin';

  const statusQuery = useQuery({
    queryKey: ['admin', 'telegram-command-status'],
    queryFn: getTelegramCommandStatus,
    refetchInterval: 15_000,
  });

  // --- Link Operator Form State ---
  const [telegramUserIdInput, setTelegramUserIdInput] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [telegramUsernameInput, setTelegramUsernameInput] = useState('');

  // --- Ping State ---
  const [lastPingResult, setLastPingResult] = useState<TelegramTestPingResult | null>(null);

  // --- Alert Preferences State ---
  const [alertPrefs, setAlertPrefs] = useState<TelegramAlertPreferences>(DEFAULT_ALERT_PREFS);

  useEffect(() => {
    if (statusQuery.data?.alert_preferences) {
      setAlertPrefs(statusQuery.data.alert_preferences);
    }
  }, [statusQuery.data?.alert_preferences]);

  useEffect(() => {
    if (
      !selectedProfileId &&
      statusQuery.data?.staff_profiles &&
      statusQuery.data.staff_profiles.length > 0
    ) {
      const first = statusQuery.data.staff_profiles[0];
      if (first) {
        setSelectedProfileId(first.id);
      }
    }
  }, [selectedProfileId, statusQuery.data?.staff_profiles]);

  const pingMutation = useMutation({
    mutationFn: testTelegramWebhookPing,
    onSuccess: async (res) => {
      setLastPingResult(res);
      showToast({
        title: res.ok ? 'Telegram webhook ping succeeded' : 'Telegram webhook ping reported issue',
        description: res.message,
        variant: res.ok ? 'success' : 'error',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'telegram-command-status'] });
    },
    onError: (err) => {
      showToast({
        title: 'Webhook ping failed',
        description: err instanceof Error ? err.message : 'Unable to reach telegram-test-ping.',
        variant: 'error',
      });
    },
  });

  const operatorMutation = useMutation({
    mutationFn: manageTelegramAuthorizedUser,
    onSuccess: async (_res, vars) => {
      const actionLabel =
        vars.action === 'link'
          ? 'Telegram operator linked'
          : vars.action === 'toggle'
            ? vars.isActive
              ? 'Telegram operator activated'
              : 'Telegram operator paused'
            : 'Telegram operator revoked';
      showToast({
        title: actionLabel,
        description: `TG #${vars.telegramUserId} updated & audit logged.`,
        variant: 'success',
      });
      if (vars.action === 'link') {
        setTelegramUserIdInput('');
        setTelegramUsernameInput('');
      }
      await queryClient.invalidateQueries({ queryKey: ['admin', 'telegram-command-status'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'telegram-preview'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
    onError: (err) => {
      showToast({
        title: 'Operator update failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    },
  });

  const alertPrefsMutation = useMutation({
    mutationFn: updateTelegramAlertPreferences,
    onSuccess: async () => {
      showToast({
        title: 'Telegram alert preferences saved',
        description: 'Stored in private settings & audit logged.',
        variant: 'success',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'telegram-command-status'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    },
    onError: (err) => {
      // Revert local state from server cache on error
      if (statusQuery.data?.alert_preferences) {
        setAlertPrefs(statusQuery.data.alert_preferences);
      }
      showToast({
        title: 'Failed to update alert preferences',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    },
  });

  const handleLinkSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;

    const numericId = Number(telegramUserIdInput.trim());
    if (!Number.isInteger(numericId) || numericId <= 0) {
      showToast({
        title: 'Invalid Telegram User ID',
        description: 'Enter a valid positive integer Telegram User ID (e.g. 123456789).',
        variant: 'error',
      });
      return;
    }

    if (!selectedProfileId) {
      showToast({
        title: 'Staff profile required',
        description: 'Select a Giftology staff profile to link.',
        variant: 'error',
      });
      return;
    }

    operatorMutation.mutate({
      action: 'link',
      telegramUserId: numericId,
      profileId: selectedProfileId,
      username: telegramUsernameInput.trim() || undefined,
    });
  };

  const handleToggleOperator = (op: TelegramAuthorizedOperatorRow) => {
    if (!isSuperAdmin) return;
    operatorMutation.mutate({
      action: 'toggle',
      telegramUserId: op.telegram_user_id,
      profileId: op.profile_id,
      isActive: !op.is_active,
    });
  };

  const handleRevokeOperator = (op: TelegramAuthorizedOperatorRow) => {
    if (!isSuperAdmin) return;
    operatorMutation.mutate({
      action: 'revoke',
      telegramUserId: op.telegram_user_id,
      profileId: op.profile_id,
    });
  };

  const handleToggleAlertPref = (key: keyof TelegramAlertPreferences) => {
    if (!isSuperAdmin || alertPrefsMutation.isPending) return;
    const nextPrefs: TelegramAlertPreferences = {
      ...alertPrefs,
      [key]: !alertPrefs[key],
    };
    setAlertPrefs(nextPrefs);
    alertPrefsMutation.mutate(nextPrefs);
  };

  if (statusQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  const data = statusQuery.data;
  const webhook = data?.webhook_health;
  const heartbeats = data?.worker_heartbeats ?? [];
  const operators = data?.operators ?? [];
  const staffProfiles = data?.staff_profiles ?? [];

  const effectiveStatus = lastPingResult
    ? lastPingResult.ok
      ? 'healthy'
      : 'error'
    : webhook?.last_delivery_status ?? 'unverified';
  const effectiveLatency = lastPingResult?.latency_ms ?? webhook?.last_latency_ms ?? null;
  const effectiveBotUsername = lastPingResult?.bot_username ?? webhook?.bot_username ?? null;
  const effectiveTargetUrl =
    lastPingResult?.webhook_url ?? webhook?.target_url ?? '/functions/v1/telegram-admin-webhook';

  const isWebhookHealthy =
    effectiveStatus === 'ok' || effectiveStatus === 'healthy' || effectiveStatus === 'connected';

  return (
    <div className="space-y-5 bg-[#F8FAFC] text-[#0F172A]">
      {(!isSuperAdmin || data?.restricted) && (
        <div className="flex items-center gap-2.5 rounded-sm border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Telegram operator linkage and alert switches require <code>super_admin</code>{' '}
            privileges. You are viewing telemetry in read-only mode ({role}).
          </span>
        </div>
      )}

      {/* Top Row: Webhook Health Monitor + Local Media Worker Telemetry */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 1. Webhook Health Monitor */}
        <section
          aria-label="Telegram Webhook Health Monitor"
          className="rounded-sm border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-4 lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-[#0F172A]">
                  Telegram Webhook Health Monitor
                </h2>
                <p className="text-[11px] text-slate-500">
                  Edge ingress verification, bot identity &amp; delivery latency
                </p>
              </div>
            </div>

            <Badge variant={isWebhookHealthy ? 'trust' : 'subtle'}>
              {isWebhookHealthy ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{effectiveStatus.toUpperCase()}</span>
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Target Webhook URL
              </p>
              <p className="mt-1 break-all font-mono text-xs font-medium text-[#0F172A]">
                {effectiveTargetUrl}
              </p>
            </div>

            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Bot Identity
              </p>
              <p className="mt-1 text-xs font-semibold text-[#0F172A]">
                {effectiveBotUsername
                  ? `@${effectiveBotUsername.replace(/^@/, '')}`
                  : 'Bot Token Not Verified / Offline Stub'}
              </p>
            </div>

            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Last Delivery Status
              </p>
              <p className="mt-1 text-xs font-semibold text-[#0F172A]">
                {effectiveStatus}
                {webhook?.last_delivery_at || lastPingResult?.checked_at
                  ? ` · ${formatIstDateTime(lastPingResult?.checked_at ?? webhook?.last_delivery_at)}`
                  : ''}
              </p>
            </div>

            <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Round-Trip Latency
              </p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[#0F172A]">
                {effectiveLatency !== null ? `${effectiveLatency} ms` : '—'}
              </p>
            </div>
          </div>

          {(lastPingResult?.message || webhook?.last_error) && (
            <div
              className={[
                'rounded-sm border px-3 py-2 text-xs',
                lastPingResult && !lastPingResult.ok
                  ? 'border-rose-200 bg-rose-50 text-rose-900'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700',
              ].join(' ')}
            >
              {lastPingResult?.message ?? webhook?.last_error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-500">
              Secret validation uses <code>X-Telegram-Bot-Api-Secret-Token</code> on Edge ingress.
            </span>
            <Button
              variant="secondary"
              size="sm"
              isLoading={pingMutation.isPending}
              onClick={() => pingMutation.mutate()}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Test Webhook Ping</span>
            </Button>
          </div>
        </section>

        {/* 2. Local Media Worker Telemetry */}
        <section
          aria-label="Local Media Worker Telemetry"
          className="rounded-sm border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-4 lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-bold text-[#0F172A]">
                  Local Media Worker Telemetry
                </h2>
                <p className="text-[11px] text-slate-500">
                  Phase 5B <code>worker_heartbeats</code> status (&lt;30s SLA)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void statusQuery.refetch()}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-[11px] font-semibold text-[#0F172A] hover:bg-slate-100"
              aria-label="Refresh worker telemetry"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>

          {heartbeats.length === 0 ? (
            <div className="rounded-sm border border-amber-200 bg-amber-50 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-950">
                  <WifiOff className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  <span>No Worker Heartbeat Registered</span>
                </span>
                <Badge variant="subtle">Offline · Cloud Fallback</Badge>
              </div>
              <p className="text-xs text-amber-900">
                Telegram photo/album/ZIP studio jobs will fall back to cloud Edge processing
                until a local media studio worker sends a heartbeat.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {heartbeats.map((hb) => (
                <div
                  key={hb.worker_id}
                  className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-slate-600" aria-hidden="true" />
                      <div>
                        <p className="font-mono text-xs font-bold text-[#0F172A]">
                          {hb.worker_id}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Type: {hb.worker_type}
                        </p>
                      </div>
                    </div>

                    {hb.is_online ? (
                      <span className="inline-flex items-center gap-1.5 rounded-sm border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                        <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Online (&lt;30s)</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                        <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Offline · Cloud Fallback</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2 text-[11px] text-slate-600">
                    <span>Last seen:</span>
                    <span className="font-mono font-medium tabular-nums text-[#0F172A]">
                      {formatIstDateTime(hb.last_seen_at)}
                      {hb.seconds_since_seen !== null ? ` (${hb.seconds_since_seen}s ago)` : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 3. Authorized Telegram Operators */}
      <section
        aria-label="Authorized Telegram Operators"
        className="rounded-sm border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">
                Authorized Telegram Operators ({operators.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Allowlist mapping Telegram User IDs to Giftology RBAC staff profiles
              </p>
            </div>
          </div>
          <Badge variant="trust">RBAC Enforced</Badge>
        </div>

        {isSuperAdmin && (
          <form
            onSubmit={handleLinkSubmit}
            className="grid grid-cols-1 gap-3 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 md:grid-cols-12"
          >
            <div className="md:col-span-3">
              <Input
                label="Telegram User ID"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                required
                value={telegramUserIdInput}
                onChange={(e) =>
                  setTelegramUserIdInput(e.target.value.replace(/[^0-9]/g, ''))
                }
                placeholder="123456789"
                className="font-mono text-[16px] tabular-nums"
              />
            </div>

            <div className="md:col-span-4 space-y-1.5">
              <label
                htmlFor="tg-staff-profile-select"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Staff Profile
              </label>
              <select
                id="tg-staff-profile-select"
                value={selectedProfileId}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 py-2 text-[16px] text-[#0F172A] focus:border-[#0F172A] focus:outline-none"
              >
                {staffProfiles.length === 0 ? (
                  <option value="">No staff profiles loaded</option>
                ) : (
                  staffProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {(profile.full_name || profile.email || profile.id).slice(0, 40)} ·{' '}
                      {profile.role}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="md:col-span-3">
              <Input
                label="Telegram @username (Optional)"
                type="text"
                value={telegramUsernameInput}
                onChange={(e) => setTelegramUsernameInput(e.target.value)}
                placeholder="@giftology_ops"
                className="text-[16px]"
              />
            </div>

            <div className="flex items-end md:col-span-2">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                isLoading={operatorMutation.isPending}
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>Link Operator</span>
              </Button>
            </div>
          </form>
        )}

        {operators.length === 0 ? (
          <div className="rounded-sm border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
            No Telegram operators are currently authorized. Link a Super Admin or staff Telegram
            User ID above to enable mobile bot commands.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-sm border border-[#E2E8F0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Telegram User</th>
                  <th className="px-3 py-2.5 font-semibold">Linked Staff Profile</th>
                  <th className="px-3 py-2.5 font-semibold">RBAC Role</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Authorized</th>
                  {isSuperAdmin && (
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] bg-white">
                {operators.map((op) => (
                  <tr key={op.id || String(op.telegram_user_id)}>
                    <td className="px-3 py-2.5">
                      <p className="font-mono font-bold tabular-nums text-[#0F172A]">
                        #{op.telegram_user_id}
                      </p>
                      {op.telegram_username && (
                        <p className="text-[11px] text-slate-500">
                          @{op.telegram_username.replace(/^@/, '')}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-[#0F172A]">
                        {op.profile_name || op.profile_email || 'Giftology Staff'}
                      </p>
                      {op.profile_email && op.profile_name && (
                        <p className="text-[11px] text-slate-500">{op.profile_email}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant={op.profile_role === 'super_admin' ? 'brand' : 'subtle'}>
                        {op.profile_role || 'staff'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant={op.is_active ? 'trust' : 'subtle'}>
                        {op.is_active ? 'Active' : 'Revoked'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] tabular-nums text-slate-600">
                      {formatIstDateTime(op.authorized_at)}
                    </td>
                    {isSuperAdmin && (
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={operatorMutation.isPending}
                            onClick={() => handleToggleOperator(op)}
                          >
                            <Power className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{op.is_active ? 'Pause' : 'Activate'}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={operatorMutation.isPending}
                            onClick={() => handleRevokeOperator(op)}
                            className="text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Revoke</span>
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. Proactive Mobile Alert Toggles */}
      <section
        aria-label="Proactive Mobile Alert Toggles"
        className="rounded-sm border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#0F172A]" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">
                Proactive Mobile Alert Toggles
              </h2>
              <p className="text-[11px] text-slate-500">
                Stored in private <code>settings.telegram_alert_preferences</code> via{' '}
                <code>admin_upsert_setting</code>
              </p>
            </div>
          </div>

          {!data?.alerts_enabled && (
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Global Telegram alerts are paused in Storefront Settings</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {ALERT_TOGGLES.map((item) => {
            const enabled = alertPrefs[item.key];
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
              >
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#0F172A]">{item.label}</p>
                  <p className="text-[11px] text-slate-600">{item.description}</p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={item.label}
                  disabled={!isSuperAdmin || alertPrefsMutation.isPending}
                  onClick={() => handleToggleAlertPref(item.key)}
                  className={[
                    'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] focus-visible:ring-offset-2',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    enabled
                      ? 'border-[#0F172A] bg-[#0F172A]'
                      : 'border-slate-300 bg-slate-200',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                      enabled ? 'translate-x-6' : 'translate-x-1',
                    ].join(' ')}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
