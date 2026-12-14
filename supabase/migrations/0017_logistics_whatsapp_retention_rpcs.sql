-- =============================================================================
-- Giftology 2.0 — 0017: Logistics Webhook Hardening & Retention Discovery RPCs
-- Security: SECURITY DEFINER with search_path = public, strict is_admin() /
--           service_role checks, RLS verification on logistics_webhook_logs,
--           and guarded pg_cron job registration.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Reconcile public.logistics_webhook_logs (Index, Unique Constraint & RLS)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_logistics_logs_awb
  ON public.logistics_webhook_logs (awb_code);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'logistics_webhook_logs'
      AND c.contype = 'u'
      AND (
        SELECT ARRAY_AGG(a.attname::TEXT ORDER BY u.ord)
        FROM unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
      ) = ARRAY['awb_code', 'status']::TEXT[]
  ) THEN
    ALTER TABLE public.logistics_webhook_logs
      ADD CONSTRAINT logistics_webhook_logs_awb_code_status_key
      UNIQUE (awb_code, status);
  END IF;
END $$;

ALTER TABLE public.logistics_webhook_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'logistics_webhook_logs'
      AND policyname = 'logistics_webhooks_admin_read'
  ) THEN
    CREATE POLICY "logistics_webhooks_admin_read"
      ON public.logistics_webhook_logs
      FOR SELECT
      USING (public.is_admin());
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. find_abandoned_carts_for_recovery(p_inactive_hours, p_limit)
--    Returns active carts idle past p_inactive_hours with unreminded status,
--    joining profiles and falling back to latest pending order contact info.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.find_abandoned_carts_for_recovery(
  p_inactive_hours INT DEFAULT 2,
  p_limit INT DEFAULT 50
)
RETURNS TABLE (
  cart_id UUID,
  user_id UUID,
  guest_token TEXT,
  customer_name TEXT,
  phone TEXT,
  email TEXT,
  item_count BIGINT,
  first_item_title TEXT,
  cart_updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_inactive_hours INT := GREATEST(1, COALESCE(p_inactive_hours, 2));
  v_limit INT := LEAST(GREATEST(1, COALESCE(p_limit, 50)), 500);
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin or service_role privileges required'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    c.id AS cart_id,
    c.user_id,
    c.guest_token,
    COALESCE(
      NULLIF(BTRIM(p.full_name), ''),
      NULLIF(BTRIM(lo.shipping_address_snapshot ->> 'recipient_name'), ''),
      NULLIF(BTRIM(lo.shipping_address_snapshot ->> 'full_name'), '')
    ) AS customer_name,
    COALESCE(
      NULLIF(BTRIM(p.phone), ''),
      NULLIF(BTRIM(lo.guest_phone), ''),
      NULLIF(BTRIM(lo.shipping_address_snapshot ->> 'recipient_phone'), '')
    ) AS phone,
    COALESCE(
      NULLIF(BTRIM(p.email), ''),
      NULLIF(BTRIM(lo.guest_email), '')
    ) AS email,
    (
      SELECT COALESCE(SUM(ci_count.quantity), 0)::BIGINT
      FROM public.cart_items ci_count
      WHERE ci_count.cart_id = c.id
    ) AS item_count,
    (
      SELECT COALESCE(
        NULLIF(BTRIM(pr.title), ''),
        NULLIF(BTRIM(ci_first.hamper_config ->> 'box_name'), ''),
        'Curated Gift'
      )
      FROM public.cart_items ci_first
      LEFT JOIN public.products pr ON pr.id = ci_first.product_id
      WHERE ci_first.cart_id = c.id
      ORDER BY ci_first.created_at ASC
      LIMIT 1
    ) AS first_item_title,
    c.updated_at AS cart_updated_at
  FROM public.carts c
  LEFT JOIN public.profiles p
    ON p.id = c.user_id
  LEFT JOIN LATERAL (
    SELECT
      o.guest_email,
      o.guest_phone,
      o.shipping_address_snapshot
    FROM public.orders o
    WHERE (
        o.cart_id = c.id
        OR (c.guest_token IS NOT NULL AND o.guest_token = c.guest_token)
        OR (c.user_id IS NOT NULL AND o.user_id = c.user_id)
      )
      AND o.status IN ('pending_payment', 'expired')
    ORDER BY o.created_at DESC
    LIMIT 1
  ) lo ON true
  WHERE c.status = 'active'
    AND c.abandoned_reminder_sent_at IS NULL
    AND c.updated_at < now() - make_interval(hours => v_inactive_hours)
    AND EXISTS (
      SELECT 1
      FROM public.cart_items ci
      WHERE ci.cart_id = c.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.orders o_paid
      WHERE o_paid.cart_id = c.id
        AND o_paid.status NOT IN ('pending_payment', 'cancelled', 'expired')
    )
  ORDER BY c.updated_at ASC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.find_abandoned_carts_for_recovery(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_abandoned_carts_for_recovery(INT, INT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. find_due_gift_reminders(p_target_date)
--    Evaluates annual gift_reminders (including Feb 29 -> Feb 28 in non-leap
--    years) against p_target_date in IST and returns reminders due in
--    notify_days_before (default {7, 2}) not yet notified this year.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.find_due_gift_reminders(
  p_target_date DATE DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date)
)
RETURNS TABLE (
  reminder_id UUID,
  user_id UUID,
  customer_name TEXT,
  phone TEXT,
  email TEXT,
  recipient_name TEXT,
  relationship TEXT,
  occasion TEXT,
  budget_tier TEXT,
  event_date DATE,
  days_until INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_target_date DATE := COALESCE(p_target_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_target_year INT := EXTRACT(YEAR FROM COALESCE(p_target_date, (now() AT TIME ZONE 'Asia/Kolkata')::date))::INT;
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin or service_role privileges required'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH evaluated AS (
    SELECT
      gr.id AS reminder_id,
      gr.user_id,
      NULLIF(BTRIM(p.full_name), '') AS customer_name,
      NULLIF(BTRIM(p.phone), '') AS phone,
      NULLIF(BTRIM(p.email), '') AS email,
      gr.recipient_name,
      gr.relationship,
      gr.occasion,
      gr.budget_tier,
      gr.event_date,
      COALESCE(NULLIF(gr.notify_days_before, '{}'), ARRAY[7, 2]::INTEGER[]) AS notify_days,
      CASE
        WHEN make_date(
          v_target_year,
          EXTRACT(MONTH FROM gr.event_date)::INT,
          CASE
            WHEN EXTRACT(MONTH FROM gr.event_date)::INT = 2
              AND EXTRACT(DAY FROM gr.event_date)::INT = 29
              AND NOT (
                (v_target_year % 4 = 0 AND v_target_year % 100 <> 0)
                OR (v_target_year % 400 = 0)
              )
            THEN 28
            ELSE EXTRACT(DAY FROM gr.event_date)::INT
          END
        ) >= v_target_date
        THEN make_date(
          v_target_year,
          EXTRACT(MONTH FROM gr.event_date)::INT,
          CASE
            WHEN EXTRACT(MONTH FROM gr.event_date)::INT = 2
              AND EXTRACT(DAY FROM gr.event_date)::INT = 29
              AND NOT (
                (v_target_year % 4 = 0 AND v_target_year % 100 <> 0)
                OR (v_target_year % 400 = 0)
              )
            THEN 28
            ELSE EXTRACT(DAY FROM gr.event_date)::INT
          END
        )
        ELSE make_date(
          v_target_year + 1,
          EXTRACT(MONTH FROM gr.event_date)::INT,
          CASE
            WHEN EXTRACT(MONTH FROM gr.event_date)::INT = 2
              AND EXTRACT(DAY FROM gr.event_date)::INT = 29
              AND NOT (
                ((v_target_year + 1) % 4 = 0 AND (v_target_year + 1) % 100 <> 0)
                OR ((v_target_year + 1) % 400 = 0)
              )
            THEN 28
            ELSE EXTRACT(DAY FROM gr.event_date)::INT
          END
        )
      END AS next_occurrence
    FROM public.gift_reminders gr
    JOIN public.profiles p ON p.id = gr.user_id
    WHERE gr.last_notified_year IS DISTINCT FROM v_target_year
  )
  SELECT
    e.reminder_id,
    e.user_id,
    e.customer_name,
    e.phone,
    e.email,
    e.recipient_name,
    e.relationship,
    e.occasion,
    e.budget_tier,
    e.event_date,
    (e.next_occurrence - v_target_date)::INT AS days_until
  FROM evaluated e
  WHERE (e.next_occurrence - v_target_date)::INT = ANY(e.notify_days)
  ORDER BY (e.next_occurrence - v_target_date)::INT ASC, e.recipient_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.find_due_gift_reminders(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_due_gift_reminders(DATE) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Guarded pg_cron Registrations (Matching 0008 Pattern)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'giftology-abandoned-cart-recovery') THEN
      PERFORM cron.unschedule('giftology-abandoned-cart-recovery');
    END IF;

    PERFORM cron.schedule(
      'giftology-abandoned-cart-recovery',
      '*/15 * * * *',
      $cron$
      SELECT net.http_post(
        url := COALESCE(NULLIF(current_setting('app.settings.supabase_url', true), ''), 'http://kong:8000') || '/functions/v1/send-cart-recovery',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', COALESCE(current_setting('app.settings.cron_secret', true), '')
        ),
        body := '{}'::jsonb
      );
      $cron$
    );

    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'giftology-annual-gift-reminders') THEN
      PERFORM cron.unschedule('giftology-annual-gift-reminders');
    END IF;

    -- 03:30 UTC daily = 09:00 IST daily
    PERFORM cron.schedule(
      'giftology-annual-gift-reminders',
      '30 3 * * *',
      $cron$
      SELECT net.http_post(
        url := COALESCE(NULLIF(current_setting('app.settings.supabase_url', true), ''), 'http://kong:8000') || '/functions/v1/send-gift-reminders',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', COALESCE(current_setting('app.settings.cron_secret', true), '')
        ),
        body := '{}'::jsonb
      );
      $cron$
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END $$;
