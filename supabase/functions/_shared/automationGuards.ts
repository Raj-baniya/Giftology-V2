import {
  AutomationRecipeSchema,
  getAutomationToolDefinition,
  STAFF_ROLES,
  type AutomationRecipe,
  type AutomationToolName,
  type StaffRole,
} from './automationRegistry.ts';

export const IST_OFFSET_MS = 330 * 60 * 1000;
export const BLAST_RADIUS_MAX_RECORDS = 50;

const DANGEROUS_SQL_PATTERNS: readonly RegExp[] = [
  /\bDROP\s+TABLE\b/i,
  /\bDROP\s+DATABASE\b/i,
  /\bDROP\s+SCHEMA\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bTRUNCATE\b/i,
  /\bALTER\s+TABLE\b/i,
  /\bCREATE\s+TABLE\b/i,
  /\bGRANT\s+ALL\b/i,
  /\bREVOKE\s+ALL\b/i,
  /\bUNION\s+SELECT\b/i,
  /;\s*SELECT\b/i,
  /;\s*(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i,
  /\bpg_[a-z_]+\b/i,
];

export interface ValidatedAutomationStep {
  id: string;
  tool: AutomationToolName;
  params: Record<string, unknown>;
}

export interface ValidatedAutomationRecipe extends Omit<AutomationRecipe, 'steps'> {
  steps: ValidatedAutomationStep[];
}

export type RecipeValidationResult =
  | {
      ok: true;
      recipe: ValidatedAutomationRecipe;
    }
  | {
      ok: false;
      status: 403 | 422;
      errors: string[];
      rbacDenied: boolean;
    };

export interface BlastRadiusDecision {
  haltForApproval: boolean;
  reason: string | null;
  affectedCount: number;
  threshold: number;
}

function isValidStaffRole(role: string): role is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(role);
}

/**
 * Recursively walks any JSON-like value and detects raw SQL / DDL / hard-delete fragments.
 */
export function findDangerousSqlInValue(value: unknown, path = 'recipe'): string[] {
  const hits: string[] = [];

  if (typeof value === 'string') {
    for (const pattern of DANGEROUS_SQL_PATTERNS) {
      if (pattern.test(value)) {
        hits.push(`Disallowed SQL/DDL keyword detected at ${path} (${pattern.source}).`);
        break;
      }
    }
    return hits;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      hits.push(...findDangerousSqlInValue(value[i], `${path}[${i}]`));
    }
    return hits;
  }

  if (value !== null && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      hits.push(...findDangerousSqlInValue(nested, `${path}.${key}`));
    }
  }

  return hits;
}

/**
 * Validates a raw automation recipe against the 29-tool allowlist, Zod parameter schemas,
 * SQL/DDL injection guards, trigger consistency, and actor RBAC parity.
 */
export function validateRecipeAgainstRegistry(
  rawRecipe: unknown,
  actorRole: string,
): RecipeValidationResult {
  if (!isValidStaffRole(actorRole)) {
    return {
      ok: false,
      status: 403,
      rbacDenied: true,
      errors: [`Forbidden: role "${actorRole}" is not authorized to validate or run automations.`],
    };
  }

  const sqlHits = findDangerousSqlInValue(rawRecipe, 'recipe');
  if (sqlHits.length > 0) {
    return {
      ok: false,
      status: 422,
      rbacDenied: false,
      errors: sqlHits,
    };
  }

  const parsedRecipe = AutomationRecipeSchema.safeParse(rawRecipe);
  if (!parsedRecipe.success) {
    const errors = parsedRecipe.error.issues.map((issue) => {
      const loc = issue.path.length > 0 ? issue.path.join('.') : 'recipe';
      return `${loc}: ${issue.message}`;
    });
    return {
      ok: false,
      status: 422,
      rbacDenied: false,
      errors,
    };
  }

  const recipe = parsedRecipe.data;
  const errors: string[] = [];
  let rbacDenied = false;

  if (recipe.trigger.type === 'schedule') {
    const cron = recipe.trigger.schedule_cron?.trim() ?? '';
    if (!cron || computeNextIstRunIso(cron) === null) {
      errors.push('trigger.schedule_cron must be a valid 5-field cron expression when trigger.type is "schedule".');
    }
  }

  if (recipe.trigger.type === 'event') {
    const eventName = recipe.trigger.event_name?.trim() ?? '';
    if (!eventName) {
      errors.push('trigger.event_name is required when trigger.type is "event".');
    }
  }

  const seenStepIds = new Set<string>();
  const validatedSteps: ValidatedAutomationStep[] = [];

  for (let i = 0; i < recipe.steps.length; i += 1) {
    const step = recipe.steps[i]!;
    if (seenStepIds.has(step.id)) {
      errors.push(`steps[${i}].id "${step.id}" is duplicated; step IDs must be unique.`);
    }

    const toolDef = getAutomationToolDefinition(step.tool);
    if (!toolDef) {
      errors.push(`steps[${i}].tool "${step.tool}" is not in the allowlisted automation tool registry.`);
      seenStepIds.add(step.id);
      continue;
    }

    if (!toolDef.allowedRoles.includes(actorRole)) {
      rbacDenied = true;
      errors.push(
        `RBAC denied: role "${actorRole}" cannot use tool "${step.tool}" (allowed: ${toolDef.allowedRoles.join(', ')}).`,
      );
      seenStepIds.add(step.id);
      continue;
    }

    const parsedParams = toolDef.paramsSchema.safeParse(step.params ?? {});
    if (!parsedParams.success) {
      for (const issue of parsedParams.error.issues) {
        const loc = issue.path.length > 0 ? issue.path.join('.') : 'params';
        errors.push(`steps[${i}] (${step.tool}).${loc}: ${issue.message}`);
      }
      seenStepIds.add(step.id);
      continue;
    }

    const cleanParams = parsedParams.data as Record<string, unknown>;
    const refStepId = cleanParams.use_matched_from_step;
    if (typeof refStepId === 'string' && refStepId.trim().length > 0) {
      if (!seenStepIds.has(refStepId.trim())) {
        errors.push(
          `steps[${i}] (${step.tool}).use_matched_from_step "${refStepId}" must reference an earlier step id.`,
        );
      }
    }

    if (step.tool === 'adjust_variant_prices') {
      const floor = Number(cleanParams.min_price_floor ?? 0);
      if (!Number.isFinite(floor) || floor < 1) {
        errors.push(`steps[${i}] (adjust_variant_prices).min_price_floor must be >= 1 INR.`);
      }
    }

    seenStepIds.add(step.id);
    validatedSteps.push({
      id: step.id,
      tool: toolDef.name as AutomationToolName,
      params: cleanParams,
    });
  }

  if (errors.length > 0) {
    return {
      ok: false,
      status: rbacDenied ? 403 : 422,
      rbacDenied,
      errors,
    };
  }

  return {
    ok: true,
    recipe: {
      ...recipe,
      steps: validatedSteps,
    },
  };
}

/**
 * Evaluates the 50-record blast-radius circuit breaker and super_admin approval gate.
 */
export function evaluateBlastRadius(
  affectedCount: number,
  actorRole: string,
  approvalMode: 'auto' | 'super_admin_required',
  alreadyApprovedBySuperAdmin = false,
): BlastRadiusDecision {
  const safeCount =
    typeof affectedCount === 'number' && Number.isFinite(affectedCount) && affectedCount >= 0
      ? Math.floor(affectedCount)
      : 0;

  if (alreadyApprovedBySuperAdmin && actorRole === 'super_admin') {
    return {
      haltForApproval: false,
      reason: null,
      affectedCount: safeCount,
      threshold: BLAST_RADIUS_MAX_RECORDS,
    };
  }

  if (safeCount > BLAST_RADIUS_MAX_RECORDS) {
    return {
      haltForApproval: true,
      reason: 'Blast-radius circuit breaker triggered (>50 records)',
      affectedCount: safeCount,
      threshold: BLAST_RADIUS_MAX_RECORDS,
    };
  }

  if (approvalMode === 'super_admin_required') {
    return {
      haltForApproval: true,
      reason: 'Super Admin approval required by automation policy',
      affectedCount: safeCount,
      threshold: BLAST_RADIUS_MAX_RECORDS,
    };
  }

  return {
    haltForApproval: false,
    reason: null,
    affectedCount: safeCount,
    threshold: BLAST_RADIUS_MAX_RECORDS,
  };
}

interface ParsedCronField {
  isWildcard: boolean;
  allowed: Set<number>;
}

function parseCronToken(
  token: string,
  min: number,
  max: number,
  normalizeSevenToZero = false,
): number[] | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const [rangePart, stepPart] = trimmed.split('/');
  if (!rangePart || trimmed.split('/').length > 2) return null;

  let step = 1;
  if (stepPart !== undefined) {
    if (!/^\d+$/.test(stepPart)) return null;
    step = Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) return null;
  }

  let start = min;
  let end = max;

  if (rangePart !== '*') {
    if (rangePart.includes('-')) {
      const bounds = rangePart.split('-');
      if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]!) || !/^\d+$/.test(bounds[1]!)) {
        return null;
      }
      start = Number(bounds[0]);
      end = Number(bounds[1]);
    } else {
      if (!/^\d+$/.test(rangePart)) return null;
      start = Number(rangePart);
      end = stepPart !== undefined ? max : start;
    }
  }

  if (start < min || end > max || start > end) {
    return null;
  }

  const values: number[] = [];
  for (let v = start; v <= end; v += step) {
    values.push(normalizeSevenToZero && v === 7 ? 0 : v);
  }
  return values;
}

function parseCronField(
  expr: string,
  min: number,
  max: number,
  normalizeSevenToZero = false,
): ParsedCronField | null {
  const trimmed = expr.trim();
  if (!trimmed) return null;

  const isWildcard = trimmed === '*';
  const allowed = new Set<number>();

  for (const part of trimmed.split(',')) {
    const vals = parseCronToken(part, min, max, normalizeSevenToZero);
    if (!vals || vals.length === 0) {
      return null;
    }
    for (const v of vals) {
      allowed.add(v);
    }
  }

  return { isWildcard, allowed };
}

/**
 * Computes the next UTC ISO timestamp for a 5-field cron expression evaluated in Asia/Kolkata (UTC+05:30).
 * Supports standard `*`, `*\/n`, `a-b`, and comma-separated lists.
 */
export function computeNextIstRunIso(cronExpr: string, fromDate = new Date()): string | null {
  const fields = cronExpr.trim().split(/\s+/);
  if (fields.length !== 5) {
    return null;
  }

  const minuteField = parseCronField(fields[0]!, 0, 59);
  const hourField = parseCronField(fields[1]!, 0, 23);
  const domField = parseCronField(fields[2]!, 1, 31);
  const monthField = parseCronField(fields[3]!, 1, 12);
  const dowField = parseCronField(fields[4]!, 0, 7, true);

  if (!minuteField || !hourField || !domField || !monthField || !dowField) {
    return null;
  }

  const fromMs = fromDate.getTime();
  if (!Number.isFinite(fromMs)) {
    return null;
  }

  // Start at the next whole minute in IST (UTC+05:30 represented in UTC fields via IST_OFFSET_MS)
  const startIstMs = Math.floor((fromMs + IST_OFFSET_MS) / 60_000) * 60_000 + 60_000;
  const cursor = new Date(startIstMs);
  const maxDaysToScan = 366;

  for (let dayOffset = 0; dayOffset <= maxDaysToScan; dayOffset += 1) {
    const month = cursor.getUTCMonth() + 1;
    const dom = cursor.getUTCDate();
    const dow = cursor.getUTCDay();

    const monthMatches = monthField.allowed.has(month);
    let dayMatches = false;
    if (domField.isWildcard && dowField.isWildcard) {
      dayMatches = true;
    } else if (domField.isWildcard) {
      dayMatches = dowField.allowed.has(dow);
    } else if (dowField.isWildcard) {
      dayMatches = domField.allowed.has(dom);
    } else {
      // Standard cron OR semantics when both DOM and DOW are restricted
      dayMatches = domField.allowed.has(dom) || dowField.allowed.has(dow);
    }

    if (monthMatches && dayMatches) {
      const startHour = dayOffset === 0 ? cursor.getUTCHours() : 0;
      for (let hour = startHour; hour <= 23; hour += 1) {
        if (!hourField.allowed.has(hour)) {
          continue;
        }
        const startMinute =
          dayOffset === 0 && hour === cursor.getUTCHours() ? cursor.getUTCMinutes() : 0;
        for (let minute = startMinute; minute <= 59; minute += 1) {
          if (!minuteField.allowed.has(minute)) {
            continue;
          }
          const matchedIstMs = Date.UTC(
            cursor.getUTCFullYear(),
            cursor.getUTCMonth(),
            cursor.getUTCDate(),
            hour,
            minute,
            0,
            0,
          );
          return new Date(matchedIstMs - IST_OFFSET_MS).toISOString();
        }
      }
    }

    // Advance cursor to 00:00 of the next IST calendar day
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    cursor.setUTCHours(0, 0, 0, 0);
  }

  return null;
}

export interface PriceAdjustmentComputation {
  currentPrice: number;
  proposedPrice: number;
  clampedToFloor: boolean;
  skipReason: string | null;
}

/**
 * Computes a deterministic INR variant price adjustment while strictly enforcing `min_price_floor`.
 */
export function computeFlooredVariantPrice(
  currentPrice: number,
  adjustmentType: 'percentage' | 'flat_inr',
  adjustmentValue: number,
  minPriceFloor: number,
): PriceAdjustmentComputation {
  const safeCurrent = Math.round(currentPrice * 100) / 100;
  const safeFloor = Math.max(1, Math.round(minPriceFloor * 100) / 100);

  const rawProposed =
    adjustmentType === 'percentage'
      ? safeCurrent * (1 + adjustmentValue / 100)
      : safeCurrent + adjustmentValue;

  const roundedProposed = Math.round(rawProposed * 100) / 100;

  if (adjustmentValue < 0 && safeCurrent <= safeFloor) {
    return {
      currentPrice: safeCurrent,
      proposedPrice: safeCurrent,
      clampedToFloor: false,
      skipReason: `Already at or below ₹${safeFloor} price floor`,
    };
  }

  const floored = Math.max(safeFloor, roundedProposed);
  const clampedToFloor = floored !== roundedProposed;

  if (floored === safeCurrent) {
    return {
      currentPrice: safeCurrent,
      proposedPrice: safeCurrent,
      clampedToFloor,
      skipReason: 'Price unchanged after floor/rounding',
    };
  }

  return {
    currentPrice: safeCurrent,
    proposedPrice: floored,
    clampedToFloor,
    skipReason: null,
  };
}

