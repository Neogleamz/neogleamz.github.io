-- Rollback for fix/security-must-fix Batch 3 (the Hub's SOP media file-storage bucket limited to
-- admin accounts).
-- Reverses supabase/migrations/20261225170000_restrict_sop_media_to_admin.sql.
-- Plan: docs/plans/fix-security-must-fix-pass3.md
--
-- Owner only: apply only on the owner's say-so. Copy this file into scratch/ and run:
--   npx supabase db query --linked -f scratch/<copy>.sql
-- It runs as one transaction and changes no data, bucket setting, table right, row-security
-- setting, routine, trigger or other storage rule.
--
-- Trigger: an admin Hub session cannot upload, list or delete SOP media after this batch.
--
-- No known inexactness: the two original rules are recreated with their exact text (names, kind,
-- role, command and bucket condition copied from the before-image read on 2026-12-25), and the four
-- admin-only rules added by this batch are removed. The storage rule count returns to the value
-- before this batch.
--
-- After running: a read-only query of the storage rules must equal the list saved before this
-- batch (the same total count and the two original rules back in place).

BEGIN;

-- 1. The admin-only rules added by this batch.
DROP POLICY IF EXISTS sop_media_admin_select ON storage.objects;
DROP POLICY IF EXISTS sop_media_admin_insert ON storage.objects;
DROP POLICY IF EXISTS sop_media_admin_update ON storage.objects;
DROP POLICY IF EXISTS sop_media_admin_delete ON storage.objects;

-- 2. The original rules, exactly as they were.
CREATE POLICY auth_upload_sop_media ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((bucket_id = 'sop-media'::text));
CREATE POLICY auth_delete_sop_media ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated USING ((bucket_id = 'sop-media'::text));

COMMIT;
