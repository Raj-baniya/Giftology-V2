-- =============================================================================
-- Giftology 2.0 — 0019: WhatsApp Enquiry Mode & Live Cart Leads Tracker
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Seed Public Storefront Checkout Mode & Business WhatsApp Settings
-- -----------------------------------------------------------------------------
INSERT INTO public.settings (key, value, is_public)
VALUES
  ('checkout_mode', '"whatsapp_enquiry"'::jsonb, true),
  ('whatsapp_business_number', '""'::jsonb, true)
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Additive Contact Lead Columns on public.carts
-- -----------------------------------------------------------------------------
ALTER TABLE public.carts
  ADD COLUMN IF NOT EXISTS contact_name TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS last_enquired_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_carts_active_updated
  ON public.carts(updated_at DESC)
  WHERE status = 'active';

-- -----------------------------------------------------------------------------
-- 3. WhatsApp Enquiries Table & Strict Admin-Only Read/Update RLS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_code TEXT UNIQUE NOT NULL,
  cart_id UUID REFERENCES public.carts(id) ON DELETE SET NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  guest_token TEXT,
  source TEXT NOT NULL CHECK (source IN ('product_page', 'cart_drawer', 'checkout')),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_note TEXT,
  items_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_total NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (estimated_total >= 0),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'converted', 'closed')),
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_enquiries_status_created
  ON public.whatsapp_enquiries(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_enquiries_cart_id
  ON public.whatsapp_enquiries(cart_id)
  WHERE cart_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_whatsapp_enquiries_updated_at ON public.whatsapp_enquiries;
CREATE TRIGGER trg_whatsapp_enquiries_updated_at
  BEFORE UPDATE ON public.whatsapp_enquiries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.whatsapp_enquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "whatsapp_enquiries_admin_select" ON public.whatsapp_enquiries;
CREATE POLICY "whatsapp_enquiries_admin_select" ON public.whatsapp_enquiries
  FOR SELECT USING (public.is_admin());

DROP POLICY IF EXISTS "whatsapp_enquiries_admin_update" ON public.whatsapp_enquiries;
CREATE POLICY "whatsapp_enquiries_admin_update" ON public.whatsapp_enquiries
  FOR UPDATE USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- 4. Storefront RPC: submit_whatsapp_enquiry (callable by anon & authenticated)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_whatsapp_enquiry(
  p_source TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_items_snapshot JSONB,
  p_estimated_total NUMERIC,
  p_customer_note TEXT DEFAULT NULL,
  p_cart_id UUID DEFAULT NULL,
  p_guest_token TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  enquiry_code TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_clean_source TEXT := btrim(COALESCE(p_source, ''));
  v_clean_name TEXT := btrim(COALESCE(p_customer_name, ''));
  v_raw_phone TEXT := btrim(COALESCE(p_customer_phone, ''));
  v_phone_digits TEXT := regexp_replace(COALESCE(p_customer_phone, ''), '[^0-9]', '', 'g');
  v_clean_note TEXT := NULLIF(btrim(COALESCE(p_customer_note, '')), '');
  v_clean_guest TEXT := NULLIF(btrim(COALESCE(p_guest_token, '')), '');
  v_resolved_cart_id UUID := NULL;
  v_code TEXT;
  v_inserted RECORD;
BEGIN
  IF v_clean_source NOT IN ('product_page', 'cart_drawer', 'checkout') THEN
    RAISE EXCEPTION 'Invalid enquiry source: %', p_source USING ERRCODE = '22023';
  END IF;

  IF length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'Customer name is required' USING ERRCODE = '22023';
  END IF;

  IF length(v_phone_digits) < 10 OR length(v_phone_digits) > 15 THEN
    RAISE EXCEPTION 'Valid phone number (10+ digits) is required' USING ERRCODE = '22023';
  END IF;

  IF p_items_snapshot IS NULL
     OR jsonb_typeof(p_items_snapshot) <> 'array'
     OR jsonb_array_length(p_items_snapshot) = 0 THEN
    RAISE EXCEPTION 'Enquiry must contain at least one item' USING ERRCODE = '22023';
  END IF;

  -- Verify cart ownership before linking or stamping contact lead fields
  IF p_cart_id IS NOT NULL THEN
    SELECT c.id
    INTO v_resolved_cart_id
    FROM public.carts c
    WHERE c.id = p_cart_id
      AND (
        (v_user_id IS NOT NULL AND c.user_id = v_user_id)
        OR (v_clean_guest IS NOT NULL AND c.guest_token = v_clean_guest)
      )
    LIMIT 1;
  END IF;

  IF v_resolved_cart_id IS NULL AND (v_user_id IS NOT NULL OR v_clean_guest IS NOT NULL) THEN
    SELECT c.id
    INTO v_resolved_cart_id
    FROM public.carts c
    WHERE c.status = 'active'
      AND (
        (v_user_id IS NOT NULL AND c.user_id = v_user_id)
        OR (v_clean_guest IS NOT NULL AND c.guest_token = v_clean_guest)
      )
    ORDER BY c.updated_at DESC
    LIMIT 1;
  END IF;

  -- Generate collision-safe enquiry code: ENQ-WA-XXXXXX
  LOOP
    v_code := 'ENQ-WA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.whatsapp_enquiries we WHERE we.enquiry_code = v_code
    );
  END LOOP;

  INSERT INTO public.whatsapp_enquiries (
    enquiry_code,
    cart_id,
    user_id,
    guest_token,
    source,
    customer_name,
    customer_phone,
    customer_note,
    items_snapshot,
    estimated_total,
    status
  )
  VALUES (
    v_code,
    v_resolved_cart_id,
    v_user_id,
    v_clean_guest,
    v_clean_source,
    v_clean_name,
    v_raw_phone,
    v_clean_note,
    p_items_snapshot,
    GREATEST(COALESCE(p_estimated_total, 0), 0),
    'new'
  )
  RETURNING
    public.whatsapp_enquiries.id,
    public.whatsapp_enquiries.enquiry_code,
    public.whatsapp_enquiries.created_at
  INTO v_inserted;

  IF v_resolved_cart_id IS NOT NULL THEN
    UPDATE public.carts
    SET contact_name = v_clean_name,
        contact_phone = v_raw_phone,
        last_enquired_at = now(),
        updated_at = now()
    WHERE public.carts.id = v_resolved_cart_id;
  END IF;

  RETURN QUERY SELECT v_inserted.id, v_inserted.enquiry_code, v_inserted.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_whatsapp_enquiry(TEXT, TEXT, TEXT, JSONB, NUMERIC, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_whatsapp_enquiry(TEXT, TEXT, TEXT, JSONB, NUMERIC, TEXT, UUID, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Admin RPC: admin_list_whatsapp_enquiries
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_whatsapp_enquiries(
  p_status TEXT DEFAULT NULL,
  p_limit INT DEFAULT 100
)
RETURNS TABLE (
  id UUID,
  enquiry_code TEXT,
  cart_id UUID,
  user_id UUID,
  guest_token TEXT,
  source TEXT,
  customer_name TEXT,
  customer_phone TEXT,
  customer_note TEXT,
  items_snapshot JSONB,
  estimated_total NUMERIC,
  status TEXT,
  admin_notes TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_status TEXT := NULLIF(btrim(COALESCE(p_status, '')), '');
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin role required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    we.id,
    we.enquiry_code,
    we.cart_id,
    we.user_id,
    we.guest_token,
    we.source,
    we.customer_name,
    we.customer_phone,
    we.customer_note,
    we.items_snapshot,
    we.estimated_total,
    we.status,
    we.admin_notes,
    we.created_at,
    we.updated_at
  FROM public.whatsapp_enquiries we
  WHERE v_clean_status IS NULL OR we.status = v_clean_status
  ORDER BY we.created_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_whatsapp_enquiries(TEXT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_whatsapp_enquiries(TEXT, INT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Admin RPC: admin_list_active_cart_leads
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_active_cart_leads(
  p_limit INT DEFAULT 100
)
RETURNS TABLE (
  cart_id UUID,
  user_id UUID,
  guest_token TEXT,
  customer_name TEXT,
  customer_phone TEXT,
  customer_email TEXT,
  item_count BIGINT,
  estimated_total NUMERIC,
  items JSONB,
  last_enquired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin role required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH active_cart_items AS (
    SELECT
      ci.cart_id,
      ci.id AS cart_item_id,
      ci.product_id,
      ci.variant_id,
      ci.quantity,
      ci.hamper_config,
      ci.created_at AS added_at,
      ci.updated_at AS item_updated_at,
      COALESCE(
        NULLIF(ci.hamper_config ->> 'box_name', ''),
        pr.title,
        'Gift Item'
      ) AS product_title,
      CASE
        WHEN ci.hamper_config IS NOT NULL THEN
          'Custom Hamper (' || COALESCE(jsonb_array_length(ci.hamper_config -> 'slot_items'), 0)::text || ' gifts)'
        ELSE COALESCE(pv.label, 'Standard')
      END AS variant_label,
      CASE
        WHEN ci.hamper_config IS NOT NULL THEN
          COALESCE((ci.hamper_config ->> 'final_calculated_price')::numeric, 0)
        ELSE COALESCE(pv.price, 0)
      END AS unit_price,
      (
        SELECT pm.url
        FROM public.product_media pm
        WHERE pm.product_id = ci.product_id
          AND pm.media_type = 'image'
        ORDER BY pm.is_primary DESC, pm.sort_order ASC
        LIMIT 1
      ) AS image_url,
      (
        SELECT jsonb_strip_nulls(
          jsonb_build_object(
            'recipient_name', gp.recipient_name,
            'sender_name', gp.sender_name,
            'gift_message', gp.gift_message,
            'custom_fields', gp.custom_fields
          )
        )
        FROM public.gift_personalizations gp
        WHERE gp.cart_item_id = ci.id
        ORDER BY gp.created_at DESC
        LIMIT 1
      ) AS personalization
    FROM public.cart_items ci
    LEFT JOIN public.products pr ON pr.id = ci.product_id
    LEFT JOIN public.product_variants pv ON pv.id = ci.variant_id
  )
  SELECT
    c.id AS cart_id,
    c.user_id,
    c.guest_token,
    COALESCE(NULLIF(btrim(c.contact_name), ''), NULLIF(btrim(p.full_name), '')) AS customer_name,
    COALESCE(NULLIF(btrim(c.contact_phone), ''), NULLIF(btrim(p.phone), '')) AS customer_phone,
    NULLIF(btrim(p.email), '') AS customer_email,
    COALESCE(SUM(aci.quantity), 0)::bigint AS item_count,
    COALESCE(SUM(aci.unit_price * aci.quantity), 0)::numeric(12,2) AS estimated_total,
    jsonb_agg(
      jsonb_build_object(
        'product_id', aci.product_id,
        'product_title', aci.product_title,
        'variant_id', aci.variant_id,
        'variant_label', aci.variant_label,
        'quantity', aci.quantity,
        'unit_price', aci.unit_price,
        'image_url', aci.image_url,
        'personalization', aci.personalization,
        'added_at', aci.added_at
      )
      ORDER BY aci.added_at ASC
    ) AS items,
    c.last_enquired_at,
    c.created_at,
    GREATEST(c.updated_at, MAX(aci.item_updated_at)) AS updated_at
  FROM public.carts c
  INNER JOIN active_cart_items aci ON aci.cart_id = c.id
  LEFT JOIN public.profiles p ON p.id = c.user_id
  WHERE c.status = 'active'
  GROUP BY c.id, p.full_name, p.phone, p.email
  ORDER BY GREATEST(c.updated_at, MAX(aci.item_updated_at)) DESC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_active_cart_leads(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_active_cart_leads(INT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. Admin RPC: admin_update_whatsapp_enquiry
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_whatsapp_enquiry(
  p_enquiry_id UUID,
  p_status TEXT,
  p_admin_notes TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_status TEXT := btrim(COALESCE(p_status, ''));
  v_before JSONB;
  v_after JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Forbidden: admin role required' USING ERRCODE = '42501';
  END IF;

  IF v_clean_status NOT IN ('new', 'contacted', 'converted', 'closed') THEN
    RAISE EXCEPTION 'Invalid enquiry status: %', p_status USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object('status', we.status, 'admin_notes', we.admin_notes)
  INTO v_before
  FROM public.whatsapp_enquiries we
  WHERE we.id = p_enquiry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WhatsApp enquiry not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.whatsapp_enquiries
  SET status = v_clean_status,
      admin_notes = CASE
        WHEN p_admin_notes IS NULL THEN admin_notes
        ELSE NULLIF(btrim(p_admin_notes), '')
      END,
      updated_at = now()
  WHERE id = p_enquiry_id
  RETURNING jsonb_build_object('status', status, 'admin_notes', admin_notes)
  INTO v_after;

  PERFORM public.log_admin_activity(
    'update_whatsapp_enquiry',
    'whatsapp_enquiries',
    p_enquiry_id,
    v_before,
    v_after
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_whatsapp_enquiry(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_whatsapp_enquiry(UUID, TEXT, TEXT) TO authenticated;
