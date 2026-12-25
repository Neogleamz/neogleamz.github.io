-- Database rights audit (read-only). One query, one result table.
-- Task: chore/backend-security-followups (Batches 2 and 3 of 6)
-- Plans: docs/plans/chore-backend-security-followups-pass2.md (sections 0 to 9)
--        docs/plans/chore-backend-security-followups-pass3.md (sections 10 and 11)
--
-- How to run (read-only; it only reads system catalogs):
--   npx supabase db query --linked -f scripts/db-rights-audit.sql
-- or paste it into the read-only Supabase MCP query tool.
-- Run it after any migration that adds a table, a function or a row-security rule.
--
-- "App tables" are the real tables in the app schema owned by the migration role
-- (postgres). Tables owned by any other role are listed in section 8 for review,
-- because their rights and defaults are managed by the platform, not by our migrations.
--
-- Sections (column "section"):
--   0  policy count and fingerprint (compare with the value saved before a change)
--   1  rights a row-security rule needs but the role does not hold (expect a count of 0)
--      (a rule for all commands counts for each command; a rule for every role counts for
--      the logged-out and logged-in roles; a logged-out insert rule also needs update,
--      because an insert-or-update request needs both)
--   2  app tables where the logged-out or logged-in role holds one of the four
--      never-used rights (expect none)
--   3  app tables where the logged-out role holds a write right that no rule uses (expect none)
--   4  functions in the app schema executable by everyone or by the logged-out role
--      (compare with the documented list)
--   5  extensions and the schema each one lives in
--   6  tables in the app schema without row security
--   7  default rights for objects created later
--   8  relations in the app schema owned by another role
--   9  rights counts per role: app tables / all tables in the app schema
--   10 blanket rules: per table and command, the permissive rules for the logged-in role or
--      every role whose row condition or check is the literal true, with their role lists
--      (compare with the documented list; a table on it must say why in the read-access notes)
--   11 tables readable by logged-out callers: every read rule (or all-commands rule) for the
--      logged-out role or every role, with its row condition (compare with the register of
--      tables that are public by design)

WITH app AS (
    SELECT c.oid, c.relname::text AS tbl
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND pg_catalog.pg_get_userbyid(c.relowner) = 'postgres'
),
alltab AS (
    SELECT c.oid, c.relname::text AS tbl
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
),
pol AS (
    SELECT p.schemaname, p.tablename, p.cmd, x.prole::text AS prole
    FROM pg_catalog.pg_policies p
    CROSS JOIN LATERAL unnest(p.roles) AS x(prole)
    WHERE p.schemaname = 'public'
),
need_direct AS (
    SELECT c.oid, c.relname::text AS tbl, k.cmd, r.role
    FROM pol
    JOIN pg_catalog.pg_namespace n ON n.nspname = pol.schemaname
    JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = pol.tablename
    CROSS JOIN LATERAL unnest(CASE pol.cmd WHEN 'ALL' THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] ELSE ARRAY[pol.cmd::text] END) AS k(cmd)
    CROSS JOIN LATERAL unnest(CASE pol.prole
        WHEN 'public' THEN ARRAY['anon', 'authenticated']
        WHEN 'anon' THEN ARRAY['anon']
        WHEN 'authenticated' THEN ARRAY['authenticated']
        ELSE ARRAY[]::text[] END) AS r(role)
),
need AS (
    SELECT oid, tbl, cmd, role FROM need_direct
    UNION
    SELECT oid, tbl, 'UPDATE', role FROM need_direct WHERE role = 'anon' AND cmd = 'INSERT'
),
anon_kept AS (
    SELECT DISTINCT oid, cmd FROM need WHERE role = 'anon' AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
),
rights AS (
    SELECT unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS priv
),
api_roles AS (
    SELECT unnest(ARRAY['anon', 'authenticated', 'service_role', 'postgres']) AS role
)
SELECT '0 policies' AS section,
       'count ' || count(*)::text AS item,
       md5(string_agg(format('%s|%s|%s|%s|%s|%s|%s', tablename, policyname, permissive, roles::text, cmd, coalesce(qual, ''), coalesce(with_check, '')), E'\n' ORDER BY tablename, policyname)) AS detail
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'

UNION ALL
SELECT '1 rule-backed rights missing', 'count', count(*)::text
FROM need
WHERE NOT pg_catalog.has_table_privilege(role, oid, cmd)

UNION ALL
SELECT '1 rule-backed rights missing', tbl, role || ' ' || cmd
FROM need
WHERE NOT pg_catalog.has_table_privilege(role, oid, cmd)

UNION ALL
SELECT '2 never-used rights held', a.tbl, string_agg(r.role || ' ' || k.priv, ', ' ORDER BY r.role, k.priv)
FROM app a
CROSS JOIN unnest(ARRAY['anon', 'authenticated']) AS r(role)
CROSS JOIN unnest(ARRAY['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS k(priv)
WHERE pg_catalog.has_table_privilege(r.role, a.oid, k.priv)
GROUP BY a.tbl

UNION ALL
SELECT '3 logged-out write right without a rule', a.tbl, string_agg(k.cmd, ', ' ORDER BY k.cmd)
FROM app a
CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE']) AS k(cmd)
WHERE pg_catalog.has_table_privilege('anon', a.oid, k.cmd)
  AND NOT EXISTS (SELECT 1 FROM anon_kept ak WHERE ak.oid = a.oid AND ak.cmd = k.cmd)
GROUP BY a.tbl

UNION ALL
SELECT '4 functions open to everyone or logged-out',
       p.proname::text || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')',
       CASE WHEN p.prosecdef THEN 'owner rights' ELSE 'caller rights' END
       || CASE WHEN pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') THEN ', everyone' ELSE '' END
       || CASE WHEN pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') THEN ', logged-out' ELSE '' END
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_depend d
      WHERE d.classid = 'pg_catalog.pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
  )
  AND (pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
       OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE'))

UNION ALL
SELECT '5 extensions', e.extname::text, n.nspname::text || CASE WHEN e.extrelocatable THEN ' (relocatable)' ELSE ' (not relocatable)' END
FROM pg_catalog.pg_extension e
JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace

UNION ALL
SELECT '6 tables without row security', c.relname::text, pg_catalog.pg_get_userbyid(c.relowner)::text
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity

UNION ALL
SELECT '7 default rights',
       pg_catalog.pg_get_userbyid(d.defaclrole)::text || ' / ' || coalesce(n.nspname::text, 'all schemas') || ' / ' || d.defaclobjtype::text,
       d.defaclacl::text
FROM pg_catalog.pg_default_acl d
LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace

UNION ALL
SELECT '8 relations owned by another role', c.relname::text, c.relkind::text || ' / ' || pg_catalog.pg_get_userbyid(c.relowner)::text
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
  AND pg_catalog.pg_get_userbyid(c.relowner) <> 'postgres'

UNION ALL
SELECT '9 rights counts', ar.role || ' ' || k.priv,
       (SELECT count(*) FROM app a WHERE pg_catalog.has_table_privilege(ar.role, a.oid, k.priv))::text
       || ' / '
       || (SELECT count(*) FROM alltab t WHERE pg_catalog.has_table_privilege(ar.role, t.oid, k.priv))::text
FROM api_roles ar
CROSS JOIN rights k

UNION ALL
SELECT '10 blanket rules', p.tablename::text || ' ' || p.cmd::text,
       count(*)::text || ' rule(s): ' || string_agg(p.roles::text
           || CASE WHEN p.qual = 'true' THEN ' row=true' ELSE '' END
           || CASE WHEN p.with_check = 'true' THEN ' check=true' ELSE '' END, ', ' ORDER BY p.policyname)
FROM pg_catalog.pg_policies p
WHERE p.schemaname = 'public'
  AND p.permissive = 'PERMISSIVE'
  AND p.roles && ARRAY['authenticated', 'public']::name[]
  AND (p.qual = 'true' OR p.with_check = 'true')
GROUP BY p.tablename, p.cmd

UNION ALL
SELECT '11 tables readable by logged-out callers', p.tablename::text,
       p.cmd::text || ' ' || p.roles::text || ' row=' || coalesce(p.qual, '')
FROM pg_catalog.pg_policies p
WHERE p.schemaname = 'public'
  AND p.cmd IN ('SELECT', 'ALL')
  AND p.roles && ARRAY['anon', 'public']::name[]

ORDER BY 1, 2;
