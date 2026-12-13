-- =============================================================================
-- Giftology 2.0 — 0009: Unwrap, Addressless Claims & Giftology Play RPCs
-- Security: SECURITY DEFINER with search_path = public, zero monetary leakage
-- on recipient unwrap/claim portals, strict ownership/token scoping.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Storage Policies for Private 'unwrap-media' Bucket
-- -----------------------------------------------------------------------------
-- Buyers (authenticated or guest checkout) upload recorded/uploaded video/audio
-- into unwrap-media; read access is strictly scoped to admin, order owner, or
-- holder of the matching x-unwrap-token / x-guest-token header.
DROP POLICY IF EXISTS "unwrap_media_buyer_insert" ON storage.objects;
CREATE POLICY "unwrap_media_buyer_insert" ON storage.objects
  FOR INSERT TO public
  WITH CHECK (bucket_id = 'unwrap-media');

DROP POLICY IF EXISTS "unwrap_media_scoped_read" ON storage.objects;
CREATE POLICY "unwrap_media_scoped_read" ON storage.objects
  FOR SELECT TO public
  USING (
    bucket_id = 'unwrap-media'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.gift_unwrap_cards guc
        JOIN public.orders o ON o.id = guc.order_id
        WHERE guc.media_storage_path = storage.objects.name
          AND (
            guc.token = public.request_header('x-unwrap-token')
            OR (auth.uid() IS NOT NULL AND o.user_id = auth.uid())
            OR (
              o.guest_token IS NOT NULL
              AND o.guest_token = public.request_header('x-guest-token')
            )
          )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Buyer Post-Purchase Unwrap Card Studio RPC (Order-Owner Scoped)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_order_unwrap_card(
  p_order_id UUID,
  p_media_type TEXT,
  p_media_storage_path TEXT DEFAULT NULL,
  p_theme TEXT DEFAULT 'editorial_warm',
  p_message_text TEXT DEFAULT NULL,
  p_sender_name TEXT DEFAULT NULL,
  p_recipient_name TEXT DEFAULT NULL,
  p_guest_token TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  order_id UUID,
  token TEXT,
  media_type TEXT,
  media_storage_path TEXT,
  theme TEXT,
  message_text TEXT,
  sender_name TEXT,
  recipient_name TEXT,
  thank_you_reply TEXT,
  scan_count INTEGER,
  first_scanned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_effective_guest_token TEXT;
  v_existing public.gift_unwrap_cards%ROWTYPE;
  v_token TEXT;
  v_clean_theme TEXT;
BEGIN
  IF p_media_type NOT IN ('video', 'audio', 'animated_note') THEN
    RAISE EXCEPTION 'Invalid unwrap media_type: %', p_media_type USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  v_effective_guest_token := COALESCE(
    NULLIF(trim(p_guest_token), ''),
    public.request_header('x-guest-token')
  );

  IF NOT (
    public.is_admin()
    OR (auth.uid() IS NOT NULL AND v_order.user_id = auth.uid())
    OR (
      v_order.guest_token IS NOT NULL
      AND v_effective_guest_token IS NOT NULL
      AND v_order.guest_token = v_effective_guest_token
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized to configure unwrap card for this order'
      USING ERRCODE = '42501';
  END IF;

  v_clean_theme := COALESCE(NULLIF(trim(p_theme), ''), 'editorial_warm');

  SELECT * INTO v_existing
  FROM public.gift_unwrap_cards guc
  WHERE guc.order_id = p_order_id
  ORDER BY guc.created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.gift_unwrap_cards guc
    SET
      media_type = p_media_type,
      media_storage_path = COALESCE(NULLIF(trim(p_media_storage_path), ''), guc.media_storage_path),
      theme = v_clean_theme,
      message_text = NULLIF(trim(COALESCE(p_message_text, '')), ''),
      sender_name = NULLIF(trim(COALESCE(p_sender_name, '')), ''),
      recipient_name = NULLIF(trim(COALESCE(p_recipient_name, '')), '')
    WHERE guc.id = v_existing.id
    RETURNING
      guc.id,
      guc.order_id,
      guc.token,
      guc.media_type,
      guc.media_storage_path,
      guc.theme,
      guc.message_text,
      guc.sender_name,
      guc.recipient_name,
      guc.thank_you_reply,
      guc.scan_count,
      guc.first_scanned_at,
      guc.created_at
    INTO
      id, order_id, token, media_type, media_storage_path, theme,
      message_text, sender_name, recipient_name, thank_you_reply,
      scan_count, first_scanned_at, created_at;

    RETURN NEXT;
    RETURN;
  END IF;

  v_token := encode(gen_random_bytes(16), 'hex');

  INSERT INTO public.gift_unwrap_cards (
    order_id,
    token,
    media_type,
    media_storage_path,
    theme,
    message_text,
    sender_name,
    recipient_name
  )
  VALUES (
    p_order_id,
    v_token,
    p_media_type,
    NULLIF(trim(COALESCE(p_media_storage_path, '')), ''),
    v_clean_theme,
    NULLIF(trim(COALESCE(p_message_text, '')), ''),
    NULLIF(trim(COALESCE(p_sender_name, '')), ''),
    NULLIF(trim(COALESCE(p_recipient_name, '')), '')
  )
  RETURNING
    gift_unwrap_cards.id,
    gift_unwrap_cards.order_id,
    gift_unwrap_cards.token,
    gift_unwrap_cards.media_type,
    gift_unwrap_cards.media_storage_path,
    gift_unwrap_cards.theme,
    gift_unwrap_cards.message_text,
    gift_unwrap_cards.sender_name,
    gift_unwrap_cards.recipient_name,
    gift_unwrap_cards.thank_you_reply,
    gift_unwrap_cards.scan_count,
    gift_unwrap_cards.first_scanned_at,
    gift_unwrap_cards.created_at
  INTO
    id, order_id, token, media_type, media_storage_path, theme,
    message_text, sender_name, recipient_name, thank_you_reply,
    scan_count, first_scanned_at, created_at;

  RETURN NEXT;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Guest Order Account-Claim Helper (1-Tap Post-Purchase Conversion)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_guest_order_to_account(
  p_order_id UUID,
  p_guest_token TEXT
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.orders%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to link order' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(COALESCE(p_guest_token, '')), '') IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND guest_token = p_guest_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_order.user_id IS NOT NULL AND v_order.user_id <> v_uid THEN
    RETURN false;
  END IF;

  UPDATE public.orders
  SET user_id = v_uid,
      updated_at = now()
  WHERE id = p_order_id;

  RETURN true;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Recipient Digital Unwrap RPCs (Zero-Login, Zero Prices)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_unwrap_card_by_token(p_token TEXT)
RETURNS TABLE (
  id UUID,
  media_type TEXT,
  media_storage_path TEXT,
  theme TEXT,
  message_text TEXT,
  sender_name TEXT,
  recipient_name TEXT,
  thank_you_reply TEXT,
  scan_count INTEGER
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_clean_token TEXT := trim(COALESCE(p_token, ''));
BEGIN
  IF v_clean_token = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.gift_unwrap_cards guc
  SET
    scan_count = guc.scan_count + 1,
    first_scanned_at = COALESCE(guc.first_scanned_at, now())
  WHERE guc.token = v_clean_token
  RETURNING
    guc.id,
    guc.media_type,
    guc.media_storage_path,
    guc.theme,
    guc.message_text,
    guc.sender_name,
    guc.recipient_name,
    guc.thank_you_reply,
    guc.scan_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_unwrap_thank_you(
  p_token TEXT,
  p_reply TEXT
)
RETURNS TABLE (
  id UUID,
  thank_you_reply TEXT
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_clean_token TEXT := trim(COALESCE(p_token, ''));
  v_clean_reply TEXT := trim(COALESCE(p_reply, ''));
  v_card public.gift_unwrap_cards%ROWTYPE;
  v_order public.orders%ROWTYPE;
BEGIN
  IF v_clean_token = '' THEN
    RAISE EXCEPTION 'Invalid unwrap token' USING ERRCODE = '22023';
  END IF;

  IF length(v_clean_reply) = 0 OR length(v_clean_reply) > 1000 THEN
    RAISE EXCEPTION 'Thank-you reply must be between 1 and 1000 characters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_card
  FROM public.gift_unwrap_cards guc
  WHERE guc.token = v_clean_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unwrap card not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.gift_unwrap_cards
  SET thank_you_reply = v_clean_reply
  WHERE gift_unwrap_cards.id = v_card.id;

  SELECT * INTO v_order
  FROM public.orders o
  WHERE o.id = v_card.order_id;

  IF FOUND AND v_order.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id,
      channel,
      title,
      body,
      link_url
    )
    VALUES (
      v_order.user_id,
      'in_app',
      'Thank-You Note Received',
      COALESCE(NULLIF(trim(v_card.recipient_name), ''), 'Your recipient')
        || ' sent a thank-you note for order #'
        || v_order.order_number
        || ': "'
        || left(v_clean_reply, 180)
        || '"',
      '/orders/' || v_order.id::text || '/confirmation'
    );
  END IF;

  id := v_card.id;
  thank_you_reply := v_clean_reply;
  RETURN NEXT;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Addressless Gift Claim RPCs (Zero-Login, Zero Monetary Amounts)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_gift_claim_by_token(p_token TEXT)
RETURNS TABLE (
  status TEXT,
  expires_at TIMESTAMPTZ,
  recipient_name TEXT,
  sender_name TEXT,
  item_titles JSONB,
  claimed_at TIMESTAMPTZ,
  preferred_delivery_date DATE,
  max_sla_days INTEGER
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_clean_token TEXT := trim(COALESCE(p_token, ''));
  v_claim public.gift_claims%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_sender TEXT;
  v_items JSONB;
  v_effective_status TEXT;
  v_sla_days INTEGER;
BEGIN
  IF v_clean_token = '' THEN
    RETURN;
  END IF;

  SELECT * INTO v_claim
  FROM public.gift_claims gc
  WHERE gc.claim_token = v_clean_token;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT * INTO v_order
  FROM public.orders o
  WHERE o.id = v_claim.order_id;

  v_effective_status := CASE
    WHEN v_claim.status = 'pending' AND v_claim.expires_at <= now() THEN 'expired'
    ELSE v_claim.status
  END;

  -- Resolve sender name without exposing buyer contact PII or pricing
  SELECT COALESCE(
    NULLIF(trim(v_order.recipient_contact ->> 'sender_name'), ''),
    (
      SELECT NULLIF(trim(gp.sender_name), '')
      FROM public.order_items oi
      JOIN public.gift_personalizations gp ON gp.order_item_id = oi.id
      WHERE oi.order_id = v_order.id
        AND NULLIF(trim(gp.sender_name), '') IS NOT NULL
      LIMIT 1
    ),
    (
      SELECT NULLIF(trim(p.full_name), '')
      FROM public.profiles p
      WHERE p.id = v_order.user_id
    ),
    'Someone special'
  ) INTO v_sender;

  -- Strictly non-monetary item summaries only
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'title', oi.product_title_snapshot,
          'quantity', oi.quantity,
          'variant_label', COALESCE(oi.variant_snapshot ->> 'label', 'Standard')
        )
        ORDER BY oi.created_at ASC
      ),
      '[]'::jsonb
    ),
    COALESCE(MAX(COALESCE(prod.delivery_sla_days, 3)), 3)
  INTO v_items, v_sla_days
  FROM public.order_items oi
  LEFT JOIN public.products prod ON prod.id = oi.product_id
  WHERE oi.order_id = v_claim.order_id;

  status := v_effective_status;
  expires_at := v_claim.expires_at;
  recipient_name := v_claim.recipient_name;
  sender_name := v_sender;
  item_titles := v_items;
  claimed_at := v_claim.claimed_at;
  preferred_delivery_date := v_claim.preferred_delivery_date;
  max_sla_days := v_sla_days;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_gift_claim(
  p_token TEXT,
  p_address JSONB,
  p_phone TEXT,
  p_preferred_date DATE
)
RETURNS TABLE (
  claim_id UUID,
  status TEXT,
  preferred_delivery_date DATE,
  claimed_at TIMESTAMPTZ
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_clean_token TEXT := trim(COALESCE(p_token, ''));
  v_clean_phone TEXT := trim(COALESCE(p_phone, ''));
  v_claim public.gift_claims%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_claimed_ts TIMESTAMPTZ := now();
BEGIN
  IF v_clean_token = '' THEN
    RAISE EXCEPTION 'Claim token is required' USING ERRCODE = '22023';
  END IF;

  IF p_address IS NULL OR jsonb_typeof(p_address) <> 'object' THEN
    RAISE EXCEPTION 'Delivery address object is required' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(trim(COALESCE(p_address ->> 'street_line_1', '')), '') IS NULL
     OR NULLIF(trim(COALESCE(p_address ->> 'city', '')), '') IS NULL
     OR NULLIF(trim(COALESCE(p_address ->> 'state', '')), '') IS NULL
     OR NULLIF(trim(COALESCE(p_address ->> 'pincode', '')), '') IS NULL THEN
    RAISE EXCEPTION 'Complete delivery address (street, city, state, pincode) is required'
      USING ERRCODE = '22023';
  END IF;

  IF length(v_clean_phone) < 10 THEN
    RAISE EXCEPTION 'Valid recipient phone number is required' USING ERRCODE = '22023';
  END IF;

  IF p_preferred_date IS NULL OR p_preferred_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'Preferred delivery date must be today or later' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_claim
  FROM public.gift_claims gc
  WHERE gc.claim_token = v_clean_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gift claim link not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_claim.status = 'claimed' THEN
    RAISE EXCEPTION 'This gift has already been claimed' USING ERRCODE = '22023';
  END IF;

  IF v_claim.status = 'expired' OR v_claim.expires_at <= v_claimed_ts THEN
    UPDATE public.gift_claims
    SET status = 'expired'
    WHERE id = v_claim.id;
    RAISE EXCEPTION 'This gift claim link has expired' USING ERRCODE = '22023';
  END IF;

  UPDATE public.gift_claims
  SET
    status = 'claimed',
    claimed_at = v_claimed_ts,
    claimed_address = p_address,
    recipient_phone = v_clean_phone,
    preferred_delivery_date = p_preferred_date
  WHERE id = v_claim.id;

  SELECT * INTO v_order
  FROM public.orders o
  WHERE o.id = v_claim.order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associated order not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.orders
  SET
    shipping_address_snapshot = p_address,
    scheduled_delivery_date = p_preferred_date,
    fulfillment_status = 'ready_to_pack',
    status = 'processing_fulfillment',
    updated_at = v_claimed_ts
  WHERE id = v_order.id;

  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    notes
  )
  VALUES (
    v_order.id,
    v_order.status,
    'processing_fulfillment',
    'Recipient claimed addressless gift and chose delivery date ' || p_preferred_date::text
  );

  IF v_order.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id,
      channel,
      title,
      body,
      link_url
    )
    VALUES (
      v_order.user_id,
      'in_app',
      'Your Gift Was Claimed!',
      COALESCE(NULLIF(trim(v_claim.recipient_name), ''), 'Your recipient')
        || ' claimed Order #'
        || v_order.order_number
        || ' and scheduled delivery for '
        || p_preferred_date::text
        || '.',
      '/orders/' || v_order.id::text || '/confirmation'
    );
  END IF;

  claim_id := v_claim.id;
  status := 'claimed';
  preferred_delivery_date := p_preferred_date;
  claimed_at := v_claimed_ts;
  RETURN NEXT;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Giftology Play Engagement RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.toggle_play_like(p_video_id UUID)
RETURNS TABLE (
  video_id UUID,
  liked BOOLEAN,
  likes_count INTEGER
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_exists BOOLEAN;
  v_new_count INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to like a Play video' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.play_videos pv
  WHERE pv.id = p_video_id AND pv.is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Play video not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.play_likes pl
    WHERE pl.video_id = p_video_id AND pl.user_id = v_uid
  ) INTO v_exists;

  IF v_exists THEN
    DELETE FROM public.play_likes pl
    WHERE pl.video_id = p_video_id AND pl.user_id = v_uid;

    UPDATE public.play_videos pv
    SET likes_count = GREATEST(0, pv.likes_count - 1)
    WHERE pv.id = p_video_id
    RETURNING pv.likes_count INTO v_new_count;

    video_id := p_video_id;
    liked := false;
    likes_count := v_new_count;
    RETURN NEXT;
  ELSE
    INSERT INTO public.play_likes (video_id, user_id)
    VALUES (p_video_id, v_uid)
    ON CONFLICT DO NOTHING;

    UPDATE public.play_videos pv
    SET likes_count = pv.likes_count + 1
    WHERE pv.id = p_video_id
    RETURNING pv.likes_count INTO v_new_count;

    video_id := p_video_id;
    liked := true;
    likes_count := v_new_count;
    RETURN NEXT;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_play_share(p_video_id UUID)
RETURNS TABLE (
  video_id UUID,
  shares_count INTEGER
)
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_new_count INTEGER;
BEGIN
  PERFORM 1
  FROM public.play_videos pv
  WHERE pv.id = p_video_id AND pv.is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Play video not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.play_shares (video_id, user_id)
  VALUES (p_video_id, auth.uid());

  UPDATE public.play_videos pv
  SET shares_count = pv.shares_count + 1
  WHERE pv.id = p_video_id
  RETURNING pv.shares_count INTO v_new_count;

  video_id := p_video_id;
  shares_count := v_new_count;
  RETURN NEXT;
END;
$$;

-- Safe public read helper for approved Play comments with masked first-name author label
CREATE OR REPLACE FUNCTION public.get_play_comments(p_video_id UUID)
RETURNS TABLE (
  id UUID,
  video_id UUID,
  user_id UUID,
  author_name TEXT,
  body TEXT,
  created_at TIMESTAMPTZ
)
SECURITY DEFINER
SET search_path = public
LANGUAGE sql STABLE AS $$
  SELECT
    pc.id,
    pc.video_id,
    pc.user_id,
    COALESCE(
      NULLIF(split_part(trim(COALESCE(pr.full_name, '')), ' ', 1), ''),
      'Gift Lover'
    ) AS author_name,
    pc.body,
    pc.created_at
  FROM public.play_comments pc
  LEFT JOIN public.profiles pr ON pr.id = pc.user_id
  WHERE pc.video_id = p_video_id
    AND (
      pc.moderation_status = 'approved'
      OR (auth.uid() IS NOT NULL AND pc.user_id = auth.uid())
      OR public.is_admin()
    )
  ORDER BY pc.created_at DESC
  LIMIT 50;
$$;

-- -----------------------------------------------------------------------------
-- 7. Explicit Function Execute Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.upsert_order_unwrap_card(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_order_unwrap_card(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.claim_guest_order_to_account(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_guest_order_to_account(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_unwrap_card_by_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_unwrap_card_by_token(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_unwrap_thank_you(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_unwrap_thank_you(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_gift_claim_by_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_gift_claim_by_token(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_gift_claim(TEXT, JSONB, TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_gift_claim(TEXT, JSONB, TEXT, DATE) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.toggle_play_like(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toggle_play_like(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.record_play_share(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_play_share(UUID) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_play_comments(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_play_comments(UUID) TO anon, authenticated;
