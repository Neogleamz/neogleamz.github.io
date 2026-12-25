/**
 * chore/backend-security-followups Batch 3 of 6 - static checks for the read-access migration, its rollback
 * section and the two new sections of the read-only rights audit script. The SQL is never executed here: the
 * files are read as text, tokenized (dollar-quoted bodies respected, comments removed from statements) and
 * checked against the plan docs/plans/chore-backend-security-followups-pass3.md (Test Plan + Database Changes).
 *
 * This file names only the objects this batch changes: the inbound-order log table, the two Hub tables, the
 * telemetry table with its new trigger and helper routine, and the one duplicate read rule that is dropped.
 * Every other table is referred to by count or category. The local-only checks at the end read the saved
 * original rule definitions and the full table list from scratch/ when that file is present.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const SUFFIX = '_review_read_access.sql';
const PREVIOUS_STAMP = '20261224230000';
const ROLLBACK_PATH = path.join(ROOT, 'docs', 'plans', 'chore-backend-security-followups_ROLLBACK.sql');
const AUDIT_PATH = path.join(ROOT, 'scripts', 'db-rights-audit.sql');
const POLICY_FIXTURE_PATH = path.join(ROOT, 'scratch', 'followups-b3-policies.json');

/** The tables whose rules this batch replaces (pattern A: admin accounts only). */
const LOG_TABLE = 'shopify_webhook_logs';
const HUB_TABLES = ['app_settings', 'tipz'];
const FIXED_TABLES = [LOG_TABLE, ...HUB_TABLES];
/** The telemetry table: its rules stay; a trigger records the real caller. */
const TELEMETRY_TABLE = 'telemetry_snapshots';
const HELPER = 'set_telemetry_snapshot_user';
const TRIGGER = 'telemetry_snapshots_set_user';

/** Rules removed by the migration and recreated by the rollback (now fixed, so they may be named). */
const OLD_LOG_RULE = 'Allow authenticated users to read shopify webhook logs';
const OLD_HUB_RULE = 'authenticated_full_access';
const DUPLICATE_RULE = 'Skate spots are viewable by everyone.';

/** The new admin-only rules. */
const NEW_RULES = [
    { table: LOG_TABLE, name: 'shopify_webhook_logs_admin_select', cmd: 'SELECT' },
    { table: 'app_settings', name: 'app_settings_admin_all', cmd: 'ALL' },
    { table: 'tipz', name: 'tipz_admin_all', cmd: 'ALL' },
];

/** The admin condition, after whitespace normalisation. */
const ADMIN_EXPR = '(SELECT public.is_admin())';

const FORBIDDEN_WORDS = ['exploit', 'vulnerab', 'attack', 'leak', 'steal', 'inject', 'bypass', 'abuse', 'weakness', 'malicious', 'hijack', 'spoof', 'escalat', 'harvest', 'insecure'];

/** A schema-qualified name in the app schema. */
const QUALIFIED_NAME = /\bpublic\.(?!%)["A-Za-z_]/i;

const collapse = (s) => s.replace(/\s+/g, ' ').trim();
/** Collapse whitespace and drop spaces around opening and before closing parentheses. */
const norm = (s) => collapse(s).replace(/\s*\(\s*/g, '(').replace(/\s+\)/g, ')');
const stripStrings = (s) => s.replace(/'(?:[^']|'')*'/g, "''");
const literals = (s) => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
const unquote = (n) => (n.startsWith('"') ? n.slice(1, -1).replace(/""/g, '"') : n);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Tokenize SQL into top-level statements. Comments outside dollar quotes are collected separately and
 * removed; dollar-quoted bodies are kept verbatim in `bodies` and replaced by a placeholder in `outer`.
 */
function tokenize(sql) {
    const src = sql.replace(/\r\n/g, '\n');
    const stmts = [];
    const comments = [];
    let outer = '';
    let full = '';
    let bodies = [];
    let i = 0;
    const flush = () => {
        if (outer.trim()) stmts.push({ outer: collapse(outer), full: full.trim(), bodies });
        outer = '';
        full = '';
        bodies = [];
    };
    while (i < src.length) {
        const ch = src[i];
        const two = src.slice(i, i + 2);
        if (two === '--') {
            const end = src.indexOf('\n', i);
            const stop = end === -1 ? src.length : end;
            comments.push(src.slice(i + 2, stop));
            i = stop;
            continue;
        }
        if (two === '/*') {
            const end = src.indexOf('*/', i + 2);
            const stop = end === -1 ? src.length : end + 2;
            comments.push(src.slice(i + 2, stop - 2));
            i = stop;
            continue;
        }
        if (ch === "'" || ch === '"') {
            let j = i + 1;
            while (j < src.length) {
                if (src[j] === ch && src[j + 1] === ch) j += 2;
                else if (src[j] === ch) break;
                else j += 1;
            }
            outer += src.slice(i, j + 1);
            full += src.slice(i, j + 1);
            i = j + 1;
            continue;
        }
        if (ch === '$') {
            const m = src.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
            if (m) {
                const tag = m[0];
                const end = src.indexOf(tag, i + tag.length);
                const stop = end === -1 ? src.length : end + tag.length;
                bodies.push(src.slice(i + tag.length, end === -1 ? src.length : end));
                outer += ' $BODY$ ';
                full += src.slice(i, stop);
                i = stop;
                continue;
            }
        }
        if (ch === ';') {
            flush();
            i += 1;
            continue;
        }
        outer += ch;
        full += ch;
        i += 1;
    }
    flush();
    return { stmts, comments };
}

/** Code of a dollar-quoted body with its comments removed (string literals kept). */
const bodyCode = (body) => tokenize(body).stmts.map((s) => s.full).join(';\n');

/** Parse `CREATE POLICY ...` into its parts (balanced USING / WITH CHECK), or null for any other shape. */
function parseCreatePolicy(outer) {
    const s = norm(outer);
    const head = s.match(/^CREATE POLICY ("(?:[^"]|"")+"|[a-z_][a-z0-9_]*) ON public\.([a-z_][a-z0-9_]*)(?: AS (PERMISSIVE|RESTRICTIVE))? FOR (SELECT|INSERT|UPDATE|DELETE|ALL) TO ([a-z_]+(?:, [a-z_]+)*)(.*)$/);
    if (!head) return null;
    let rest = head[6];
    const take = (kw) => {
        const m = rest.match(new RegExp(`^ ${kw}\\(`));
        if (!m) return null;
        const start = m[0].length - 1;
        let depth = 0;
        let i = start;
        for (; i < rest.length; i += 1) {
            if (rest[i] === '(') depth += 1;
            else if (rest[i] === ')') {
                depth -= 1;
                if (depth === 0) break;
            }
        }
        const inner = rest.slice(start + 1, i);
        rest = rest.slice(i + 1);
        return inner;
    };
    const using = take('USING');
    const check = take('WITH CHECK');
    if (rest !== '') return null;
    return {
        name: unquote(head[1]),
        table: head[2],
        permissive: head[3] !== 'RESTRICTIVE',
        cmd: head[4],
        roles: head[5].split(', ').sort(),
        using,
        check,
    };
}

/** Parse `DROP POLICY IF EXISTS <name> ON public.<table>`, or null. */
function parseDropPolicy(outer) {
    const m = collapse(outer).match(/^DROP POLICY IF EXISTS ("(?:[^"]|"")+"|[a-z_][a-z0-9_]*) ON public\.([a-z_][a-z0-9_]*)$/);
    return m ? { name: unquote(m[1]), table: m[2] } : null;
}

const FN_SIG = `public.${HELPER}()`;
const SHAPES = {
    begin: /^BEGIN$/,
    commit: /^COMMIT$/,
    doBlock: /^DO \$BODY\$$/,
    dropPolicy: /^DROP POLICY IF EXISTS /,
    createPolicy: /^CREATE POLICY /,
    createFunction: new RegExp(`^CREATE FUNCTION ${escapeRe(FN_SIG)} RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS \\$BODY\\$$`),
    revokeExecute: new RegExp(`^REVOKE EXECUTE ON FUNCTION ${escapeRe(FN_SIG)} FROM PUBLIC, anon, authenticated, service_role$`),
    dropTrigger: new RegExp(`^DROP TRIGGER IF EXISTS ${TRIGGER} ON public\\.${TELEMETRY_TABLE}$`),
    createTrigger: new RegExp(`^CREATE TRIGGER ${TRIGGER} BEFORE INSERT ON public\\.${TELEMETRY_TABLE} FOR EACH ROW EXECUTE FUNCTION ${escapeRe(FN_SIG)}$`),
    dropFunction: new RegExp(`^DROP FUNCTION IF EXISTS ${escapeRe(FN_SIG)}$`),
};
const kindOf = (outer) => Object.keys(SHAPES).find((k) => SHAPES[k].test(outer)) || null;

function analyse(sql) {
    const t = tokenize(sql);
    const kinds = t.stmts.map((s) => kindOf(s.outer));
    const doBlocks = t.stmts
        .map((s, idx) => ({ idx, s }))
        .filter(({ s }) => SHAPES.doBlock.test(s.outer))
        .map(({ idx, s }) => ({ idx, raw: s.bodies[0] || '', code: bodyCode(s.bodies[0] || '') }));
    const fnStmt = t.stmts.find((s) => SHAPES.createFunction.test(s.outer));
    const drops = t.stmts.map((s) => parseDropPolicy(s.outer)).filter(Boolean);
    const creates = t.stmts.map((s) => parseCreatePolicy(s.outer)).filter(Boolean);
    const allCode = [t.stmts.map((s) => s.outer).join(';\n'), ...doBlocks.map((d) => d.code)].join(';\n');
    return { ...t, kinds, doBlocks, fnBody: fnStmt ? bodyCode(fnStmt.bodies[0] || '') : null, drops, creates, allCode };
}

function findMigration() {
    const hits = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith(SUFFIX));
    return hits.length === 1 ? path.join(MIG_DIR, hits[0]) : null;
}

/** The Batch 3 section of the shared rollback file: from its banner line to the Batch 2 banner line. */
function batch3Section(text) {
    const start = text.search(/^-- Batch 3 of 6:/m);
    const end = text.search(/^-- Batch 2 of 6:/m);
    if (start === -1 || end === -1 || end < start) return '';
    return text.slice(start, end);
}

const migPath = findMigration();
const MIG = migPath ? fs.readFileSync(migPath, 'utf8') : '';
const RB_FILE = fs.existsSync(ROLLBACK_PATH) ? fs.readFileSync(ROLLBACK_PATH, 'utf8') : '';
const RB = batch3Section(RB_FILE);
const AUDIT = fs.existsSync(AUDIT_PATH) ? fs.readFileSync(AUDIT_PATH, 'utf8') : '';
const M = analyse(MIG);
const R = analyse(RB);
const A = tokenize(AUDIT);

/** The one table outside the fixed list that the migration touches: the duplicate read rule's table. */
const dupDrops = M.drops.filter((d) => d.name === DUPLICATE_RULE);
const DIR_TABLE = dupDrops.length === 1 ? dupDrops[0].table : null;

/** Every table named in a statement's `ON public.<table>`. */
const tablesNamed = (stmts) => [...new Set(stmts.flatMap((s) => [...s.outer.matchAll(/\bON public\.([a-z_][a-z0-9_]*)/g)].map((m) => m[1])))].sort();

describe('read-access migration: files exist', () => {
    test(`exactly one migration ends with the planned suffix, newer than ${PREVIOUS_STAMP} and with a unique stamp`, () => {
        expect(migPath).not.toBeNull();
        const stamp = path.basename(migPath).slice(0, 14);
        expect(/^\d{14}$/.test(stamp)).toBe(true);
        expect(stamp > PREVIOUS_STAMP).toBe(true);
        const others = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && !f.endsWith(SUFFIX));
        others.filter((f) => f.slice(0, 14) <= PREVIOUS_STAMP).forEach((f) => expect(stamp > f.slice(0, 14)).toBe(true));
        others.forEach((f) => expect(f.slice(0, 14)).not.toBe(stamp));
    });

    test('the rollback file has a Batch 3 section placed above the Batch 2 section', () => {
        expect(RB.length).toBeGreaterThan(0);
        expect(RB_FILE.search(/^-- Batch 3 of 6:/m)).toBeLessThan(RB_FILE.search(/^-- Batch 2 of 6:/m));
        expect(RB_FILE.search(/^-- Batch 2 of 6:/m)).toBeLessThan(RB_FILE.search(/^-- Batch 1 of 6:/m));
    });

    test('the audit script has the two new sections', () => {
        expect(AUDIT).toMatch(/'10 blanket rules'/);
        expect(AUDIT).toMatch(/'11 tables readable by logged-out callers'/);
    });
});

describe.each([
    ['migration', () => M],
    ['rollback section', () => R],
])('%s: one transaction and only the planned statement shapes', (_label, get) => {
    test('exactly one BEGIN (first) and one COMMIT (last)', () => {
        const stmts = get().stmts.map((s) => s.outer);
        expect(stmts.length).toBeGreaterThan(2);
        expect(stmts.filter((s) => /^BEGIN$/i.test(s))).toHaveLength(1);
        expect(stmts.filter((s) => /^COMMIT$/i.test(s))).toHaveLength(1);
        expect(stmts[0]).toMatch(/^BEGIN$/);
        expect(stmts[stmts.length - 1]).toMatch(/^COMMIT$/);
    });

    test('no GRANT, no table-right or table change, no row-security switch, no data statement anywhere in the code', () => {
        const code = stripStrings(get().allCode);
        expect(code).not.toMatch(/\bGRANT\b/i);
        expect(code).not.toMatch(/\bALTER\b/i);
        expect(code).not.toMatch(/ROW LEVEL SECURITY/i);
        expect(code).not.toMatch(/\b(TRUNCATE|COPY|NOTIFY|LOCK|VACUUM|CLUSTER|REINDEX|CALL)\b/i);
        expect(code).not.toMatch(/\bDROP (TABLE|VIEW|SCHEMA|INDEX|SEQUENCE|EXTENSION)\b/i);
        expect(code).not.toMatch(/\bCREATE (TABLE|VIEW|SCHEMA|INDEX|SEQUENCE|EXTENSION|OR REPLACE)\b/i);
        expect(code).not.toMatch(/\bSET (LOCAL )?ROLE\b/i);
        get().stmts.forEach(({ outer }) => expect(outer).not.toMatch(/^(INSERT|UPDATE|DELETE|WITH|SELECT)\b/i));
    });

    test('the only tables named are the fixed ones, the telemetry table and the duplicate rule table', () => {
        expect(DIR_TABLE).not.toBeNull();
        expect(tablesNamed(get().stmts)).toEqual([...FIXED_TABLES, TELEMETRY_TABLE, DIR_TABLE].sort());
    });
});

describe('migration: statement allow-list and order', () => {
    test('every top-level statement has one of the planned shapes', () => {
        M.stmts.forEach((s, i) => {
            const kind = M.kinds[i];
            expect({ outer: s.outer, ok: ['begin', 'commit', 'doBlock', 'dropPolicy', 'createPolicy', 'createFunction', 'revokeExecute', 'dropTrigger', 'createTrigger'].includes(kind) })
                .toEqual({ outer: s.outer, ok: true });
            if (kind === 'dropPolicy') expect(parseDropPolicy(s.outer)).not.toBeNull();
            if (kind === 'createPolicy') expect(parseCreatePolicy(s.outer)).not.toBeNull();
        });
    });

    test('counts: two DO blocks, four rule drops, three rule creates, one helper, one revoke, one trigger', () => {
        const count = (k) => M.kinds.filter((x) => x === k).length;
        expect(count('doBlock')).toBe(2);
        expect(count('dropPolicy')).toBe(4);
        expect(count('createPolicy')).toBe(3);
        expect(count('createFunction')).toBe(1);
        expect(count('revokeExecute')).toBe(1);
        expect(count('dropTrigger')).toBe(1);
        expect(count('createTrigger')).toBe(1);
    });

    test('order: before-record first, then the changes, self-check last before COMMIT', () => {
        const n = M.stmts.length;
        const [before, check] = M.doBlocks;
        expect(before.idx).toBe(1);
        expect(check.idx).toBe(n - 2);
        const at = (k) => M.kinds.indexOf(k);
        expect(at('createFunction')).toBeLessThan(at('revokeExecute'));
        expect(at('revokeExecute')).toBeLessThan(at('dropTrigger'));
        expect(at('dropTrigger')).toBeLessThan(at('createTrigger'));
        // Each replacement rule is created right after its old rule is dropped.
        NEW_RULES.forEach((r) => {
            const ci = M.stmts.findIndex((s) => { const p = parseCreatePolicy(s.outer); return p && p.name === r.name; });
            const di = M.stmts.findIndex((s) => { const d = parseDropPolicy(s.outer); return d && d.table === r.table; });
            expect(di).toBeGreaterThan(before.idx);
            expect(ci).toBe(di + 1);
        });
    });

    test('the before-record keeps its values in transaction-local settings only and changes nothing', () => {
        const code = M.doBlocks[0].code;
        const sets = [...code.matchAll(/set_config\('neogleamz_b3\.[a-z0-9_]+', ([\s\S]+?), (true|false)\)/g)];
        expect(sets.length).toBeGreaterThanOrEqual(6);
        sets.forEach((m) => expect(m[2]).toBe('true'));
        expect(stripStrings(code)).not.toMatch(/\b(EXECUTE|REVOKE|GRANT|CREATE|DROP|INSERT|UPDATE|DELETE)\b/i);
    });
});

describe('migration: rule shapes', () => {
    test('exactly the old broad rule of each fixed table and the one duplicate read rule are dropped', () => {
        const got = M.drops.map((d) => `${d.table}|${d.name}`).sort();
        const want = [`${LOG_TABLE}|${OLD_LOG_RULE}`, ...HUB_TABLES.map((t) => `${t}|${OLD_HUB_RULE}`), `${DIR_TABLE}|${DUPLICATE_RULE}`].sort();
        expect(got).toEqual(want);
    });

    test('the duplicate rule table gets no new rule and no other statement', () => {
        expect(M.creates.filter((c) => c.table === DIR_TABLE)).toHaveLength(0);
        expect(M.stmts.filter((s) => s.outer.includes(`ON public.${DIR_TABLE}`))).toHaveLength(1);
    });

    test('each new rule is admin-only for the logged-in role (never every role, never the logged-out role)', () => {
        expect(M.creates.map((c) => `${c.table}|${c.name}|${c.cmd}`).sort())
            .toEqual(NEW_RULES.map((r) => `${r.table}|${r.name}|${r.cmd}`).sort());
        M.creates.forEach((c) => {
            expect(c.permissive).toBe(true);
            expect(c.roles).toEqual(['authenticated']);
            expect(c.using).toBe(ADMIN_EXPR);
            if (c.cmd === 'ALL') expect(c.check).toBe(ADMIN_EXPR);
            else expect(c.check).toBeNull();
        });
    });

    test('no rule anywhere in the migration is a literal true', () => {
        M.creates.forEach((c) => {
            expect(c.using).not.toBe('true');
            expect(c.check).not.toBe('true');
        });
    });
});

describe('migration: telemetry trigger helper', () => {
    test('caller rights, empty fixed search path, closed to every role but the owner', () => {
        expect(M.kinds.filter((k) => k === 'createFunction')).toHaveLength(1);
        expect(stripStrings(M.allCode)).not.toMatch(/SECURITY DEFINER/i);
        expect(M.kinds).toContain('revokeExecute');
    });

    test('the body only replaces the account id for the logged-out and logged-in roles, and never refuses a row', () => {
        expect(M.fnBody).not.toBeNull();
        expect(norm(M.fnBody)).toBe(norm("BEGIN IF current_user IN ('anon', 'authenticated') THEN NEW.user_id := (SELECT auth.uid());\nEND IF;\nRETURN NEW;\nEND"));
        expect(M.fnBody).not.toMatch(/RAISE|RETURN NULL|EXECUTE|INSERT|UPDATE|DELETE/i);
    });

    test('the trigger is BEFORE INSERT FOR EACH ROW and the telemetry rules are not touched', () => {
        expect(M.kinds).toContain('createTrigger');
        expect(M.drops.filter((d) => d.table === TELEMETRY_TABLE)).toHaveLength(0);
        expect(M.creates.filter((c) => c.table === TELEMETRY_TABLE)).toHaveLength(0);
    });
});

describe('migration: self-check', () => {
    const check = () => M.doBlocks[1];

    test('raises on any failure and covers checks (a) to (h)', () => {
        ['(a)', '(b)', '(c)', '(d)', '(e)', '(f)', '(g)', '(h)'].forEach((k) => expect(check().raw).toContain(`self-check ${k}`));
        expect((check().code.match(/RAISE EXCEPTION/g) || []).length).toBeGreaterThanOrEqual(8);
    });

    test('reads catalogs only and compares with the recorded before-values', () => {
        const code = check().code;
        expect(stripStrings(code)).not.toMatch(/\b(EXECUTE|REVOKE|GRANT|CREATE|DROP|INSERT|UPDATE|DELETE)\b/i);
        ['pg_catalog.pg_policies', 'pg_catalog.pg_trigger', 'pg_catalog.pg_proc', 'has_table_privilege', 'has_function_privilege'].forEach((k) => expect(code).toContain(k));
        ['outside_md5', 'outside_count', 'policy_count', 'rls_md5', 'rights_md5', 'rights_counts', 'routine_acl_md5'].forEach((k) => {
            expect(code).toContain(`current_setting('neogleamz_b3.${k}')`);
            expect(M.doBlocks[0].code).toContain(`'neogleamz_b3.${k}'`);
        });
    });

    test('the outside fingerprint excludes only the fixed tables and the one duplicate rule, in both blocks', () => {
        const filter = norm(`p.tablename NOT IN ('${LOG_TABLE}', 'tipz', 'app_settings') AND NOT (p.tablename = '${DIR_TABLE}' AND p.policyname = '${DUPLICATE_RULE}')`);
        expect(norm(M.doBlocks[0].code)).toContain(filter);
        expect(norm(check().code)).toContain(filter);
    });

    test('checks the logged-in literal-true rules, the admin helper rights, the helper closure and the trigger flags', () => {
        const code = norm(check().code);
        expect(code).toContain("p.roles && ARRAY['authenticated', 'public']::name[]");
        expect(code).toMatch(/p\.qual = 'true' OR p\.with_check = 'true'/);
        expect(code).toContain("has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')");
        expect(code).toContain("has_function_privilege('anon', v_admin_fn, 'EXECUTE')");
        ['public', 'anon', 'authenticated', 'service_role'].forEach((r) => expect(code).toContain(`has_function_privilege('${r}', v_helper, 'EXECUTE')`));
        expect(code).toContain("t.tgenabled = 'O'");
        expect(code).toContain('p.prosecdef');
        expect(code).toMatch(/v_policy_count <> current_setting\('neogleamz_b3\.policy_count'\)::bigint - 1/);
    });

    test('string literals are roles, rights, fixed names, setting keys or self-check messages (no other object)', () => {
        const allowed = new Set([
            'public', 'anon', 'authenticated', 'service_role', 'postgres', 'r', 'p', 'O', 'PERMISSIVE',
            'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN', 'ALL', 'EXECUTE', 'true',
            ...FIXED_TABLES, TELEMETRY_TABLE, DIR_TABLE, OLD_LOG_RULE, OLD_HUB_RULE, DUPLICATE_RULE, TRIGGER, HELPER,
            ...NEW_RULES.map((r) => r.name), `public.${TELEMETRY_TABLE}`, FN_SIG, 'public.is_admin()', 'search_path=""', '%is_admin()%',
        ]);
        literals([M.stmts.map((s) => s.outer).join(';\n'), ...M.doBlocks.map((d) => d.code)].join('\n')).forEach((lit) => {
            const ok = !/[A-Za-z]/.test(lit) || allowed.has(lit) || /^neogleamz_b3\.[a-z0-9_]+$/.test(lit) || /^review_read_access self-check \([a-h]\)/.test(lit);
            expect({ lit, ok }).toEqual({ lit, ok: true });
        });
    });
});

describe('neutral wording', () => {
    test.each([
        ['migration', () => MIG],
        ['rollback section', () => RB],
        ['audit script', () => AUDIT],
    ])('%s: none of the forbidden words', (_label, get) => {
        const text = get().toLowerCase();
        expect(text.length).toBeGreaterThan(0);
        FORBIDDEN_WORDS.forEach((w) => expect({ w, found: text.includes(w) }).toEqual({ w, found: false }));
    });

    test('the migration and rollback comments describe categories, not tables or rules', () => {
        [M, R].forEach((d) => {
            const header = d.comments.join('\n');
            expect(header.length).toBeGreaterThan(0);
            [...FIXED_TABLES, TELEMETRY_TABLE, DIR_TABLE, HELPER, TRIGGER].forEach((n) => expect({ n, found: header.includes(n) }).toEqual({ n, found: false }));
            expect(header).not.toMatch(/"/);
        });
    });

    test('the migration header says how to apply it and where the rollback and plan are', () => {
        const header = M.comments.join('\n');
        expect(header).toMatch(new RegExp(`npx supabase db query --linked -f supabase/migrations/${escapeRe(path.basename(migPath || 'x'))}`));
        expect(header).toContain('docs/plans/chore-backend-security-followups-pass3.md');
        expect(header).toContain('docs/plans/chore-backend-security-followups_ROLLBACK.sql');
        expect(MIG.toLowerCase()).not.toMatch(/\bcommit\b(?!;)/);
    });
});

describe('rollback section: restores exactly what the migration changes', () => {
    test('header: owner only, the command, one transaction, the migration name, triggers and exactness', () => {
        const header = R.comments.join('\n');
        expect(header).toMatch(/owner/i);
        expect(header).toMatch(/npx supabase db query --linked -f/);
        expect(header).toMatch(/one transaction/i);
        expect(header).toMatch(/_review_read_access\.sql/);
        expect(header).toMatch(/Trigger:/);
        expect(header).toMatch(/no known inexactness/i);
    });

    test('statements: trigger, then helper, then the new rules, then the originals recreated', () => {
        const kinds = R.kinds;
        kinds.forEach((k, i) => expect({ s: R.stmts[i].outer, ok: ['begin', 'commit', 'dropTrigger', 'dropFunction', 'dropPolicy', 'createPolicy'].includes(k) })
            .toEqual({ s: R.stmts[i].outer, ok: true }));
        expect(kinds.indexOf('dropTrigger')).toBeLessThan(kinds.indexOf('dropFunction'));
        expect(kinds.indexOf('dropFunction')).toBeLessThan(kinds.indexOf('dropPolicy'));
        expect(kinds.lastIndexOf('dropPolicy')).toBeLessThan(kinds.indexOf('createPolicy'));
        expect(kinds.filter((k) => k === 'dropTrigger')).toHaveLength(1);
        expect(kinds.filter((k) => k === 'dropFunction')).toHaveLength(1);
    });

    test('drops exactly the new rules and recreates exactly the dropped ones', () => {
        expect(R.drops.map((d) => `${d.table}|${d.name}`).sort()).toEqual(M.creates.map((c) => `${c.table}|${c.name}`).sort());
        expect(R.creates.map((c) => `${c.table}|${c.name}`).sort()).toEqual(M.drops.map((d) => `${d.table}|${d.name}`).sort());
    });

    test('recreated rules have their original broad shapes', () => {
        const byKey = Object.fromEntries(R.creates.map((c) => [`${c.table}|${c.name}`, c]));
        const log = byKey[`${LOG_TABLE}|${OLD_LOG_RULE}`];
        expect(log).toMatchObject({ cmd: 'SELECT', roles: ['authenticated'], using: 'true', check: null, permissive: true });
        HUB_TABLES.forEach((t) => expect(byKey[`${t}|${OLD_HUB_RULE}`]).toMatchObject({ cmd: 'ALL', roles: ['authenticated'], using: 'true', check: 'true', permissive: true }));
        expect(byKey[`${DIR_TABLE}|${DUPLICATE_RULE}`]).toMatchObject({ cmd: 'SELECT', roles: ['public'], using: 'true', check: null, permissive: true });
    });

    test('no DO block, no revoke, no grant', () => {
        expect(R.doBlocks).toHaveLength(0);
        expect(stripStrings(R.allCode)).not.toMatch(/\b(REVOKE|GRANT)\b/i);
    });
});

describe('audit script: read-only, name-free, sections 10 and 11', () => {
    test('still one statement starting with SELECT or WITH', () => {
        expect(A.stmts).toHaveLength(1);
        expect(A.stmts[0].outer).toMatch(/^(SELECT|WITH)\b/i);
    });

    test('no write, schema or rights keyword outside string literals', () => {
        const code = stripStrings(A.stmts[0].outer);
        expect(code).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|GRANT|REVOKE|TRUNCATE|COPY|NOTIFY|CALL|LOCK|VACUUM|ANALYZE)\b/i);
        expect(code).not.toMatch(/\$BODY\$/);
    });

    test('header lists sections 10 and 11; no schema-qualified name and no fixed-table name', () => {
        const header = A.comments.join('\n');
        expect(header).toMatch(/^\s*10 /m);
        expect(header).toMatch(/^\s*11 /m);
        expect(AUDIT).not.toMatch(QUALIFIED_NAME);
        [...FIXED_TABLES, TELEMETRY_TABLE].forEach((n) => expect(AUDIT).not.toContain(n));
    });

    test('section 10 lists literal-true rules for the logged-in or every-role group; section 11 lists logged-out reads', () => {
        const code = norm(A.stmts[0].outer);
        expect(code).toMatch(/'10 blanket rules'[^]*p\.roles && ARRAY\['authenticated', 'public'\]::name\[\][^]*p\.qual = 'true' OR p\.with_check = 'true'/);
        expect(code).toMatch(/'11 tables readable by logged-out callers'[^]*p\.cmd IN\('SELECT', 'ALL'\)[^]*p\.roles && ARRAY\['anon', 'public'\]::name\[\]/);
    });
});

describe('rule mirror (no database needed)', () => {
    const IDS = {
        anon: { role: 'anon', admin: false, service: false },
        nonAdmin: { role: 'authenticated', admin: false, service: false },
        admin: { role: 'authenticated', admin: true, service: false },
        service: { role: 'service_role', admin: false, service: true },
    };
    /** Before-image by category (copied from the live snapshot): one broad rule per fixed table, two identical directory read rules. */
    const before = () => [
        { table: LOG_TABLE, name: OLD_LOG_RULE, permissive: true, roles: ['authenticated'], cmd: 'SELECT', using: 'true', check: null },
        ...HUB_TABLES.map((t) => ({ table: t, name: OLD_HUB_RULE, permissive: true, roles: ['authenticated'], cmd: 'ALL', using: 'true', check: 'true' })),
        { table: DIR_TABLE, name: DUPLICATE_RULE, permissive: true, roles: ['public'], cmd: 'SELECT', using: 'true', check: null },
        { table: DIR_TABLE, name: 'kept directory read rule', permissive: true, roles: ['public'], cmd: 'SELECT', using: 'true', check: null },
    ];
    const key = (p) => `${p.table}|${p.name}`;

    function apply(policies, analysed) {
        let out = policies.map((p) => ({ ...p }));
        analysed.stmts.forEach((s) => {
            const d = parseDropPolicy(s.outer);
            if (d) {
                expect({ drop: key(d), existed: out.some((p) => key(p) === key(d)) }).toEqual({ drop: key(d), existed: true });
                out = out.filter((p) => key(p) !== key(d));
            }
            const c = parseCreatePolicy(s.outer);
            if (c) {
                expect({ create: key(c), clash: out.some((p) => key(p) === key(c)) }).toEqual({ create: key(c), clash: false });
                out.push(c);
            }
        });
        return out;
    }

    function can(policies, table, id) {
        if (id.service) return 'RIUD';
        const ev = (e) => {
            if (e === 'true') return true;
            if (e === ADMIN_EXPR) return id.admin;
            throw new Error(`unknown condition ${e}`);
        };
        const on = (cmds) => policies.filter((p) => p.table === table && p.permissive && cmds.includes(p.cmd) && (p.roles.includes(id.role) || p.roles.includes('public')));
        const r = on(['SELECT', 'ALL']).some((p) => ev(p.using));
        const i = on(['INSERT', 'ALL']).some((p) => ev(p.check === null ? p.using : p.check));
        const u = on(['UPDATE', 'ALL']).some((p) => ev(p.using) && ev(p.check === null ? p.using : p.check));
        const d = on(['DELETE', 'ALL']).some((p) => ev(p.using));
        return `${r ? 'R' : '-'}${i ? 'I' : '-'}${u ? 'U' : '-'}${d ? 'D' : '-'}`;
    }

    const table = (policies) => Object.fromEntries([...FIXED_TABLES, DIR_TABLE].map((t) => [t, Object.fromEntries(Object.entries(IDS).map(([k, id]) => [k, can(policies, t, id)]))]));

    test('before-image (sanity): every logged-in account reads the log and uses both Hub tables', () => {
        const t = table(before());
        expect(t[LOG_TABLE]).toEqual({ anon: '----', nonAdmin: 'R---', admin: 'R---', service: 'RIUD' });
        HUB_TABLES.forEach((h) => expect(t[h]).toEqual({ anon: '----', nonAdmin: 'RIUD', admin: 'RIUD', service: 'RIUD' }));
    });

    test('after the migration: admin-only on the fixed tables, directory reads unchanged with exactly one read rule left', () => {
        const after = apply(before(), M);
        const t = table(after);
        expect(t[LOG_TABLE]).toEqual({ anon: '----', nonAdmin: '----', admin: 'R---', service: 'RIUD' });
        HUB_TABLES.forEach((h) => expect(t[h]).toEqual({ anon: '----', nonAdmin: '----', admin: 'RIUD', service: 'RIUD' }));
        expect(t[DIR_TABLE]).toEqual(table(before())[DIR_TABLE]);
        expect(t[DIR_TABLE]).toEqual({ anon: 'R---', nonAdmin: 'R---', admin: 'R---', service: 'RIUD' });
        expect(after.filter((p) => p.table === DIR_TABLE && p.cmd === 'SELECT')).toHaveLength(1);
        FIXED_TABLES.forEach((f) => expect(after.filter((p) => p.table === f)).toHaveLength(1));
    });

    test('the rollback section applied after the migration gives back the before-image exactly', () => {
        const back = apply(apply(before(), M), R);
        const sortKey = (ps) => ps
            .map((p) => JSON.stringify([p.table, p.name, p.permissive, [...p.roles].sort(), p.cmd, p.using, p.check]))
            .sort();
        expect(sortKey(back)).toEqual(sortKey(before()));
    });

    const fixture = fs.existsSync(POLICY_FIXTURE_PATH) ? JSON.parse(fs.readFileSync(POLICY_FIXTURE_PATH, 'utf8')) : null;
    (fixture ? test : test.skip)('local only: the rollback recreates the saved original definitions exactly', () => {
        const normRoles = (r) => r.replace(/[{}]/g, '').split(',').filter(Boolean).sort();
        R.creates.forEach((c) => {
            const o = fixture.originals.find((x) => x.table === c.table && x.name === c.name);
            expect({ rule: key(c), found: Boolean(o) }).toEqual({ rule: key(c), found: true });
            expect({ permissive: c.permissive, roles: c.roles, cmd: c.cmd, using: c.using || '', check: c.check || '' })
                .toEqual({ permissive: o.permissive === 'PERMISSIVE', roles: normRoles(o.roles), cmd: o.cmd, using: o.qual, check: o.with_check });
        });
        // Every original rule on the fixed tables is dropped by the migration (no looser rule stays behind).
        fixture.originals.filter((o) => FIXED_TABLES.includes(o.table)).forEach((o) => {
            expect(M.drops.some((d) => d.table === o.table && d.name === o.name)).toBe(true);
        });
    });

    (fixture ? test : test.skip)('local only: no table name outside the batch appears in the migration, the rollback section, the audit script or this test', () => {
        const self = fs.readFileSync(path.join(__dirname, 'read-access-migration.test.js'), 'utf8').toLowerCase();
        const sqlTexts = [MIG, RB, AUDIT].map((t) => t.toLowerCase());
        fixture.allTables.forEach((name) => {
            const re = new RegExp(`\\b${name.toLowerCase()}\\b`);
            const allowedInSql = [...FIXED_TABLES, TELEMETRY_TABLE, DIR_TABLE].includes(name);
            const allowedInTest = [...FIXED_TABLES, TELEMETRY_TABLE].includes(name);
            if (!allowedInSql) sqlTexts.forEach((t) => expect({ name, found: re.test(t) }).toEqual({ name, found: false }));
            if (!allowedInTest) expect({ name, inTest: re.test(self) }).toEqual({ name, inTest: false });
        });
    });
});
