-- chore/backend-security-hardening Batch 2 of 5: execute rights and caller checks for database
-- functions that run with owner rights (SECURITY DEFINER).
-- Plan:     docs/plans/chore-backend-security-hardening-pass2.md
-- Rollback: docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql
-- Date:     2026-12-24
-- Apply:    npx supabase db query --linked -f supabase/migrations/20261224180000_harden_definer_function_access.sql
--
-- Scope by plan category (function level only; no table, column, policy, default-privilege,
-- ownership or data change):
--   1. Logged-in helpers: execute kept for logged-in and service roles only; fixed search path.
--   2. Trigger helpers: execute kept for the service role only (triggers fire regardless of execute rights).
--   3. Admin and session-leader functions: caller check first in the body; execute kept for logged-in
--      and service roles only; fixed search path.
--   4. Functions that stay callable by logged-out clients: bodies narrowed (public rows only; a size
--      limit on the logged-out intake branch).
--   5 and 6. Unchanged on purpose (see plan).
--   7. Logged-in group function: login and ownership checks before any write; fixed search path.
-- Every revoke names PUBLIC together with anon, because PUBLIC also holds execute.
-- CREATE OR REPLACE keeps the existing grants and owner; every rewritten function restates
-- SECURITY DEFINER and its search path. All references inside the bodies are schema-qualified.

BEGIN;

-- 1. Fixed search path on the 6 owner-rights functions that had none (categories 1, 3 and 7).
ALTER FUNCTION public.delete_account() SET search_path = '';
ALTER FUNCTION public.is_admin() SET search_path = '';
ALTER FUNCTION public.resolve_crash_signature(text, uuid) SET search_path = '';
ALTER FUNCTION public.resolve_telemetry_error(text, uuid) SET search_path = '';
ALTER FUNCTION public.get_active_schema_tables() SET search_path = '';
ALTER FUNCTION public.upsert_group_with_devices(text, text, text, text[]) SET search_path = '';

-- 2. Body rewrites with the exact live signatures.

-- 2a. Category 3: admin check first; the resolver is the calling user.
CREATE OR REPLACE FUNCTION public.resolve_crash_signature(target_signature text, resolver_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
    IF NOT COALESCE(public.is_admin(), false) THEN
        RAISE EXCEPTION 'admin role required' USING ERRCODE = '42501';
    END IF;

    -- The second parameter is kept for call compatibility; the resolver comes from the session.
    UPDATE public.crash_telemetry
    SET status = 'RESOLVED',
        resolved_at = NOW(),
        resolved_by = auth.uid()
    WHERE error_signature = target_signature AND status != 'RESOLVED';
END;
$function$;

-- 2b. Category 3: admin check first.
CREATE OR REPLACE FUNCTION public.resolve_telemetry_error(target_signature text, resolver_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
    IF NOT COALESCE(public.is_admin(), false) THEN
        RAISE EXCEPTION 'admin role required' USING ERRCODE = '42501';
    END IF;

    -- The second parameter is kept for call compatibility and is not used.
    UPDATE public.telemetry_errors
    SET status = 'RESOLVED'
    WHERE error_message = target_signature AND status != 'RESOLVED';
END;
$function$;

-- 2c. Category 3: only the session leader may call it; result size bounded to 200 rows.
CREATE OR REPLACE FUNCTION public.get_nearby_push_tokens(p_session_id uuid, p_max_tokens integer DEFAULT 200)
 RETURNS TABLE(token text, platform text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
    v_leader uuid;
    v_limit integer;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'login required' USING ERRCODE = '42501';
    END IF;

    SELECT cs.leader_user_id INTO v_leader
    FROM public.crew_sessions cs
    WHERE cs.id = p_session_id;

    IF v_leader IS NULL OR v_leader <> auth.uid() THEN
        RAISE EXCEPTION 'session leader required' USING ERRCODE = '42501';
    END IF;

    v_limit := LEAST(GREATEST(COALESCE(p_max_tokens, 0), 0), 200);

    -- Exclude the session leader and existing members
    RETURN QUERY
    SELECT pt.token, pt.platform
    FROM public.push_tokens pt
    WHERE pt.user_id <> v_leader
      AND pt.user_id NOT IN (
        SELECT cm.user_id FROM public.crew_members cm WHERE cm.session_id = p_session_id
      )
    LIMIT v_limit;
END;
$function$;

-- 2d. Category 3: admin check first (Hub backup export).
CREATE OR REPLACE FUNCTION public.get_active_schema_tables()
 RETURNS TABLE(table_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
    IF NOT COALESCE(public.is_admin(), false) THEN
        RAISE EXCEPTION 'admin role required' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT c.relname::text
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r';
END;
$function$;

-- 2e. Category 4: counters only change public rows (is_public is nullable, so IS TRUE).
CREATE OR REPLACE FUNCTION public.increment_scene_download(scene_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
  UPDATE public.shared_scenes
  SET downloads = downloads + 1
  WHERE id = scene_id AND is_public IS TRUE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.increment_scene_upvote(scene_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
  UPDATE public.shared_scenes
  SET upvotes = upvotes + 1
  WHERE id = scene_id AND is_public IS TRUE;
END;
$function$;

-- 2f. Category 4: size limit on the logged-out branch only; the logged-in branch is unchanged.
CREATE OR REPLACE FUNCTION public.flush_telemetry(payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
    v_user_id UUID;
    v_pattern_map JSONB;
    v_color_map JSONB;
    v_engagement JSONB;

    k TEXT;
    v NUMERIC;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        -- Logged-out payloads are limited to 16 KB of JSON text
        IF octet_length(payload::text) > 16384 THEN
            RAISE EXCEPTION 'payload too large' USING ERRCODE = '22023';
        END IF;
        -- Route anonymous performance telemetry into telemetry_snapshots
        INSERT INTO public.telemetry_snapshots (session_id, event_type, metadata)
        VALUES ('anonymous_session', 'anonymous_performance_dump', payload);
        RETURN;
    END IF;

    -- 1. Upsert the base row with simple INT/FLOAT addition
    INSERT INTO public.user_lifetime_stats (
        user_id,
        total_app_time_sec,
        total_distance_meters,
        lifetime_top_speed_mph,
        total_street_sessions,
        pattern_time_map,
        color_time_map,
        engagement_counters
    )
    VALUES (
        v_user_id,
        COALESCE((payload->>'total_app_time_sec')::NUMERIC::INT, 0),
        COALESCE((payload->>'total_distance_meters')::NUMERIC::FLOAT, 0),
        COALESCE((payload->>'lifetime_top_speed_mph')::NUMERIC::FLOAT, 0),
        COALESCE((payload->>'total_street_sessions')::NUMERIC::INT, 0),
        '{}'::jsonb,
        '{}'::jsonb,
        '{}'::jsonb
    )
    ON CONFLICT (user_id) DO UPDATE
    SET
        total_app_time_sec = public.user_lifetime_stats.total_app_time_sec + COALESCE((payload->>'total_app_time_sec')::NUMERIC::INT, 0),
        total_distance_meters = public.user_lifetime_stats.total_distance_meters + COALESCE((payload->>'total_distance_meters')::NUMERIC::FLOAT, 0),
        lifetime_top_speed_mph = GREATEST(public.user_lifetime_stats.lifetime_top_speed_mph, COALESCE((payload->>'lifetime_top_speed_mph')::NUMERIC::FLOAT, 0)),
        total_street_sessions = public.user_lifetime_stats.total_street_sessions + COALESCE((payload->>'total_street_sessions')::NUMERIC::INT, 0),
        updated_at = NOW();

    -- 2. Fetch the newly upserted row to get the current JSONB state
    SELECT pattern_time_map, color_time_map, engagement_counters
    INTO v_pattern_map, v_color_map, v_engagement
    FROM public.user_lifetime_stats
    WHERE user_id = v_user_id;

    -- 3. Merge pattern_time_map (Add seconds)
    FOR k, v IN SELECT * FROM jsonb_each_text(COALESCE(payload->'pattern_time_map', '{}'::jsonb))
    LOOP
        v_pattern_map := jsonb_set(
            v_pattern_map,
            array[k],
            to_jsonb(COALESCE((v_pattern_map->>k)::NUMERIC::FLOAT, 0) + v::NUMERIC::FLOAT)
        );
    END LOOP;

    -- 4. Merge color_time_map (Add seconds)
    FOR k, v IN SELECT * FROM jsonb_each_text(COALESCE(payload->'color_time_map', '{}'::jsonb))
    LOOP
        v_color_map := jsonb_set(
            v_color_map,
            array[k],
            to_jsonb(COALESCE((v_color_map->>k)::NUMERIC::FLOAT, 0) + v::NUMERIC::FLOAT)
        );
    END LOOP;

    -- 5. Merge engagement_counters (Add counts)
    FOR k, v IN SELECT * FROM jsonb_each_text(COALESCE(payload->'engagement_counters', '{}'::jsonb))
    LOOP
        v_engagement := jsonb_set(
            v_engagement,
            array[k],
            to_jsonb(COALESCE((v_engagement->>k)::NUMERIC::INT, 0) + v::NUMERIC::INT)
        );
    END LOOP;

    -- 6. Final Update with the merged JSONB state
    UPDATE public.user_lifetime_stats
    SET
        pattern_time_map = v_pattern_map,
        color_time_map = v_color_map,
        engagement_counters = v_engagement
    WHERE user_id = v_user_id;

END;
$function$;

-- 2g. Category 7: login and ownership checks before any write; the upsert only updates the caller's row.
CREATE OR REPLACE FUNCTION public.upsert_group_with_devices(p_group_id text, p_group_name text, p_type text, p_device_ids text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'login required' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.registered_groups g
        WHERE g.id = p_group_id AND g.user_id IS DISTINCT FROM auth.uid()
    ) THEN
        RAISE EXCEPTION 'group belongs to another account' USING ERRCODE = '42501';
    END IF;

    -- 1. Upsert the group in registered_groups (an existing row is updated only for its owner)
    INSERT INTO public.registered_groups (id, group_name, type, user_id)
    VALUES (p_group_id, p_group_name, p_type, auth.uid())
    ON CONFLICT (id) DO UPDATE SET group_name = EXCLUDED.group_name, type = EXCLUDED.type
        WHERE public.registered_groups.user_id = auth.uid();

    IF NOT FOUND THEN
        RAISE EXCEPTION 'group belongs to another account' USING ERRCODE = '42501';
    END IF;

    -- 2. Remove existing memberships for this group
    DELETE FROM public.device_group_members WHERE group_id = p_group_id;

    -- 3. Add the new memberships for this group
    IF array_length(p_device_ids, 1) > 0 THEN
        INSERT INTO public.device_group_members (group_id, device_id)
        SELECT p_group_id, unnest(p_device_ids);
    END IF;
END;
$function$;

-- 3. Execute rights. PUBLIC is named with anon in every revoke; service_role is never revoked.
--    Categories 1 and 3: logged-in and service roles keep their explicit grants.
REVOKE EXECUTE ON FUNCTION public.delete_account() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.resolve_crash_signature(text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.resolve_telemetry_error(text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_nearby_push_tokens(uuid, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_active_schema_tables() FROM PUBLIC, anon;
--    Category 2: trigger helpers keep only the service role (and the owner).
REVOKE EXECUTE ON FUNCTION public.handle_auto_promotion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

COMMIT;
