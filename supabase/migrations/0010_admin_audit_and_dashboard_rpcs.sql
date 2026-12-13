-- =============================================================================
-- Giftology 2.0 — 0010: Immutable Admin Audit Logging, Command Dashboard Metrics,
--                       and Global Admin Search RPCs
-- Security: SECURITY DEFINER with search_path = public, strict is_admin() /
--           service_role guards, append-only admin_activity_logs enforcement,
--           and PII masking for catalog_manager on customer phone numbers.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ensure admin_activity_logs supports optional metadata & append-only safety
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_activity_logs
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.prevent_admin_activity_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'admin_activity_logs is immutable'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_activity_logs_immutable ON public.admin_activity_logs;
CREATE TRIGGER trg_admin_activity_logs_immutable
  BEFORE UPDATE OR DELETE ON public.admin_activity_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_admin_activity_logs_mutation();

REVOKE UPDATE, DELETE ON public.admin_activity_logs FROM authenticated, anon;

-- -----------------------------------------------------------------------------
-- 2. Immutable Admin Activity Audit Logger
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_admin_activity(
  p_action TEXT,
  p_target_table TEXT,
  p_target_id UUID DEFAULT NULL,
  p_before JSONB DEFAULT NULL,
  p_after JSONB DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_actor_id UUID := auth.uid();
  v_actor_role TEXT;
  v_ip_address TEXT;
  v_user_agent TEXT;
  v_log_id UUID;
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required to record audit log'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_action, '')), '') IS NULL THEN
    RAISE EXCEPTION 'p_action is required' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_target_table, '')), '') IS NULL THEN
    RAISE EXCEPTION 'p_target_table is required' USING ERRCODE = '22023';
  END IF;

  IF v_actor_id IS NOT NULL THEN
    SELECT p.role INTO v_actor_role
    FROM public.profiles p
    WHERE p.id = v_actor_id;
  END IF;

  v_actor_role := COALESCE(NULLIF(v_actor_role, ''), NULLIF(v_jwt_role, ''), current_user);
  v_ip_address := NULLIF(BTRIM(split_part(COALESCE(public.request_header('x-forwarded-for'), ''), ',', 1)), '');
  v_user_agent := public.request_header('user-agent');

  INSERT INTO public.admin_activity_logs (
    actor_id,
    actor_role,
    action,
    target_table,
    target_id,
    before_state,
    after_state,
    metadata,
    ip_address,
    user_agent
  )
  VALUES (
    v_actor_id,
    v_actor_role,
    BTRIM(p_action),
    BTRIM(p_target_table),
    p_target_id,
    p_before,
    p_after,
    COALESCE(p_metadata, '{}'::jsonb),
    v_ip_address,
    v_user_agent
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

REVOKE ALL ON FUNCTION public.log_admin_activity(TEXT, TEXT, UUID, JSONB, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_admin_activity(TEXT, TEXT, UUID, JSONB, JSONB, JSONB) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Operational Command Dashboard Metrics RPC
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_dashboard_metrics(
  p_days INT DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_days INT := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_today_ist DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_start_ist DATE := ((now() AT TIME ZONE 'Asia/Kolkata')::date - (LEAST(GREATEST(COALESCE(p_days, 30), 1), 365) - 1));
  v_gross_revenue NUMERIC(12,2) := 0;
  v_net_revenue NUMERIC(12,2) := 0;
  v_refunds_today NUMERIC(12,2) := 0;
  v_orders_count INT := 0;
  v_aov NUMERIC(12,2) := 0;
  v_abandoned_recovery INT := 0;
  v_pending_proofs INT := 0;
  v_unclaimed_gifts INT := 0;
  v_unclaimed_overdue_48h INT := 0;
  v_pending_escalations INT := 0;
  v_series JSONB := '[]'::jsonb;
  v_top_products JSONB := '[]'::jsonb;
  v_top_occasions JSONB := '[]'::jsonb;
  v_total_period_orders INT := 0;
  v_gift_finder_orders INT := 0;
  v_gift_finder_rate NUMERIC(5,2) := 0;
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  -- Today's confirmed/paid orders in IST
  SELECT
    COALESCE(SUM(o.total_amount + o.discount_amount), 0),
    COALESCE(SUM(o.total_amount), 0),
    COUNT(*)::INT
  INTO v_gross_revenue, v_net_revenue, v_orders_count
  FROM public.orders o
  WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_today_ist
    AND o.status NOT IN ('pending_payment', 'cancelled', 'expired');

  SELECT COALESCE(SUM(r.amount), 0)
  INTO v_refunds_today
  FROM public.refunds r
  WHERE (r.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_today_ist
    AND r.status IN ('processed', 'pending');

  v_net_revenue := GREATEST(0, ROUND(v_net_revenue - v_refunds_today, 2));
  v_gross_revenue := ROUND(v_gross_revenue, 2);
  v_aov := CASE
    WHEN v_orders_count > 0 THEN ROUND(v_net_revenue / v_orders_count, 2)
    ELSE 0
  END;

  -- Abandoned cart recoveries within timeframe
  SELECT COUNT(*)::INT
  INTO v_abandoned_recovery
  FROM public.orders o
  JOIN public.carts c ON c.id = o.cart_id
  WHERE c.abandoned_reminder_sent_at IS NOT NULL
    AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= v_start_ist
    AND o.status NOT IN ('pending_payment', 'cancelled', 'expired');

  -- Real-time operational triage counters
  SELECT COUNT(*)::INT
  INTO v_pending_proofs
  FROM public.gift_personalizations gp
  JOIN public.order_items oi ON oi.id = gp.order_item_id
  JOIN public.orders o ON o.id = oi.order_id
  WHERE gp.proof_status = 'pending'
    AND o.status NOT IN ('cancelled', 'refunded', 'expired');

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE gc.created_at <= now() - INTERVAL '48 hours')::INT
  INTO v_unclaimed_gifts, v_unclaimed_overdue_48h
  FROM public.gift_claims gc
  WHERE gc.status = 'pending';

  SELECT COUNT(*)::INT
  INTO v_pending_escalations
  FROM public.support_conversations sc
  WHERE sc.status = 'awaiting_owner';

  -- Daily series over p_days (IST)
  WITH day_grid AS (
    SELECT generate_series(v_start_ist, v_today_ist, INTERVAL '1 day')::date AS day_date
  ),
  daily_orders AS (
    SELECT
      (o.created_at AT TIME ZONE 'Asia/Kolkata')::date AS order_day,
      COALESCE(SUM(o.total_amount), 0)::NUMERIC(12,2) AS revenue,
      COUNT(*)::INT AS orders
    FROM public.orders o
    WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= v_start_ist
      AND o.status NOT IN ('pending_payment', 'cancelled', 'expired')
    GROUP BY 1
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'day', to_char(dg.day_date, 'YYYY-MM-DD'),
        'revenue', COALESCE(dord.revenue, 0),
        'orders', COALESCE(dord.orders, 0)
      )
      ORDER BY dg.day_date ASC
    ),
    '[]'::jsonb
  )
  INTO v_series
  FROM day_grid dg
  LEFT JOIN daily_orders dord ON dord.order_day = dg.day_date;

  -- Top products in timeframe
  SELECT COALESCE(
    jsonb_agg(row_data ORDER BY (row_data->>'revenue')::NUMERIC DESC),
    '[]'::jsonb
  )
  INTO v_top_products
  FROM (
    SELECT jsonb_build_object(
      'product_id', oi.product_id,
      'title', MAX(oi.product_title_snapshot),
      'units_sold', SUM(oi.quantity)::INT,
      'revenue', ROUND(SUM(oi.unit_price_snapshot * oi.quantity), 2)
    ) AS row_data
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.product_id IS NOT NULL
      AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= v_start_ist
      AND o.status NOT IN ('pending_payment', 'cancelled', 'expired')
    GROUP BY oi.product_id
    ORDER BY SUM(oi.unit_price_snapshot * oi.quantity) DESC, SUM(oi.quantity) DESC
    LIMIT 8
  ) sub;

  -- Top gifting occasions in timeframe
  SELECT COALESCE(
    jsonb_agg(row_data ORDER BY (row_data->>'count')::INT DESC),
    '[]'::jsonb
  )
  INTO v_top_occasions
  FROM (
    SELECT jsonb_build_object(
      'occasion', gt.label,
      'count', SUM(oi.quantity)::INT
    ) AS row_data
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    JOIN public.product_gift_tags pgt ON pgt.product_id = oi.product_id
    JOIN public.gift_tags gt ON gt.id = pgt.tag_id
    WHERE gt.group_type = 'occasion'
      AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= v_start_ist
      AND o.status NOT IN ('pending_payment', 'cancelled', 'expired')
    GROUP BY gt.label
    ORDER BY SUM(oi.quantity) DESC
    LIMIT 6
  ) occ;

  -- Gift Finder / curated occasion tag attribution rate
  SELECT
    COUNT(DISTINCT o.id)::INT,
    COUNT(DISTINCT o.id) FILTER (
      WHERE EXISTS (
        SELECT 1
        FROM public.order_items oi2
        JOIN public.product_gift_tags pgt2 ON pgt2.product_id = oi2.product_id
        WHERE oi2.order_id = o.id
      )
    )::INT
  INTO v_total_period_orders, v_gift_finder_orders
  FROM public.orders o
  WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= v_start_ist
    AND o.status NOT IN ('pending_payment', 'cancelled', 'expired');

  v_gift_finder_rate := CASE
    WHEN v_total_period_orders > 0
      THEN ROUND((v_gift_finder_orders::NUMERIC / v_total_period_orders::NUMERIC) * 100, 1)
    ELSE 0
  END;

  RETURN jsonb_build_object(
    'gross_revenue', v_gross_revenue,
    'net_revenue', v_net_revenue,
    'orders_count', v_orders_count,
    'aov', v_aov,
    'abandoned_cart_recovery_count', v_abandoned_recovery,
    'pending_proofs_count', v_pending_proofs,
    'unclaimed_gifts_count', v_unclaimed_gifts,
    'unclaimed_gifts_overdue_48h', v_unclaimed_overdue_48h,
    'pending_support_escalations_count', v_pending_escalations,
    'series', v_series,
    'top_products', v_top_products,
    'top_occasions', v_top_occasions,
    'gift_finder_conversion', jsonb_build_object(
      'rate_pct', v_gift_finder_rate,
      'attributed_orders', v_gift_finder_orders,
      'total_orders', v_total_period_orders
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_dashboard_metrics(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_dashboard_metrics(INT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Global Cmd+K Admin Search RPC (Orders, Phones, SKUs, AWBs, Support Tickets)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_global_search(
  p_query TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_raw TEXT := NULLIF(BTRIM(COALESCE(p_query, '')), '');
  v_like TEXT;
  v_caller_role TEXT := 'customer';
  v_mask_pii BOOLEAN := false;
  v_orders JSONB := '[]'::jsonb;
  v_skus JSONB := '[]'::jsonb;
  v_shipments JSONB := '[]'::jsonb;
  v_tickets JSONB := '[]'::jsonb;
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  IF v_raw IS NULL OR length(v_raw) < 2 THEN
    RETURN jsonb_build_object(
      'orders', '[]'::jsonb,
      'skus', '[]'::jsonb,
      'shipments', '[]'::jsonb,
      'tickets', '[]'::jsonb
    );
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT p.role INTO v_caller_role
    FROM public.profiles p
    WHERE p.id = auth.uid();
  END IF;

  v_mask_pii := (COALESCE(v_caller_role, '') = 'catalog_manager');
  v_like := '%' || regexp_replace(v_raw, '([%_\\])', '\\\1', 'g') || '%';

  -- 1. Orders by order_number or guest/recipient phone
  SELECT COALESCE(
    jsonb_agg(row_data),
    '[]'::jsonb
  )
  INTO v_orders
  FROM (
    SELECT jsonb_build_object(
      'id', o.id,
      'order_number', o.order_number,
      'status', o.status,
      'fulfillment_status', o.fulfillment_status,
      'total_amount', o.total_amount,
      'phone', CASE
        WHEN raw_phone IS NULL THEN NULL
        WHEN v_mask_pii THEN
          CASE
            WHEN length(raw_phone) >= 4 THEN '***-' || right(raw_phone, 4)
            ELSE '***'
          END
        ELSE raw_phone
      END,
      'created_at', o.created_at
    ) AS row_data
    FROM (
      SELECT
        o.id,
        o.order_number,
        o.status,
        o.fulfillment_status,
        o.total_amount,
        o.created_at,
        COALESCE(
          NULLIF(o.guest_phone, ''),
          NULLIF(o.shipping_address_snapshot ->> 'phone', ''),
          NULLIF(o.shipping_address_snapshot ->> 'recipient_phone', ''),
          NULLIF(o.recipient_contact ->> 'phone', '')
        ) AS raw_phone
      FROM public.orders o
      WHERE o.order_number ILIKE v_like ESCAPE '\'
        OR COALESCE(o.guest_phone, '') ILIKE v_like ESCAPE '\'
        OR COALESCE(o.shipping_address_snapshot ->> 'phone', '') ILIKE v_like ESCAPE '\'
        OR COALESCE(o.shipping_address_snapshot ->> 'recipient_phone', '') ILIKE v_like ESCAPE '\'
        OR COALESCE(o.recipient_contact ->> 'phone', '') ILIKE v_like ESCAPE '\'
      ORDER BY o.created_at DESC
      LIMIT 8
    ) o
  ) ord_sub;

  -- 2. Product Variants by SKU or Product Title
  SELECT COALESCE(
    jsonb_agg(row_data),
    '[]'::jsonb
  )
  INTO v_skus
  FROM (
    SELECT jsonb_build_object(
      'variant_id', pv.id,
      'product_id', p.id,
      'sku', pv.sku,
      'label', pv.label,
      'product_title', p.title,
      'price', pv.price,
      'is_available', pv.is_available
    ) AS row_data
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE pv.sku ILIKE v_like ESCAPE '\'
      OR p.title ILIKE v_like ESCAPE '\'
    ORDER BY pv.updated_at DESC
    LIMIT 8
  ) sku_sub;

  -- 3. Shipments by AWB Code
  SELECT COALESCE(
    jsonb_agg(row_data),
    '[]'::jsonb
  )
  INTO v_shipments
  FROM (
    SELECT jsonb_build_object(
      'id', s.id,
      'order_id', s.order_id,
      'order_number', o.order_number,
      'awb_code', s.awb_code,
      'courier_name', s.courier_name,
      'status', s.status
    ) AS row_data
    FROM public.shipments s
    JOIN public.orders o ON o.id = s.order_id
    WHERE COALESCE(s.awb_code, '') ILIKE v_like ESCAPE '\'
    ORDER BY s.updated_at DESC
    LIMIT 8
  ) ship_sub;

  -- 4. Support Conversations by ticket_code or customer_name
  SELECT COALESCE(
    jsonb_agg(row_data),
    '[]'::jsonb
  )
  INTO v_tickets
  FROM (
    SELECT jsonb_build_object(
      'id', sc.id,
      'ticket_code', sc.ticket_code,
      'status', sc.status,
      'customer_name', sc.customer_name,
      'customer_phone', CASE
        WHEN sc.customer_phone IS NULL THEN NULL
        WHEN v_mask_pii THEN
          CASE
            WHEN length(sc.customer_phone) >= 4 THEN '***-' || right(sc.customer_phone, 4)
            ELSE '***'
          END
        ELSE sc.customer_phone
      END,
      'ai_summary', sc.ai_summary,
      'updated_at', sc.updated_at
    ) AS row_data
    FROM public.support_conversations sc
    WHERE sc.ticket_code ILIKE v_like ESCAPE '\'
      OR COALESCE(sc.customer_name, '') ILIKE v_like ESCAPE '\'
    ORDER BY sc.updated_at DESC
    LIMIT 8
  ) ticket_sub;

  RETURN jsonb_build_object(
    'orders', v_orders,
    'skus', v_skus,
    'shipments', v_shipments,
    'tickets', v_tickets
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_global_search(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_global_search(TEXT) TO authenticated, service_role;
