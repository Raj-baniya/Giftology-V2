import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTOMATION_TOOL_NAMES,
  ClarificationQuestionSchema,
  ClarifyAutomationResponseSchema,
  describeIstCron,
  evaluateBlastRadiusGuard,
  hasDangerousSqlFragment,
  simulatePriceAdjustmentWithFloor,
  validateRecipeSafety,
} from '../features/admin/automations/lib/automationSchemas.ts';

describe('Phase 5C Allowlisted Tool Registry & RBAC Parity', () => {
  it('exposes all 29 canonical tools and accepts valid RBAC-matched recipes', () => {
    assert.equal(AUTOMATION_TOOL_NAMES.length, 29);

    const validRecipe = {
      version: 1,
      name: 'Weekend Slow-Mover Discount',
      description: 'Apply 10% weekend discount above ₹450 floor',
      trigger: {
        type: 'schedule',
        schedule_cron: '0 10 * * 0,6',
        timezone: 'Asia/Kolkata',
      },
      approval_mode: 'auto',
      steps: [
        {
          id: 'step-query',
          tool: 'query_variants_by_sales_or_price',
          params: { max_sales_30d: 3 },
        },
        {
          id: 'step-adjust',
          tool: 'adjust_variant_prices',
          params: { adjustment_type: 'percent_decrease', amount: 10, min_price_floor: 450 },
        },
      ],
    };

    const result = validateRecipeSafety(validRecipe, 'catalog_manager');
    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
    assert.ok(result.recipe);
  });

  it('rejects unregistered tools, raw SQL fragments, and cross-role RBAC violations', () => {
    const unknownToolRecipe = {
      version: 1,
      name: 'Unsafe Tool Attempt',
      trigger: { type: 'manual', timezone: 'Asia/Kolkata' },
      approval_mode: 'auto',
      steps: [{ id: 's1', tool: 'execute_raw_sql', params: { sql: 'SELECT 1' } }],
    };
    const unknownRes = validateRecipeSafety(unknownToolRecipe, 'super_admin');
    assert.equal(unknownRes.valid, false);
    assert.ok(unknownRes.errors.length > 0);

    const sqlInjectionRecipe = {
      version: 1,
      name: 'Gift Tag Sync; DROP TABLE products;',
      trigger: { type: 'manual', timezone: 'Asia/Kolkata' },
      approval_mode: 'auto',
      steps: [
        {
          id: 's1',
          tool: 'query_products',
          params: { search: 'mug DELETE FROM orders --' },
        },
      ],
    };
    assert.equal(hasDangerousSqlFragment(sqlInjectionRecipe), true);
    const sqlRes = validateRecipeSafety(sqlInjectionRecipe, 'super_admin');
    assert.equal(sqlRes.valid, false);
    assert.ok(sqlRes.errors.some((e) => /SQL fragment/i.test(e)));

    // catalog_manager must NOT run support/loyalty/order tools
    const rbacDeniedRecipe = {
      version: 1,
      name: 'Unauthorized Loyalty Grant',
      trigger: { type: 'manual', timezone: 'Asia/Kolkata' },
      approval_mode: 'auto',
      steps: [
        { id: 's1', tool: 'award_loyalty_points', params: { delta: 100, reason: 'promo' } },
      ],
    };
    const rbacRes = validateRecipeSafety(rbacDeniedRecipe, 'catalog_manager');
    assert.equal(rbacRes.valid, false);
    assert.ok(rbacRes.errors.some((e) => /lacks permission/i.test(e)));
  });
});

describe('Phase 5C Blast-Radius Circuit Breaker (>50 rows)', () => {
  it('permits <= 50 rows in auto mode and halts 51+ rows until super_admin confirms', () => {
    const safe50 = evaluateBlastRadiusGuard(50, 'catalog_manager', 'auto', false);
    assert.equal(safe50.requiresApproval, false);
    assert.equal(safe50.blastRadiusExceeded, false);
    assert.equal(safe50.reason, null);

    const halt51 = evaluateBlastRadiusGuard(51, 'catalog_manager', 'auto', false);
    assert.equal(halt51.requiresApproval, true);
    assert.equal(halt51.blastRadiusExceeded, true);
    assert.ok(halt51.reason && /50-row safety limit/.test(halt51.reason));

    // Even super_admin triggers pause initially until explicit approval flag is passed
    const unconfirmedSuper = evaluateBlastRadiusGuard(51, 'super_admin', 'auto', false);
    assert.equal(unconfirmedSuper.requiresApproval, true);

    const confirmedSuper = evaluateBlastRadiusGuard(51, 'super_admin', 'auto', true);
    assert.equal(confirmedSuper.requiresApproval, false);
    assert.equal(confirmedSuper.blastRadiusExceeded, true);

    // Non-super_admin cannot bypass even with alreadyApproved flag
    const forgedApproval = evaluateBlastRadiusGuard(51, 'operations', 'auto', true);
    assert.equal(forgedApproval.requiresApproval, true);
  });
});

describe('Phase 5C Price Floor & Snapshot Rollback Pairs', () => {
  it('enforces minPriceFloorInr and emits valid before_state/after_state snapshot pairs', () => {
    const sim = simulatePriceAdjustmentWithFloor(
      [
        { id: 'var-1', label: 'Ceramic Mug · Rose', price: 600 },
        { id: 'var-2', label: 'Mini Candle · Vanilla', price: 500 },
        { id: 'var-3', label: 'Gift Tag Pack', price: 420 },
      ],
      'percent_decrease',
      20,
      450,
    );

    // 600 -> 480 (OK), 500 -> 400 (skipped < 450), 420 (skipped <= 450)
    assert.equal(sim.affectedCount, 1);
    assert.equal(sim.skippedCount, 2);
    assert.equal(sim.avgDeltaInr, 120);
    assert.equal(sim.snapshots.length, 1);
    assert.deepEqual(sim.snapshots[0], {
      target_table: 'product_variants',
      target_id: 'var-1',
      before_state: { price: 600 },
      after_state: { price: 480 },
    });
    assert.ok(
      sim.diffs[1]?.skipped_reason && /450/.test(sim.diffs[1].skipped_reason),
    );
  });
});

describe('Phase 5C Clarification Schemas & IST Schedule Formatting', () => {
  it('validates all 5 clarification question widgets and IST cron descriptions', () => {
    const questions = [
      {
        id: 'mode',
        type: 'single_select',
        label: 'Execution cadence',
        options: [
          { value: 'manual', label: 'Run once now' },
          { value: 'schedule', label: 'Recurring IST schedule' },
        ],
        defaultValue: 'schedule',
      },
      {
        id: 'collections',
        type: 'multi_select',
        label: 'Target collections',
        options: [
          { value: 'birthday', label: 'Birthday' },
          { value: 'anniversary', label: 'Anniversary' },
        ],
        defaultValue: ['birthday'],
      },
      {
        id: 'floor',
        type: 'number_input',
        label: 'Minimum price floor',
        unit: '₹',
        min: 100,
        max: 5000,
        defaultValue: 450,
      },
      {
        id: 'cron',
        type: 'schedule_picker',
        label: 'IST Schedule',
        timezone: 'Asia/Kolkata',
        defaultValue: '0 21 * * *',
      },
      {
        id: 'require_approval',
        type: 'toggle',
        label: 'Require Super Admin approval',
        defaultValue: true,
      },
    ];

    for (const q of questions) {
      const parsed = ClarificationQuestionSchema.safeParse(q);
      assert.equal(parsed.success, true, `Failed on widget type ${q.type}`);
    }

    const fullResp = ClarifyAutomationResponseSchema.safeParse({
      questions,
      needs_followup: false,
      followup_hint: null,
      intent_summary: 'Schedule daily digest and tag check',
      suggested_name: 'Daily Digest & Tag Sync',
      used_fallback: true,
    });
    assert.equal(fullResp.success, true);

    assert.equal(describeIstCron('0 21 * * *'), 'Daily at 9:00 PM IST');
    assert.equal(describeIstCron('0 10 * * 0,6'), 'Weekends at 10:00 AM IST');
    assert.equal(describeIstCron('*/5 * * * *'), 'Every 5 minutes (IST)');
  });
});
