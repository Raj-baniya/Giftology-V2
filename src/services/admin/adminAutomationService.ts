import { supabaseClient } from '@/services/supabaseClient';
import type { Json } from '@/types/database.types';
import type {
  AutomationEventName,
  AutomationRecipe,
  ClarificationAnswers,
  ClarificationQuestion,
  ClarifyAutomationResponse,
  CompileAndDryRunResponse,
  DryRunPreview,
  RunAutomationResponse,
  RunAutomationStepLog,
} from '@/features/admin/automations/lib/automationSchemas';

export type AdminAutomationStatus = 'active' | 'paused' | 'archived';
export type AdminAutomationApprovalMode = 'auto' | 'super_admin_required';
export type AdminAutomationTriggerType = 'manual' | 'schedule' | 'event';
export type AdminAutomationTriggerSource =
  | 'manual'
  | 'schedule'
  | 'event'
  | 'telegram';

export type AdminAutomationRunStatus =
  | 'dry_run'
  | 'awaiting_approval'
  | 'approved'
  | 'rejected'
  | 'running'
  | 'completed'
  | 'failed'
  | 'rolled_back';

export interface AdminAutomationRecord {
  id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  trigger_type: AdminAutomationTriggerType;
  schedule_cron: string | null;
  event_name: AutomationEventName | null;
  timezone: string;
  approval_mode: AdminAutomationApprovalMode;
  next_run_at: string | null;
  recipe: AutomationRecipe | Record<string, unknown>;
  status: AdminAutomationStatus;
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminAutomationRunRecord {
  id: string;
  automation_id: string | null;
  automation_name: string | null;
  triggered_by: string | null;
  trigger_source: AdminAutomationTriggerSource;
  status: AdminAutomationRunStatus;
  matched_count: number;
  affected_count: number;
  dry_run_summary: DryRunPreview | Record<string, unknown> | null;
  result_metrics: Record<string, unknown> | null;
  step_logs: RunAutomationStepLog[];
  error_message: string | null;
  approved_by: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface AdminAutomationSnapshotRecord {
  id: string;
  run_id: string;
  target_table: string;
  target_id: string;
  before_state: Record<string, unknown>;
  after_state: Record<string, unknown>;
  restored_at: string | null;
  restored_by: string | null;
  created_at: string;
}

export interface RollbackAutomationRunResult {
  run_id: string;
  restored_count: number;
  status: 'rolled_back';
}

type UntypedRpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }>;
};

type UntypedTableQuery = {
  from: (table: string) => {
    insert: (values: Record<string, unknown>) => {
      select: (columns?: string) => {
        single: () => Promise<{
          data: unknown;
          error: { message: string; code?: string } | null;
        }>;
      };
    };
    select: (columns?: string) => {
      eq: (col: string, val: unknown) => {
        order: (col: string, opts?: { ascending?: boolean }) => Promise<{
          data: unknown[] | null;
          error: { message: string; code?: string } | null;
        }>;
      };
      order: (col: string, opts?: { ascending?: boolean }) => {
        limit: (n: number) => Promise<{
          data: unknown[] | null;
          error: { message: string; code?: string } | null;
        }>;
      } & Promise<{
        data: unknown[] | null;
        error: { message: string; code?: string } | null;
      }>;
    };
  };
};

async function extractEdgeErrorDetails(
  error: unknown,
): Promise<{ message: string; code?: string }> {
  if (!error || typeof error !== 'object') {
    return { message: 'Edge function invocation failed.' };
  }

  const errObj = error as { message?: string; context?: Response };
  if (errObj.context && typeof errObj.context.clone === 'function') {
    try {
      const payload = (await errObj.context.clone().json()) as {
        error?: string;
        code?: string;
        reason?: string;
        message?: string;
      };
      return {
        message:
          payload.error ||
          payload.reason ||
          payload.message ||
          errObj.message ||
          'Edge function error',
        code: payload.code,
      };
    } catch {
      // Ignore non-JSON body
    }
  }

  return { message: errObj.message || 'Edge function invocation failed.' };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asNullableRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function normalizeTriggerType(value: unknown): AdminAutomationTriggerType {
  if (value === 'schedule' || value === 'event') return value;
  return 'manual';
}

function normalizeAutomationStatus(value: unknown): AdminAutomationStatus {
  if (value === 'active' || value === 'archived') return value;
  return 'paused';
}

function normalizeApprovalMode(value: unknown): AdminAutomationApprovalMode {
  if (value === 'super_admin_required') return 'super_admin_required';
  return 'auto';
}

function normalizeRunStatus(value: unknown): AdminAutomationRunStatus {
  switch (value) {
    case 'dry_run':
    case 'awaiting_approval':
    case 'approved':
    case 'rejected':
    case 'running':
    case 'completed':
    case 'failed':
    case 'rolled_back':
      return value;
    default:
      return 'running';
  }
}

function normalizeTriggerSource(value: unknown): AdminAutomationTriggerSource {
  if (value === 'schedule' || value === 'event' || value === 'telegram') {
    return value;
  }
  return 'manual';
}

function normalizeAutomationRecord(raw: unknown): AdminAutomationRecord {
  const row = asRecord(raw);
  const recipeRaw = asRecord(row.recipe);
  const approvalFromRecipe =
    recipeRaw.approval_mode === 'super_admin_required'
      ? 'super_admin_required'
      : 'auto';

  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? 'Untitled Automation'),
    description:
      typeof row.description === 'string' ? row.description : null,
    created_by: typeof row.created_by === 'string' ? row.created_by : null,
    trigger_type: normalizeTriggerType(row.trigger_type),
    schedule_cron:
      typeof row.schedule_cron === 'string' ? row.schedule_cron : null,
    event_name:
      typeof row.event_name === 'string'
        ? (row.event_name as AutomationEventName)
        : null,
    timezone:
      typeof row.timezone === 'string' && row.timezone.trim()
        ? row.timezone
        : 'Asia/Kolkata',
    approval_mode: row.approval_mode
      ? normalizeApprovalMode(row.approval_mode)
      : approvalFromRecipe,
    next_run_at:
      typeof row.next_run_at === 'string' ? row.next_run_at : null,
    recipe: recipeRaw,
    status: normalizeAutomationStatus(row.status),
    last_run_at:
      typeof row.last_run_at === 'string' ? row.last_run_at : null,
    created_at: String(row.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? new Date().toISOString()),
  };
}

function normalizeStepLogs(raw: unknown): RunAutomationStepLog[] {
  if (!Array.isArray(raw)) return [];
  const logs: RunAutomationStepLog[] = [];
  for (const item of raw) {
    const entry = asRecord(item);
    if (!entry.tool || !entry.step_id) continue;
    const statusRaw = entry.status;
    const status: RunAutomationStepLog['status'] =
      statusRaw === 'skipped' || statusRaw === 'failed'
        ? statusRaw
        : 'completed';
    logs.push({
      step_id: String(entry.step_id),
      tool: String(entry.tool) as RunAutomationStepLog['tool'],
      status,
      matched: Math.max(0, Number(entry.matched ?? 0) || 0),
      affected: Math.max(0, Number(entry.affected ?? 0) || 0),
      duration_ms: Math.max(0, Number(entry.duration_ms ?? 0) || 0),
      note: typeof entry.note === 'string' ? entry.note : undefined,
    });
  }
  return logs;
}

function normalizeRunRecord(raw: unknown): AdminAutomationRunRecord {
  const row = asRecord(raw);
  const joinedAutomation = asNullableRecord(row.admin_automations);
  const dryRunSummary = asNullableRecord(row.dry_run_summary);
  const resultMetrics = asNullableRecord(row.result_metrics);
  const logsFromCol = normalizeStepLogs(row.step_logs);
  const logsFromMetrics =
    logsFromCol.length > 0
      ? logsFromCol
      : normalizeStepLogs(resultMetrics?.step_logs);

  const automationNameFromJoin =
    joinedAutomation && typeof joinedAutomation.name === 'string'
      ? joinedAutomation.name
      : null;
  const automationNameFromSummary =
    dryRunSummary && typeof dryRunSummary.automation_name === 'string'
      ? dryRunSummary.automation_name
      : null;

  return {
    id: String(row.id ?? ''),
    automation_id:
      typeof row.automation_id === 'string' ? row.automation_id : null,
    automation_name: automationNameFromJoin ?? automationNameFromSummary,
    triggered_by:
      typeof row.triggered_by === 'string' ? row.triggered_by : null,
    trigger_source: normalizeTriggerSource(row.trigger_source),
    status: normalizeRunStatus(row.status),
    matched_count: Math.max(0, Number(row.matched_count ?? 0) || 0),
    affected_count: Math.max(0, Number(row.affected_count ?? 0) || 0),
    dry_run_summary: dryRunSummary,
    result_metrics: resultMetrics,
    step_logs: logsFromMetrics,
    error_message:
      typeof row.error_message === 'string' ? row.error_message : null,
    approved_by:
      typeof row.approved_by === 'string' ? row.approved_by : null,
    started_at: String(row.started_at ?? new Date().toISOString()),
    completed_at:
      typeof row.completed_at === 'string' ? row.completed_at : null,
  };
}

function normalizeSnapshotRecord(raw: unknown): AdminAutomationSnapshotRecord {
  const row = asRecord(raw);
  return {
    id: String(row.id ?? ''),
    run_id: String(row.run_id ?? ''),
    target_table: String(row.target_table ?? ''),
    target_id: String(row.target_id ?? ''),
    before_state: asRecord(row.before_state),
    after_state: asRecord(row.after_state),
    restored_at:
      typeof row.restored_at === 'string' ? row.restored_at : null,
    restored_by:
      typeof row.restored_by === 'string' ? row.restored_by : null,
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

function normalizeClarifyQuestions(raw: unknown): ClarificationQuestion[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const q = asRecord(item);
    const helpText =
      typeof q.helpText === 'string'
        ? q.helpText
        : typeof q.help_text === 'string'
          ? q.help_text
          : undefined;
    const defaultValue =
      q.defaultValue !== undefined ? q.defaultValue : q.default_value;

    const normalized: Record<string, unknown> = {
      ...q,
      ...(helpText !== undefined ? { helpText } : {}),
      ...(defaultValue !== undefined ? { defaultValue } : {}),
    };

    if (q.type === 'schedule_picker' && !q.timezone) {
      normalized.timezone = 'Asia/Kolkata';
    }

    return normalized as unknown as ClarificationQuestion;
  });
}

async function invokeAutomationEdgeFunction<TResponse>(
  fnName: string,
  body: Record<string, unknown>,
): Promise<TResponse> {
  const { data, error } = await supabaseClient.functions.invoke(fnName, {
    body,
  });

  if (error) {
    const details = await extractEdgeErrorDetails(error);
    throw new Error(details.message);
  }

  if (data === null || data === undefined) {
    throw new Error(`Empty response from ${fnName}.`);
  }

  return data as TResponse;
}

/**
 * Generates contextual clarification questions for an admin automation prompt.
 */
export async function clarifyAutomationIntent(params: {
  prompt: string;
  previousAnswers?: ClarificationAnswers;
  priorAnswers?: ClarificationAnswers;
  round?: number;
  followupRound?: number;
  useOfflineTemplate?: boolean;
}): Promise<ClarifyAutomationResponse> {
  const effectiveRound =
    params.round ??
    (params.followupRound !== undefined ? params.followupRound + 1 : 1);

  const raw = await invokeAutomationEdgeFunction<Record<string, unknown>>(
    'agent-clarify-automation',
    {
      prompt: params.prompt,
      previous_answers: params.previousAnswers ?? params.priorAnswers ?? {},
      round: Math.max(1, Math.min(5, effectiveRound)),
      use_offline_template: params.useOfflineTemplate ?? false,
    },
  );

  return {
    questions: normalizeClarifyQuestions(raw.questions),
    needs_followup: Boolean(raw.needs_followup),
    followup_hint:
      typeof raw.followup_hint === 'string' ? raw.followup_hint : null,
    intent_summary: String(raw.intent_summary ?? ''),
    suggested_name: String(raw.suggested_name ?? 'Custom Ops Automation'),
    used_fallback: Boolean(raw.used_fallback),
  };
}

/**
 * Compiles a clarified prompt + answers into a deterministic AutomationRecipe and
 * executes a read-only dry-run simulation showing affected rows and safety floors.
 */
export async function compileAndDryRunAutomation(params: {
  prompt: string;
  answers: ClarificationAnswers;
  name?: string;
  suggestedName?: string;
}): Promise<CompileAndDryRunResponse> {
  const resolvedName = params.name ?? params.suggestedName;
  return await invokeAutomationEdgeFunction<CompileAndDryRunResponse>(
    'agent-compile-and-dryrun',
    {
      prompt: params.prompt,
      answers: params.answers,
      ...(resolvedName ? { name: resolvedName } : {}),
    },
  );
}

/**
 * Executes a validated automation recipe once immediately (with snapshot capture
 * and blast-radius > 50 approval guard).
 */
export async function runOnceAutomation(params: {
  recipe: AutomationRecipe;
  dryRunSummary?: DryRunPreview | Record<string, unknown>;
  approveBlastRadius?: boolean;
}): Promise<RunAutomationResponse> {
  return await invokeAutomationEdgeFunction<RunAutomationResponse>(
    'run-admin-automation',
    {
      mode: 'run_once',
      recipe: params.recipe,
      ...(params.dryRunSummary ? { dryRunSummary: params.dryRunSummary } : {}),
      ...(params.approveBlastRadius !== undefined
        ? { approve_blast_radius: params.approveBlastRadius }
        : {}),
    },
  );
}

/**
 * Persists a validated automation recipe into `public.admin_automations`.
 */
export async function saveAutomation(params: {
  name?: string;
  description?: string;
  recipe: AutomationRecipe;
  status?: 'active' | 'paused';
  naturalPrompt?: string;
  clarificationAnswers?: ClarificationAnswers;
}): Promise<AdminAutomationRecord> {
  const cleanName = (params.name ?? params.recipe.name ?? '').trim();
  if (!cleanName) {
    throw new Error('Automation name is required.');
  }

  const targetStatus: 'active' | 'paused' = params.status ?? 'paused';
  const {
    data: { user },
  } = await supabaseClient.auth.getUser();

  const triggerType = params.recipe.trigger.type;
  const scheduleCron =
    triggerType === 'schedule'
      ? (params.recipe.trigger.schedule_cron ?? null)
      : null;
  const eventName =
    triggerType === 'event' ? (params.recipe.trigger.event_name ?? null) : null;
  const nextRunAt =
    targetStatus === 'active' && triggerType === 'schedule'
      ? new Date(Date.now() + 5 * 60_000).toISOString()
      : null;

  const insertPayload: Record<string, unknown> = {
    name: cleanName,
    description:
      params.description?.trim() ||
      params.recipe.description?.trim() ||
      params.naturalPrompt?.trim() ||
      null,
    created_by: user?.id ?? null,
    trigger_type: triggerType,
    schedule_cron: scheduleCron,
    event_name: eventName,
    timezone: 'Asia/Kolkata',
    approval_mode: params.recipe.approval_mode ?? 'auto',
    next_run_at: nextRunAt,
    recipe: params.recipe as unknown as Json,
    status: targetStatus,
  };

  const untypedClient = supabaseClient as unknown as UntypedTableQuery;
  const { data, error } = await untypedClient
    .from('admin_automations')
    .insert(insertPayload)
    .select('*')
    .single();

  if (error) {
    throw new Error(`Failed to save automation: ${error.message}`);
  }

  return normalizeAutomationRecord(data);
}

/**
 * Triggers immediate execution of a saved automation rule by id.
 */
export async function executeSavedAutomation(
  automationId: string,
): Promise<RunAutomationResponse> {
  return await invokeAutomationEdgeFunction<RunAutomationResponse>(
    'run-admin-automation',
    {
      mode: 'execute_saved',
      automation_id: automationId,
    },
  );
}

/**
 * Approves or rejects a pending `awaiting_approval` automation run (Super Admin only).
 */
export async function approveOrRejectPendingRun(params: {
  runId: string;
  decision: 'approve' | 'reject';
  rejectionReason?: string;
}): Promise<RunAutomationResponse> {
  return await invokeAutomationEdgeFunction<RunAutomationResponse>(
    'run-admin-automation',
    {
      mode: 'approve_pending_run',
      run_id: params.runId,
      decision: params.decision,
      ...(params.rejectionReason
        ? { rejection_reason: params.rejectionReason }
        : {}),
    },
  );
}

/**
 * Lists all saved admin automations ordered by most recently updated.
 */
export async function listAutomations(): Promise<AdminAutomationRecord[]> {
  const { data, error } = await supabaseClient
    .from('admin_automations')
    .select('*')
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load automations: ${error.message}`);
  }

  return (data ?? []).map(normalizeAutomationRecord);
}

/**
 * Lists recent automation execution runs with joined rule names.
 */
export async function listAutomationRuns(
  limit = 40,
): Promise<AdminAutomationRunRecord[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const { data, error } = await supabaseClient
    .from('admin_automation_runs')
    .select('*, admin_automations(name, trigger_type)')
    .order('started_at', { ascending: false })
    .limit(safeLimit);

  if (error) {
    throw new Error(`Failed to load automation runs: ${error.message}`);
  }

  return (data ?? []).map(normalizeRunRecord);
}

/**
 * Lists runs currently waiting for Super Admin approval (`awaiting_approval`).
 */
export async function listPendingApprovalRuns(): Promise<
  AdminAutomationRunRecord[]
> {
  const { data, error } = await supabaseClient
    .from('admin_automation_runs')
    .select('*, admin_automations(name, trigger_type)')
    .eq('status', 'awaiting_approval')
    .order('started_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load pending approvals: ${error.message}`);
  }

  return (data ?? []).map(normalizeRunRecord);
}

/**
 * Fetches snapshot diffs captured during a specific automation run.
 */
export async function getRunSnapshots(
  runId: string,
): Promise<AdminAutomationSnapshotRecord[]> {
  const { data, error } = await supabaseClient
    .from('admin_automation_snapshots')
    .select('*')
    .eq('run_id', runId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Failed to load run snapshots: ${error.message}`);
  }

  return (data ?? []).map(normalizeSnapshotRecord);
}

/**
 * Activates or pauses a saved automation rule via audited RPC `admin_toggle_automation`.
 */
export async function toggleAutomationStatus(
  automationId: string,
  isActive: boolean,
): Promise<AdminAutomationRecord> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_toggle_automation', {
    p_automation_id: automationId,
    p_is_active: isActive,
  });

  if (error) {
    throw new Error(`Failed to toggle automation status: ${error.message}`);
  }

  return normalizeAutomationRecord(data);
}

/**
 * Atomically rolls back all un-restored snapshots for an automation run via
 * `admin_rollback_automation_run`.
 */
export async function rollbackAutomationRun(
  runId: string,
): Promise<RollbackAutomationRunResult> {
  const rpcClient = supabaseClient as unknown as UntypedRpcClient;
  const { data, error } = await rpcClient.rpc('admin_rollback_automation_run', {
    p_run_id: runId,
  });

  if (error) {
    throw new Error(`Failed to roll back automation run: ${error.message}`);
  }

  const parsed = asRecord(data);
  return {
    run_id: String(parsed.run_id ?? runId),
    restored_count: Math.max(0, Number(parsed.restored_count ?? 0) || 0),
    status: 'rolled_back',
  };
}

export interface TelegramAgentSessionHandoff {
  id: string;
  raw_prompt: string;
  state: string;
  questions: ClarificationQuestion[];
  answers: ClarificationAnswers;
  current_q_index: number;
  expires_at: string;
}

/**
 * Loads a Telegram clarification session by ID so staff clicking
 * "Continue in Web Admin" resume seamlessly inside AdminAgentBar.
 */
export async function getTelegramAgentSession(
  sessionId: string,
): Promise<TelegramAgentSessionHandoff | null> {
  const cleanId = sessionId.trim();
  if (!cleanId) return null;

  const { data, error } = await supabaseClient
    .from('telegram_agent_sessions')
    .select('id, raw_prompt, state, questions, answers, current_q_index, expires_at')
    .eq('id', cleanId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return {
    id: data.id,
    raw_prompt: data.raw_prompt,
    state: data.state,
    questions: Array.isArray(data.questions)
      ? (data.questions as unknown as ClarificationQuestion[])
      : [],
    answers: asRecord(data.answers) as ClarificationAnswers,
    current_q_index: Number(data.current_q_index ?? 0) || 0,
    expires_at: data.expires_at,
  };
}
