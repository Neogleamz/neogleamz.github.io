-- fix/hub-followups Batch 2 of 2 rollback: remove the Hub phone-link server access.
-- Draft (scratch). The dispatcher saves it to docs/plans/fix-hub-followups_ROLLBACK.sql only after the
-- migration supabase/migrations/20261226213735_hub_link_authorization.sql applied successfully.
-- Run: npx supabase db query --linked -f docs/plans/fix-hub-followups_ROLLBACK.sql
-- After this, phone links work again only with the OLD client code (the earlier link form), so revert the code too.
-- Order matters: the two realtime rules depend on the check routine, which reads the table.
-- Touches only the objects the migration added. Not touched: public.is_admin(), publications,
-- scheduled jobs, the project-wide Realtime setting, any SK8Lytz phone-app object.

BEGIN;

DROP POLICY IF EXISTS phone_link_receive ON realtime.messages;
DROP POLICY IF EXISTS phone_link_send ON realtime.messages;
DROP FUNCTION IF EXISTS public.phone_link_is_live();
DROP TABLE IF EXISTS public.phone_links;

NOTIFY pgrst, 'reload schema';

DO $hl_rb_check$
DECLARE
  v_n bigint;
BEGIN
  SELECT count(*) INTO v_n
  FROM pg_catalog.pg_policies p
  WHERE p.schemaname = 'realtime' AND p.tablename = 'messages'
    AND p.policyname IN ('phone_link_receive', 'phone_link_send');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'hub_link_authorization rollback self-check: % link rule(s) still on realtime.messages', v_n;
  END IF;
  IF pg_catalog.to_regprocedure('public.phone_link_is_live()') IS NOT NULL THEN
    RAISE EXCEPTION 'hub_link_authorization rollback self-check: check routine still present';
  END IF;
  IF pg_catalog.to_regclass('public.phone_links') IS NOT NULL THEN
    RAISE EXCEPTION 'hub_link_authorization rollback self-check: link table still present';
  END IF;
END
$hl_rb_check$;

COMMIT;

-- After rollback, verify read-only: 0 rules on realtime.messages (it had 0 before the migration),
-- public.phone_links and public.phone_link_is_live() absent.
