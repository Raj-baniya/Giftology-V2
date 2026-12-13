/**
 * Pure TypeScript Telegram formatting, pagination, and rollback state helpers.
 * Zero Deno-only imports so `node --test` can import and test directly.
 */

export interface TelegramButtonSpec {
  text: string;
  action?: string;
  payload?: Record<string, unknown>;
  url?: string;
}

export type TelegramKeyboardLayout = TelegramButtonSpec[][];

export interface TelegramClarificationOption {
  value: string;
  label: string;
  description?: string;
}

export interface TelegramClarificationQuestion {
  id: string;
  label: string;
  type: 'single_select' | 'multi_select' | 'number_input' | 'schedule_picker' | 'toggle';
  required?: boolean;
  helpText?: string;
  help_text?: string;
  options?: TelegramClarificationOption[];
  defaultValue?: unknown;
  default_value?: unknown;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  timezone?: string;
}

export interface FormattedClarificationQuestion {
  text: string;
  buttons: TelegramKeyboardLayout;
  inputMode: 'callback' | 'text_or_preset';
  selectedValues: string[];
}

export interface TelegramDryRunRecipeInput {
  name: string;
  description?: string;
  approval_mode?: 'auto' | 'super_admin_required' | string;
  trigger: {
    type: 'manual' | 'schedule' | 'event' | string;
    schedule_cron?: string | null;
    event_name?: string | null;
    timezone?: string;
  };
  steps?: Array<{
    id?: string;
    tool: string;
    params?: Record<string, unknown>;
  }>;
}

export interface TelegramDryRunDiffRow {
  id?: string;
  label: string;
  target_table?: string;
  column?: string;
  current_value: unknown;
  proposed_value: unknown;
  skipped_reason?: string | null;
}

export interface TelegramDryRunPreviewInput {
  diffs?: TelegramDryRunDiffRow[];
  plain_english_summary?: string;
  trigger_summary?: string;
  safety_floors_summary?: string;
  matched_count?: number;
  affected_count?: number;
  skipped_count?: number;
  requires_super_admin_approval?: boolean;
  blast_radius_exceeded?: boolean;
  blast_radius?: {
    halt_for_approval?: boolean;
    reason?: string | null;
    affected_count?: number;
    threshold?: number;
  };
}

export interface TelegramAutomationListItem {
  id: string;
  name: string;
  status: string;
  trigger_type: string;
  schedule_cron?: string | null;
  event_name?: string | null;
  timezone?: string;
  approval_mode?: string | null;
  last_run_at?: string | null;
}

export interface FormattedAutomationsPage {
  text: string;
  page: number;
  totalPages: number;
  totalCount: number;
  hasPrev: boolean;
  hasNext: boolean;
  items: TelegramAutomationListItem[];
}

export interface TelegramPendingApprovalRun {
  id: string;
  automation_id?: string | null;
  automation_name?: string | null;
  trigger_source?: string | null;
  matched_count?: number;
  affected_count?: number;
  dry_run_summary?: Record<string, unknown> | null;
  started_at?: string | null;
}

export interface TelegramAutomationRunItem {
  id: string;
  automation_id?: string | null;
  automation_name?: string | null;
  status: string;
  trigger_source?: string | null;
  matched_count?: number;
  affected_count?: number;
  started_at?: string | null;
  completed_at?: string | null;
  unrestored_snapshots_count?: number;
  snapshots_count?: number;
}

export interface TelegramOperationalStats {
  today_gross_revenue_inr?: number;
  today_gross_revenue?: number;
  gross_revenue?: number;
  today_settled_orders?: number;
  settled_orders_count?: number;
  orders_count?: number;
  pending_proofs_count?: number;
  pending_proofs?: number;
  unclaimed_claims_count?: number;
  unclaimed_gifts_count?: number;
  open_escalations_count?: number;
  open_support_escalations?: number;
  pending_support_escalations_count?: number;
  active_automations_count?: number;
  active_automations?: number;
  monthly_ai_spend_usd?: number;
  ai_monthly_spend_usd?: number;
  monthly_ai_cap_usd?: number;
  ai_monthly_cap_usd?: number;
  as_of_ist?: string;
}

export type RollbackConfirmationStep = 'initial' | 'confirming';

export interface RollbackConfirmationTransition {
  step: 'confirming' | 'executed';
  shouldExecute: boolean;
  nextAction: 'run_rb_confirm' | null;
  buttonLabel: string | null;
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const WEEKDAY_PLURALS: Record<number, string> = {
  0: 'Sundays',
  1: 'Mondays',
  2: 'Tuesdays',
  3: 'Wednesdays',
  4: 'Thursdays',
  5: 'Fridays',
  6: 'Saturdays',
  7: 'Sundays',
};

const WEEKDAY_SHORT: Record<number, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

export function escapeTelegramHtml(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatInrAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return `₹${new Intl.NumberFormat('en-IN', {
      maximumFractionDigits: 2,
    }).format(safe)}`;
  } catch {
    return `₹${Math.round(safe)}`;
  }
}

export function formatIstTimestamp(isoInput: string | null | undefined): string {
  if (!isoInput) return 'Never';
  const parsed = new Date(isoInput);
  if (Number.isNaN(parsed.getTime())) return 'Unknown time';

  const ist = new Date(parsed.getTime() + IST_OFFSET_MS);
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const mmm = MONTH_SHORT_NAMES[ist.getUTCMonth()] ?? 'Jan';
  const hh24 = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  const period = hh24 >= 12 ? 'PM' : 'AM';
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return `${dd} ${mmm}, ${hh12}:${min} ${period} IST`;
}

function formatIstClock(hour24: number, minute: number): string {
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

export function describeIstCronForTelegram(cron: string | null | undefined): string {
  const trimmed = (cron ?? '').trim();
  if (!trimmed || trimmed === 'manual') {
    return 'Manual execution (Asia/Kolkata)';
  }

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5 || !parts.every((part) => /^[0-9*,/-]+$/.test(part))) {
    return `Schedule (${trimmed}) · Asia/Kolkata`;
  }

  const [minPart, hourPart, domPart, monthPart, dowPart] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];

  if (
    minPart.startsWith('*/') &&
    hourPart === '*' &&
    domPart === '*' &&
    monthPart === '*' &&
    dowPart === '*'
  ) {
    const interval = Number(minPart.slice(2));
    if (Number.isInteger(interval) && interval > 0 && interval <= 59) {
      return `Every ${interval} min (Asia/Kolkata IST)`;
    }
  }

  const minute = Number(minPart);
  const hour = Number(hourPart);
  const validClock =
    /^\d+$/.test(minPart) &&
    /^\d+$/.test(hourPart) &&
    Number.isInteger(minute) &&
    Number.isInteger(hour) &&
    minute >= 0 &&
    minute <= 59 &&
    hour >= 0 &&
    hour <= 23;

  if (validClock && monthPart === '*') {
    const clock = formatIstClock(hour, minute);
    if (domPart === '*') {
      if (dowPart === '*') return `Daily at ${clock} IST (Asia/Kolkata)`;
      if (dowPart === '0,6' || dowPart === '6,0') {
        return `Weekends at ${clock} IST (Asia/Kolkata)`;
      }
      if (dowPart === '1-5') return `Weekdays at ${clock} IST (Asia/Kolkata)`;
      if (/^[0-7]$/.test(dowPart)) {
        return `${WEEKDAY_PLURALS[Number(dowPart)] ?? 'Weekly'} at ${clock} IST (Asia/Kolkata)`;
      }
      if (/^[0-7](?:,[0-7])+$/.test(dowPart)) {
        const days = dowPart.split(',').map((d) => WEEKDAY_SHORT[Number(d)] ?? d);
        return `Every ${days.join(', ')} at ${clock} IST (Asia/Kolkata)`;
      }
    }
    if (/^\d+$/.test(domPart) && dowPart === '*') {
      return `Monthly on day ${domPart} at ${clock} IST (Asia/Kolkata)`;
    }
  }

  return `Cron (${trimmed}) · Asia/Kolkata IST`;
}

function buildNumberPresets(question: TelegramClarificationQuestion): number[] {
  const unitLower = (question.unit ?? '').toLowerCase();
  const minVal = typeof question.min === 'number' && Number.isFinite(question.min) ? question.min : undefined;
  const maxVal = typeof question.max === 'number' && Number.isFinite(question.max) ? question.max : undefined;
  const defRaw = question.defaultValue ?? question.default_value;
  const defVal = typeof defRaw === 'number' && Number.isFinite(defRaw) ? defRaw : undefined;

  let base: number[];
  if (unitLower.includes('₹') || unitLower.includes('inr') || unitLower.includes('price')) {
    base = [250, 450, 750, 1000];
  } else if (unitLower.includes('%') || unitLower.includes('percent')) {
    base = [5, 10, 15, 20];
  } else if (unitLower.includes('hour')) {
    base = [6, 12, 24, 48];
  } else {
    base = [5, 10, 20, 30];
  }

  const combined = new Set<number>(base);
  if (defVal !== undefined) combined.add(defVal);

  const filtered = Array.from(combined)
    .filter((n) => (minVal === undefined || n >= minVal) && (maxVal === undefined || n <= maxVal))
    .sort((a, b) => a - b)
    .slice(0, 4);

  if (filtered.length > 0) return filtered;
  if (defVal !== undefined) return [defVal];
  if (minVal !== undefined) return [minVal];
  return [10];
}

function chunkButtons(buttons: TelegramButtonSpec[], perRow: number): TelegramKeyboardLayout {
  const rows: TelegramKeyboardLayout = [];
  for (let i = 0; i < buttons.length; i += perRow) {
    rows.push(buttons.slice(i, i + perRow));
  }
  return rows;
}

/**
 * 1. Formats a Phase 5C clarification question into Telegram HTML + inline keyboard metadata.
 */
export function formatTelegramClarificationQuestion(
  question: TelegramClarificationQuestion,
  currentAnswers: Record<string, unknown>,
  index: number,
  total: number,
): FormattedClarificationQuestion {
  const safeIndex = Math.max(0, Math.floor(index));
  const safeTotal = Math.max(1, Math.floor(total));
  const help = question.helpText ?? question.help_text;
  const defaultVal = question.defaultValue ?? question.default_value;
  const existingAnswer = currentAnswers[question.id];

  const lines: string[] = [
    `<b>🤖 Automation Clarification (${safeIndex + 1}/${safeTotal})</b>`,
    '',
    `<b>${escapeTelegramHtml(question.label)}</b>`,
  ];

  if (help) {
    lines.push(`<i>${escapeTelegramHtml(help)}</i>`);
  }

  if (question.type === 'single_select') {
    const options = question.options ?? [];
    const activeVal = existingAnswer !== undefined ? String(existingAnswer) : defaultVal !== undefined ? String(defaultVal) : '';
    const buttons: TelegramButtonSpec[] = options.map((opt) => ({
      text: activeVal === opt.value ? `✓ ${opt.label}` : opt.label,
      action: 'agent_ans',
      payload: { qid: question.id, val: opt.value, idx: safeIndex },
    }));
    const hasLongLabel = options.some((opt) => opt.label.length > 18);
    return {
      text: lines.join('\n'),
      buttons: chunkButtons(buttons, hasLongLabel || options.length > 4 ? 1 : 2),
      inputMode: 'callback',
      selectedValues: activeVal ? [activeVal] : [],
    };
  }

  if (question.type === 'toggle') {
    const currentBool =
      typeof existingAnswer === 'boolean'
        ? existingAnswer
        : typeof defaultVal === 'boolean'
          ? defaultVal
          : null;
    const buttons: TelegramButtonSpec[] = [
      {
        text: currentBool === true ? '✓ Yes (Enable)' : 'Yes (Enable)',
        action: 'agent_ans',
        payload: { qid: question.id, val: true, idx: safeIndex },
      },
      {
        text: currentBool === false ? '✓ No (Disable)' : 'No (Disable)',
        action: 'agent_ans',
        payload: { qid: question.id, val: false, idx: safeIndex },
      },
    ];
    return {
      text: lines.join('\n'),
      buttons: [buttons],
      inputMode: 'callback',
      selectedValues: currentBool === null ? [] : [String(currentBool)],
    };
  }

  if (question.type === 'multi_select') {
    const options = question.options ?? [];
    const selectedArr = Array.isArray(existingAnswer)
      ? existingAnswer.map((v) => String(v))
      : Array.isArray(defaultVal)
        ? defaultVal.map((v) => String(v))
        : [];
    const selectedSet = new Set(selectedArr);

    lines.push('');
    lines.push('Tap options to toggle selection, then press <b>✅ Done</b>.');

    const optionButtons: TelegramButtonSpec[] = options.map((opt) => ({
      text: selectedSet.has(opt.value) ? `✓ ${opt.label}` : opt.label,
      action: 'agent_multi_toggle',
      payload: { qid: question.id, val: opt.value, idx: safeIndex },
    }));

    const rows = chunkButtons(optionButtons, options.some((o) => o.label.length > 16) ? 1 : 2);
    rows.push([
      {
        text: '✅ Done',
        action: 'agent_multi_done',
        payload: { qid: question.id, idx: safeIndex },
      },
    ]);

    return {
      text: lines.join('\n'),
      buttons: rows,
      inputMode: 'callback',
      selectedValues: selectedArr,
    };
  }

  if (question.type === 'number_input') {
    const presets = buildNumberPresets(question);
    const unitLabel = question.unit ? ` ${question.unit}` : '';
    const rangeParts: string[] = [];
    if (typeof question.min === 'number') rangeParts.push(`min ${question.min}`);
    if (typeof question.max === 'number') rangeParts.push(`max ${question.max}`);
    const rangeHint = rangeParts.length > 0 ? ` [${rangeParts.join(', ')}]` : '';

    lines.push('');
    lines.push(
      `💬 Tap a quick preset or reply with a number${question.unit ? ` (${escapeTelegramHtml(question.unit)})` : ''}${escapeTelegramHtml(rangeHint)}.`,
    );

    const activeNum = typeof existingAnswer === 'number' ? existingAnswer : undefined;
    const buttons: TelegramButtonSpec[] = presets.map((preset) => {
      const prefix = activeNum === preset ? '✓ ' : '';
      const formatted = question.unit?.trim() === '₹' ? `₹${preset}` : `${preset}${unitLabel}`;
      return {
        text: `${prefix}${formatted}`,
        action: 'agent_ans',
        payload: { qid: question.id, val: preset, idx: safeIndex },
      };
    });

    return {
      text: lines.join('\n'),
      buttons: chunkButtons(buttons, 2),
      inputMode: 'text_or_preset',
      selectedValues: activeNum !== undefined ? [String(activeNum)] : [],
    };
  }

  // schedule_picker
  const presets: Array<{ label: string; value: string }> = [
    { label: 'Manual (On demand)', value: 'manual' },
    { label: 'Daily 9:00 AM IST', value: '0 9 * * *' },
    { label: 'Daily 9:00 PM IST', value: '0 21 * * *' },
    { label: 'Weekends 10:00 AM IST', value: '0 10 * * 0,6' },
    { label: 'Mondays 9:00 AM IST', value: '0 9 * * 1' },
  ];
  const activeCron = typeof existingAnswer === 'string' ? existingAnswer : typeof defaultVal === 'string' ? defaultVal : '';

  lines.push('');
  lines.push(
    '💬 Tap an IST preset (<code>Asia/Kolkata</code>) or reply with a 5-field cron expression (e.g. <code>0 21 * * *</code>) or <code>manual</code>.',
  );

  const buttons: TelegramButtonSpec[] = presets.map((preset) => ({
    text: activeCron === preset.value ? `✓ ${preset.label}` : preset.label,
    action: 'agent_ans',
    payload: { qid: question.id, val: preset.value, idx: safeIndex },
  }));

  return {
    text: lines.join('\n'),
    buttons: chunkButtons(buttons, 1),
    inputMode: 'text_or_preset',
    selectedValues: activeCron ? [activeCron] : [],
  };
}

function formatPreviewValue(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (Array.isArray(val)) return val.join(', ') || '[]';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  return String(val);
}

function deriveSafetyFloorsText(
  recipe: TelegramDryRunRecipeInput,
  preview: TelegramDryRunPreviewInput,
): string {
  if (preview.safety_floors_summary && preview.safety_floors_summary.trim()) {
    return preview.safety_floors_summary.trim();
  }
  const floors: string[] = [];
  for (const step of recipe.steps ?? []) {
    if (step.tool === 'adjust_variant_prices') {
      const floor = Number(step.params?.min_price_floor ?? 0);
      if (Number.isFinite(floor) && floor > 0) {
        floors.push(`Min price floor ₹${floor}`);
      }
    }
  }
  floors.push('Always-Available stock policy (no stock_quantity mutations)');
  return floors.join(' · ');
}

function resolveTriggerSummary(
  recipe: TelegramDryRunRecipeInput,
  preview: TelegramDryRunPreviewInput,
): string {
  if (recipe.trigger.type === 'schedule') {
    return describeIstCronForTelegram(recipe.trigger.schedule_cron);
  }
  if (recipe.trigger.type === 'event') {
    const ev = recipe.trigger.event_name ?? 'event';
    return `Event: ${ev} (Asia/Kolkata IST)`;
  }
  if (preview.trigger_summary && preview.trigger_summary.includes('Asia/Kolkata')) {
    return preview.trigger_summary;
  }
  return 'Manual execution (Asia/Kolkata IST)';
}

/**
 * 2. Formats a dry-run preview card for Telegram with IST trigger, >50 blast-radius
 *    Super Admin warning, safety floors, and top 5 staged diffs + remainder count.
 */
export function formatTelegramDryRunCard(
  recipe: TelegramDryRunRecipeInput,
  preview: TelegramDryRunPreviewInput,
): string {
  const affectedCount =
    typeof preview.affected_count === 'number'
      ? preview.affected_count
      : typeof preview.blast_radius?.affected_count === 'number'
        ? preview.blast_radius.affected_count
        : 0;
  const matchedCount = typeof preview.matched_count === 'number' ? preview.matched_count : affectedCount;
  const skippedCount = typeof preview.skipped_count === 'number' ? preview.skipped_count : 0;
  const blastExceeded =
    Boolean(preview.blast_radius_exceeded) ||
    Boolean(preview.blast_radius?.halt_for_approval) ||
    affectedCount > 50;

  const triggerText = resolveTriggerSummary(recipe, preview);
  const safetyFloors = deriveSafetyFloorsText(recipe, preview);
  const diffs = Array.isArray(preview.diffs) ? preview.diffs : [];
  const topDiffs = diffs.slice(0, 5);
  const remainingCount = Math.max(0, Math.max(diffs.length, affectedCount) - topDiffs.length);

  const lines: string[] = [
    '<b>[AUTOMATION PREVIEW]</b>',
    `<b>Name:</b> ${escapeTelegramHtml(recipe.name)}`,
    `<b>Trigger:</b> ${escapeTelegramHtml(triggerText)}`,
    `<b>Blast Radius:</b> ${affectedCount} records affected (${matchedCount} matched, ${skippedCount} skipped)`,
  ];

  if (blastExceeded) {
    lines.push(
      `⚠️ <b>Super Admin Warning:</b> &gt;50 records affected (${affectedCount}). Execution halts for Super Admin approval.`,
    );
  } else if (recipe.approval_mode === 'super_admin_required' || preview.requires_super_admin_approval) {
    lines.push('🛡️ <b>Approval Policy:</b> Super Admin confirmation required before write execution.');
  }

  lines.push(`<b>Safety Floors:</b> ${escapeTelegramHtml(safetyFloors)}`);

  if (preview.plain_english_summary) {
    lines.push(`<b>Summary:</b> ${escapeTelegramHtml(preview.plain_english_summary)}`);
  }

  lines.push('');
  if (topDiffs.length > 0) {
    lines.push('<b>Staged Diffs (Top 5):</b>');
    for (const diff of topDiffs) {
      const currentStr = formatPreviewValue(diff.current_value);
      const proposedStr = formatPreviewValue(diff.proposed_value);
      const skippedNote = diff.skipped_reason
        ? ` <i>(${escapeTelegramHtml(diff.skipped_reason)})</i>`
        : '';
      lines.push(
        `• ${escapeTelegramHtml(diff.label)}: ${escapeTelegramHtml(currentStr)} -&gt; ${escapeTelegramHtml(proposedStr)}${skippedNote}`,
      );
    }
    if (remainingCount > 0) {
      lines.push(`[+${remainingCount} additional items staged]`);
    }
  } else {
    lines.push('<i>No row-level diffs staged (query/digest or zero matched mutations).</i>');
  }

  return lines.join('\n');
}

/**
 * 3. Formats a paginated list of saved automations (5 per page by default).
 */
export function formatTelegramAutomationsPage(
  automations: TelegramAutomationListItem[],
  page: number,
  pageSize = 5,
): FormattedAutomationsPage {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalCount = automations.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));
  const safePage = Math.min(totalPages, Math.max(1, Math.floor(Number.isFinite(page) ? page : 1)));
  const start = (safePage - 1) * safePageSize;
  const items = automations.slice(start, start + safePageSize);

  const lines: string[] = [
    `<b>⚙️ Admin Automations</b> (Page ${safePage}/${totalPages} · ${totalCount} total)`,
    '',
  ];

  if (items.length === 0) {
    lines.push('No automations saved yet. Send a natural-language prompt or use <code>/agent &lt;goal&gt;</code> to build one.');
  } else {
    items.forEach((auto, idx) => {
      const num = start + idx + 1;
      const statusBadge = auto.status === 'active' ? '🟢 Active' : '⏸️ Paused';
      const triggerDesc =
        auto.trigger_type === 'schedule'
          ? describeIstCronForTelegram(auto.schedule_cron)
          : auto.trigger_type === 'event'
            ? `Event: ${auto.event_name ?? 'event'} (Asia/Kolkata)`
            : 'Manual (Asia/Kolkata)';
      const lastRun = formatIstTimestamp(auto.last_run_at);

      lines.push(`${num}. <b>${escapeTelegramHtml(auto.name)}</b> · ${statusBadge}`);
      lines.push(`   Trigger: ${escapeTelegramHtml(triggerDesc)}`);
      lines.push(`   Last run: ${escapeTelegramHtml(lastRun)}`);
    });
  }

  return {
    text: lines.join('\n'),
    page: safePage,
    totalPages,
    totalCount,
    hasPrev: safePage > 1,
    hasNext: safePage < totalPages,
    items,
  };
}

/**
 * 4. Formats pending `awaiting_approval` automation runs with blast-radius impact.
 */
export function formatTelegramApprovalsCard(
  runs: TelegramPendingApprovalRun[],
): string {
  if (runs.length === 0) {
    return '<b>✅ Pending Super Admin Approvals</b>\n\nNo automation runs are currently awaiting approval.';
  }

  const lines: string[] = [
    `<b>⚠️ Pending Super Admin Approvals (${runs.length})</b>`,
    '',
  ];

  for (const run of runs) {
    const name = run.automation_name || 'Ad-hoc / Run-Once Automation';
    const affected = typeof run.affected_count === 'number' ? run.affected_count : 0;
    const matched = typeof run.matched_count === 'number' ? run.matched_count : affected;
    const summaryReason =
      typeof run.dry_run_summary?.reason === 'string'
        ? run.dry_run_summary.reason
        : affected > 50
          ? `Blast radius ${affected} exceeds 50-record safety limit`
          : 'Super Admin approval policy';
    const shortId = run.id.slice(0, 8);

    lines.push(`• <b>${escapeTelegramHtml(name)}</b> (<code>${escapeTelegramHtml(shortId)}</code>)`);
    lines.push(`  Impact: <b>${affected} records affected</b> (${matched} matched)`);
    lines.push(`  Reason: ${escapeTelegramHtml(summaryReason)}`);
    lines.push(`  Source: ${escapeTelegramHtml(run.trigger_source ?? 'manual')} · ${escapeTelegramHtml(formatIstTimestamp(run.started_at))}`);
    lines.push('');
  }

  return lines.join('\n').trimEnd();
}

/**
 * 5. Formats the 10 most recent automation runs and their snapshot rollback availability.
 */
export function formatTelegramRunsList(runs: TelegramAutomationRunItem[]): string {
  const recent = runs.slice(0, 10);
  if (recent.length === 0) {
    return '<b>📜 Recent Automation Runs</b>\n\nNo automation executions recorded yet.';
  }

  const lines: string[] = [
    `<b>📜 Recent Automation Runs (Last ${recent.length})</b>`,
    '',
  ];

  for (const run of recent) {
    const name = run.automation_name || 'Ad-hoc Run';
    const shortId = run.id.slice(0, 8);
    const affected = typeof run.affected_count === 'number' ? run.affected_count : 0;
    const unrestored =
      typeof run.unrestored_snapshots_count === 'number'
        ? run.unrestored_snapshots_count
        : typeof run.snapshots_count === 'number'
          ? run.snapshots_count
          : 0;

    let statusEmoji = 'ℹ️';
    if (run.status === 'completed') statusEmoji = '✅';
    else if (run.status === 'awaiting_approval') statusEmoji = '⏳';
    else if (run.status === 'rolled_back') statusEmoji = '↩️';
    else if (run.status === 'failed' || run.status === 'rejected') statusEmoji = '❌';
    else if (run.status === 'running') statusEmoji = '⚙️';

    let rollbackTag = 'No rollback snapshots';
    if (run.status === 'rolled_back') {
      rollbackTag = 'Already rolled back';
    } else if (unrestored > 0 && (run.status === 'completed' || run.status === 'failed')) {
      rollbackTag = `↩️ Rollback available (${unrestored} snapshots)`;
    }

    lines.push(
      `${statusEmoji} <b>${escapeTelegramHtml(name)}</b> [<code>${escapeTelegramHtml(shortId)}</code>] — <b>${escapeTelegramHtml(run.status)}</b>`,
    );
    lines.push(
      `   Affected: ${affected} · ${escapeTelegramHtml(formatIstTimestamp(run.started_at))} · ${escapeTelegramHtml(rollbackTag)}`,
    );
  }

  return lines.join('\n');
}

function pickNumber(candidates: Array<number | undefined>, fallback = 0): number {
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
  }
  return fallback;
}

/**
 * 6. Formats today's operational status KPIs for `/status`.
 */
export function formatTelegramOperationalStatus(stats: TelegramOperationalStats): string {
  const grossRevenue = pickNumber([
    stats.today_gross_revenue_inr,
    stats.today_gross_revenue,
    stats.gross_revenue,
  ]);
  const settledOrders = pickNumber([
    stats.today_settled_orders,
    stats.settled_orders_count,
    stats.orders_count,
  ]);
  const pendingProofs = pickNumber([stats.pending_proofs_count, stats.pending_proofs]);
  const unclaimedClaims = pickNumber([stats.unclaimed_claims_count, stats.unclaimed_gifts_count]);
  const openEscalations = pickNumber([
    stats.open_escalations_count,
    stats.open_support_escalations,
    stats.pending_support_escalations_count,
  ]);
  const activeAutomations = pickNumber([
    stats.active_automations_count,
    stats.active_automations,
  ]);
  const aiSpend = pickNumber([stats.monthly_ai_spend_usd, stats.ai_monthly_spend_usd]);
  const aiCap = pickNumber([stats.monthly_ai_cap_usd, stats.ai_monthly_cap_usd], 25);

  const lines: string[] = [
    '<b>📊 Giftology Operational Status (IST)</b>',
    '',
    `• <b>Today's Gross Revenue:</b> ${escapeTelegramHtml(formatInrAmount(grossRevenue))}`,
    `• <b>Settled Orders Today:</b> ${settledOrders}`,
    `• <b>Pending Proofs:</b> ${pendingProofs}`,
    `• <b>Unclaimed Gift Claims:</b> ${unclaimedClaims}`,
    `• <b>Open Phase 5E Escalations:</b> ${openEscalations}`,
    `• <b>Active Automations:</b> ${activeAutomations}`,
    `• <b>Monthly AI Spend vs. Cap:</b> $${aiSpend.toFixed(4)} / $${aiCap.toFixed(2)} USD`,
  ];

  if (stats.as_of_ist) {
    lines.push('');
    lines.push(`<i>Updated: ${escapeTelegramHtml(stats.as_of_ist)}</i>`);
  }

  return lines.join('\n');
}

/**
 * 7. Pure 2-step Rollback Confirmation state transition helper.
 */
export function advanceRollbackConfirmationState(
  step: RollbackConfirmationStep,
): RollbackConfirmationTransition {
  if (step === 'initial') {
    return {
      step: 'confirming',
      shouldExecute: false,
      nextAction: 'run_rb_confirm',
      buttonLabel: '⚠️ Confirm Rollback - Cannot Be Undone',
    };
  }

  return {
    step: 'executed',
    shouldExecute: true,
    nextAction: null,
    buttonLabel: null,
  };
}
