-- Rollback for chore/backend-security-hardening Batch 2 of 5 (database-function execute rights).
-- Plan:      docs/plans/chore-backend-security-hardening-pass2.md
-- Migration: supabase/migrations/20261224180000_harden_definer_function_access.sql
-- Restores the function definitions and execute rights captured read-only on 2026-12-24
-- (pg_get_functiondef and proacl, saved before apply). Apply only on the owner's say-so:
--   npx supabase db query --linked -f docs/plans/chore-backend-security-hardening-pass2_ROLLBACK.sql
-- One transaction. No policy, table, default-privilege, ownership or data change.

BEGIN;

-- 1. Saved live definitions of the 8 rewritten functions (categories 3, 4 and 7), verbatim from
--    pg_get_functiondef. Each restores the original language, body and search-path setting.

CREATE OR REPLACE FUNCTION public.resolve_crash_signature(target_signature text, resolver_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
    UPDATE public.crash_telemetry
    SET status = 'RESOLVED',
        resolved_at = NOW(),
        resolved_by = resolver_id
    WHERE error_signature = target_signature AND status != 'RESOLVED';
END;
$function$
;

CREATE OR REPLACE FUNCTION public.resolve_telemetry_error(target_signature text, resolver_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
    UPDATE public.telemetry_errors
    SET status = 'RESOLVED'
    WHERE error_message = target_signature AND status != 'RESOLVED';
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_nearby_push_tokens(p_session_id uuid, p_max_tokens integer DEFAULT 200)
 RETURNS TABLE(token text, platform text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Exclude the session leader and existing members
  SELECT pt.token, pt.platform
  FROM public.push_tokens pt
  WHERE pt.user_id != (
    SELECT leader_user_id FROM public.crew_sessions WHERE id = p_session_id
  )
  AND pt.user_id NOT IN (
    SELECT user_id FROM public.crew_members WHERE session_id = p_session_id
  )
  LIMIT p_max_tokens;
$function$
;

CREATE OR REPLACE FUNCTION public.get_active_schema_tables()
 RETURNS TABLE(table_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
    RETURN QUERY
    SELECT relname::text
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r';
END;
$function$
;

CREATE OR REPLACE FUNCTION public.increment_scene_download(scene_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.shared_scenes
  SET downloads = downloads + 1
  WHERE id = scene_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.increment_scene_upvote(scene_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.shared_scenes
  SET upvotes = upvotes + 1
  WHERE id = scene_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.flush_telemetry(payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
$function$
;

CREATE OR REPLACE FUNCTION public.upsert_group_with_devices(p_group_id text, p_group_name text, p_type text, p_device_ids text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
    -- 1. Upsert the group in `registered_groups`
    INSERT INTO public.registered_groups (id, group_name, type, user_id)
    VALUES (p_group_id, p_group_name, p_type, auth.uid())
    ON CONFLICT (id) DO UPDATE SET group_name = EXCLUDED.group_name, type = EXCLUDED.type;

    -- 2. Delete existing memberships for this group
    DELETE FROM public.device_group_members WHERE group_id = p_group_id;

    -- 3. Insert new memberships for this group
    IF array_length(p_device_ids, 1) > 0 THEN
        INSERT INTO public.device_group_members (group_id, device_id)
        SELECT p_group_id, unnest(p_device_ids);
    END IF;
END;
$function$
;

-- 2. Search path back to unset on the 6 functions that had none before
--    (idempotent for the four that step 1 already restored).
ALTER FUNCTION public.delete_account() RESET search_path;
ALTER FUNCTION public.is_admin() RESET search_path;
ALTER FUNCTION public.resolve_crash_signature(text, uuid) RESET search_path;
ALTER FUNCTION public.resolve_telemetry_error(text, uuid) RESET search_path;
ALTER FUNCTION public.get_active_schema_tables() RESET search_path;
ALTER FUNCTION public.upsert_group_with_devices(text, text, text, text[]) RESET search_path;

-- 3. Execute rights as captured before apply.
--    Categories 1 and 3 held PUBLIC plus an explicit anon grant.
GRANT EXECUTE ON FUNCTION public.delete_account() TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_crash_signature(text, uuid) TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_telemetry_error(text, uuid) TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearby_push_tokens(uuid, integer) TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_schema_tables() TO PUBLIC, anon;
--    Category 2 held PUBLIC plus an explicit authenticated grant (no explicit anon grant).
GRANT EXECUTE ON FUNCTION public.handle_auto_promotion() TO PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO PUBLIC, authenticated;

COMMIT;
