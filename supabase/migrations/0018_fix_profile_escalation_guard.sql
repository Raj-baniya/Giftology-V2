-- =============================================================================
-- Giftology 2.0 — 0018: Fix Profile Self-Escalation Guard (SECURITY INVOKER)
-- =============================================================================
-- Root cause in 0004:
--   guard_profile_privileged_columns() was declared SECURITY DEFINER and checked
--   `current_user IN ('postgres', 'supabase_admin')`. Because a SECURITY DEFINER
--   trigger runs as its function owner ('postgres'), `current_user` ALWAYS
--   evaluated to 'postgres' even during `SET LOCAL ROLE authenticated` requests,
--   allowing authenticated users to update `profiles.role` and
--   `profiles.loyalty_points_balance`.
--
-- Fix:
--   1. Switch guard_profile_privileged_columns() to SECURITY INVOKER so
--      `current_user` reflects the caller's effective PostgreSQL role
--      ('authenticated' / 'anon' on client REST/SQL calls; 'postgres' only on
--      privileged superuser sessions or trusted SECURITY DEFINER RPCs).
--   2. Explicitly check `current_setting('role', true)` and `current_user`
--      are NOT 'authenticated' and NOT 'anon' for non-JWT / superuser sessions,
--      or `service_role` / `public.has_staff_role('super_admin')`.
--   3. Allow `loyalty_points_balance` updates from trusted SECURITY DEFINER
--      backend RPCs (e.g., settle_paid_order, admin_adjust_loyalty_points)
--      where current_user is 'postgres' / 'supabase_admin' under SECURITY INVOKER,
--      while still blocking all direct authenticated/anon updates with 42501.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS TRIGGER
SECURITY INVOKER
SET search_path = public
LANGUAGE plpgsql AS $$
DECLARE
  v_jwt_role TEXT := coalesce(
    nullif(auth.role(), ''),
    nullif(current_setting('request.jwt.claim.role', true), ''),
    ''
  );
  v_session_role TEXT := coalesce(nullif(current_setting('role', true), ''), '');
  v_is_service_role BOOLEAN := (
    v_jwt_role = 'service_role'
    OR v_session_role = 'service_role'
    OR current_user = 'service_role'
  );
  v_is_privileged_non_jwt BOOLEAN := (
    v_session_role NOT IN ('authenticated', 'anon')
    AND current_user NOT IN ('authenticated', 'anon')
  );
  v_is_super_admin BOOLEAN := public.has_staff_role('super_admin');
  -- Under SECURITY INVOKER, current_user is postgres/supabase_admin only when
  -- invoked directly by superuser OR via a postgres-owned SECURITY DEFINER RPC.
  v_is_trusted_definer_rpc BOOLEAN := (
    current_user IN ('postgres', 'supabase_admin')
    AND current_user NOT IN ('authenticated', 'anon')
  );
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF NOT (v_is_service_role OR v_is_privileged_non_jwt OR v_is_super_admin) THEN
      RAISE EXCEPTION 'Forbidden: cannot modify profiles.role directly'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.loyalty_points_balance IS DISTINCT FROM OLD.loyalty_points_balance THEN
    IF NOT (
      v_is_service_role
      OR v_is_privileged_non_jwt
      OR v_is_super_admin
      OR v_is_trusted_definer_rpc
    ) THEN
      RAISE EXCEPTION 'Forbidden: cannot modify profiles.loyalty_points_balance directly'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
