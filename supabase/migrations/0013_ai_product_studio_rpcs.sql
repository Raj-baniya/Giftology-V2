-- =============================================================================
-- Giftology 2.0 — 0013: Phase 5B AI Product Studio FinOps & Atomic Commit RPCs
-- Audited SECURITY DEFINER RPCs with strict RBAC, zero-guessing price guard,
-- always-available variant defaults, and immutable audit trail.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schema Alignment for Vision Scanner & Workbench Confidence/Missing Fields
-- -----------------------------------------------------------------------------
ALTER TABLE public.product_intake_items
  ADD COLUMN IF NOT EXISTS missing_required_fields TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(4,3);

-- -----------------------------------------------------------------------------
-- 2. admin_get_ai_finops_status()
--    Returns current month AI spend, configured USD cap, remaining budget,
--    total intake jobs, and pending review item count.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_ai_finops_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_raw_cap TEXT;
  v_monthly_cap_usd NUMERIC(12,2) := 50.00;
  v_month_start TIMESTAMPTZ;
  v_month_spend_usd NUMERIC(12,6) := 0;
  v_remaining_usd NUMERIC(12,6) := 50.00;
  v_total_jobs INTEGER := 0;
  v_pending_review_items INTEGER := 0;
BEGIN
  IF NOT (
    public.is_admin()
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: admin privileges required'
      USING ERRCODE = '42501';
  END IF;

  SELECT s.value #>> '{}'
  INTO v_raw_cap
  FROM public.settings s
  WHERE s.key = 'ai_monthly_budget_usd'
  LIMIT 1;

  IF v_raw_cap IS NOT NULL AND BTRIM(v_raw_cap) ~ '^[0-9]+(\.[0-9]+)?$' THEN
    v_monthly_cap_usd := GREATEST(0, BTRIM(v_raw_cap)::NUMERIC(12,2));
  END IF;

  v_month_start := date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';

  SELECT COALESCE(SUM(l.estimated_usd), 0)::NUMERIC(12,6)
  INTO v_month_spend_usd
  FROM public.ai_usage_ledger l
  WHERE l.created_at >= v_month_start;

  v_remaining_usd := GREATEST(0, v_monthly_cap_usd - v_month_spend_usd);

  SELECT COUNT(*)::INTEGER
  INTO v_total_jobs
  FROM public.product_intake_jobs;

  SELECT COUNT(*)::INTEGER
  INTO v_pending_review_items
  FROM public.product_intake_items
  WHERE review_status IN ('pending', 'needs_input', 'ready');

  RETURN jsonb_build_object(
    'monthly_cap_usd', ROUND(v_monthly_cap_usd, 2),
    'month_spend_usd', ROUND(v_month_spend_usd, 6),
    'remaining_usd', ROUND(v_remaining_usd, 6),
    'total_jobs', v_total_jobs,
    'pending_review_items', v_pending_review_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_ai_finops_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_ai_finops_status() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. commit_intake_item_to_catalog(p_intake_item_id, p_target_status)
--    Atomically creates (or promotes from draft_saved) product, media, variants
--    (enforcing is_available = true, track_inventory = false), gift tags,
--    collection links, intake audit receipt, and admin_activity_logs record.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commit_intake_item_to_catalog(
  p_intake_item_id UUID,
  p_target_status TEXT DEFAULT 'draft'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_target_status TEXT := LOWER(BTRIM(COALESCE(p_target_status, 'draft')));
  v_item public.product_intake_items%ROWTYPE;
  v_job public.product_intake_jobs%ROWTYPE;
  v_title TEXT;
  v_base_slug TEXT;
  v_slug TEXT;
  v_valid_subcategory_id UUID := NULL;
  v_product_id UUID;
  v_product_row JSONB;
  v_media_url TEXT;
  v_media_idx INTEGER := 0;
  v_source_hash TEXT;
  v_variants JSONB;
  v_var_elem JSONB;
  v_var_idx INTEGER := 0;
  v_var_label TEXT;
  v_var_price NUMERIC(10,2);
  v_var_compare NUMERIC(10,2);
  v_var_weight INTEGER;
  v_var_sku TEXT;
  v_var_attrs JSONB;
  v_inserted_variants INTEGER := 0;
  v_tag_elem JSONB;
  v_tag_slug TEXT;
  v_tag_weight INTEGER;
  v_tag_id UUID;
  v_collection_id UUID;
  v_col_slug TEXT;
  v_audit_receipt JSONB;
  v_next_review_status TEXT;
  v_remaining_open INTEGER := 0;
BEGIN
  IF NOT (
    public.has_staff_role('catalog_manager')
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: requires catalog_manager or super_admin role'
      USING ERRCODE = '42501';
  END IF;

  IF v_target_status NOT IN ('draft', 'active') THEN
    RAISE EXCEPTION 'Invalid p_target_status: must be draft or active'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_item
  FROM public.product_intake_items
  WHERE id = p_intake_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intake item not found'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_job
  FROM public.product_intake_jobs
  WHERE id = v_item.job_id;

  v_title := COALESCE(NULLIF(BTRIM(v_item.title), ''), '');

  -- Strict live publish validations (Zero-Guessing Price & Valid Taxonomy)
  IF v_target_status = 'active' THEN
    IF v_title = '' THEN
      RAISE EXCEPTION 'Cannot publish product without a title'
        USING ERRCODE = '22023';
    END IF;

    IF v_item.base_price IS NULL OR v_item.base_price < 0 THEN
      RAISE EXCEPTION 'Cannot publish product without a valid non-negative base_price'
        USING ERRCODE = '22023';
    END IF;

    IF v_item.category_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.categories c WHERE c.id = v_item.category_id
    ) THEN
      RAISE EXCEPTION 'Cannot publish product without a valid category_id'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_title = '' THEN
    v_title := 'Untitled Gift Draft';
  END IF;

  IF v_item.subcategory_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.subcategories sc
    WHERE sc.id = v_item.subcategory_id
      AND (v_item.category_id IS NULL OR sc.category_id = v_item.category_id)
  ) THEN
    v_valid_subcategory_id := v_item.subcategory_id;
  END IF;

  v_next_review_status := CASE
    WHEN v_target_status = 'active' THEN 'published'
    ELSE 'draft_saved'
  END;

  -- If already committed as draft_saved and now promoting to active, update the existing product atomically
  IF v_item.committed_product_id IS NOT NULL THEN
    IF v_item.review_status = 'draft_saved' AND v_target_status = 'active' THEN
      UPDATE public.products
      SET
        category_id = v_item.category_id,
        subcategory_id = v_valid_subcategory_id,
        title = v_title,
        short_description = NULLIF(BTRIM(COALESCE(v_item.short_description, '')), ''),
        long_description = NULLIF(BTRIM(COALESCE(v_item.long_description, '')), ''),
        bullet_points = COALESCE(v_item.bullet_points, '[]'::jsonb),
        status = 'active',
        is_personalizable = COALESCE(v_item.is_personalizable, false),
        personalization_schema = COALESCE(v_item.personalization_schema, '{}'::jsonb),
        is_hamper_eligible = COALESCE(v_item.is_hamper_eligible, false),
        showcase_video_url = NULLIF(BTRIM(COALESCE(v_item.showcase_video_url, '')), ''),
        dimensions_care = COALESCE(v_item.dimensions_care, '{}'::jsonb),
        seo_title = NULLIF(BTRIM(COALESCE(v_item.seo_title, '')), ''),
        seo_description = NULLIF(BTRIM(COALESCE(v_item.seo_description, '')), ''),
        updated_at = now()
      WHERE id = v_item.committed_product_id
      RETURNING id, to_jsonb(products.*) INTO v_product_id, v_product_row;

      -- Ensure at least one always-available variant exists if draft had none
      IF NOT EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.product_id = v_product_id) THEN
        v_var_sku := NULLIF(UPPER(BTRIM(COALESCE(v_item.sku, ''))), '');
        IF v_var_sku IS NULL THEN
          v_var_sku := 'GFT-' || UPPER(substr(replace(v_product_id::text, '-', ''), 1, 8));
        END IF;
        WHILE EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.sku = v_var_sku) LOOP
          v_var_sku := 'GFT-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
        END LOOP;

        INSERT INTO public.product_variants (
          product_id, label, sku, price, compare_at_price,
          is_available, track_inventory, weight_grams
        )
        VALUES (
          v_product_id, 'Standard', v_var_sku, v_item.base_price, v_item.compare_at_price,
          true, false, COALESCE(v_item.weight_grams, 250)
        );
      ELSE
        UPDATE public.product_variants
        SET
          price = v_item.base_price,
          compare_at_price = v_item.compare_at_price,
          is_available = true,
          track_inventory = false,
          updated_at = now()
        WHERE product_id = v_product_id
          AND label = 'Standard';
      END IF;

      v_audit_receipt := jsonb_build_object(
        'committed_at', now(),
        'committed_by', auth.uid(),
        'target_status', v_target_status,
        'product_id', v_product_id,
        'intake_item_id', p_intake_item_id,
        'job_id', v_item.job_id,
        'source_hashes', COALESCE(to_jsonb(v_item.source_hashes), '[]'::jsonb),
        'processing_mode', v_job.processing_mode,
        'backdrop_preset', v_job.backdrop_preset,
        'confidence_score', v_item.confidence_score
      );

      UPDATE public.product_intake_items
      SET
        review_status = 'published',
        audit_receipt = v_audit_receipt,
        missing_required_fields = '{}',
        updated_at = now()
      WHERE id = p_intake_item_id;

      PERFORM public.log_admin_activity(
        'intake_commit_' || v_target_status,
        'products',
        v_product_id,
        NULL,
        v_product_row,
        jsonb_build_object('intake_item_id', p_intake_item_id, 'job_id', v_item.job_id, 'promoted_from_draft', true)
      );

      RETURN v_product_id;
    END IF;

    RAISE EXCEPTION 'Intake item is already committed to product %', v_item.committed_product_id
      USING ERRCODE = '23505';
  END IF;

  -- Generate unique slug
  v_base_slug := COALESCE(
    NULLIF(trim(both '-' from regexp_replace(lower(COALESCE(v_item.slug, '')), '[^a-z0-9]+', '-', 'g')), ''),
    NULLIF(trim(both '-' from regexp_replace(lower(v_title), '[^a-z0-9]+', '-', 'g')), ''),
    'gift-' || substr(replace(v_item.id::text, '-', ''), 1, 8)
  );

  v_slug := v_base_slug;
  WHILE EXISTS (SELECT 1 FROM public.products p WHERE p.slug = v_slug) LOOP
    v_slug := v_base_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  END LOOP;

  -- 1. Insert product
  INSERT INTO public.products (
    category_id,
    subcategory_id,
    title,
    slug,
    short_description,
    long_description,
    bullet_points,
    status,
    is_personalizable,
    personalization_schema,
    is_hamper_eligible,
    showcase_video_url,
    dimensions_care,
    seo_title,
    seo_description
  )
  VALUES (
    CASE WHEN v_item.category_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.categories c WHERE c.id = v_item.category_id)
      THEN v_item.category_id ELSE NULL END,
    v_valid_subcategory_id,
    v_title,
    v_slug,
    NULLIF(BTRIM(COALESCE(v_item.short_description, '')), ''),
    NULLIF(BTRIM(COALESCE(v_item.long_description, '')), ''),
    COALESCE(v_item.bullet_points, '[]'::jsonb),
    v_target_status,
    COALESCE(v_item.is_personalizable, false),
    COALESCE(v_item.personalization_schema, '{}'::jsonb),
    COALESCE(v_item.is_hamper_eligible, false),
    NULLIF(BTRIM(COALESCE(v_item.showcase_video_url, '')), ''),
    COALESCE(v_item.dimensions_care, '{}'::jsonb),
    NULLIF(BTRIM(COALESCE(v_item.seo_title, '')), ''),
    NULLIF(BTRIM(COALESCE(v_item.seo_description, '')), '')
  )
  RETURNING id, to_jsonb(products.*) INTO v_product_id, v_product_row;

  -- 2. Insert product_media (first studio_image_urls[1] marked is_primary = true)
  IF COALESCE(array_length(v_item.studio_image_urls, 1), 0) > 0 THEN
    v_media_idx := 0;
    FOR v_media_url IN
      SELECT u
      FROM unnest(v_item.studio_image_urls) AS u
      WHERE NULLIF(BTRIM(COALESCE(u, '')), '') IS NOT NULL
    LOOP
      v_media_idx := v_media_idx + 1;
      v_source_hash := NULL;
      IF COALESCE(array_length(v_item.source_hashes, 1), 0) >= v_media_idx THEN
        v_source_hash := v_item.source_hashes[v_media_idx];
      ELSIF COALESCE(array_length(v_item.source_hashes, 1), 0) >= 1 THEN
        v_source_hash := v_item.source_hashes[1];
      END IF;

      INSERT INTO public.product_media (
        product_id,
        url,
        alt_text,
        media_type,
        is_primary,
        source_hash,
        sort_order
      )
      VALUES (
        v_product_id,
        BTRIM(v_media_url),
        v_title,
        'image',
        (v_media_idx = 1),
        v_source_hash,
        v_media_idx - 1
      );
    END LOOP;
  END IF;

  -- 3. Insert product_variants (Always-Available Policy: is_available = true, track_inventory = false)
  v_variants := COALESCE(v_item.variants, '[]'::jsonb);
  IF jsonb_typeof(v_variants) = 'array' AND jsonb_array_length(v_variants) > 0 THEN
    FOR v_var_elem IN SELECT value FROM jsonb_array_elements(v_variants)
    LOOP
      v_var_idx := v_var_idx + 1;
      v_var_label := COALESCE(NULLIF(BTRIM(v_var_elem ->> 'label'), ''), 'Standard');

      v_var_price := v_item.base_price;
      IF NULLIF(BTRIM(COALESCE(v_var_elem ->> 'price', '')), '') IS NOT NULL
         AND BTRIM(v_var_elem ->> 'price') ~ '^[0-9]+(\.[0-9]+)?$' THEN
        v_var_price := BTRIM(v_var_elem ->> 'price')::NUMERIC(10,2);
      END IF;

      IF v_var_price IS NULL THEN
        CONTINUE;
      END IF;

      v_var_compare := v_item.compare_at_price;
      IF NULLIF(BTRIM(COALESCE(v_var_elem ->> 'compare_at_price', '')), '') IS NOT NULL
         AND BTRIM(v_var_elem ->> 'compare_at_price') ~ '^[0-9]+(\.[0-9]+)?$' THEN
        v_var_compare := BTRIM(v_var_elem ->> 'compare_at_price')::NUMERIC(10,2);
      END IF;

      v_var_weight := COALESCE(v_item.weight_grams, 250);
      IF NULLIF(BTRIM(COALESCE(v_var_elem ->> 'weight_grams', '')), '') IS NOT NULL
         AND BTRIM(v_var_elem ->> 'weight_grams') ~ '^[0-9]+$' THEN
        v_var_weight := BTRIM(v_var_elem ->> 'weight_grams')::INTEGER;
      END IF;

      v_var_sku := NULLIF(UPPER(BTRIM(COALESCE(v_var_elem ->> 'sku', ''))), '');
      IF v_var_sku IS NULL AND v_var_idx = 1 THEN
        v_var_sku := NULLIF(UPPER(BTRIM(COALESCE(v_item.sku, ''))), '');
      END IF;
      IF v_var_sku IS NULL THEN
        v_var_sku := 'GFT-' || UPPER(substr(replace(v_product_id::text, '-', ''), 1, 6)) || '-' || v_var_idx;
      END IF;
      WHILE EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.sku = v_var_sku) LOOP
        v_var_sku := 'GFT-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      END LOOP;

      v_var_attrs := CASE
        WHEN jsonb_typeof(v_var_elem -> 'attributes') = 'object' THEN v_var_elem -> 'attributes'
        ELSE '{}'::jsonb
      END;

      INSERT INTO public.product_variants (
        product_id,
        label,
        sku,
        price,
        compare_at_price,
        is_available,
        track_inventory,
        weight_grams,
        attributes
      )
      VALUES (
        v_product_id,
        v_var_label,
        v_var_sku,
        v_var_price,
        v_var_compare,
        true,
        false,
        v_var_weight,
        v_var_attrs
      );

      v_inserted_variants := v_inserted_variants + 1;
    END LOOP;
  END IF;

  IF v_inserted_variants = 0 AND v_item.base_price IS NOT NULL THEN
    v_var_sku := NULLIF(UPPER(BTRIM(COALESCE(v_item.sku, ''))), '');
    IF v_var_sku IS NULL THEN
      v_var_sku := 'GFT-' || UPPER(substr(replace(v_product_id::text, '-', ''), 1, 8));
    END IF;
    WHILE EXISTS (SELECT 1 FROM public.product_variants pv WHERE pv.sku = v_var_sku) LOOP
      v_var_sku := 'GFT-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    END LOOP;

    INSERT INTO public.product_variants (
      product_id,
      label,
      sku,
      price,
      compare_at_price,
      is_available,
      track_inventory,
      weight_grams
    )
    VALUES (
      v_product_id,
      'Standard',
      v_var_sku,
      v_item.base_price,
      v_item.compare_at_price,
      true,
      false,
      COALESCE(v_item.weight_grams, 250)
    );
  END IF;

  -- 4a. Insert product_gift_tags (supports [{slug, relevance_weight}] or ["slug"])
  IF jsonb_typeof(COALESCE(v_item.suggested_tag_slugs, '[]'::jsonb)) = 'array' THEN
    FOR v_tag_elem IN SELECT value FROM jsonb_array_elements(COALESCE(v_item.suggested_tag_slugs, '[]'::jsonb))
    LOOP
      v_tag_slug := NULL;
      v_tag_weight := 50;

      IF jsonb_typeof(v_tag_elem) = 'string' THEN
        v_tag_slug := NULLIF(BTRIM(v_tag_elem #>> '{}'), '');
      ELSIF jsonb_typeof(v_tag_elem) = 'object' THEN
        v_tag_slug := COALESCE(
          NULLIF(BTRIM(v_tag_elem ->> 'slug'), ''),
          NULLIF(BTRIM(v_tag_elem ->> 'tag_slug'), '')
        );
        IF NULLIF(BTRIM(COALESCE(v_tag_elem ->> 'relevance_weight', v_tag_elem ->> 'weight', '')), '') IS NOT NULL
           AND BTRIM(COALESCE(v_tag_elem ->> 'relevance_weight', v_tag_elem ->> 'weight', '')) ~ '^-?[0-9]+$' THEN
          v_tag_weight := BTRIM(COALESCE(v_tag_elem ->> 'relevance_weight', v_tag_elem ->> 'weight'))::INTEGER;
        END IF;
      END IF;

      IF v_tag_slug IS NULL THEN
        CONTINUE;
      END IF;

      v_tag_weight := LEAST(100, GREATEST(1, v_tag_weight));

      SELECT gt.id INTO v_tag_id
      FROM public.gift_tags gt
      WHERE gt.slug = v_tag_slug
      LIMIT 1;

      IF v_tag_id IS NOT NULL THEN
        INSERT INTO public.product_gift_tags (product_id, tag_id, relevance_weight)
        VALUES (v_product_id, v_tag_id, v_tag_weight)
        ON CONFLICT (product_id, tag_id) DO UPDATE
          SET relevance_weight = EXCLUDED.relevance_weight;
      END IF;
    END LOOP;
  END IF;

  -- 4b. Insert collection_products matching suggested_collection_slugs
  IF COALESCE(array_length(v_item.suggested_collection_slugs, 1), 0) > 0 THEN
    FOREACH v_col_slug IN ARRAY v_item.suggested_collection_slugs
    LOOP
      SELECT c.id INTO v_collection_id
      FROM public.collections c
      WHERE c.slug = BTRIM(v_col_slug)
      LIMIT 1;

      IF v_collection_id IS NOT NULL THEN
        INSERT INTO public.collection_products (collection_id, product_id, sort_order)
        VALUES (v_collection_id, v_product_id, 0)
        ON CONFLICT (collection_id, product_id) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  -- 5. Update intake item with immutable audit_receipt & committed reference
  v_audit_receipt := jsonb_build_object(
    'committed_at', now(),
    'committed_by', auth.uid(),
    'target_status', v_target_status,
    'product_id', v_product_id,
    'intake_item_id', p_intake_item_id,
    'job_id', v_item.job_id,
    'source_hashes', COALESCE(to_jsonb(v_item.source_hashes), '[]'::jsonb),
    'processing_mode', v_job.processing_mode,
    'backdrop_preset', v_job.backdrop_preset,
    'confidence_score', v_item.confidence_score
  );

  UPDATE public.product_intake_items
  SET
    review_status = v_next_review_status,
    committed_product_id = v_product_id,
    audit_receipt = v_audit_receipt,
    missing_required_fields = CASE WHEN v_target_status = 'active' THEN '{}'::text[] ELSE missing_required_fields END,
    updated_at = now()
  WHERE id = p_intake_item_id;

  -- Mark parent job completed if no pending/needs_input/ready items remain
  SELECT COUNT(*)::INTEGER
  INTO v_remaining_open
  FROM public.product_intake_items
  WHERE job_id = v_item.job_id
    AND review_status IN ('pending', 'needs_input', 'ready');

  IF v_remaining_open = 0 THEN
    UPDATE public.product_intake_jobs
    SET status = 'completed', updated_at = now()
    WHERE id = v_item.job_id
      AND status <> 'completed';
  END IF;

  -- 6. Log admin activity
  PERFORM public.log_admin_activity(
    'intake_commit_' || v_target_status,
    'products',
    v_product_id,
    NULL,
    v_product_row,
    jsonb_build_object(
      'intake_item_id', p_intake_item_id,
      'job_id', v_item.job_id,
      'source_hashes', COALESCE(to_jsonb(v_item.source_hashes), '[]'::jsonb)
    )
  );

  RETURN v_product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.commit_intake_item_to_catalog(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_intake_item_to_catalog(UUID, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. commit_ready_intake_job_as_drafts(p_job_id)
--    Batch-commits every item in p_job_id where review_status = 'ready' and
--    committed_product_id IS NULL as 'draft'.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commit_ready_intake_job_as_drafts(
  p_job_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(auth.role(), current_setting('request.jwt.claim.role', true), '');
  v_item_id UUID;
  v_product_id UUID;
  v_committed_count INTEGER := 0;
  v_skipped_count INTEGER := 0;
  v_product_ids UUID[] := '{}';
BEGIN
  IF NOT (
    public.has_staff_role('catalog_manager')
    OR v_jwt_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
  ) THEN
    RAISE EXCEPTION 'Forbidden: requires catalog_manager or super_admin role'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.product_intake_jobs WHERE id = p_job_id) THEN
    RAISE EXCEPTION 'Intake job not found'
      USING ERRCODE = 'P0002';
  END IF;

  FOR v_item_id IN
    SELECT pii.id
    FROM public.product_intake_items pii
    WHERE pii.job_id = p_job_id
      AND pii.review_status = 'ready'
      AND pii.committed_product_id IS NULL
    ORDER BY pii.created_at ASC
  LOOP
    BEGIN
      v_product_id := public.commit_intake_item_to_catalog(v_item_id, 'draft');
      v_committed_count := v_committed_count + 1;
      v_product_ids := array_append(v_product_ids, v_product_id);
    EXCEPTION WHEN OTHERS THEN
      v_skipped_count := v_skipped_count + 1;
    END;
  END LOOP;

  -- Include remaining non-ready uncommitted items in job (e.g. needs_input, pending, skipped)
  SELECT v_skipped_count + COUNT(*)::INTEGER
  INTO v_skipped_count
  FROM public.product_intake_items pii
  WHERE pii.job_id = p_job_id
    AND pii.committed_product_id IS NULL
    AND pii.review_status NOT IN ('ready', 'draft_saved', 'published');

  RETURN jsonb_build_object(
    'committed_count', v_committed_count,
    'skipped_count', v_skipped_count,
    'product_ids', COALESCE(to_jsonb(v_product_ids), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.commit_ready_intake_job_as_drafts(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_ready_intake_job_as_drafts(UUID) TO authenticated, service_role;
