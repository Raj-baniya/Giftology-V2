import { z } from 'npm:zod@3.24.2';

export const STAFF_ROLES = ['super_admin', 'operations', 'catalog_manager', 'support'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export type ToolDomain = 'catalog' | 'pricing' | 'orders' | 'support' | 'reports';
export type ToolOperation = 'query' | 'write' | 'ai_write' | 'notify';

export interface AutomationToolDefinition<TSchema extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  domain: ToolDomain;
  operation: ToolOperation;
  reversible: boolean;
  allowedRoles: readonly StaffRole[];
  description: string;
  paramsSchema: TSchema;
}

const uuidArraySchema = z.array(z.string().uuid()).max(500).optional();
const stepRefSchema = z.string().trim().min(1).max(64).optional();

export const AUTOMATION_TOOL_REGISTRY = {
  // ---------------------------------------------------------------------------
  // 1. Catalog & Discovery (8 tools)
  // ---------------------------------------------------------------------------
  query_products: {
    name: 'query_products',
    domain: 'catalog',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'catalog_manager', 'support'],
    description:
      'Query products by status, category, collection, missing SEO, missing gift tags, or age.',
    paramsSchema: z.object({
      status: z.enum(['draft', 'active', 'archived']).optional(),
      category_slug: z.string().trim().min(1).max(120).optional(),
      collection_slug: z.string().trim().min(1).max(120).optional(),
      missing_seo: z.boolean().optional(),
      missing_tags: z.boolean().optional(),
      is_featured: z.boolean().optional(),
      is_personalizable: z.boolean().optional(),
      is_hamper_eligible: z.boolean().optional(),
      search: z.string().trim().min(1).max(160).optional(),
      created_before_days: z.number().int().min(1).max(3650).optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
  },

  update_product_fields: {
    name: 'update_product_fields',
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager'],
    description:
      'Safely update allowlisted merchandising fields on matched products with snapshot rollback.',
    paramsSchema: z
      .object({
        product_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        fields: z
          .object({
            status: z.enum(['draft', 'active', 'archived']).optional(),
            is_featured: z.boolean().optional(),
            is_personalizable: z.boolean().optional(),
            is_hamper_eligible: z.boolean().optional(),
            delivery_sla_days: z.number().int().min(0).max(60).optional(),
            same_day_eligible: z.boolean().optional(),
            seo_title: z.string().trim().min(1).max(160).optional(),
            seo_description: z.string().trim().min(1).max(320).optional(),
            short_description: z.string().trim().min(1).max(500).optional(),
          })
          .refine((obj) => Object.keys(obj).length > 0, {
            message: 'At least one updatable product field is required.',
          }),
      })
      .refine((v) => (v.product_ids && v.product_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide product_ids or use_matched_from_step.',
      }),
  },

  toggle_variant_availability: {
    name: 'toggle_variant_availability',
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager', 'operations'],
    description:
      'Toggle product_variants.is_available (Always-Available policy: never requires stock_quantity).',
    paramsSchema: z
      .object({
        variant_ids: uuidArraySchema,
        product_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        is_available: z.boolean(),
      })
      .refine(
        (v) =>
          (v.variant_ids && v.variant_ids.length > 0) ||
          (v.product_ids && v.product_ids.length > 0) ||
          Boolean(v.use_matched_from_step),
        {
          message: 'Provide variant_ids, product_ids, or use_matched_from_step.',
        },
      ),
  },

  assign_gift_tags: {
    name: 'assign_gift_tags',
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager'],
    description: 'Attach existing live gift_tags slugs to products for Gift Finder discovery.',
    paramsSchema: z
      .object({
        product_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        tag_slugs: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
        relevance_weight: z.number().int().min(1).max(100).default(7),
      })
      .refine((v) => (v.product_ids && v.product_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide product_ids or use_matched_from_step.',
      }),
  },

  add_to_collection: {
    name: 'add_to_collection',
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager'],
    description: 'Add matched products into an existing curated collection.',
    paramsSchema: z
      .object({
        collection_slug: z.string().trim().min(1).max(120),
        product_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        sort_order: z.number().int().min(0).max(10000).default(0),
      })
      .refine((v) => (v.product_ids && v.product_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide product_ids or use_matched_from_step.',
      }),
  },

  remove_from_collection: {
    name: 'remove_from_collection',
    domain: 'catalog',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager'],
    description: 'Remove matched products from an existing curated collection.',
    paramsSchema: z
      .object({
        collection_slug: z.string().trim().min(1).max(120),
        product_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
      })
      .refine((v) => (v.product_ids && v.product_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide product_ids or use_matched_from_step.',
      }),
  },

  generate_seo_and_tags_ai: {
    name: 'generate_seo_and_tags_ai',
    domain: 'catalog',
    operation: 'ai_write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager'],
    description:
      'FinOps-gated AI enrichment of SEO title, meta description, and gift_tags from live taxonomy.',
    paramsSchema: z
      .object({
        product_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        overwrite_existing: z.boolean().default(false),
        max_items: z.number().int().min(1).max(50).default(20),
      })
      .refine((v) => (v.product_ids && v.product_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide product_ids or use_matched_from_step.',
      }),
  },

  trigger_product_intake_job: {
    name: 'trigger_product_intake_job',
    domain: 'catalog',
    operation: 'write',
    reversible: false,
    allowedRoles: ['super_admin', 'catalog_manager'],
    description: 'Queue a new AI Product Studio intake job for studio photo processing.',
    paramsSchema: z.object({
      processing_mode: z.enum(['free_local', 'ai_editorial', 'keep_original']).default('free_local'),
      backdrop_preset: z.string().trim().min(1).max(80).default('warm_alabaster'),
      raw_storage_paths: z.array(z.string().trim().min(1).max(400)).max(50).default([]),
      notes: z.string().trim().max(400).optional(),
    }),
  },

  // ---------------------------------------------------------------------------
  // 2. Pricing & Promos (4 tools)
  // ---------------------------------------------------------------------------
  query_variants_by_sales_or_price: {
    name: 'query_variants_by_sales_or_price',
    domain: 'pricing',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'catalog_manager', 'operations'],
    description:
      'Find product variants filtered by price range, collection/category, availability, or slow-mover sales velocity.',
    paramsSchema: z.object({
      min_price: z.number().finite().min(0).optional(),
      max_price: z.number().finite().min(0).optional(),
      category_slug: z.string().trim().min(1).max(120).optional(),
      collection_slug: z.string().trim().min(1).max(120).optional(),
      slow_mover_days: z.number().int().min(1).max(365).optional(),
      max_units_sold: z.number().int().min(0).max(10000).optional(),
      is_available: z.boolean().optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
  },

  adjust_variant_prices: {
    name: 'adjust_variant_prices',
    domain: 'pricing',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager'],
    description:
      'Adjust variant prices by percentage or flat INR while strictly enforcing min_price_floor >= 1 INR.',
    paramsSchema: z
      .object({
        variant_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        adjustment_type: z.enum(['percentage', 'flat_inr']),
        adjustment_value: z.number().finite().min(-50000).max(50000),
        min_price_floor: z
          .number()
          .finite()
          .min(1, 'min_price_floor must be at least ₹1 INR.'),
        set_compare_at_to_previous: z.boolean().default(true),
      })
      .refine((v) => (v.variant_ids && v.variant_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide variant_ids or use_matched_from_step.',
      })
      .refine(
        (v) => v.adjustment_type !== 'percentage' || (v.adjustment_value >= -90 && v.adjustment_value <= 500),
        {
          message: 'Percentage adjustment must be between -90% and +500%.',
        },
      ),
  },

  revert_price_snapshot: {
    name: 'revert_price_snapshot',
    domain: 'pricing',
    operation: 'write',
    reversible: false,
    allowedRoles: ['super_admin'],
    description: 'Restore variant prices from a previously recorded automation run snapshot.',
    paramsSchema: z.object({
      run_id: z.string().uuid(),
    }),
  },

  create_or_toggle_coupon: {
    name: 'create_or_toggle_coupon',
    domain: 'pricing',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'operations'],
    description: 'Create, upsert, activate, or deactivate a promotional coupon code.',
    paramsSchema: z.object({
      code: z
        .string()
        .trim()
        .min(3)
        .max(40)
        .transform((s) => s.toUpperCase()),
      action: z.enum(['create', 'activate', 'deactivate', 'upsert']),
      discount_type: z.enum(['percentage', 'flat', 'free_shipping']).optional(),
      discount_value: z.number().finite().positive().max(100000).optional(),
      min_order_amount: z.number().finite().min(0).max(500000).optional(),
      max_discount_amount: z.number().finite().positive().max(500000).nullable().optional(),
      usage_limit: z.number().int().positive().max(1000000).nullable().optional(),
      expires_in_days: z.number().int().min(1).max(365).optional(),
    }),
  },

  // ---------------------------------------------------------------------------
  // 3. Orders & Fulfilment (4 tools)
  // ---------------------------------------------------------------------------
  query_orders: {
    name: 'query_orders',
    domain: 'orders',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'support'],
    description:
      'Query orders by status, fulfillment_status, personalization proof_status, gift flags, or age.',
    paramsSchema: z.object({
      status: z
        .array(
          z.enum([
            'pending_payment',
            'paid',
            'processing_fulfillment',
            'ready_to_pack',
            'dispatched',
            'delivered',
            'cancelled',
            'refunded',
            'expired',
          ]),
        )
        .max(10)
        .optional(),
      fulfillment_status: z
        .array(
          z.enum([
            'pending',
            'awaiting_claim',
            'proof_review',
            'ready_to_pack',
            'dispatched',
            'ndr',
            'delivered',
            'returned',
          ]),
        )
        .max(10)
        .optional(),
      proof_status: z.enum(['pending', 'approved', 'needs_revision']).optional(),
      is_gift: z.boolean().optional(),
      older_than_hours: z.number().int().min(1).max(8760).optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
  },

  tag_order: {
    name: 'tag_order',
    domain: 'orders',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'operations', 'support'],
    description: 'Append an operational tag/note marker onto matched orders.',
    paramsSchema: z
      .object({
        order_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        tag: z.string().trim().min(1).max(80),
        note: z.string().trim().max(300).optional(),
      })
      .refine((v) => (v.order_ids && v.order_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide order_ids or use_matched_from_step.',
      }),
  },

  send_proof_reminder_to_customer: {
    name: 'send_proof_reminder_to_customer',
    domain: 'orders',
    operation: 'notify',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'support'],
    description:
      'Queue a personalization proof review reminder notification for customers on matched orders.',
    paramsSchema: z
      .object({
        order_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        channel: z.enum(['in_app', 'email', 'whatsapp']).default('in_app'),
        message_template: z.string().trim().max(500).optional(),
      })
      .refine((v) => (v.order_ids && v.order_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide order_ids or use_matched_from_step.',
      }),
  },

  escalate_ndr_alert: {
    name: 'escalate_ndr_alert',
    domain: 'orders',
    operation: 'notify',
    reversible: false,
    allowedRoles: ['super_admin', 'operations'],
    description: 'Escalate Non-Delivery Report (NDR) orders to operations staff & Telegram.',
    paramsSchema: z
      .object({
        order_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        notify_telegram: z.boolean().default(true),
        note: z.string().trim().max(400).optional(),
      })
      .refine((v) => (v.order_ids && v.order_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide order_ids or use_matched_from_step.',
      }),
  },

  // ---------------------------------------------------------------------------
  // 4. Support & Reviews (7 tools)
  // ---------------------------------------------------------------------------
  query_open_support_escalations: {
    name: 'query_open_support_escalations',
    domain: 'support',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'support'],
    description: 'Query open customer support conversations awaiting owner or team response.',
    paramsSchema: z.object({
      status: z.array(z.enum(['ai_handling', 'awaiting_owner', 'owner_replied'])).max(3).optional(),
      older_than_minutes: z.number().int().min(1).max(43200).optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
  },

  query_pending_reviews: {
    name: 'query_pending_reviews',
    domain: 'support',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'catalog_manager', 'support'],
    description: 'Query customer product reviews by moderation status, rating, or verified purchase.',
    paramsSchema: z.object({
      moderation_status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
      min_rating: z.number().int().min(1).max(5).optional(),
      max_rating: z.number().int().min(1).max(5).optional(),
      is_verified_purchase: z.boolean().optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
  },

  query_top_customers: {
    name: 'query_top_customers',
    domain: 'support',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'operations'],
    description: 'Identify top gifting customers by order count and spend over a lookback window.',
    paramsSchema: z.object({
      min_orders: z.number().int().min(1).max(500).default(2),
      min_total_spend: z.number().finite().min(0).max(10000000).default(0),
      lookback_days: z.number().int().min(1).max(730).default(90),
      limit: z.number().int().min(1).max(200).default(50),
    }),
  },

  send_support_sla_reminder: {
    name: 'send_support_sla_reminder',
    domain: 'support',
    operation: 'notify',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'support'],
    description: 'Notify support/operations staff when escalated tickets exceed SLA.',
    paramsSchema: z
      .object({
        conversation_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        sla_minutes: z.number().int().min(5).max(10080).default(60),
        notify_telegram: z.boolean().default(true),
      })
      .refine(
        (v) => (v.conversation_ids && v.conversation_ids.length > 0) || Boolean(v.use_matched_from_step),
        {
          message: 'Provide conversation_ids or use_matched_from_step.',
        },
      ),
  },

  flag_spam_reviews: {
    name: 'flag_spam_reviews',
    domain: 'support',
    operation: 'write',
    reversible: true,
    allowedRoles: ['super_admin', 'catalog_manager', 'support'],
    description: 'Mark matched suspicious or spam reviews as rejected with snapshot rollback.',
    paramsSchema: z
      .object({
        review_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        moderation_status: z.enum(['rejected']).default('rejected'),
        reason: z.string().trim().max(240).optional(),
      })
      .refine((v) => (v.review_ids && v.review_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide review_ids or use_matched_from_step.',
      }),
  },

  draft_review_reply: {
    name: 'draft_review_reply',
    domain: 'support',
    operation: 'ai_write',
    reversible: false,
    allowedRoles: ['super_admin', 'catalog_manager', 'support'],
    description: 'FinOps-gated AI generation of editorial replies for matched customer reviews.',
    paramsSchema: z
      .object({
        review_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        tone: z.enum(['warm_editorial', 'apologetic', 'grateful']).default('warm_editorial'),
        max_items: z.number().int().min(1).max(50).default(20),
      })
      .refine((v) => (v.review_ids && v.review_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide review_ids or use_matched_from_step.',
      }),
  },

  award_loyalty_points: {
    name: 'award_loyalty_points',
    domain: 'support',
    operation: 'write',
    reversible: false,
    allowedRoles: ['super_admin', 'operations'],
    description: 'Credit or adjust customer loyalty points with immutable ledger entries.',
    paramsSchema: z
      .object({
        user_ids: uuidArraySchema,
        use_matched_from_step: stepRefSchema,
        points_delta: z
          .number()
          .int()
          .min(-5000)
          .max(5000)
          .refine((n) => n !== 0, { message: 'points_delta must be non-zero.' }),
        reason: z.string().trim().min(3).max(200),
      })
      .refine((v) => (v.user_ids && v.user_ids.length > 0) || Boolean(v.use_matched_from_step), {
        message: 'Provide user_ids or use_matched_from_step.',
      }),
  },

  // ---------------------------------------------------------------------------
  // 5. Reports & Alerts (6 tools)
  // ---------------------------------------------------------------------------
  aggregate_sales_kpis: {
    name: 'aggregate_sales_kpis',
    domain: 'reports',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'catalog_manager', 'support'],
    description: 'Compute IST-aligned sales revenue, orders, AOV, refunds, and top products KPIs.',
    paramsSchema: z.object({
      days: z.number().int().min(1).max(365).default(1),
      include_top_products: z.boolean().default(true),
    }),
  },

  aggregate_gift_finder_funnel: {
    name: 'aggregate_gift_finder_funnel',
    domain: 'reports',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'catalog_manager'],
    description: 'Aggregate Gift Finder tag-attributed order volume, conversion rate, and top occasions.',
    paramsSchema: z.object({
      days: z.number().int().min(1).max(365).default(7),
    }),
  },

  aggregate_support_metrics: {
    name: 'aggregate_support_metrics',
    domain: 'reports',
    operation: 'query',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'support'],
    description: 'Aggregate support ticket volume by status, pending escalations, and SLA health.',
    paramsSchema: z.object({
      days: z.number().int().min(1).max(365).default(7),
    }),
  },

  send_admin_notification: {
    name: 'send_admin_notification',
    domain: 'reports',
    operation: 'notify',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'catalog_manager', 'support'],
    description: 'Deliver an in-app notification to selected admin staff roles.',
    paramsSchema: z.object({
      title: z.string().trim().min(2).max(160),
      body: z.string().trim().max(1500).optional(),
      include_previous_summary: z.boolean().default(true),
      target_roles: z.array(z.enum(STAFF_ROLES)).min(1).max(4).optional(),
      link_url: z.string().trim().max(300).optional(),
    }),
  },

  send_telegram_summary: {
    name: 'send_telegram_summary',
    domain: 'reports',
    operation: 'notify',
    reversible: false,
    allowedRoles: ['super_admin', 'operations', 'catalog_manager', 'support'],
    description: 'Dispatch an executive summary message to authorized Telegram admin chats.',
    paramsSchema: z.object({
      title: z.string().trim().min(2).max(160),
      include_previous_summary: z.boolean().default(true),
      custom_message: z.string().trim().max(2000).optional(),
    }),
  },

  send_email_digest: {
    name: 'send_email_digest',
    domain: 'reports',
    operation: 'notify',
    reversible: false,
    allowedRoles: ['super_admin', 'operations'],
    description: 'Queue/deliver an operations digest summary for staff email recipients.',
    paramsSchema: z.object({
      recipient_emails: z.array(z.string().email()).max(20).optional(),
      subject: z.string().trim().min(2).max(200),
      include_previous_summary: z.boolean().default(true),
      custom_body: z.string().trim().max(4000).optional(),
    }),
  },
} as const satisfies Record<string, AutomationToolDefinition>;

export type AutomationToolName = keyof typeof AUTOMATION_TOOL_REGISTRY;

export const ALLOWLISTED_TOOL_NAMES = Object.keys(
  AUTOMATION_TOOL_REGISTRY,
) as readonly AutomationToolName[];

export function isAllowlistedTool(name: string): name is AutomationToolName {
  return Object.prototype.hasOwnProperty.call(AUTOMATION_TOOL_REGISTRY, name);
}

export function getAutomationToolDefinition(name: string): AutomationToolDefinition | null {
  if (!isAllowlistedTool(name)) {
    return null;
  }
  return AUTOMATION_TOOL_REGISTRY[name];
}

export const AutomationTriggerSchema = z.object({
  type: z.enum(['manual', 'schedule', 'event']),
  schedule_cron: z.string().trim().min(5).max(100).optional().nullable(),
  event_name: z.string().trim().min(1).max(120).optional().nullable(),
  timezone: z.literal('Asia/Kolkata').default('Asia/Kolkata'),
});

export const AutomationStepSchema = z.object({
  id: z.string().trim().min(1).max(64),
  tool: z.string().trim().min(1),
  params: z.record(z.unknown()).default({}),
});

export const AutomationRecipeSchema = z.object({
  version: z.literal(1),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(600).default(''),
  trigger: AutomationTriggerSchema,
  approval_mode: z.enum(['auto', 'super_admin_required']).default('auto'),
  steps: z.array(AutomationStepSchema).min(1).max(12),
});

export type AutomationTrigger = z.infer<typeof AutomationTriggerSchema>;
export type AutomationStep = z.infer<typeof AutomationStepSchema>;
export type AutomationRecipe = z.infer<typeof AutomationRecipeSchema>;
