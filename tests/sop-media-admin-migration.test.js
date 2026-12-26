/**
 * fix/security-must-fix Batch 3 - static checks for the migration that limits the Hub's SOP media file-storage
 * bucket (`sop-media`) to admin accounts, and for its rollback. The SQL is never executed here: the files are read
 * as text, tokenized (dollar-quoted bodies respected, comments removed from statements) and checked against the
 * plan docs/plans/fix-security-must-fix-pass3.md (Owner Questions: design update, four admin-only rules).
 *
 * This file names only the one bucket and its old and new rules. Everything else on the storage objects table is
 * referred to by count or category. The local-only checks at the end read the saved original rule definitions and
 * the bucket list from scratch/ when that file is present.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const SUFFIX = '_restrict_sop_media_to_admin.sql';
const PREVIOUS_STAMP = '20261225160000';
const PLAN_PATH = 'docs/plans/fix-security-must-fix-pass3.md';
const ROLLBACK_REL = 'docs/plans/fix-security-must-fix-pass3_ROLLBACK.sql';
const ROLLBACK_PATH = path.join(ROOT, ...ROLLBACK_REL.split('/'));
const POLICY_FIXTURE_PATH = path.join(ROOT, 'scratch', 'must-fix-b3-policies.json');
/** The neutral-wording word list is shared with the earlier migration test (read from there, not copied). */
const WORDING_SOURCE = path.join(__dirname, 'read-access-migration.test.js');
const SETTING_PREFIX = 'neogleamz_b3';
const MESSAGE_PREFIX = 'restrict_sop_media self-check';

const BUCKET = 'sop-media';
const TABLE = 'storage.objects';
const ADMIN_EXPR = '(SELECT public.is_admin())';
const BUCKET_EXPR = `(bucket_id = '${BUCKET}'::text)`;

const collapse = (s) => s.replace(/\s+/g, ' ').trim();
/** Collapse whitespace and drop spaces around opening and before closing parentheses. */
const norm = (s) => collapse(s).replace(/\s*\(\s*/g, '(').replace(/\s+\)/g, ')');
const stripStrings = (s) => s.replace(/'(?:[^']|'')*'/g, "''");
const literals = (s) => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"));
const unquote = (n) => (n.startsWith('"') ? n.slice(1, -1).replace(/""/g, '"') : n);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (w) => new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(w)}($|[^A-Za-z0-9_])`);

/** The planned condition of every new rule (bucket and admin check), after normalisation. */
const NEW_EXPR = norm(`${BUCKET_EXPR} AND ${ADMIN_EXPR}`);
const OLD_EXPR = norm(BUCKET_EXPR);

/** The two rules dropped (with their original shapes) and the four rules created. */
const OLD_RULES = [
    { name: 'auth_upload_sop_media', cmd: 'INSERT', using: null, check: OLD_EXPR },
    { name: 'auth_delete_sop_media', cmd: 'DELETE', using: OLD_EXPR, check: null },
];
const NEW_RULES = [
    { name: 'sop_media_admin_select', cmd: 'SELECT', using: NEW_EXPR, check: null },
    { name: 'sop_media_admin_insert', cmd: 'INSERT', using: null, check: NEW_EXPR },
    { name: 'sop_media_admin_update', cmd: 'UPDATE', using: NEW_EXPR, check: NEW_EXPR },
    { name: 'sop_media_admin_delete', cmd: 'DELETE', using: NEW_EXPR, check: null },
];
const OLD_NAMES = OLD_RULES.map((r) => r.name);
const NEW_NAMES = NEW_RULES.map((r) => r.name);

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

/** Parse `CREATE POLICY ... ON <schema>.<table> ...` into its parts (balanced USING / WITH CHECK), or null. */
function parseCreatePolicy(outer) {
    const s = collapse(outer);
    const head = s.match(/^CREATE POLICY ("(?:[^"]|"")+"|[a-z_][a-z0-9_]*) ON ([a-z_]+)\.([a-z_][a-z0-9_]*)(?: AS (PERMISSIVE|RESTRICTIVE))? FOR (SELECT|INSERT|UPDATE|DELETE|ALL) TO ([a-z_]+(?:, [a-z_]+)*)(.*)$/);
    if (!head) return null;
    let rest = head[7];
    const take = (kw) => {
        const m = rest.match(new RegExp(`^ ${kw} ?\\(`));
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
        return norm(inner);
    };
    const using = take('USING');
    const check = take('WITH CHECK');
    if (rest.trim() !== '') return null;
    return {
        name: unquote(head[1]),
        table: `${head[2]}.${head[3]}`,
        permissive: head[4] !== 'RESTRICTIVE',
        cmd: head[5],
        roles: head[6].split(', ').sort(),
        using,
        check,
    };
}

/** Parse `DROP POLICY IF EXISTS <name> ON <schema>.<table>`, or null. */
function parseDropPolicy(outer) {
    const m = collapse(outer).match(/^DROP POLICY IF EXISTS ("(?:[^"]|"")+"|[a-z_][a-z0-9_]*) ON ([a-z_]+)\.([a-z_][a-z0-9_]*)$/);
    return m ? { name: unquote(m[1]), table: `${m[2]}.${m[3]}` } : null;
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
const SELF = fs.readFileSync(path.join(__dirname, 'sop-media-admin-migration.test.js'), 'utf8');
const M = analyse(MIG);
const R = analyse(RB);
const key = (p) => `${p.table}|${p.name}`;

/** Every table named in a statement's `ON <schema>.<table>`. */
const tablesNamed = (stmts) => [...new Set(stmts.flatMap((s) => [...s.outer.matchAll(/\bON ([a-z_]+\.[a-z_][a-z0-9_]*)/g)].map((m) => m[1])))].sort();

describe('sop-media migration: files exist', () => {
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

    test('the plan table is internally consistent: 2 old rules, 4 new rules, one per command, unique names', () => {
        expect(OLD_RULES).toHaveLength(2);
        expect(NEW_RULES).toHaveLength(4);
        expect(new Set(NEW_NAMES).size).toBe(4);
        expect(NEW_RULES.map((r) => r.cmd).sort()).toEqual(['DELETE', 'INSERT', 'SELECT', 'UPDATE']);
        NEW_NAMES.forEach((n) => expect(OLD_NAMES).not.toContain(n));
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

    test('the only table named in a rule drop or create is the storage objects table', () => {
        expect(tablesNamed(get().stmts)).toEqual([TABLE]);
        get().drops.forEach((d) => expect(d.table).toBe(TABLE));
        get().creates.forEach((c) => expect(c.table).toBe(TABLE));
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

    test('counts: two DO blocks, 2 rule drops, 4 rule creates', () => {
        const count = (k) => M.kinds.filter((x) => x === k).length;
        expect(count('doBlock')).toBe(2);
        expect(count('dropPolicy')).toBe(2);
        expect(count('createPolicy')).toBe(4);
        expect(M.stmts).toHaveLength(2 + 2 + 6);
    });

    test('order: before-record first, both drops, then the four creates, self-check last before COMMIT', () => {
        const n = M.stmts.length;
        const [before, check] = M.doBlocks;
        expect(before.idx).toBe(1);
        expect(check.idx).toBe(n - 2);
        expect(M.kinds.slice(2, n - 2)).toEqual(['dropPolicy', 'dropPolicy', 'createPolicy', 'createPolicy', 'createPolicy', 'createPolicy']);
    });

    test('the before-record keeps its values in transaction-local settings only and changes nothing', () => {
        const code = M.doBlocks[0].code;
        const sets = [...code.matchAll(/set_config\('([a-z0-9_]+)\.[a-z0-9_]+', ([\s\S]+?), (true|false)\)/g)];
        expect(sets.length).toBeGreaterThanOrEqual(10);
        sets.forEach((m) => {
            expect(m[1]).toBe(SETTING_PREFIX);
            expect(m[3]).toBe('true');
        });
        expect(stripStrings(code)).not.toMatch(/\b(EXECUTE|REVOKE|GRANT|CREATE|DROP|INSERT|UPDATE|DELETE|ALTER)\b/i);
    });
});

describe('migration: rule shapes', () => {
    test('drops exactly the 2 old rules on the storage objects table', () => {
        expect(M.drops.map(key).sort()).toEqual(OLD_NAMES.map((n) => `${TABLE}|${n}`).sort());
    });

    test('creates exactly the 4 new rules with their planned commands', () => {
        expect(M.creates.map((c) => `${key(c)}|${c.cmd}`).sort())
            .toEqual(NEW_RULES.map((r) => `${TABLE}|${r.name}|${r.cmd}`).sort());
    });

    test('each new rule is permissive, for the logged-in role only, with the bucket condition and the admin check in every part the command has', () => {
        NEW_RULES.forEach((r) => {
            const c = M.creates.find((x) => x.name === r.name);
            expect({ rule: r.name, permissive: c.permissive, roles: c.roles, cmd: c.cmd, using: c.using, check: c.check })
                .toEqual({ rule: r.name, permissive: true, roles: ['authenticated'], cmd: r.cmd, using: r.using, check: r.check });
        });
    });

    test('no literal true anywhere in the created rules', () => {
        M.creates.forEach((c) => {
            expect(c.using).not.toBe('true');
            expect(c.check).not.toBe('true');
        });
        M.stmts.filter((s) => SHAPES.createPolicy.test(s.outer)).forEach((s) => expect(s.outer).not.toMatch(/\btrue\b/i));
    });

    test('the only bucket literal in rule statements is this bucket', () => {
        M.stmts.filter((s) => /^(CREATE|DROP) POLICY/.test(s.outer)).forEach((s) => {
            literals(s.outer).forEach((lit) => expect(lit).toBe(BUCKET));
        });
    });
});

describe('migration: self-check', () => {
    const check = () => M.doBlocks[1];
    const before = () => M.doBlocks[0];

    test('raises on any failure and covers checks (a) to (h)', () => {
        ['(a)', '(b)', '(c)', '(d)', '(e)', '(f)', '(g)', '(h)'].forEach((k) => expect(check().raw).toContain(`self-check ${k}`));
        expect((check().code.match(/RAISE EXCEPTION/g) || []).length).toBeGreaterThanOrEqual(10);
    });

    test('reads catalogs only and compares with every value the before-record stored', () => {
        const code = check().code;
        expect(stripStrings(code)).not.toMatch(/\b(EXECUTE|REVOKE|GRANT|CREATE|DROP|INSERT|UPDATE|DELETE|ALTER)\b/i);
        expect(code).not.toMatch(/set_config/);
        ['pg_catalog.pg_policies', 'pg_catalog.pg_class', 'pg_catalog.pg_proc', 'has_table_privilege', 'has_function_privilege'].forEach((k) => expect(code).toContain(k));
        const written = [...before().code.matchAll(/set_config\('([a-z0-9_]+\.[a-z0-9_]+)'/g)].map((m) => m[1]).sort();
        const read = [...new Set([...code.matchAll(/current_setting\('([a-z0-9_]+\.[a-z0-9_]+)'\)/g)].map((m) => m[1]))].sort();
        expect(written.length).toBeGreaterThanOrEqual(10);
        expect(read).toEqual(written);
        ['storage_policy_count', 'other_count', 'other_md5', 'public_policy_count', 'public_policy_md5', 'rls_md5',
            'objects_acl', 'storage_rights_md5', 'rights_counts', 'admin_acl', 'routine_acl_md5']
            .forEach((k) => expect(written).toContain(`${SETTING_PREFIX}.${k}`));
    });

    test('the other-rules fingerprint excludes exactly the old and new names on the storage objects table, the same way in both blocks', () => {
        const all = [...OLD_NAMES, ...NEW_NAMES].sort();
        const lists = (b) => [...norm(b.code).matchAll(/NOT\(p\.tablename = 'objects' AND p\.policyname IN\(([^)]*)\)\)/g)]
            .map((m) => literals(m[1]).sort());
        // The before-record has exactly one such list (all six names); the self-check has it once for (d),
        // plus the four new names once for (a).
        expect(lists(before())).toEqual([all]);
        expect(lists(check()).filter((l) => JSON.stringify(l) === JSON.stringify(all))).toHaveLength(1);
        lists(check()).forEach((l) => expect([JSON.stringify(all), JSON.stringify([...NEW_NAMES].sort())]).toContain(JSON.stringify(l)));
    });

    test('(a) looks for both old names and for any other rule that mentions the bucket', () => {
        const code = norm(check().code);
        const lits = literals(check().code);
        OLD_NAMES.forEach((n) => expect({ n, listed: lits.includes(n) }).toEqual({ n, listed: true }));
        expect(code).toContain("strpos(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''), 'sop-media') > 0");
    });

    test('(b) lists exactly the 4 new rules with their commands, requires the planned shape and exactly 4 rules naming the bucket', () => {
        const code = norm(check().code);
        const pairs = [...code.matchAll(/\('([a-z_]+)', '(SELECT|INSERT|UPDATE|DELETE|ALL)'\)/g)].map((m) => `${m[1]}|${m[2]}`).sort();
        expect(pairs).toEqual(NEW_RULES.map((r) => `${r.name}|${r.cmd}`).sort());
        expect(code).toContain("p.roles = ARRAY['authenticated']::name[]");
        expect(code).toContain("p.permissive = 'PERMISSIVE'");
        expect(code).toContain("has_table_privilege('authenticated', 'storage.objects'::regclass, k.priv)");
        expect(code).toMatch(/IF v_n <> 4 THEN/);
        // Both catalog spellings of the planned condition (with and without the schema name) are accepted.
        const lits = literals(check().code);
        expect(lits).toContain("((bucket_id = 'sop-media'::text) AND ( SELECT is_admin() AS is_admin))");
        expect(lits).toContain("((bucket_id = 'sop-media'::text) AND ( SELECT public.is_admin() AS is_admin))");
    });

    test('(c) row security on the storage objects table stays on and the storage row-security settings are unchanged', () => {
        const code = norm(check().code);
        expect(code).toContain("c.oid = 'storage.objects'::regclass");
        expect(code).toMatch(/NOT c\.relrowsecurity/);
        expect(code).toMatch(new RegExp(`v_rls_md5 <> current_setting\\('${SETTING_PREFIX}\\.rls_md5'\\)`));
    });

    test('(e), (f), (g) and (h): admin check rights, app-schema rules, table rights, and a net rule change of +2', () => {
        const code = norm(check().code);
        expect(code).toContain("has_function_privilege('authenticated', v_admin_fn, 'EXECUTE')");
        expect(code).toContain("has_function_privilege('anon', v_admin_fn, 'EXECUTE')");
        expect(code).toContain("has_function_privilege('public', v_admin_fn, 'EXECUTE')");
        expect(code).toMatch(new RegExp(`v_public_count <> current_setting\\('${SETTING_PREFIX}\\.public_policy_count'\\)::bigint`));
        expect(code).toMatch(new RegExp(`v_objects_acl <> current_setting\\('${SETTING_PREFIX}\\.objects_acl'\\)`));
        expect(code).toMatch(new RegExp(`v_policy_count <> current_setting\\('${SETTING_PREFIX}\\.storage_policy_count'\\)::bigint \\+ 2 THEN`));
    });

    test('string literals are roles, rights, the bucket, rule names, setting keys or self-check messages', () => {
        const allowed = new Set([
            'public', 'anon', 'authenticated', 'service_role', 'postgres', 'storage', 'objects', 'r', 'p', 'PERMISSIVE', ' ', '',
            'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN', 'ALL', 'EXECUTE',
            BUCKET, ...OLD_NAMES, ...NEW_NAMES, 'public.is_admin()', 'storage.objects',
            // The planned condition as the catalog prints it, with and without the schema name.
            "((bucket_id = 'sop-media'::text) AND ( SELECT is_admin() AS is_admin))",
            "((bucket_id = 'sop-media'::text) AND ( SELECT public.is_admin() AS is_admin))",
        ]);
        literals([M.stmts.map((s) => s.outer).join(';\n'), ...M.doBlocks.map((d) => d.code)].join('\n')).forEach((lit) => {
            const ok = !/[A-Za-z]/.test(lit) || allowed.has(lit)
                || new RegExp(`^${SETTING_PREFIX}\\.[a-z0-9_]+$`).test(lit)
                || new RegExp(`^${escapeRe(MESSAGE_PREFIX)} \\([a-h]\\)`).test(lit);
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

    test('the migration and rollback comments describe categories, not rules or other objects', () => {
        [M, R].forEach((d) => {
            const header = d.comments.join('\n');
            expect(header.length).toBeGreaterThan(0);
            [...OLD_NAMES, ...NEW_NAMES].forEach((n) => expect({ n, found: wordRe(n).test(header) }).toEqual({ n, found: false }));
            expect(header).not.toMatch(/"/);
        });
    });

    test('the migration header says how to apply it and where the rollback and plan are', () => {
        const header = M.comments.join('\n');
        expect(header).toMatch(new RegExp(`npx supabase db query --linked -f supabase/migrations/${escapeRe(path.basename(migPath || 'x'))}`));
        expect(header).toContain(PLAN_PATH);
        expect(header).toContain(ROLLBACK_REL);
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

    test('statements: BEGIN, the 4 new rules dropped, the 2 originals recreated, COMMIT', () => {
        const kinds = R.kinds;
        kinds.forEach((k, i) => expect({ s: R.stmts[i].outer, ok: ['begin', 'commit', 'dropPolicy', 'createPolicy'].includes(k) })
            .toEqual({ s: R.stmts[i].outer, ok: true }));
        expect(kinds.lastIndexOf('dropPolicy')).toBeLessThan(kinds.indexOf('createPolicy'));
        expect(R.stmts).toHaveLength(2 + 4 + 2);
    });

    test('drops exactly the new rules and recreates exactly the dropped ones', () => {
        expect(R.drops.map(key).sort()).toEqual(M.creates.map(key).sort());
        expect(R.creates.map(key).sort()).toEqual(M.drops.map(key).sort());
    });

    test('recreated rules have their original shapes (same command, logged-in role, bucket condition only)', () => {
        OLD_RULES.forEach((o) => {
            const c = R.creates.find((x) => x.name === o.name);
            expect({ rule: o.name, permissive: c.permissive, roles: c.roles, cmd: c.cmd, using: c.using, check: c.check })
                .toEqual({ rule: o.name, permissive: true, roles: ['authenticated'], cmd: o.cmd, using: o.using, check: o.check });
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
    /** A generic stand-in for any rule on another bucket (not a real bucket name). */
    const STAND_IN_BUCKET = 'stand-in';
    const STAND_IN = {
        table: TABLE, name: 'stand_in_rule', permissive: true, roles: ['public'], cmd: 'ALL',
        using: norm(`(bucket_id = '${STAND_IN_BUCKET}'::text)`), check: null,
    };
    /** Before-image: the two old rules plus the stand-in. */
    const before = () => [
        ...OLD_RULES.map((o) => ({ table: TABLE, name: o.name, permissive: true, roles: ['authenticated'], cmd: o.cmd, using: o.using, check: o.check })),
        { ...STAND_IN },
    ];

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

    /** Letters R/I/U/D an identity gets for files in `bucket`. */
    function can(policies, bucket, id) {
        if (id.service) return 'RIUD';
        const ev = (e) => {
            if (e === null) return false;
            const m = e.match(/^\(bucket_id = '([a-z-]+)'::text\)(?: AND(.*))?$/);
            if (!m) throw new Error(`unknown condition ${e}`);
            if (m[1] !== bucket) return false;
            if (m[2] === undefined) return true;
            if (m[2] === ADMIN_EXPR) return id.admin;
            throw new Error(`unknown condition ${e}`);
        };
        const on = (cmds) => policies.filter((p) => p.permissive && cmds.includes(p.cmd) && (p.roles.includes(id.role) || p.roles.includes('public')));
        const r = on(['SELECT', 'ALL']).some((p) => ev(p.using));
        const i = on(['INSERT', 'ALL']).some((p) => ev(p.check === null ? p.using : p.check));
        const u = on(['UPDATE', 'ALL']).some((p) => ev(p.using) && ev(p.check === null ? p.using : p.check));
        const d = on(['DELETE', 'ALL']).some((p) => ev(p.using));
        return `${r ? 'R' : '-'}${i ? 'I' : '-'}${u ? 'U' : '-'}${d ? 'D' : '-'}`;
    }

    const grid = (policies, bucket) => Object.fromEntries(Object.entries(IDS).map(([k, id]) => [k, can(policies, bucket, id)]));

    test('before-image (sanity): any signed-in account may add and remove files, logged-out nothing', () => {
        expect(grid(before(), BUCKET)).toEqual({ anon: '----', nonAdmin: '-I-D', admin: '-I-D', service: 'RIUD' });
    });

    test('after the migration: admin gets read, add, change and remove; non-admin and logged-out get nothing', () => {
        const after = apply(before(), M);
        expect(grid(after, BUCKET)).toEqual({ anon: '----', nonAdmin: '----', admin: 'RIUD', service: 'RIUD' });
        expect(after).toHaveLength(before().length + 2);
    });

    test('the stand-in rule on another bucket is unchanged by the migration', () => {
        const after = apply(before(), M);
        expect(grid(after, STAND_IN_BUCKET)).toEqual(grid(before(), STAND_IN_BUCKET));
        expect(after.find((p) => p.name === STAND_IN.name)).toEqual(STAND_IN);
    });

    test('the rollback applied after the migration gives back the before-image exactly', () => {
        const back = apply(apply(before(), M), R);
        const sortKey = (ps) => ps
            .map((p) => JSON.stringify([p.table, p.name, p.permissive, [...p.roles].sort(), p.cmd, p.using, p.check]))
            .sort();
        expect(sortKey(back)).toEqual(sortKey(before()));
    });

    const fixture = fs.existsSync(POLICY_FIXTURE_PATH) ? JSON.parse(fs.readFileSync(POLICY_FIXTURE_PATH, 'utf8')) : null;
    const fromFixture = (o) => ({
        table: `${o.schema}.${o.table}`,
        name: o.name,
        permissive: o.permissive === 'PERMISSIVE',
        roles: o.roles.replace(/[{}]/g, '').split(',').filter(Boolean).sort(),
        cmd: o.cmd,
        using: o.qual === null ? null : norm(o.qual),
        check: o.with_check === null ? null : norm(o.with_check),
    });

    (fixture ? test : test.skip)('local only: the rollback recreates the saved original definitions exactly, and the migration drops every one', () => {
        expect(fixture.originals).toHaveLength(2);
        expect(R.creates).toHaveLength(fixture.originals.length);
        R.creates.forEach((c) => {
            const o = fixture.originals.find((x) => `${x.schema}.${x.table}` === c.table && x.name === c.name);
            expect({ rule: key(c), found: Boolean(o) }).toEqual({ rule: key(c), found: true });
            expect({ rule: key(c), ...c }).toEqual({ rule: key(c), ...fromFixture(o) });
        });
        fixture.originals.forEach((o) => {
            expect({ rule: o.name, dropped: M.drops.some((d) => d.table === `${o.schema}.${o.table}` && d.name === o.name) }).toEqual({ rule: o.name, dropped: true });
        });
    });

    (fixture ? test : test.skip)('local only: on the full saved rule list, the migration adds net 2 and leaves every other rule alone; the rollback restores the list', () => {
        const saved = [...fixture.originals, ...fixture.otherStorageRules].map(fromFixture);
        expect(saved).toHaveLength(fixture.storagePolicyCount);
        const after = apply(saved, M);
        expect(after).toHaveLength(fixture.storagePolicyCount + 2);
        const others = fixture.otherStorageRules.map(fromFixture);
        others.forEach((o) => expect(after).toContainEqual(o));
        // No other saved rule mentions this bucket (so no broad rule on it survives under another name).
        fixture.otherStorageRules.forEach((o) => {
            const text = `${o.qual || ''} ${o.with_check || ''}`;
            expect({ rule: 'other', mentions: text.includes(BUCKET) }).toEqual({ rule: 'other', mentions: false });
        });
        const sortKey = (ps) => ps.map((p) => JSON.stringify([p.table, p.name, p.permissive, p.roles, p.cmd, p.using, p.check])).sort();
        expect(sortKey(apply(after, R))).toEqual(sortKey(saved));
    });

    (fixture ? test : test.skip)('local only: no other bucket id or other storage rule name appears in the migration, the rollback or this test', () => {
        const texts = { migration: MIG, rollback: RB, test: SELF };
        const names = [
            ...fixture.bucketIds.filter((b) => b !== BUCKET),
            ...fixture.otherStorageRules.map((o) => o.name),
        ];
        expect(fixture.bucketIds).toContain(BUCKET);
        names.forEach((name) => {
            const re = new RegExp(`(^|[^a-z0-9_-])${escapeRe(name.toLowerCase())}($|[^a-z0-9_-])`);
            Object.entries(texts).forEach(([file, t]) => expect({ file, found: re.test(t.toLowerCase()) }).toEqual({ file, found: false }));
        });
    });
});
