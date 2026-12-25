-- Rollback for fix/security-must-fix Batch 1 of 2 (Hub business tables limited to admin accounts).
-- Reverses supabase/migrations/20261225160000_restrict_business_tables_to_admin.sql.
-- Plan: docs/plans/fix-security-must-fix-pass1.md
--
-- Owner only: apply only on the owner's say-so. Copy this file into scratch/ and run:
--   npx supabase db query --linked -f scratch/<copy>.sql
-- It runs as one transaction and changes no data, table right, row-security setting, view,
-- routine, trigger or other rule.
--
-- Trigger: an admin Hub session shows empty lists or refused saves after this batch.
--
-- No known inexactness: the original rules are recreated with their exact text (names, kind,
-- roles, commands, conditions and checks copied from the before-image read on 2026-12-24), and
-- the admin-only rules added by this batch are removed. The total rule count returns to the
-- value before this batch.
--
-- After running: scripts/db-rights-audit.sql (read-only); the section 0 count and fingerprint must
-- equal the values saved before this batch.

BEGIN;

-- 1. The admin-only rules added by this batch.
DROP POLICY IF EXISTS cyclez_admin_all ON public.cyclez;
DROP POLICY IF EXISTS full_landed_costs_admin_all ON public.full_landed_costs;
DROP POLICY IF EXISTS inventory_adjustments_log_admin_all ON public.inventory_adjustments_log;
DROP POLICY IF EXISTS inventory_consumption_admin_all ON public.inventory_consumption;
DROP POLICY IF EXISTS label_designs_admin_all ON public.label_designs;
DROP POLICY IF EXISTS pack_ship_sops_admin_all ON public.pack_ship_sops;
DROP POLICY IF EXISTS print_queue_admin_all ON public.print_queue;
DROP POLICY IF EXISTS product_recipes_admin_all ON public.product_recipes;
DROP POLICY IF EXISTS production_sops_admin_all ON public.production_sops;
DROP POLICY IF EXISTS projectz_admin_all ON public.projectz;
DROP POLICY IF EXISTS raw_orders_admin_all ON public.raw_orders;
DROP POLICY IF EXISTS raw_parcel_items_admin_all ON public.raw_parcel_items;
DROP POLICY IF EXISTS raw_parcel_summary_admin_all ON public.raw_parcel_summary;
DROP POLICY IF EXISTS sales_ledger_admin_all ON public.sales_ledger;
DROP POLICY IF EXISTS storefront_aliases_admin_all ON public.storefront_aliases;
DROP POLICY IF EXISTS tagz_admin_all ON public.tagz;
DROP POLICY IF EXISTS task_activity_admin_all ON public.task_activity;
DROP POLICY IF EXISTS task_comments_admin_all ON public.task_comments;
DROP POLICY IF EXISTS taskz_admin_all ON public.taskz;
DROP POLICY IF EXISTS teams_admin_all ON public.teams;
DROP POLICY IF EXISTS work_orders_admin_all ON public.work_orders;
DROP POLICY IF EXISTS inventory_snapshots_admin_select ON public.inventory_snapshots;
DROP POLICY IF EXISTS inventory_snapshots_admin_insert ON public.inventory_snapshots;
DROP POLICY IF EXISTS inventory_snapshots_admin_delete ON public.inventory_snapshots;
DROP POLICY IF EXISTS label_templates_admin_select ON public.label_templates;
DROP POLICY IF EXISTS label_templates_admin_insert ON public.label_templates;
DROP POLICY IF EXISTS label_templates_admin_update ON public.label_templates;
DROP POLICY IF EXISTS label_templates_admin_delete ON public.label_templates;
DROP POLICY IF EXISTS sop_archives_admin_select ON public.sop_archives;
DROP POLICY IF EXISTS sop_archives_admin_insert ON public.sop_archives;

-- 2. The original rules, exactly as they were.
CREATE POLICY authenticated_full_access ON public.cyclez AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.full_landed_costs AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow authenticated read and insert" ON public.inventory_adjustments_log AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.inventory_consumption AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY labelz_authenticated_only ON public.label_designs AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.pack_ship_sops AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.print_queue AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.product_recipes AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.production_sops AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.projectz AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.raw_orders AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.raw_parcel_items AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.raw_parcel_summary AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.sales_ledger AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.storefront_aliases AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.tagz AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.task_activity AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.task_comments AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.taskz AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.teams AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY authenticated_full_access ON public.work_orders AS PERMISSIVE FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Enable read access for all users" ON public.inventory_snapshots AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY "Enable insert for all users" ON public.inventory_snapshots AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Enable delete for all users" ON public.inventory_snapshots AS PERMISSIVE FOR DELETE TO authenticated USING (true);
CREATE POLICY "Enable read access for all users" ON public.label_templates AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY "Enable insert for all users" ON public.label_templates AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Enable update for all users" ON public.label_templates AS PERMISSIVE FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Enable delete for all users" ON public.label_templates AS PERMISSIVE FOR DELETE TO authenticated USING (true);
CREATE POLICY auth_select_sop_archives ON public.sop_archives AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY auth_insert_sop_archives ON public.sop_archives AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (true);

COMMIT;
