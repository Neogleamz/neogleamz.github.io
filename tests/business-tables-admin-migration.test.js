/**
 * fix/security-must-fix Batch 1 of 2 - static checks for the migration that limits the Hub business tables to
 * admin accounts, and for its rollback. The SQL is never executed here: the files are read as text, tokenized
 * (dollar-quoted bodies respected, comments removed from statements) and checked against the plan
 * docs/plans/fix-security-must-fix-pass1.md (Database Changes, Migration shape, Test Plan).
 *
 * This file names only the 24 tables this batch changes and their old and new rules. Every other table is
 * referred to by count or category. The local-only checks at the end read the saved original rule definitions
 * and the full table list from scratch/ when that file is present.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const SUFFIX = '_restrict_business_tables_to_admin.sql';
const PREVIOUS_STAMP = '20261225150000';
const PLAN_PATH = 'docs/plans/fix-security-must-fix-pass1.md';
const ROLLBACK_REL = 'docs/plans/fix-security-must-fix_ROLLBACK.sql';
const ROLLBACK_PATH = path.join(ROOT, ...ROLLBACK_REL.split('/'));
const POLICY_FIXTURE_PATH = path.join(ROOT, 'scratch', 'must-fix-s2-policies.json');
/** The neutral-wording word list is shared with the earlier migration test (read from there, not copied). */
const WORDING_SOURCE = path.join(__dirname, 'read-access-migration.test.js');
const SETTING_PREFIX = 'neogleamz_s2';

/** The admin condition, after whitespace normalisation. */
const ADMIN_EXPR = '(SELECT public.is_admin())';

/** Pattern A: one all-command rule per table, replaced by `<table>_admin_all`. */
const OLD_FULL = 'authenticated_full_access';
const PATTERN_A = [
    ['cyclez', OLD_FULL],
    ['full_landed_costs', OLD_FULL],
    ['inventory_adjustments_log', 'Allow authenticated read and insert'],
    ['inventory_consumption', OLD_FULL],
    ['label_designs', 'labelz_authenticated_only'],
    ['pack_ship_sops', OLD_FULL],
    ['print_queue', OLD_FULL],
    ['product_recipes', OLD_FULL],
    ['production_sops', OLD_FULL],
    ['projectz', OLD_FULL],
    ['raw_orders', OLD_FULL],
    ['raw_parcel_items', OLD_FULL],
    ['raw_parcel_summary', OLD_FULL],
    ['sales_ledger', OLD_FULL],
    ['storefront_aliases', OLD_FULL],
    ['tagz', OLD_FULL],
    ['task_activity', OLD_FULL],
    ['task_comments', OLD_FULL],
    ['taskz', OLD_FULL],
    ['teams', OLD_FULL],
    ['work_orders', OLD_FULL],
].map(([table, oldName]) => ({ table, oldName, newName: `${table}_admin_all`, cmd: 'ALL' }));

/** Pattern B: one rule per command, replaced command by command (same commands, nothing added). */
const SUFFIX_OF = { SELECT: 'select', INSERT: 'insert', UPDATE: 'update', DELETE: 'delete' };
const PATTERN_B = [
    ['inventory_snapshots', 'Enable read access for all users', 'SELECT'],
    ['inventory_snapshots', 'Enable insert for all users', 'INSERT'],
    ['inventory_snapshots', 'Enable delete for all users', 'DELETE'],
    ['label_templates', 'Enable read access for all users', 'SELECT'],
    ['label_templates', 'Enable insert for all users', 'INSERT'],
    ['label_templates', 'Enable update for all users', 'UPDATE'],
    ['label_templates', 'Enable delete for all users', 'DELETE'],
    ['sop_archives', 'auth_select_sop_archives', 'SELECT'],
    ['sop_archives', 'auth_insert_sop_archives', 'INSERT'],
].map(([table, oldName, cmd]) => ({ table, oldName, newName: `${table}_admin_${SUFFIX_OF[cmd]}`, cmd }));

/** The 30 planned rule replacements. */
const EXPECTED = [...PATTERN_A, ...PATTERN_B];
/** The 24 tables. */
const TABLES = [...new Set(EXPECTED.map((e) => e.table))].sort();
const OLD_NAMES = [...new Set(EXPECTED.map((e) => e.oldName))];
const NEW_NAMES = EXPECTED.map((e) => e.newName);
const hasCondition = (cmd) => cmd !== 'INSERT';
const hasCheck = (cmd) => cmd === 'INSERT' || cmd === 'UPDATE' || cmd === 'ALL';

const collapse = (s) => s.replace(/\s+/g, ' ').trim();
/** Collapse whitespace and drop spaces around opening and before closing parentheses. */
const norm = (s) => collapse(s).replace(/\s*\(\s*/g, '(').replace(/\s+\)/g, ')');
const stripStrings = (s) => s.replace(/'(?:[^']|'')*'/g, "''");
const literals = (s) => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
const unquote = (n) => (n.startsWith('"') ? n.slice(1, -1).replace(/""/g, '"') : n);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (w) => new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(w)}($|[^A-Za-z0-9_])`);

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

const SHAPES = {
    begin: /^BEGIN$/,
    commit: /^COMMIT$/,
    doBlock: /^DO \$BODY\$$/,
    dropPolicy: /^DROP POLICY IF EXISTS /,
    createPolicy: /^CREATE POLICY /,
};
const kindOf = (outer) => Object.keys(SHAPES).find((k) => SHAPES[k].test(outer)) || null;

function analyse(sql) {
    const t = tokenize(sql);
    const kinds = t.stmts.map((s) => kindOf(s.outer));
    const doBlocks = t.stmts
        .map((s, idx) => ({ idx, s }))
        .filter(({ s }) => SHAPES.doBlock.test(s.outer))
        .map(({ idx, s }) => ({ idx, raw: s.bodies[0] || '', code: bodyCode(s.bodies[0] || '') }));
    const drops = t.stmts.map((s) => parseDropPolicy(s.outer)).filter(Boolean);
    const creates = t.stmts.map((s) => parseCreatePolicy(s.outer)).filter(Boolean);
    const allCode = [t.stmts.map((s) => s.outer).join(';\n'), ...doBlocks.map((d) => d.code)].join(';\n');
    return { ...t, kinds, doBlocks, drops, creates, allCode };
}

function findMigration() {
    const hits = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith(SUFFIX));
    return hits.length === 1 ? path.join(MIG_DIR, hits[0]) : null;
}

/** The neutral-wording word list of the earlier migration test, read from its source. */
function wordingList() {
    const src = fs.readFileSync(WORDING_SOURCE, 'utf8');
    const m = src.match(/const FORBIDDEN_WORDS = \[([^\]]*)\]/);
    return m ? literals(m[1]) : [];
}

const migPath = findMigration();
const MIG = migPath ? fs.readFileSync(migPath, 'utf8') : '';
const RB = fs.existsSync(ROLLBACK_PATH) ? fs.readFileSync(ROLLBACK_PATH, 'utf8') : '';
const SELF = fs.readFileSync(path.join(__dirname, 'business-tables-admin-migration.test.js'), 'utf8');
const M = analyse(MIG);
const R = analyse(RB);
const key = (p) => `${p.table}|${p.name}`;

/** Every table named in a statement's `ON public.<table>`. */
const tablesNamed = (stmts) => [...new Set(stmts.flatMap((s) => [...s.outer.matchAll(/\bON public\.([a-z_][a-z0-9_]*)/g)].map((m) => m[1])))].sort();

describe('business-tables migration: files exist', () => {
    test(`exactly one migration ends with the planned suffix, newer than ${PREVIOUS_STAMP} and with a unique stamp`, () => {
        expect(migPath).not.toBeNull();
        const stamp = path.basename(migPath).slice(0, 14);
        expect(/^\d{14}$/.test(stamp)).toBe(true);
        expect(stamp > PREVIOUS_STAMP).toBe(true);
        const others = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && !f.endsWith(SUFFIX));
        others.filter((f) => f.slice(0, 14) <= PREVIOUS_STAMP).forEach((f) => expect(stamp > f.slice(0, 14)).toBe(true));
        others.forEach((f) => expect(f.slice(0, 14)).not.toBe(stamp));
    });

    test('the rollback file exists', () => {
        expect(RB.length).toBeGreaterThan(0);
    });

    test('the plan table is internally consistent: 24 tables, 30 rules, unique new names', () => {
        expect(TABLES).toHaveLength(24);
        expect(EXPECTED).toHaveLength(30);
        expect(new Set(NEW_NAMES).size).toBe(30);
        expect(new Set(EXPECTED.map((e) => `${e.table}|${e.oldName}`)).size).toBe(30);
    });
});

describe.each([
    ['migration', () => M],
    ['rollback', () => R],
])('%s: one transaction and only the planned statement shapes', (_label, get) => {
    test('exactly one BEGIN (first) and one COMMIT (last)', () => {
        const stmts = get().stmts.map((s) => s.outer);
        expect(stmts.length).toBeGreaterThan(2);
        expect(stmts.filter((s) => /^BEGIN$/i.test(s))).toHaveLength(1);
        expect(stmts.filter((s) => /^COMMIT$/i.test(s))).toHaveLength(1);
        expect(stmts[0]).toMatch(/^BEGIN$/);
        expect(stmts[stmts.length - 1]).toMatch(/^COMMIT$/);
    });

    test('no GRANT, no ALTER, no row-security switch, no routine, trigger, table or view, no data statement', () => {
        const code = stripStrings(get().allCode);
        expect(code).not.toMatch(/\bGRANT\b/i);
        expect(code).not.toMatch(/\bREVOKE\b/i);
        expect(code).not.toMatch(/\bALTER\b/i);
        expect(code).not.toMatch(/\bEXECUTE\b/i);
        expect(code).not.toMatch(/ROW LEVEL SECURITY/i);
        expect(code).not.toMatch(/\b(TRUNCATE|COPY|NOTIFY|LOCK|VACUUM|CLUSTER|REINDEX|CALL)\b/i);
        expect(code).not.toMatch(/\bCREATE (OR REPLACE )?(FUNCTION|TRIGGER|TABLE|VIEW|SCHEMA|INDEX|SEQUENCE|EXTENSION|PROCEDURE)\b/i);
        expect(code).not.toMatch(/\bDROP (FUNCTION|TRIGGER|TABLE|VIEW|SCHEMA|INDEX|SEQUENCE|EXTENSION|PROCEDURE)\b/i);
        expect(code).not.toMatch(/\bSET (LOCAL )?ROLE\b/i);
        get().stmts.forEach(({ outer }) => expect(outer).not.toMatch(/^(INSERT|UPDATE|DELETE|WITH|SELECT|MERGE)\b/i));
    });

    test('the only tables named in statements are the 24 tables', () => {
        expect(tablesNamed(get().stmts)).toEqual(TABLES);
    });
});

describe('migration: statement allow-list and order', () => {
    test('every top-level statement has one of the planned shapes', () => {
        M.stmts.forEach((s, i) => {
            const kind = M.kinds[i];
            expect({ outer: s.outer, ok: ['begin', 'commit', 'doBlock', 'dropPolicy', 'createPolicy'].includes(kind) })
                .toEqual({ outer: s.outer, ok: true });
            if (kind === 'dropPolicy') expect(parseDropPolicy(s.outer)).not.toBeNull();
            if (kind === 'createPolicy') expect(parseCreatePolicy(s.outer)).not.toBeNull();
        });
    });

    test('counts: two DO blocks, 30 rule drops, 30 rule creates', () => {
        const count = (k) => M.kinds.filter((x) => x === k).length;
        expect(count('doBlock')).toBe(2);
        expect(count('dropPolicy')).toBe(30);
        expect(count('createPolicy')).toBe(30);
        expect(M.stmts).toHaveLength(2 + 2 + 60);
    });

    test('order: before-record first, self-check last before COMMIT', () => {
        const n = M.stmts.length;
        const [before, check] = M.doBlocks;
        expect(before.idx).toBe(1);
        expect(check.idx).toBe(n - 2);
    });

    test("each table's statements are one block: all its drops, then all its creates, nothing else between", () => {
        const rows = M.stmts.map((s) => {
            const d = parseDropPolicy(s.outer);
            const c = parseCreatePolicy(s.outer);
            if (d) return { table: d.table, op: 'drop' };
            if (c) return { table: c.table, op: 'create' };
            return null;
        });
        TABLES.forEach((t) => {
            const idx = rows.map((r, i) => (r && r.table === t ? i : -1)).filter((i) => i >= 0);
            expect(idx.length).toBe(EXPECTED.filter((e) => e.table === t).length * 2);
            expect({ t, contiguous: idx[idx.length - 1] - idx[0] + 1 === idx.length }).toEqual({ t, contiguous: true });
            const ops = idx.map((i) => rows[i].op);
            const firstCreate = ops.indexOf('create');
            expect({ t, dropsFirst: ops.slice(0, firstCreate).every((o) => o === 'drop') && ops.slice(firstCreate).every((o) => o === 'create') })
                .toEqual({ t, dropsFirst: true });
        });
    });

    test('the before-record keeps its values in transaction-local settings only and changes nothing', () => {
        const code = M.doBlocks[0].code;
        const sets = [...code.matchAll(/set_config\('([a-z0-9_]+)\.[a-z0-9_]+', ([\s\S]+?), (true|false)\)/g)];
        expect(sets.length).toBeGreaterThanOrEqual(7);
        sets.forEach((m) => {
            expect(m[1]).toBe(SETTING_PREFIX);
            expect(m[3]).toBe('true');
        });
        expect(stripStrings(code)).not.toMatch(/\b(EXECUTE|REVOKE|GRANT|CREATE|DROP|INSERT|UPDATE|DELETE|ALTER)\b/i);
    });
});

describe('migration: rule shapes', () => {
    test('drops exactly the 30 old rules', () => {
        expect(M.drops.map(key).sort()).toEqual(EXPECTED.map((e) => `${e.table}|${e.oldName}`).sort());
    });

    test('creates exactly the 30 new rules, each with the same command as the rule it replaces', () => {
        expect(M.creates.map((c) => `${c.table}|${c.name}|${c.cmd}`).sort())
            .toEqual(EXPECTED.map((e) => `${e.table}|${e.newName}|${e.cmd}`).sort());
    });

    test('each new rule is permissive, for the logged-in role only, with the admin check where the command has a condition or check', () => {
        M.creates.forEach((c) => {
            expect({ rule: key(c), permissive: c.permissive, roles: c.roles }).toEqual({ rule: key(c), permissive: true, roles: ['authenticated'] });
            expect({ rule: key(c), using: c.using }).toEqual({ rule: key(c), using: hasCondition(c.cmd) ? ADMIN_EXPR : null });
            expect({ rule: key(c), check: c.check }).toEqual({ rule: key(c), check: hasCheck(c.cmd) ? ADMIN_EXPR : null });
        });
    });

    test('no literal true anywhere in the created rules', () => {
        M.creates.forEach((c) => {
            expect(c.using).not.toBe('true');
            expect(c.check).not.toBe('true');
        });
        M.stmts.filter((s) => SHAPES.createPolicy.test(s.outer)).forEach((s) => expect(s.outer).not.toMatch(/\btrue\b/i));
    });
});

describe('migration: self-check', () => {
    const check = () => M.doBlocks[1];
    const before = () => M.doBlocks[0];

    test('raises on any failure and covers checks (a), (b), (c), (d), (e), (g) and (h)', () => {
        ['(a)', '(b)', '(c)', '(d)', '(e)', '(g)', '(h)'].forEach((k) => expect(check().raw).toContain(`self-check ${k}`));
        expect((check().code.match(/RAISE EXCEPTION/g) || []).length).toBeGreaterThanOrEqual(10);
    });

    test('reads catalogs only and compares with every value the before-record stored', () => {
        const code = check().code;
        expect(stripStrings(code)).not.toMatch(/\b(EXECUTE|REVOKE|GRANT|CREATE|DROP|INSERT|UPDATE|DELETE|ALTER)\b/i);
        expect(code).not.toMatch(/set_config/);
        ['pg_catalog.pg_policies', 'pg_catalog.pg_class', 'pg_catalog.pg_proc', 'has_table_privilege', 'has_function_privilege'].forEach((k) => expect(code).toContain(k));
        const written = [...before().code.matchAll(/set_config\('([a-z0-9_]+\.[a-z0-9_]+)'/g)].map((m) => m[1]).sort();
        const read = [...new Set([...code.matchAll(/current_setting\('([a-z0-9_]+\.[a-z0-9_]+)'\)/g)].map((m) => m[1]))].sort();
        expect(written.length).toBeGreaterThanOrEqual(7);
        expect(read).toEqual(written);
        ['outside_md5', 'outside_count', 'policy_count', 'rls_md5', 'rights_md5', 'rights_counts', 'routine_acl_md5']
            .forEach((k) => expect(written).toContain(`${SETTING_PREFIX}.${k}`));
    });

    test('the outside fingerprint excludes exactly the 24 tables, the same way in both blocks', () => {
        [before(), check()].forEach((b) => {
            const m = norm(b.code).match(/p\.tablename NOT IN\(([^)]*)\)/);
            expect(m).not.toBeNull();
            expect(literals(m[1]).sort()).toEqual(TABLES);
        });
    });

    test('(a) looks for every old rule name and for permissive literal-true rules of the logged-in or every-role group', () => {
        const code = norm(check().code);
        const lits = literals(check().code);
        OLD_NAMES.forEach((n) => expect({ n, listed: lits.includes(n) }).toEqual({ n, listed: true }));
        expect(code).toContain("p.roles && ARRAY['authenticated', 'public']::name[]");
        expect(code).toMatch(/p\.qual = 'true' OR p\.with_check = 'true'/);
    });

    test('(b) lists exactly the 30 new rules with their commands and the planned rule count per table', () => {
        const code = norm(check().code);
        const triples = [...code.matchAll(/\('([a-z_]+)', '([a-z_]+)', '(SELECT|INSERT|UPDATE|DELETE|ALL)'\)/g)].map((m) => `${m[1]}|${m[2]}|${m[3]}`).sort();
        expect(triples).toEqual(EXPECTED.map((e) => `${e.table}|${e.newName}|${e.cmd}`).sort());
        const perTable = [...code.matchAll(/\('([a-z_]+)', (\d+)\)/g)].map((m) => `${m[1]}|${m[2]}`).sort();
        expect(perTable).toEqual(TABLES.map((t) => `${t}|${EXPECTED.filter((e) => e.table === t).length}`).sort());
        expect(code).toContain("p.roles = ARRAY['authenticated']::name[]");
        expect(code).toContain("p.permissive = 'PERMISSIVE'");
        expect(code).toContain("has_table_privilege('authenticated', c.oid, k.priv)");
    });

    test('(e) and (h): admin check rights, other routine rights, and a net rule change of zero', () => {
        const code = norm(check().code);
        expect(code).toContain("has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')");
        expect(code).toContain("has_function_privilege('anon', v_admin_fn, 'EXECUTE')");
        expect(code).toContain("has_function_privilege('public', v_admin_fn, 'EXECUTE')");
        expect(code).toMatch(new RegExp(`v_policy_count <> current_setting\\('${SETTING_PREFIX}\\.policy_count'\\)::bigint THEN`));
    });

    test('string literals are roles, rights, the 24 tables, rule names, setting keys or self-check messages', () => {
        const allowed = new Set([
            'public', 'anon', 'authenticated', 'service_role', 'postgres', 'r', 'p', 'PERMISSIVE', 'true',
            'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN', 'ALL', 'EXECUTE',
            ...TABLES, ...OLD_NAMES, ...NEW_NAMES, 'public.is_admin()',
            // The admin condition as the catalog prints it, with and without the schema name.
            '( SELECT is_admin() AS is_admin)', '( SELECT public.is_admin() AS is_admin)',
        ]);
        literals([M.stmts.map((s) => s.outer).join(';\n'), ...M.doBlocks.map((d) => d.code)].join('\n')).forEach((lit) => {
            const ok = !/[A-Za-z]/.test(lit) || allowed.has(lit)
                || new RegExp(`^${SETTING_PREFIX}\\.[a-z0-9_]+$`).test(lit)
                || /^restrict_business_tables self-check \([a-h]\)/.test(lit);
            expect({ lit, ok }).toEqual({ lit, ok: true });
        });
    });
});

describe('neutral wording', () => {
    const words = wordingList();

    test('the shared word list was found', () => {
        expect(words.length).toBeGreaterThan(5);
    });

    test.each([
        ['migration', () => MIG],
        ['rollback', () => RB],
        ['this test', () => SELF],
    ])('%s: none of the listed words', (_label, get) => {
        const text = get().toLowerCase();
        expect(text.length).toBeGreaterThan(0);
        words.forEach((w) => expect({ w, found: text.includes(w) }).toEqual({ w, found: false }));
    });

    test('the migration and rollback comments describe categories, not tables or rules', () => {
        [M, R].forEach((d) => {
            const header = d.comments.join('\n');
            expect(header.length).toBeGreaterThan(0);
            [...TABLES, ...OLD_NAMES, ...NEW_NAMES].forEach((n) => expect({ n, found: wordRe(n).test(header) }).toEqual({ n, found: false }));
            expect(header).not.toMatch(/"/);
        });
    });

    test('the migration header says how to apply it and where the rollback and plan are', () => {
        const header = M.comments.join('\n');
        expect(header).toMatch(new RegExp(`npx supabase db query --linked -f supabase/migrations/${escapeRe(path.basename(migPath || 'x'))}`));
        expect(header).toContain(PLAN_PATH);
        expect(header).toContain(ROLLBACK_REL);
        expect(header).toContain('scripts/db-rights-audit.sql');
        expect(MIG.toLowerCase()).not.toMatch(/\bcommit\b(?!;)/);
    });
});

describe('rollback: restores exactly what the migration changes', () => {
    test('header: owner only, the command, one transaction, the migration name, trigger and exactness', () => {
        const header = R.comments.join('\n');
        expect(header).toMatch(/owner only/i);
        expect(header).toMatch(/npx supabase db query --linked -f/);
        expect(header).toMatch(/one transaction/i);
        expect(header).toContain(path.basename(migPath || `x${SUFFIX}`));
        expect(header).toMatch(/Trigger:/);
        expect(header).toMatch(/no known inexactness/i);
    });

    test('statements: BEGIN, the new rules dropped, the originals recreated, COMMIT', () => {
        const kinds = R.kinds;
        kinds.forEach((k, i) => expect({ s: R.stmts[i].outer, ok: ['begin', 'commit', 'dropPolicy', 'createPolicy'].includes(k) })
            .toEqual({ s: R.stmts[i].outer, ok: true }));
        expect(kinds.lastIndexOf('dropPolicy')).toBeLessThan(kinds.indexOf('createPolicy'));
        expect(R.stmts).toHaveLength(2 + 60);
    });

    test('drops exactly the new rules and recreates exactly the dropped ones', () => {
        expect(R.drops.map(key).sort()).toEqual(M.creates.map(key).sort());
        expect(R.creates.map(key).sort()).toEqual(M.drops.map(key).sort());
    });

    test('recreated rules have their original broad shapes (same command, literal true where the command has a condition or check)', () => {
        const byKey = Object.fromEntries(R.creates.map((c) => [key(c), c]));
        EXPECTED.forEach((e) => {
            const c = byKey[`${e.table}|${e.oldName}`];
            expect({ rule: `${e.table}|${e.oldName}`, permissive: c.permissive, roles: c.roles, cmd: c.cmd, using: c.using, check: c.check })
                .toEqual({ rule: `${e.table}|${e.oldName}`, permissive: true, roles: ['authenticated'], cmd: e.cmd, using: hasCondition(e.cmd) ? 'true' : null, check: hasCheck(e.cmd) ? 'true' : null });
        });
    });

    test('no DO block, no revoke, no grant', () => {
        expect(R.doBlocks).toHaveLength(0);
        expect(stripStrings(R.allCode)).not.toMatch(/\b(REVOKE|GRANT)\b/i);
    });
});

describe('rule mirror (no database needed)', () => {
    const IDS = {
        anon: { role: 'anon', admin: false, service: false },
        nonAdmin: { role: 'authenticated', admin: false, service: false },
        admin: { role: 'authenticated', admin: true, service: false },
        service: { role: 'service_role', admin: false, service: true },
    };
    /** Before-image built from the plan table: every old rule is permissive, logged-in only, literal true. */
    const before = () => EXPECTED.map((e) => ({
        table: e.table,
        name: e.oldName,
        permissive: true,
        roles: ['authenticated'],
        cmd: e.cmd,
        using: hasCondition(e.cmd) ? 'true' : null,
        check: hasCheck(e.cmd) ? 'true' : null,
    }));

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

    const grid = (policies) => Object.fromEntries(TABLES.map((t) => [t, Object.fromEntries(Object.entries(IDS).map(([k, id]) => [k, can(policies, t, id)]))]));
    const SHAPE_OF = { inventory_snapshots: 'RI-D', label_templates: 'RIUD', sop_archives: 'RI--' };
    const shape = (t) => SHAPE_OF[t] || 'RIUD';

    test('before-image (sanity): every logged-in account has the old letters on all 24 tables', () => {
        const g = grid(before());
        TABLES.forEach((t) => expect({ t, ...g[t] }).toEqual({ t, anon: '----', nonAdmin: shape(t), admin: shape(t), service: 'RIUD' }));
    });

    test('after the migration: admin keeps exactly the old letters, non-admin and logged-out get nothing', () => {
        const after = apply(before(), M);
        const g = grid(after);
        TABLES.forEach((t) => expect({ t, ...g[t] }).toEqual({ t, anon: '----', nonAdmin: '----', admin: shape(t), service: 'RIUD' }));
        TABLES.forEach((t) => expect(after.filter((p) => p.table === t)).toHaveLength(EXPECTED.filter((e) => e.table === t).length));
        expect(after).toHaveLength(before().length);
    });

    test('the rollback applied after the migration gives back the before-image exactly', () => {
        const back = apply(apply(before(), M), R);
        const sortKey = (ps) => ps
            .map((p) => JSON.stringify([p.table, p.name, p.permissive, [...p.roles].sort(), p.cmd, p.using, p.check]))
            .sort();
        expect(sortKey(back)).toEqual(sortKey(before()));
    });

    const fixture = fs.existsSync(POLICY_FIXTURE_PATH) ? JSON.parse(fs.readFileSync(POLICY_FIXTURE_PATH, 'utf8')) : null;
    (fixture ? test : test.skip)('local only: the rollback recreates the saved original definitions exactly', () => {
        const normRoles = (r) => r.replace(/[{}]/g, '').split(',').filter(Boolean).sort();
        expect(R.creates).toHaveLength(fixture.originals.length);
        R.creates.forEach((c) => {
            const o = fixture.originals.find((x) => x.table === c.table && x.name === c.name);
            expect({ rule: key(c), found: Boolean(o) }).toEqual({ rule: key(c), found: true });
            expect({ rule: key(c), permissive: c.permissive, roles: c.roles, cmd: c.cmd, using: c.using || '', check: c.check || '' })
                .toEqual({ rule: key(c), permissive: o.permissive === 'PERMISSIVE', roles: normRoles(o.roles), cmd: o.cmd, using: o.qual, check: o.with_check });
        });
        // Every saved original on the 24 tables is dropped by the migration (no broad rule stays behind).
        fixture.originals.filter((o) => TABLES.includes(o.table)).forEach((o) => {
            expect({ rule: key(o), dropped: M.drops.some((d) => d.table === o.table && d.name === o.name) }).toEqual({ rule: key(o), dropped: true });
        });
    });

    (fixture ? test : test.skip)('local only: no table name outside the 24 appears in the migration, the rollback or this test', () => {
        const texts = { migration: MIG, rollback: RB, test: SELF };
        fixture.allTables.filter((n) => !TABLES.includes(n)).forEach((name) => {
            const re = new RegExp(`\\b${escapeRe(name.toLowerCase())}\\b`);
            Object.entries(texts).forEach(([file, t]) => expect({ file, name, found: re.test(t.toLowerCase()) }).toEqual({ file, name, found: false }));
        });
    });
});
