-- =============================================================================
-- Giftology 2.0 — 0011: Admin Fulfilment, Proof Review, Claim Override &
--                       Return Inspection RPCs
-- Security: SECURITY DEFINER with search_path = public, RBAC via has_staff_role,
--           immutable audit logging via public.log_admin_activity.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Review Personalization Proof (Approve or Request Revision)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_personalization_proof(
  p_personalization_id UUID,
  p_decision TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_gp public.gift_personalizations%ROWTYPE;
  v_gp_after public.gift_personalizations%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_clean_reason TEXT := NULLIF(BTRIM(COALESCE(p_reason, '')), '');
  v_remaining_unapproved INTEGER := 0;
  v_has_pending_claim BOOLEAN := false;
  v_before JSONB;
  v_after JSONB;
BEGIN
  IF NOT public.has_staff_role('operations') THEN
    RAISE EXCEPTION 'Forbidden: operations role required' USING ERRCODE = '42501';
  END IF;

  IF p_personalization_id IS NULL THEN
    RAISE EXCEPTION 'p_personalization_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_decision NOT IN ('approved', 'needs_revision') THEN
    RAISE EXCEPTION 'Invalid proof decision: %. Must be approved or needs_revision.', p_decision
      USING ERRCODE = '22023';
  END IF;

  IF p_decision = 'needs_revision' AND v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'Revision reason is required when marking a proof as needs_revision'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_gp
  FROM public.gift_personalizations gp
  WHERE gp.id = p_personalization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Personalization record % not found', p_personalization_id
      USING ERRCODE = 'P0002';
  END IF;

  v_before := to_jsonb(v_gp);

  UPDATE public.gift_personalizations
  SET
    proof_status = p_decision,
    revision_reason = CASE
      WHEN p_decision = 'needs_revision' THEN v_clean_reason
      ELSE NULL
    END,
    updated_at = now()
  WHERE id = p_personalization_id
  RETURNING * INTO v_gp_after;

  v_after := to_jsonb(v_gp_after);

  IF v_gp.order_item_id IS NOT NULL THEN
    SELECT o.*
    INTO v_order
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.id = v_gp.order_item_id
    FOR UPDATE OF o;

    IF FOUND THEN
      IF p_decision = 'approved' THEN
        SELECT COUNT(*)::INTEGER
        INTO v_remaining_unapproved
        FROM public.order_items oi
        JOIN public.gift_personalizations gp ON gp.order_item_id = oi.id
        WHERE oi.order_id = v_order.id
          AND gp.proof_status <> 'approved';

        SELECT EXISTS (
          SELECT 1
          FROM public.gift_claims gc
          WHERE gc.order_id = v_order.id
            AND gc.status = 'pending'
        ) INTO v_has_pending_claim;

        IF v_remaining_unapproved = 0
           AND NOT v_has_pending_claim
           AND v_order.fulfillment_status IN ('pending', 'proof_review') THEN
          UPDATE public.orders
          SET
            fulfillment_status = 'ready_to_pack',
            status = CASE
              WHEN status IN ('paid', 'processing_fulfillment') THEN 'ready_to_pack'
              ELSE status
            END,
            updated_at = now()
          WHERE id = v_order.id;

          INSERT INTO public.order_status_history (
            order_id,
            from_status,
            to_status,
            actor_id,
            notes
          )
          VALUES (
            v_order.id,
            v_order.status,
            'ready_to_pack',
            auth.uid(),
            'All personalization proofs approved; order moved to Ready to Pack.'
          );
        END IF;
      ELSE
        -- needs_revision: keep order in proof_review unless awaiting claim
        IF v_order.fulfillment_status NOT IN ('awaiting_claim', 'dispatched', 'delivered', 'returned') THEN
          UPDATE public.orders
          SET
            fulfillment_status = 'proof_review',
            updated_at = now()
          WHERE id = v_order.id;
        END IF;

        INSERT INTO public.order_status_history (
          order_id,
          from_status,
          to_status,
          actor_id,
          notes
        )
        VALUES (
          v_order.id,
          v_order.status,
          'proof_review',
          auth.uid(),
          format('Personalization proof flagged for revision: %s', v_clean_reason)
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
            'Action Needed: Re-upload Personalization Photo',
            format(
              'Your customization for Order #%s needs an update (%s). Please upload a clearer file so we can pack your gift.',
              v_order.order_number,
              v_clean_reason
            ),
            '/orders/' || v_order.id::text || '/confirmation'
          );
        END IF;
      END IF;
    END IF;
  END IF;

  PERFORM public.log_admin_activity(
    'review_personalization_proof',
    'gift_personalizations',
    p_personalization_id,
    v_before,
    v_after,
    jsonb_build_object(
      'decision', p_decision,
      'reason', v_clean_reason,
      'order_id', v_order.id
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_personalization_proof(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_personalization_proof(UUID, TEXT, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Manual Claim Address Override (Support & Operations)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_override_claim_address(
  p_claim_id UUID,
  p_address JSONB,
  p_phone TEXT,
  p_delivery_date DATE DEFAULT NULL
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_claim public.gift_claims%ROWTYPE;
  v_claim_after public.gift_claims%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_clean_phone TEXT := BTRIM(COALESCE(p_phone, ''));
  v_delivery_date DATE;
  v_now TIMESTAMPTZ := now();
  v_before JSONB;
  v_after JSONB;
BEGIN
  IF NOT (public.has_staff_role('support') OR public.has_staff_role('operations')) THEN
    RAISE EXCEPTION 'Forbidden: support or operations role required' USING ERRCODE = '42501';
  END IF;

  IF p_claim_id IS NULL THEN
    RAISE EXCEPTION 'p_claim_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_address IS NULL OR jsonb_typeof(p_address) <> 'object' THEN
    RAISE EXCEPTION 'Delivery address object is required' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(BTRIM(COALESCE(p_address ->> 'street_line_1', '')), '') IS NULL
     OR NULLIF(BTRIM(COALESCE(p_address ->> 'city', '')), '') IS NULL
     OR NULLIF(BTRIM(COALESCE(p_address ->> 'state', '')), '') IS NULL
     OR NULLIF(BTRIM(COALESCE(p_address ->> 'pincode', '')), '') IS NULL THEN
    RAISE EXCEPTION 'Complete delivery address (street_line_1, city, state, pincode) is required'
      USING ERRCODE = '22023';
  END IF;

  IF length(v_clean_phone) < 10 THEN
    RAISE EXCEPTION 'Valid recipient phone number (at least 10 digits) is required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_claim
  FROM public.gift_claims gc
  WHERE gc.id = p_claim_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gift claim % not found', p_claim_id USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_claim.order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % not found for claim %', v_claim.order_id, p_claim_id
      USING ERRCODE = 'P0002';
  END IF;

  v_delivery_date := COALESCE(p_delivery_date, v_claim.preferred_delivery_date, v_order.scheduled_delivery_date);

  v_before := jsonb_build_object(
    'claim', to_jsonb(v_claim),
    'order_status', v_order.status,
    'order_fulfillment_status', v_order.fulfillment_status,
    'shipping_address_snapshot', v_order.shipping_address_snapshot,
    'scheduled_delivery_date', v_order.scheduled_delivery_date
  );

  UPDATE public.gift_claims
  SET
    status = 'claimed',
    claimed_at = COALESCE(claimed_at, v_now),
    claimed_address = p_address,
    recipient_phone = v_clean_phone,
    preferred_delivery_date = v_delivery_date
  WHERE id = p_claim_id
  RETURNING * INTO v_claim_after;

  UPDATE public.orders
  SET
    shipping_address_snapshot = p_address,
    scheduled_delivery_date = v_delivery_date,
    fulfillment_status = 'ready_to_pack',
    status = 'processing_fulfillment',
    updated_at = v_now
  WHERE id = v_order.id;

  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    actor_id,
    notes
  )
  VALUES (
    v_order.id,
    v_order.status,
    'processing_fulfillment',
    auth.uid(),
    format(
      'Manual claim address override by staff (phone: %s%s).',
      v_clean_phone,
      CASE WHEN v_delivery_date IS NOT NULL THEN ', delivery date: ' || v_delivery_date::text ELSE '' END
    )
  );

  v_after := jsonb_build_object(
    'claim', to_jsonb(v_claim_after),
    'order_status', 'processing_fulfillment',
    'order_fulfillment_status', 'ready_to_pack',
    'shipping_address_snapshot', p_address,
    'scheduled_delivery_date', v_delivery_date
  );

  PERFORM public.log_admin_activity(
    'override_claim_address',
    'gift_claims',
    p_claim_id,
    v_before,
    v_after,
    jsonb_build_object(
      'order_id', v_order.id,
      'phone', v_clean_phone,
      'delivery_date', v_delivery_date
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_override_claim_address(UUID, JSONB, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_override_claim_address(UUID, JSONB, TEXT, DATE) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Resend Claim Notification & Audit Log (Support & Operations)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_resend_claim_reminder(
  p_claim_id UUID,
  p_channel TEXT DEFAULT 'whatsapp'
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_claim public.gift_claims%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_clean_channel TEXT := COALESCE(NULLIF(BTRIM(p_channel), ''), 'whatsapp');
BEGIN
  IF NOT (public.has_staff_role('support') OR public.has_staff_role('operations')) THEN
    RAISE EXCEPTION 'Forbidden: support or operations role required' USING ERRCODE = '42501';
  END IF;

  IF v_clean_channel NOT IN ('in_app', 'email', 'whatsapp') THEN
    RAISE EXCEPTION 'Invalid notification channel: %', v_clean_channel USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_claim
  FROM public.gift_claims gc
  WHERE gc.id = p_claim_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gift claim % not found', p_claim_id USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order
  FROM public.orders o
  WHERE o.id = v_claim.order_id;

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
      v_clean_channel,
      'Gift Claim Reminder Sent',
      format(
        'A %s reminder was dispatched for unclaimed gift Order #%s (%s).',
        v_clean_channel,
        v_order.order_number,
        COALESCE(NULLIF(BTRIM(v_claim.recipient_name), ''), 'Recipient')
      ),
      '/claim/' || v_claim.claim_token
    );
  END IF;

  PERFORM public.log_admin_activity(
    'resend_claim_reminder',
    'gift_claims',
    p_claim_id,
    jsonb_build_object('status', v_claim.status),
    jsonb_build_object('reminder_channel', v_clean_channel, 'reminded_at', now()),
    jsonb_build_object('order_id', v_claim.order_id, 'channel', v_clean_channel)
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resend_claim_reminder(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resend_claim_reminder(UUID, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Update Order Fulfilment, Shipments & NDR Triage (Operations)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_order_fulfillment(
  p_order_id UUID,
  p_fulfillment_status TEXT,
  p_awb_code TEXT DEFAULT NULL,
  p_courier_name TEXT DEFAULT NULL,
  p_ndr_status TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_order_after public.orders%ROWTYPE;
  v_shipment public.shipments%ROWTYPE;
  v_clean_awb TEXT := NULLIF(BTRIM(COALESCE(p_awb_code, '')), '');
  v_clean_courier TEXT := NULLIF(BTRIM(COALESCE(p_courier_name, '')), '');
  v_clean_ndr TEXT := NULLIF(BTRIM(COALESCE(p_ndr_status, '')), '');
  v_clean_notes TEXT := NULLIF(BTRIM(COALESCE(p_notes, '')), '');
  v_next_order_status TEXT;
  v_history_note TEXT;
  v_before JSONB;
  v_after JSONB;
BEGIN
  IF NOT public.has_staff_role('operations') THEN
    RAISE EXCEPTION 'Forbidden: operations role required' USING ERRCODE = '42501';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'p_order_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_fulfillment_status NOT IN (
    'pending', 'awaiting_claim', 'proof_review', 'ready_to_pack',
    'dispatched', 'ndr', 'delivered', 'returned'
  ) THEN
    RAISE EXCEPTION 'Invalid fulfillment_status: %', p_fulfillment_status
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % not found', p_order_id USING ERRCODE = 'P0002';
  END IF;

  v_before := to_jsonb(v_order);

  v_next_order_status := CASE
    WHEN p_fulfillment_status = 'dispatched' THEN 'dispatched'
    WHEN p_fulfillment_status = 'delivered' THEN 'delivered'
    WHEN p_fulfillment_status = 'ready_to_pack' AND v_order.status IN ('paid', 'processing_fulfillment') THEN 'ready_to_pack'
    ELSE v_order.status
  END;

  UPDATE public.orders
  SET
    fulfillment_status = p_fulfillment_status,
    status = v_next_order_status,
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order_after;

  IF v_clean_awb IS NOT NULL OR v_clean_ndr IS NOT NULL OR v_clean_courier IS NOT NULL THEN
    SELECT *
    INTO v_shipment
    FROM public.shipments s
    WHERE s.order_id = p_order_id
    ORDER BY s.created_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.shipments
      SET
        awb_code = COALESCE(v_clean_awb, awb_code),
        courier_name = COALESCE(v_clean_courier, courier_name),
        ndr_status = CASE
          WHEN p_ndr_status IS NOT NULL THEN v_clean_ndr
          ELSE ndr_status
        END,
        status = p_fulfillment_status,
        updated_at = now()
      WHERE id = v_shipment.id;
    ELSE
      INSERT INTO public.shipments (
        order_id,
        provider,
        awb_code,
        courier_name,
        status,
        ndr_status
      )
      VALUES (
        p_order_id,
        'shiprocket',
        v_clean_awb,
        v_clean_courier,
        p_fulfillment_status,
        v_clean_ndr
      );
    END IF;
  END IF;

  v_history_note := COALESCE(
    v_clean_notes,
    format(
      'Fulfilment status updated to %s%s%s',
      p_fulfillment_status,
      CASE WHEN v_clean_awb IS NOT NULL THEN format(' · AWB: %s', v_clean_awb) ELSE '' END,
      CASE WHEN v_clean_ndr IS NOT NULL THEN format(' · NDR: %s', v_clean_ndr) ELSE '' END
    )
  );

  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    actor_id,
    notes
  )
  VALUES (
    p_order_id,
    v_order.status,
    CASE WHEN v_next_order_status <> v_order.status THEN v_next_order_status ELSE p_fulfillment_status END,
    auth.uid(),
    v_history_note
  );

  v_after := to_jsonb(v_order_after);

  PERFORM public.log_admin_activity(
    'update_order_fulfillment',
    'orders',
    p_order_id,
    v_before,
    v_after,
    jsonb_build_object(
      'fulfillment_status', p_fulfillment_status,
      'awb_code', v_clean_awb,
      'courier_name', v_clean_courier,
      'ndr_status', v_clean_ndr,
      'notes', v_clean_notes
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_order_fulfillment(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_order_fulfillment(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Record Return Inspection (Operations)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_record_return_inspection(
  p_return_id UUID,
  p_condition TEXT,
  p_resolution TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_return public.return_requests%ROWTYPE;
  v_return_after public.return_requests%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_clean_notes TEXT := NULLIF(BTRIM(COALESCE(p_notes, '')), '');
  v_before JSONB;
  v_after JSONB;
BEGIN
  IF NOT public.has_staff_role('operations') THEN
    RAISE EXCEPTION 'Forbidden: operations role required' USING ERRCODE = '42501';
  END IF;

  IF p_return_id IS NULL THEN
    RAISE EXCEPTION 'p_return_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_condition NOT IN ('intact', 'damaged_in_transit', 'opened_seals') THEN
    RAISE EXCEPTION 'Invalid inspection_condition: %', p_condition USING ERRCODE = '22023';
  END IF;

  IF p_resolution NOT IN ('inspected', 'refunded', 'rejected') THEN
    RAISE EXCEPTION 'Invalid return resolution status: %', p_resolution USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_return
  FROM public.return_requests rr
  WHERE rr.id = p_return_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Return request % not found', p_return_id USING ERRCODE = 'P0002';
  END IF;

  v_before := to_jsonb(v_return);

  UPDATE public.return_requests
  SET
    inspection_condition = p_condition,
    status = p_resolution,
    notes = COALESCE(v_clean_notes, notes),
    updated_at = now()
  WHERE id = p_return_id
  RETURNING * INTO v_return_after;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = v_return.order_id
  FOR UPDATE;

  IF FOUND THEN
    IF p_resolution IN ('inspected', 'refunded') THEN
      UPDATE public.orders
      SET
        fulfillment_status = 'returned',
        updated_at = now()
      WHERE id = v_order.id;
    END IF;

    INSERT INTO public.order_status_history (
      order_id,
      from_status,
      to_status,
      actor_id,
      notes
    )
    VALUES (
      v_order.id,
      v_order.status,
      CASE WHEN p_resolution IN ('inspected', 'refunded') THEN 'returned' ELSE v_order.status END,
      auth.uid(),
      format(
        'Return inspected (%s) -> %s%s',
        p_condition,
        p_resolution,
        CASE WHEN v_clean_notes IS NOT NULL THEN ': ' || v_clean_notes ELSE '' END
      )
    );
  END IF;

  v_after := to_jsonb(v_return_after);

  PERFORM public.log_admin_activity(
    'record_return_inspection',
    'return_requests',
    p_return_id,
    v_before,
    v_after,
    jsonb_build_object(
      'order_id', v_return.order_id,
      'condition', p_condition,
      'resolution', p_resolution,
      'notes', v_clean_notes
    )
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_return_inspection(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_return_inspection(UUID, TEXT, TEXT, TEXT) TO authenticated, service_role;
