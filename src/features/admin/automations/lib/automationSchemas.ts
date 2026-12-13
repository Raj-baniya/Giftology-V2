import { z } from 'zod';

/**
 * Canonical allowlist of 29 server-side Giftology automation tools.
 * No raw SQL or arbitrary RPC names are ever permitted outside this tuple.
 */
export const AUTOMATION_TOOL_NAMES = [
  // Catalog & Discovery (8)
  'query_products',
  'update_product_fields',
  'toggle_variant_availability',
  'assign_gift_tags',
  'add_to_collection',
  'remove_from_collection',
  'generate_seo_and_tags_ai',
  'trigger_product_intake_job',
  // Pricing & Promos (4)
  'query_variants_by_sales_or_price',
  'adjust_variant_prices',
  'revert_price_snapshot',
  'create_or_toggle_coupon',
  // Orders & Fulfilment (4)
  'query_orders',
  'tag_order',
  'send_proof_reminder_to_customer',
  'escalate_ndr_alert',
  // Support & Reviews (7)
  'query_open_support_escalations',
  'query_pending_reviews',
  'query_top_customers',
  'send_support_sla_reminder',
  'flag_spam_reviews',
  'draft_review_reply',
  'award_loyalty_points',
  // Reports & Alerts (6)
  'aggregate_sales_kpis',
  'aggregate_gift_finder_funnel',
  'aggregate_support_metrics',
  'send_admin_notification',
  'send_telegram_summary',
  'send_email_digest',
] as const;

export const AutomationToolNameSchema = z.enum(AUTOMATION_TOOL_NAMES);
export type AutomationToolName = z.infer<typeof AutomationToolNameSchema>;

export type AutomationToolDomain =
  | 'catalog'
  | 'pricing'
  | 'orders'
  | 'support'
  | 'reports';

export type AutomationToolOperation = 'query' | 'write' | 'ai_write' | 'notify';

export type AutomationToolRequiredRole =
  | 'super_admin'
  | 'operations'
  | 'catalog_manager'
  | 'support'
  | 'any_staff';

export interface AutomationToolMeta {
  domain: AutomationToolDomain;
  operation: AutomationToolOperation;
  reversible: boolean;
  requiredRole: AutomationToolRequiredRole;
  description: string;
}

export const AUTOMATION_TOOL_REGISTRY_META: Record<
  AutomationToolName,
  AutomationToolMeta
> = {
  // Catalog & Discovery
  query_products: {
    domain: 'catalog',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Query active or draft products filtered by category, collection, tags, or age.',
  },
  update_product_fields: {
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Update product status, featured flag, or metadata fields with snapshot rollback.',
  },
  toggle_variant_availability: {
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Enable or pause variant availability for seasonal or stock control.',
  },
  assign_gift_tags: {
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Assign curated Gift Finder tags and relevance weights to matched products.',
  },
  add_to_collection: {
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Add matched products into a target curated collection.',
  },
  remove_from_collection: {
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Remove matched products from a target curated collection.',
  },
  generate_seo_and_tags_ai: {
    domain: 'catalog',
    operation: 'ai_write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Generate SEO titles, meta descriptions, and Gift Finder tags via Gemini AI.',
  },
  trigger_product_intake_job: {
    domain: 'catalog',
    operation: 'ai_write',
    reversible: false,
    requiredRole: 'catalog_manager',
    description: 'Trigger processing for a queued Phase 5B product intake batch.',
  },

  // Pricing & Promos
  query_variants_by_sales_or_price: {
    domain: 'pricing',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Find slow-moving or price-banded product variants by sales velocity and INR price.',
  },
  adjust_variant_prices: {
    domain: 'pricing',
    operation: 'write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Adjust variant prices with strict minimum INR floor protection and snapshots.',
  },
  revert_price_snapshot: {
    domain: 'pricing',
    operation: 'write',
    reversible: true,
    requiredRole: 'catalog_manager',
    description: 'Restore variant prices from a prior automation run snapshot.',
  },
  create_or_toggle_coupon: {
    domain: 'pricing',
    operation: 'write',
    reversible: true,
    requiredRole: 'super_admin',
    description: 'Create a promotional coupon or toggle its active status.',
  },

  // Orders & Fulfilment
  query_orders: {
    domain: 'orders',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Query orders by payment status, proof status, SLA window, or fulfilment stage.',
  },
  tag_order: {
    domain: 'orders',
    operation: 'write',
    reversible: true,
    requiredRole: 'operations',
    description: 'Append an operational tag or internal note to matched orders.',
  },
  send_proof_reminder_to_customer: {
    domain: 'orders',
    operation: 'notify',
    reversible: false,
    requiredRole: 'operations',
    description: 'Send a proof approval reminder notification for pending personalization orders.',
  },
  escalate_ndr_alert: {
    domain: 'orders',
    operation: 'notify',
    reversible: false,
    requiredRole: 'operations',
    description: 'Escalate non-delivery report (NDR) shipments to the operations queue.',
  },

  // Support & Reviews
  query_open_support_escalations: {
    domain: 'support',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Query open customer support tickets exceeding SLA thresholds.',
  },
  query_pending_reviews: {
    domain: 'support',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Query unmoderated or recently submitted product reviews.',
  },
  query_top_customers: {
    domain: 'support',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Query high-LTV or repeat customers for loyalty rewards.',
  },
  send_support_sla_reminder: {
    domain: 'support',
    operation: 'notify',
    reversible: false,
    requiredRole: 'support',
    description: 'Alert support staff about tickets approaching or breaching SLA.',
  },
  flag_spam_reviews: {
    domain: 'support',
    operation: 'write',
    reversible: true,
    requiredRole: 'support',
    description: 'Flag or hide suspected spam product reviews for moderation.',
  },
  draft_review_reply: {
    domain: 'support',
    operation: 'ai_write',
    reversible: true,
    requiredRole: 'support',
    description: 'Generate an editorial AI reply draft for verified customer reviews.',
  },
  award_loyalty_points: {
    domain: 'support',
    operation: 'write',
    reversible: false,
    requiredRole: 'support',
    description: 'Credit Giftology loyalty points to eligible customer accounts.',
  },

  // Reports & Alerts
  aggregate_sales_kpis: {
    domain: 'reports',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Aggregate revenue, order count, AOV, and conversion KPIs for a lookback window.',
  },
  aggregate_gift_finder_funnel: {
    domain: 'reports',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Aggregate Gift Finder quiz starts, completions, and add-to-bag conversions.',
  },
  aggregate_support_metrics: {
    domain: 'reports',
    operation: 'query',
    reversible: true,
    requiredRole: 'any_staff',
    description: 'Aggregate open ticket backlog, SLA adherence, and escalation volume.',
  },
  send_admin_notification: {
    domain: 'reports',
    operation: 'notify',
    reversible: false,
    requiredRole: 'any_staff',
    description: 'Post a structured alert into the Admin Operations Notification Inbox.',
  },
  send_telegram_summary: {
    domain: 'reports',
    operation: 'notify',
    reversible: false,
    requiredRole: 'any_staff',
    description: 'Dispatch a formatted digest message to the configured Telegram ops channel.',
  },
  send_email_digest: {
    domain: 'reports',
    operation: 'notify',
    reversible: false,
    requiredRole: 'any_staff',
    description: 'Send a scheduled operational summary digest to the admin email list.',
  },
};

const ClarificationSingleSelectSchema = z.object({
  id: z.string().min(1),
  type: z.literal('single_select'),
  label: z.string().min(1),
  helpText: z.string().optional(),
  required: z.boolean().optional(),
  options: z
    .array(
      z.object({
        value: z.string().min(1),
        label: z.string().min(1),
        description: z.string().optional(),
      }),
    )
    .min(1),
  defaultValue: z.string().optional(),
});

const ClarificationMultiSelectSchema = z.object({
  id: z.string().min(1),
  type: z.literal('multi_select'),
  label: z.string().min(1),
  helpText: z.string().optional(),
  required: z.boolean().optional(),
  options: z
    .array(
      z.object({
        value: z.string().min(1),
        label: z.string().min(1),
      }),
    )
    .min(1),
  defaultValue: z.array(z.string()).optional(),
});

const ClarificationNumberInputSchema = z.object({
  id: z.string().min(1),
  type: z.literal('number_input'),
  label: z.string().min(1),
  helpText: z.string().optional(),
  required: z.boolean().optional(),
  unit: z.string().min(1),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  defaultValue: z.number().optional(),
});

const ClarificationSchedulePickerSchema = z.object({
  id: z.string().min(1),
  type: z.literal('schedule_picker'),
  label: z.string().min(1),
  helpText: z.string().optional(),
  required: z.boolean().optional(),
  timezone: z.literal('Asia/Kolkata').default('Asia/Kolkata'),
  defaultValue: z.string().optional(),
});

const ClarificationToggleSchema = z.object({
  id: z.string().min(1),
  type: z.literal('toggle'),
  label: z.string().min(1),
  helpText: z.string().optional(),
  required: z.boolean().optional(),
  defaultValue: z.boolean().optional(),
});

export const ClarificationQuestionSchema = z.discriminatedUnion('type', [
  ClarificationSingleSelectSchema,
  ClarificationMultiSelectSchema,
  ClarificationNumberInputSchema,
  ClarificationSchedulePickerSchema,
  ClarificationToggleSchema,
]);

export type ClarificationQuestion = z.infer<typeof ClarificationQuestionSchema>;
export type ClarificationSingleSelectQuestion = z.infer<
  typeof ClarificationSingleSelectSchema
>;
export type ClarificationMultiSelectQuestion = z.infer<
  typeof ClarificationMultiSelectSchema
>;
export type ClarificationNumberInputQuestion = z.infer<
  typeof ClarificationNumberInputSchema
>;
export type ClarificationSchedulePickerQuestion = z.infer<
  typeof ClarificationSchedulePickerSchema
>;
export type ClarificationToggleQuestion = z.infer<
  typeof ClarificationToggleSchema
>;

export type ClarificationAnswerValue = string | string[] | number | boolean;
export type ClarificationAnswers = Record<string, ClarificationAnswerValue>;

export const ClarifyAutomationResponseSchema = z.object({
  questions: z.array(ClarificationQuestionSchema).min(3).max(6),
  needs_followup: z.boolean(),
  followup_hint: z.string().nullable().optional(),
  intent_summary: z.string(),
  suggested_name: z.string(),
  used_fallback: z.boolean().optional(),
});
export type ClarifyAutomationResponse = z.infer<
  typeof ClarifyAutomationResponseSchema
>;

export const AUTOMATION_EVENT_NAMES = [
  'order.paid',
  'review.created',
  'shipment.ndr',
  'claim.expiring',
  'support.escalated',
] as const;
export type AutomationEventName = (typeof AUTOMATION_EVENT_NAMES)[number];

export const AutomationTriggerSchema = z.object({
  type: z.enum(['manual', 'schedule', 'event']),
  schedule_cron: z.string().nullable().optional(),
  event_name: z.enum(AUTOMATION_EVENT_NAMES).nullable().optional(),
  timezone: z.literal('Asia/Kolkata').default('Asia/Kolkata'),
});
export type AutomationTrigger = z.infer<typeof AutomationTriggerSchema>;

export const AutomationStepSchema = z.object({
  id: z.string().min(1),
  tool: AutomationToolNameSchema,
  params: z.record(z.unknown()).default({}),
});
export type AutomationStep = z.infer<typeof AutomationStepSchema>;

export const AutomationRecipeSchema = z.object({
  version: z.literal(1).default(1),
  name: z.string().min(2),
  description: z.string().default(''),
  trigger: AutomationTriggerSchema,
  approval_mode: z.enum(['auto', 'super_admin_required']).default('auto'),
  steps: z.array(AutomationStepSchema).min(1),
});
export type AutomationRecipe = z.infer<typeof AutomationRecipeSchema>;

export const DryRunDiffRowSchema = z.object({
  id: z.string(),
  label: z.string(),
  target_table: z.string(),
  column: z.string(),
  current_value: z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.array(z.string()),
    z.null(),
  ]),
  proposed_value: z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.array(z.string()),
    z.null(),
  ]),
  skipped_reason: z.string().nullable().optional(),
});
export type DryRunDiffRow = z.infer<typeof DryRunDiffRowSchema>;

export const DryRunPreviewSchema = z.object({
  diffs: z.array(DryRunDiffRowSchema),
  plain_english_summary: z.string(),
  trigger_summary: z.string(),
  safety_floors_summary: z.string(),
  matched_count: z.number().int().nonnegative(),
  affected_count: z.number().int().nonnegative(),
  skipped_count: z.number().int().nonnegative(),
  requires_super_admin_approval: z.boolean(),
  blast_radius_exceeded: z.boolean(),
  estimated_ai_cost_usd: z.number().nonnegative(),
});
export type DryRunPreview = z.infer<typeof DryRunPreviewSchema>;

export const CompileAndDryRunResponseSchema = z.object({
  recipe: AutomationRecipeSchema,
  preview: DryRunPreviewSchema,
});
export type CompileAndDryRunResponse = z.infer<
  typeof CompileAndDryRunResponseSchema
>;

export const RunAutomationStepLogSchema = z.object({
  step_id: z.string(),
  tool: AutomationToolNameSchema,
  status: z.enum(['completed', 'skipped', 'failed']),
  matched: z.number().int().nonnegative(),
  affected: z.number().int().nonnegative(),
  duration_ms: z.number().nonnegative(),
  note: z.string().optional(),
});
export type RunAutomationStepLog = z.infer<typeof RunAutomationStepLogSchema>;

export const RunAutomationResponseSchema = z.object({
  run_id: z.string(),
  status: z.enum([
    'awaiting_approval',
    'approved',
    'rejected',
    'completed',
    'failed',
  ]),
  matched_count: z.number().int().nonnegative(),
  affected_count: z.number().int().nonnegative(),
  snapshots_written: z.number().int().nonnegative(),
  step_logs: z.array(RunAutomationStepLogSchema),
  message: z.string(),
});
export type RunAutomationResponse = z.infer<typeof RunAutomationResponseSchema>;

const VALID_STAFF_ROLES = new Set([
  'super_admin',
  'operations',
  'catalog_manager',
  'support',
]);

const DANGEROUS_SQL_PATTERNS: readonly RegExp[] = [
  /\bDROP\s+(?:TABLE|DATABASE|SCHEMA|VIEW|INDEX|FUNCTION|TRIGGER)\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bTRUNCATE(?:\s+TABLE)?\b/i,
  /\bALTER\s+TABLE\b/i,
  /;\s*(?:SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|EXEC)\b/i,
  /\bUNION\s+(?:ALL\s+)?SELECT\b/i,
  /(?:^|['";)\s])--(?:\s|$)/,
  /['";]\s*--/,
  /\/\*[\s\S]*?\*\//,
];

function matchesDangerousSqlString(text: string): boolean {
  for (const pattern of DANGEROUS_SQL_PATTERNS) {
    if (pattern.test(text)) {
      return true;
    }
  }
  return false;
}

/**
 * Recursively detects raw SQL injection fragments inside recipe payloads.
 */
export function hasDangerousSqlFragment(
  value: unknown,
  depth = 0,
  seen?: Set<object>,
): boolean {
  if (depth > 20 || value === null || value === undefined) {
    return false;
  }

  if (typeof value === 'string') {
    return matchesDangerousSqlString(value);
  }

  if (typeof value !== 'object') {
    return false;
  }

  const visited = seen ?? new Set<object>();
  if (visited.has(value)) {
    return false;
  }
  visited.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasDangerousSqlFragment(item, depth + 1, visited)) {
        return true;
      }
    }
    return false;
  }

  const record = value as Record<string, unknown>;
  for (const [key, entry] of Object.entries(record)) {
    if (matchesDangerousSqlString(key)) {
      return true;
    }
    if (hasDangerousSqlFragment(entry, depth + 1, visited)) {
      return true;
    }
  }

  return false;
}

function isFiveFieldCron(cron: string): boolean {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) {
    return false;
  }
  return parts.every((part) => /^[0-9*,/-]+$/.test(part));
}

/**
 * Validates an automation recipe against the canonical Zod schema, allowlisted tool
 * registry, staff RBAC parity, and SQL fragment guards.
 */
export function validateRecipeSafety(
  recipeRaw: unknown,
  actorRole: string,
): { valid: boolean; recipe?: AutomationRecipe; errors: string[] } {
  const errors: string[] = [];

  if (!VALID_STAFF_ROLES.has(actorRole)) {
    errors.push(`Role "${actorRole || 'unknown'}" is not authorized for admin automations.`);
  }

  if (hasDangerousSqlFragment(recipeRaw)) {
    errors.push('Recipe contains prohibited SQL fragment.');
  }

  const parsed = AutomationRecipeSchema.safeParse(recipeRaw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'recipe';
      errors.push(`${path}: ${issue.message}`);
    }
    return { valid: false, errors };
  }

  const recipe = parsed.data;

  if (recipe.trigger.type === 'schedule') {
    const cron = recipe.trigger.schedule_cron?.trim() ?? '';
    if (!cron || !isFiveFieldCron(cron)) {
      errors.push('Schedule trigger requires a valid 5-field IST cron expression.');
    }
  }

  if (recipe.trigger.type === 'event' && !recipe.trigger.event_name) {
    errors.push('Event trigger requires a valid event_name.');
  }

  if (VALID_STAFF_ROLES.has(actorRole)) {
    for (const step of recipe.steps) {
      const meta = AUTOMATION_TOOL_REGISTRY_META[step.tool];
      const allowed =
        actorRole === 'super_admin' ||
        meta.requiredRole === 'any_staff' ||
        meta.requiredRole === actorRole;

      if (!allowed) {
        errors.push(
          `Role "${actorRole}" lacks permission for tool "${step.tool}" (requires ${meta.requiredRole}).`,
        );
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, recipe, errors: [] };
}

/**
 * Enforces the > 50 row blast-radius guard and Super Admin approval requirement.
 */
export function evaluateBlastRadiusGuard(
  affectedCount: number,
  actorRole: string,
  approvalMode: 'auto' | 'super_admin_required',
  alreadyApproved = false,
): {
  requiresApproval: boolean;
  blastRadiusExceeded: boolean;
  reason: string | null;
} {
  const safeAffected = Number.isFinite(affectedCount) ? Math.max(0, affectedCount) : 0;
  const blastRadiusExceeded = safeAffected > 50;
  const isSuperAdminConfirmed = alreadyApproved && actorRole === 'super_admin';

  if (blastRadiusExceeded && !isSuperAdminConfirmed) {
    return {
      requiresApproval: true,
      blastRadiusExceeded: true,
      reason: `Blast-radius guard: ${safeAffected} affected rows exceed the 50-row safety limit and require Super Admin approval.`,
    };
  }

  if (approvalMode === 'super_admin_required' && !isSuperAdminConfirmed) {
    return {
      requiresApproval: true,
      blastRadiusExceeded,
      reason: 'Recipe approval_mode requires Super Admin confirmation before execution.',
    };
  }

  return {
    requiresApproval: false,
    blastRadiusExceeded,
    reason: null,
  };
}

export interface PriceAdjustmentSimulationInputItem {
  id: string;
  label: string;
  price: number;
}

export interface PriceAdjustmentSnapshot {
  target_table: 'product_variants';
  target_id: string;
  before_state: { price: number };
  after_state: { price: number };
}

export interface PriceAdjustmentSimulationResult {
  diffs: DryRunDiffRow[];
  affectedCount: number;
  skippedCount: number;
  avgDeltaInr: number;
  snapshots: PriceAdjustmentSnapshot[];
}

/**
 * Pure dry-run simulator for variant price adjustments strictly respecting minPriceFloorInr.
 */
export function simulatePriceAdjustmentWithFloor(
  items: PriceAdjustmentSimulationInputItem[],
  adjustmentType: 'percent_decrease' | 'percent_increase' | 'flat_decrease',
  amount: number,
  minPriceFloorInr: number,
): PriceAdjustmentSimulationResult {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const safeFloor = Number.isFinite(minPriceFloorInr)
    ? Math.max(0, minPriceFloorInr)
    : 0;

  const diffs: DryRunDiffRow[] = [];
  const snapshots: PriceAdjustmentSnapshot[] = [];
  let affectedCount = 0;
  let skippedCount = 0;
  let totalDelta = 0;

  for (const item of items) {
    const currentPrice = Number.isFinite(item.price) ? Math.max(0, item.price) : 0;

    let candidatePrice = currentPrice;
    if (adjustmentType === 'percent_decrease') {
      candidatePrice = Math.round(currentPrice * (1 - safeAmount / 100));
    } else if (adjustmentType === 'percent_increase') {
      candidatePrice = Math.round(currentPrice * (1 + safeAmount / 100));
    } else {
      candidatePrice = Math.round(currentPrice - safeAmount);
    }

    const breachesFloor =
      adjustmentType !== 'percent_increase' &&
      (currentPrice <= safeFloor || candidatePrice < safeFloor);

    if (breachesFloor || candidatePrice <= 0) {
      skippedCount += 1;
      diffs.push({
        id: item.id,
        label: item.label,
        target_table: 'product_variants',
        column: 'price',
        current_value: currentPrice,
        proposed_value: currentPrice,
        skipped_reason: `Skipped: would fall below ₹${safeFloor} minimum price floor`,
      });
      continue;
    }

    if (candidatePrice === currentPrice) {
      skippedCount += 1;
      diffs.push({
        id: item.id,
        label: item.label,
        target_table: 'product_variants',
        column: 'price',
        current_value: currentPrice,
        proposed_value: currentPrice,
        skipped_reason: 'No price change',
      });
      continue;
    }

    affectedCount += 1;
    totalDelta += Math.abs(currentPrice - candidatePrice);

    diffs.push({
      id: item.id,
      label: item.label,
      target_table: 'product_variants',
      column: 'price',
      current_value: currentPrice,
      proposed_value: candidatePrice,
      skipped_reason: null,
    });

    snapshots.push({
      target_table: 'product_variants',
      target_id: item.id,
      before_state: { price: currentPrice },
      after_state: { price: candidatePrice },
    });
  }

  return {
    diffs,
    affectedCount,
    skippedCount,
    avgDeltaInr: affectedCount > 0 ? Math.round(totalDelta / affectedCount) : 0,
    snapshots,
  };
}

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

function formatIstTime(hour24: number, minute: number): string {
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minutePadded = String(minute).padStart(2, '0');
  return `${hour12}:${minutePadded} ${period}`;
}

/**
 * Converts a 5-field cron expression into a human-readable IST schedule label.
 * Example: "0 21 * * *" -> "Daily at 9:00 PM IST"
 */
export function describeIstCron(cron: string): string {
  const trimmed = cron.trim();
  if (!trimmed) {
    return 'No schedule selected';
  }

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) {
    return 'Invalid cron schedule (expected 5 fields)';
  }

  const [minPart, hourPart, domPart, monthPart, dowPart] = parts as [
    string,
    string,
    string,
    string,
    string,
  ];

  if (!isFiveFieldCron(trimmed)) {
    return 'Invalid cron schedule';
  }

  if (
    minPart.startsWith('*/') &&
    hourPart === '*' &&
    domPart === '*' &&
    monthPart === '*' &&
    dowPart === '*'
  ) {
    const interval = Number(minPart.slice(2));
    if (Number.isInteger(interval) && interval > 0 && interval <= 59) {
      return interval === 1
        ? 'Every minute (IST)'
        : `Every ${interval} minutes (IST)`;
    }
  }

  if (
    (minPart === '0' || minPart === '*') &&
    hourPart === '*' &&
    domPart === '*' &&
    monthPart === '*' &&
    dowPart === '*'
  ) {
    return 'Every hour (IST)';
  }

  if (
    minPart === '0' &&
    hourPart.startsWith('*/') &&
    domPart === '*' &&
    monthPart === '*' &&
    dowPart === '*'
  ) {
    const interval = Number(hourPart.slice(2));
    if (Number.isInteger(interval) && interval > 0 && interval <= 23) {
      return interval === 1
        ? 'Every hour (IST)'
        : `Every ${interval} hours (IST)`;
    }
  }

  const minute = Number(minPart);
  const hour = Number(hourPart);
  const validTime =
    /^\d+$/.test(minPart) &&
    /^\d+$/.test(hourPart) &&
    Number.isInteger(minute) &&
    Number.isInteger(hour) &&
    minute >= 0 &&
    minute <= 59 &&
    hour >= 0 &&
    hour <= 23;

  if (validTime && monthPart === '*') {
    const timeLabel = formatIstTime(hour, minute);

    if (domPart === '*') {
      if (dowPart === '*') {
        return `Daily at ${timeLabel} IST`;
      }
      if (dowPart === '0,6' || dowPart === '6,0') {
        return `Weekends at ${timeLabel} IST`;
      }
      if (dowPart === '1-5') {
        return `Weekdays at ${timeLabel} IST`;
      }
      if (/^[0-7]$/.test(dowPart)) {
        const dayName = WEEKDAY_PLURALS[Number(dowPart)] ?? 'Scheduled day';
        return `${dayName} at ${timeLabel} IST`;
      }
      if (/^[0-7](?:,[0-7])+$/.test(dowPart)) {
        const labels = dowPart
          .split(',')
          .map((d) => WEEKDAY_SHORT[Number(d)] ?? d);
        return `Every ${labels.join(', ')} at ${timeLabel} IST`;
      }
    }

    if (/^\d+$/.test(domPart) && dowPart === '*') {
      return `Monthly on day ${domPart} at ${timeLabel} IST`;
    }
  }

  return `Custom schedule (${trimmed}) · IST`;
}
