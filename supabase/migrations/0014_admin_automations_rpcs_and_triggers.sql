-- =============================================================================
-- Giftology 2.0 — 0014: Admin Automations Scheduling, Transactional Rollback,
--                       and Lightweight Event Trigger Queue (Phase 5C)
-- Security: SECURITY DEFINER with search_path = public, strict is_admin() /
--           role checks, ZERO dynamic SQL (EXECUTE), immutable audit logging.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schema Extensions on admin_automations & admin_automation_runs
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_automations
  ADD COLUMN IF NOT EXISTS next_run_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approval_mode TEXT NOT NULL DEFAULT 'auto';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'admin_automations_approval_mode_check'
  ) THEN
    ALTER TABLE public.admin_automations
      ADD CONSTRAINT admin_automations_approval_mode_check
      CHECK (approval_mode IN ('auto', 'super_admin_required'));
  END IF;
END $$;

ALTER TABLE public.admin_automation_runs
  ADD COLUMN IF NOT EXISTS step_logs JSONB NOT NULL DEFAULT '[]'::jsonb;

-- -----------------------------------------------------------------------------
-- 2. Scheduler & Event-Trigger Indexes
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_admin_automations_schedule_due
  ON public.admin_automations (status, trigger_type, next_run_at);

CREATE INDEX IF NOT EXISTS idx_admin_automations_active_event
  ON public.admin_automations (event_name)
  WHERE status = 'active' AND trigger_type = 'event';

-- -----------------------------------------------------------------------------
-- 3. admin_toggle_automation(p_automation_id, p_is_active)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_toggle_automation(
  p_automation_id UUID,
  p_is_active BOOLEAN
)
RETURNS public.admin_automations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before public.admin_automations%ROWTYPE;
  v_after public.admin_automations%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF p_automation_id IS NULL THEN
    RAISE EXCEPTION 'p_automation_id is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_before
  FROM public.admin_automations
  WHERE id = p_automation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Automation rule not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_before.status = 'archived' AND p_is_active THEN
    RAISE EXCEPTION 'Archived automation rules cannot be activated directly'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.admin_automations
  SET
    status = CASE WHEN p_is_active THEN 'active' ELSE 'paused' END,
    next_run_at = CASE
      WHEN p_is_active AND trigger_type = 'schedule'
        THEN COALESCE(next_run_at, now() + INTERVAL '5 minutes')
      ELSE next_run_at
    END,
    updated_at = now()
  WHERE id = p_automation_id
  RETURNING * INTO v_after;

  PERFORM public.log_admin_activity(
    'toggle_automation',
    'admin_automations',
    p_automation_id,
    to_jsonb(v_before),
    to_jsonb(v_after),
    jsonb_build_object(
      'is_active', p_is_active,
      'trigger_type', v_after.trigger_type,
      'next_run_at', v_after.next_run_at
    )
  );

  RETURN v_after;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_toggle_automation(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_toggle_automation(UUID, BOOLEAN) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. admin_rollback_automation_run(p_run_id)
--    Single-transaction static-CASE snapshot rollback (no dynamic SQL EXECUTE).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_rollback_automation_run(
  p_run_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_actor_role TEXT;
  v_run public.admin_automation_runs%ROWTYPE;
  v_snap public.admin_automation_snapshots%ROWTYPE;
  v_before JSONB;
  v_after JSONB;
  v_restored_count INTEGER := 0;
  v_product_id UUID;
  v_tag_id UUID;
  v_collection_id UUID;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.role
  INTO v_actor_role
  FROM public.profiles p
  WHERE p.id = v_actor_id;

  IF v_actor_role IS NULL OR v_actor_role NOT IN ('super_admin', 'operations', 'catalog_manager', 'support') THEN
    RAISE EXCEPTION 'Forbidden: valid staff role required'
      USING ERRCODE = '42501';
  END IF;

  IF p_run_id IS NULL THEN
    RAISE EXCEPTION 'p_run_id is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_run
  FROM public.admin_automation_runs
  WHERE id = p_run_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Automation run not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_run.status = 'rolled_back' THEN
    RAISE EXCEPTION 'Automation run has already been rolled back'
      USING ERRCODE = '22023';
  END IF;

  IF v_run.status NOT IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Only completed or failed runs can be rolled back (current status: %)', v_run.status
      USING ERRCODE = '22023';
  END IF;

  FOR v_snap IN
    SELECT *
    FROM public.admin_automation_snapshots
    WHERE run_id = p_run_id
      AND restored_at IS NULL
    ORDER BY created_at DESC, id DESC
    FOR UPDATE
  LOOP
    v_before := COALESCE(v_snap.before_state, '{}'::jsonb);
    v_after := COALESCE(v_snap.after_state, '{}'::jsonb);

    -- Enforce per-domain role guard before mutating target table
    IF v_snap.target_table IN ('products', 'product_variants', 'product_gift_tags', 'collection_products') THEN
      IF v_actor_role NOT IN ('super_admin', 'catalog_manager', 'operations') THEN
        RAISE EXCEPTION 'Forbidden: role % cannot roll back % snapshots', v_actor_role, v_snap.target_table
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_snap.target_table = 'coupons' THEN
      IF v_actor_role NOT IN ('super_admin', 'catalog_manager') THEN
        RAISE EXCEPTION 'Forbidden: role % cannot roll back coupon snapshots', v_actor_role
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_snap.target_table = 'orders' THEN
      IF v_actor_role NOT IN ('super_admin', 'operations') THEN
        RAISE EXCEPTION 'Forbidden: role % cannot roll back order snapshots', v_actor_role
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_snap.target_table = 'reviews' THEN
      IF v_actor_role NOT IN ('super_admin', 'catalog_manager', 'support') THEN
        RAISE EXCEPTION 'Forbidden: role % cannot roll back review snapshots', v_actor_role
          USING ERRCODE = '42501';
      END IF;
    END IF;

    CASE v_snap.target_table
      WHEN 'products' THEN
        UPDATE public.products
        SET
          status = CASE
            WHEN v_before ? 'status' THEN v_before ->> 'status'
            ELSE status
          END,
          title = CASE
            WHEN v_before ? 'title' THEN v_before ->> 'title'
            ELSE title
          END,
          short_description = CASE
            WHEN v_before ? 'short_description' THEN v_before ->> 'short_description'
            ELSE short_description
          END,
          seo_title = CASE
            WHEN v_before ? 'seo_title' THEN v_before ->> 'seo_title'
            ELSE seo_title
          END,
          seo_description = CASE
            WHEN v_before ? 'seo_description' THEN v_before ->> 'seo_description'
            ELSE seo_description
          END,
          is_featured = CASE
            WHEN v_before ? 'is_featured' THEN (v_before ->> 'is_featured')::boolean
            ELSE is_featured
          END,
          is_personalizable = CASE
            WHEN v_before ? 'is_personalizable' THEN (v_before ->> 'is_personalizable')::boolean
            ELSE is_personalizable
          END,
          is_hamper_eligible = CASE
            WHEN v_before ? 'is_hamper_eligible' THEN (v_before ->> 'is_hamper_eligible')::boolean
            ELSE is_hamper_eligible
          END,
          delivery_sla_days = CASE
            WHEN v_before ? 'delivery_sla_days' THEN (v_before ->> 'delivery_sla_days')::integer
            ELSE delivery_sla_days
          END,
          same_day_eligible = CASE
            WHEN v_before ? 'same_day_eligible' THEN (v_before ->> 'same_day_eligible')::boolean
            ELSE same_day_eligible
          END,
          updated_at = now()
        WHERE id = v_snap.target_id;

      WHEN 'product_variants' THEN
        UPDATE public.product_variants
        SET
          price = CASE
            WHEN v_before ? 'price' THEN (v_before ->> 'price')::numeric(10,2)
            ELSE price
          END,
          compare_at_price = CASE
            WHEN v_before ? 'compare_at_price' THEN (v_before ->> 'compare_at_price')::numeric(10,2)
            ELSE compare_at_price
          END,
          is_available = CASE
            WHEN v_before ? 'is_available' THEN (v_before ->> 'is_available')::boolean
            ELSE is_available
          END,
          updated_at = now()
        WHERE id = v_snap.target_id;

      WHEN 'coupons' THEN
        UPDATE public.coupons
        SET
          is_active = CASE
            WHEN v_before ? 'is_active' THEN (v_before ->> 'is_active')::boolean
            ELSE is_active
          END,
          discount_value = CASE
            WHEN v_before ? 'discount_value' THEN (v_before ->> 'discount_value')::numeric(10,2)
            ELSE discount_value
          END,
          max_discount_amount = CASE
            WHEN v_before ? 'max_discount_amount' THEN (v_before ->> 'max_discount_amount')::numeric(10,2)
            ELSE max_discount_amount
          END,
          expires_at = CASE
            WHEN v_before ? 'expires_at' THEN (v_before ->> 'expires_at')::timestamptz
            WHEN v_before ? 'ends_at' THEN (v_before ->> 'ends_at')::timestamptz
            ELSE expires_at
          END,
          updated_at = now()
        WHERE id = v_snap.target_id;

      WHEN 'orders' THEN
        UPDATE public.orders
        SET
          notes = CASE
            WHEN v_before ? 'notes' THEN v_before ->> 'notes'
            WHEN v_before ? 'internal_notes' THEN v_before ->> 'internal_notes'
            ELSE notes
          END,
          updated_at = now()
        WHERE id = v_snap.target_id;

      WHEN 'reviews' THEN
        UPDATE public.reviews
        SET
          moderation_status = CASE
            WHEN v_before ? 'moderation_status' THEN v_before ->> 'moderation_status'
            ELSE moderation_status
          END,
          is_verified_purchase = CASE
            WHEN v_before ? 'is_verified_purchase' THEN (v_before ->> 'is_verified_purchase')::boolean
            ELSE is_verified_purchase
          END
        WHERE id = v_snap.target_id;

      WHEN 'product_gift_tags' THEN
        v_product_id := COALESCE(
          NULLIF(v_before ->> 'product_id', '')::uuid,
          NULLIF(v_after ->> 'product_id', '')::uuid,
          v_snap.target_id
        );
        v_tag_id := COALESCE(
          NULLIF(v_before ->> 'tag_id', '')::uuid,
          NULLIF(v_after ->> 'tag_id', '')::uuid
        );

        IF v_before ->> '_existed' = 'false' THEN
          IF v_product_id IS NOT NULL AND v_tag_id IS NOT NULL THEN
            DELETE FROM public.product_gift_tags
            WHERE product_id = v_product_id
              AND tag_id = v_tag_id;
          END IF;
        ELSIF v_product_id IS NOT NULL AND v_tag_id IS NOT NULL THEN
          INSERT INTO public.product_gift_tags (product_id, tag_id, relevance_weight)
          VALUES (
            v_product_id,
            v_tag_id,
            COALESCE(NULLIF(v_before ->> 'relevance_weight', '')::smallint, 5)
          )
          ON CONFLICT (product_id, tag_id) DO UPDATE
            SET relevance_weight = EXCLUDED.relevance_weight;
        END IF;

      WHEN 'collection_products' THEN
        v_collection_id := COALESCE(
          NULLIF(v_before ->> 'collection_id', '')::uuid,
          NULLIF(v_after ->> 'collection_id', '')::uuid
        );
        v_product_id := COALESCE(
          NULLIF(v_before ->> 'product_id', '')::uuid,
          NULLIF(v_after ->> 'product_id', '')::uuid,
          v_snap.target_id
        );

        IF v_before ->> '_existed' = 'false' THEN
          IF v_collection_id IS NOT NULL AND v_product_id IS NOT NULL THEN
            DELETE FROM public.collection_products
            WHERE collection_id = v_collection_id
              AND product_id = v_product_id;
          END IF;
        ELSIF v_collection_id IS NOT NULL AND v_product_id IS NOT NULL THEN
          INSERT INTO public.collection_products (collection_id, product_id, sort_order)
          VALUES (
            v_collection_id,
            v_product_id,
            COALESCE(NULLIF(v_before ->> 'sort_order', '')::integer, 0)
          )
          ON CONFLICT (collection_id, product_id) DO UPDATE
            SET sort_order = EXCLUDED.sort_order;
        END IF;

      ELSE
        RAISE EXCEPTION 'Unsupported rollback target_table: %', v_snap.target_table
          USING ERRCODE = '22023';
    END CASE;

    UPDATE public.admin_automation_snapshots
    SET
      restored_at = now(),
      restored_by = v_actor_id
    WHERE id = v_snap.id;

    v_restored_count := v_restored_count + 1;
  END LOOP;

  UPDATE public.admin_automation_runs
  SET
    status = 'rolled_back',
    completed_at = COALESCE(completed_at, now())
  WHERE id = p_run_id;

  PERFORM public.log_admin_activity(
    'rollback_automation_run',
    'admin_automation_runs',
    p_run_id,
    to_jsonb(v_run),
    jsonb_build_object(
      'status', 'rolled_back',
      'restored_count', v_restored_count
    ),
    jsonb_build_object(
      'automation_id', v_run.automation_id,
      'restored_count', v_restored_count
    )
  );

  RETURN jsonb_build_object(
    'run_id', p_run_id,
    'restored_count', v_restored_count,
    'status', 'rolled_back'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_rollback_automation_run(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_rollback_automation_run(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Event Queue Table + RLS + Lightweight Transactional Triggers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_automation_event_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name TEXT NOT NULL CHECK (
    event_name IN ('order.paid', 'review.created', 'shipment.ndr', 'claim.expiring', 'support.escalated')
  ),
  entity_table TEXT NOT NULL,
  entity_id UUID NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'processed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_automation_event_queue_pending
  ON public.admin_automation_event_queue (status, created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_admin_automation_event_queue_entity
  ON public.admin_automation_event_queue (event_name, entity_id, created_at DESC);

ALTER TABLE public.admin_automation_event_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_automation_event_queue_admin_all" ON public.admin_automation_event_queue;
CREATE POLICY "admin_automation_event_queue_admin_all" ON public.admin_automation_event_queue
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.enqueue_automation_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_name TEXT := TG_ARGV[0];
  v_entity_id UUID;
  v_payload JSONB := '{}'::jsonb;
BEGIN
  IF v_event_name IS NULL OR BTRIM(v_event_name) = '' THEN
    RETURN NEW;
  END IF;

  -- Zero-cost short-circuit unless at least one active event automation listens
  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_automations a
    WHERE a.status = 'active'
      AND a.trigger_type = 'event'
      AND a.event_name = v_event_name
  ) THEN
    RETURN NEW;
  END IF;

  v_entity_id := NEW.id;

  IF TG_TABLE_NAME = 'orders' THEN
    IF TG_OP = 'UPDATE' AND NOT (
      (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid')
      OR (NEW.payment_status = 'captured' AND OLD.payment_status IS DISTINCT FROM 'captured')
    ) THEN
      RETURN NEW;
    END IF;
    v_payload := jsonb_build_object(
      'order_id', NEW.id,
      'order_number', NEW.order_number,
      'status', NEW.status,
      'payment_status', NEW.payment_status,
      'total_amount', NEW.total_amount,
      'is_gift', NEW.is_gift
    );
  ELSIF TG_TABLE_NAME = 'reviews' THEN
    v_payload := jsonb_build_object(
      'review_id', NEW.id,
      'product_id', NEW.product_id,
      'rating', NEW.rating,
      'moderation_status', NEW.moderation_status,
      'is_verified_purchase', NEW.is_verified_purchase
    );
  ELSIF TG_TABLE_NAME = 'shipments' THEN
    IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN
      RETURN NEW;
    END IF;
    IF NEW.status NOT IN ('ndr', 'failed_delivery') THEN
      RETURN NEW;
    END IF;
    v_payload := jsonb_build_object(
      'shipment_id', NEW.id,
      'order_id', NEW.order_id,
      'awb_code', NEW.awb_code,
      'courier_name', NEW.courier_name,
      'status', NEW.status,
      'ndr_status', NEW.ndr_status
    );
  ELSIF TG_TABLE_NAME = 'support_conversations' THEN
    IF TG_OP = 'UPDATE' AND NOT (
      NEW.status = 'awaiting_owner' AND OLD.status IS DISTINCT FROM 'awaiting_owner'
    ) THEN
      RETURN NEW;
    END IF;
    v_payload := jsonb_build_object(
      'conversation_id', NEW.id,
      'ticket_code', NEW.ticket_code,
      'status', NEW.status,
      'context_order_id', NEW.context_order_id,
      'context_product_id', NEW.context_product_id
    );
  END IF;

  INSERT INTO public.admin_automation_event_queue (
    event_name,
    entity_table,
    entity_id,
    payload
  )
  VALUES (
    v_event_name,
    TG_TABLE_NAME,
    v_entity_id,
    v_payload
  );

  RETURN NEW;
END;
$$;

-- Trigger 1: order.paid
DROP TRIGGER IF EXISTS trg_automation_event_order_paid ON public.orders;
CREATE TRIGGER trg_automation_event_order_paid
  AFTER UPDATE ON public.orders
  FOR EACH ROW
  WHEN (NEW.status = 'paid' OR NEW.payment_status = 'captured')
  EXECUTE FUNCTION public.enqueue_automation_event('order.paid');

-- Trigger 2: review.created
DROP TRIGGER IF EXISTS trg_automation_event_review_created ON public.reviews;
CREATE TRIGGER trg_automation_event_review_created
  AFTER INSERT ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_automation_event('review.created');

-- Trigger 3: shipment.ndr
DROP TRIGGER IF EXISTS trg_automation_event_shipment_ndr ON public.shipments;
CREATE TRIGGER trg_automation_event_shipment_ndr
  AFTER INSERT OR UPDATE OF status ON public.shipments
  FOR EACH ROW
  WHEN (NEW.status IN ('ndr', 'failed_delivery'))
  EXECUTE FUNCTION public.enqueue_automation_event('shipment.ndr');

-- Trigger 4: support.escalated
DROP TRIGGER IF EXISTS trg_automation_event_support_escalated ON public.support_conversations;
CREATE TRIGGER trg_automation_event_support_escalated
  AFTER UPDATE OF status ON public.support_conversations
  FOR EACH ROW
  WHEN (NEW.status = 'awaiting_owner')
  EXECUTE FUNCTION public.enqueue_automation_event('support.escalated');

-- -----------------------------------------------------------------------------
-- 6. Expiring Claim Event Sweeper + Guarded pg_cron Registration (Every 5 Min)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_expiring_claim_events()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enqueued INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.admin_automations a
    WHERE a.status = 'active'
      AND a.trigger_type = 'event'
      AND a.event_name = 'claim.expiring'
  ) THEN
    RETURN 0;
  END IF;

  INSERT INTO public.admin_automation_event_queue (
    event_name,
    entity_table,
    entity_id,
    payload
  )
  SELECT
    'claim.expiring',
    'gift_claims',
    gc.id,
    jsonb_build_object(
      'claim_id', gc.id,
      'order_id', gc.order_id,
      'expires_at', gc.expires_at,
      'status', gc.status
    )
  FROM public.gift_claims gc
  WHERE gc.status = 'pending'
    AND gc.expires_at > now()
    AND gc.expires_at <= now() + INTERVAL '24 hours'
    AND NOT EXISTS (
      SELECT 1
      FROM public.admin_automation_event_queue q
      WHERE q.event_name = 'claim.expiring'
        AND q.entity_id = gc.id
        AND q.created_at > now() - INTERVAL '24 hours'
    );

  GET DIAGNOSTICS v_enqueued = ROW_COUNT;
  RETURN v_enqueued;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_expiring_claim_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_expiring_claim_events() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'enqueue-expiring-claim-events') THEN
      PERFORM cron.unschedule('enqueue-expiring-claim-events');
    END IF;

    PERFORM cron.schedule(
      'enqueue-expiring-claim-events',
      '*/5 * * * *',
      'SELECT public.enqueue_expiring_claim_events();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END $$;
