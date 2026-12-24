/**
 * chore/backend-security-followups Batch 2 of 6 - static checks for the table-rights migration, its rollback
 * section and the read-only rights audit script. The SQL is never executed here: the files are read as text,
 * tokenized (dollar-quoted DO bodies respected, comments removed from statements) and checked against the plan
 * docs/plans/chore-backend-security-followups-pass2.md (Test Plan + Database Changes).
 *
 * Probe A (rolled back, 2026-12-24) decided that this migration changes only tables owned by the migration
 * role. PROBE_A_PASSED records that decision; with it false, no statement may name any single table.
 *
 * This file names only roles, rights and the schema. Table names never appear here; counts and categories are
 * used instead. The local-only check at the end reads its table lists from scratch/ when that file is present.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const SUFFIX = '_tighten_default_rights.sql';
const PREVIOUS_STAMP = '20261224180000';
const ROLLBACK_PATH = path.join(ROOT, 'docs', 'plans', 'chore-backend-security-followups_ROLLBACK.sql');
const AUDIT_PATH = path.join(ROOT, 'scripts', 'db-rights-audit.sql');
const KEEP_FIXTURE_PATH = path.join(ROOT, 'scratch', 'followups-b2-keep-pairs.json');

/** Probe A result: the migration role cannot change the rights on the one table it does not own. */
const PROBE_A_PASSED = false;

const FOUR = ['MAINTAIN', 'REFERENCES', 'TRIGGER', 'TRUNCATE'];
const WRITES = ['DELETE', 'INSERT', 'UPDATE'];
const API_ROLES = ['anon', 'authenticated'];

/** Every (right:role) pair the migration removes, for the new-table defaults and for the table loop alike. */
const PLANNED_PAIRS = [...FOUR.flatMap((r) => API_ROLES.map((role) => `${r}:${role}`)), ...WRITES.map((r) => `${r}:anon`)].sort();

/** String literals allowed in the migration and rollback code (besides grant/revoke text and messages). */
const ALLOWED_TOKENS = new Set(['public', 'r', 'p', 'v', 'm', 'S', 'f', 'ALL', 'SELECT', ...WRITES, ...FOUR, ...API_ROLES, 'service_role', 'postgres']);

const FORBIDDEN_WORDS = ['exploit', 'vulnerab', 'attack', 'leak', 'steal', 'inject', 'bypass', 'abuse', 'weakness', 'malicious', 'hijack', 'spoof', 'escalat', 'harvest', 'insecure'];

/** A schema-qualified name in the app schema (format placeholders like `public.%I` excluded). */
const QUALIFIED_NAME = /\bpublic\.(?!%)["A-Za-z_]/i;

const collapse = (s) => s.replace(/\s+/g, ' ').trim();
/** Collapse whitespace and drop spaces just inside parentheses, so layout changes do not break snippet checks. */
const norm = (s) => collapse(s).replace(/\s*\(\s*/g, '(').replace(/\s+\)/g, ')');
const stripStrings = (s) => s.replace(/'(?:[^']|'')*'/g, "''");
const literals = (s) => [...s.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1]);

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

/** Code of a DO body with its comments removed (string literals kept). */
const bodyCode = (body) => tokenize(body).stmts.map((s) => s.full).join(';\n');

/** Parse one grant/revoke text into its parts, or null when the shape is not one of the planned ones. */
function parsePriv(text) {
    const m = collapse(text).match(/^(REVOKE|GRANT) ([A-Z, ]+) ON (TABLES|TABLE %I\.%I) (FROM|TO) ([a-z_, ]+)$/);
    if (!m) return null;
    return {
        kind: m[1],
        rights: m[2].split(',').map((r) => r.trim()).sort(),
        target: m[3],
        direction: m[4],
        roles: m[5].split(',').map((r) => r.trim()).sort(),
    };
}

const pairsOf = (ops) => [...new Set(ops.flatMap((op) => op.rights.flatMap((r) => op.roles.map((role) => `${r}:${role}`))))].sort();

/** `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public <grant/revoke> ON TABLES ...` statements. */
function defaultOps(stmts) {
    return stmts
        .map((s) => s.outer.match(/^ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public ((?:REVOKE|GRANT) .+)$/))
        .filter(Boolean)
        .map((m) => parsePriv(m[1]));
}

/** Text of every `EXECUTE format('<text>', ...)` inside the given code. */
const dynamicTexts = (code) => [...code.matchAll(/EXECUTE\s+format\(\s*'((?:[^']|'')*)'/gi)].map((m) => m[1]);

/** Analyse one SQL text: statements, DO bodies (comment-free code), dynamic statements and literals. */
function analyse(sql) {
    const t = tokenize(sql);
    const doBlocks = t.stmts
        .map((s, idx) => ({ idx, s }))
        .filter(({ s }) => /^DO \$BODY\$$/.test(s.outer))
        .map(({ idx, s }) => ({ idx, raw: s.bodies[0] || '', code: bodyCode(s.bodies[0] || '') }));
    const allCode = [t.stmts.map((s) => s.outer).join(';\n'), ...doBlocks.map((d) => d.code)].join(';\n');
    /** Same, minus the default-rights statements (their right lists are checked by shape instead). */
    const codeNoDefaults = [
        t.stmts.filter((s) => !/^ALTER DEFAULT PRIVILEGES /.test(s.outer)).map((s) => s.outer).join(';\n'),
        ...doBlocks.map((d) => d.code),
    ].join(';\n');
    const dynamic = doBlocks.flatMap((d) => dynamicTexts(d.code));
    return { ...t, doBlocks, allCode, codeNoDefaults, dynamic, dynamicOps: dynamic.map(parsePriv), defaults: defaultOps(t.stmts) };
}

/** Rule mirror: the anon (table, command) pairs the migration keeps, from policy rows. */
function keepPairs(tables, policies) {
    const reachesAnon = (p) => p.roles.some((r) => r === 'anon' || r === 'public');
    const has = (table, cmd) => policies.some((p) => p.table === table && (p.cmd === cmd || p.cmd === 'ALL') && reachesAnon(p));
    const out = new Set();
    tables.forEach((t) => {
        const ins = has(t, 'INSERT');
        const upd = ins || has(t, 'UPDATE');
        const del = has(t, 'DELETE');
        if (ins) out.add(`${t}|INSERT`);
        if (upd) out.add(`${t}|UPDATE`);
        if (del) out.add(`${t}|DELETE`);
    });
    return out;
}

function findMigration() {
    const hits = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith(SUFFIX));
    return hits.length === 1 ? path.join(MIG_DIR, hits[0]) : null;
}

/** The Batch 2 section of the shared rollback file: from its banner line to the Batch 1 banner line. */
function batch2Section(text) {
    const start = text.search(/^-- Batch 2 of 6:/m);
    const end = text.search(/^-- Batch 1 of 6:/m);
    if (start === -1 || end === -1 || end < start) return '';
    return text.slice(start, end);
}

const migPath = findMigration();
const MIG = migPath ? fs.readFileSync(migPath, 'utf8') : '';
const RB_FILE = fs.existsSync(ROLLBACK_PATH) ? fs.readFileSync(ROLLBACK_PATH, 'utf8') : '';
const RB = batch2Section(RB_FILE);
const AUDIT = fs.existsSync(AUDIT_PATH) ? fs.readFileSync(AUDIT_PATH, 'utf8') : '';
const M = analyse(MIG);
const R = analyse(RB);
const A = tokenize(AUDIT);

/** Loop filter shared by the forward loop and the rollback loop: real tables owned by the migration role. */
const LOOP_FILTER = [
    'FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace',
    "WHERE n.nspname = 'public'",
    "AND c.relkind IN ('r', 'p')",
    'AND c.relowner = (SELECT ro.oid FROM pg_catalog.pg_roles ro WHERE ro.rolname = current_user)',
];

const policyExists = (cmd) =>
    `EXISTS(SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname = 'public' AND p.tablename = r.relname AND p.cmd IN ('${cmd}', 'ALL') AND p.roles && ARRAY['anon', 'public']::name[])`;

describe('default-rights migration: files exist', () => {
    test(`exactly one migration ends with the planned suffix, newer than ${PREVIOUS_STAMP} and with a unique stamp`, () => {
        expect(migPath).not.toBeNull();
        const stamp = path.basename(migPath).slice(0, 14);
        expect(/^\d{14}$/.test(stamp)).toBe(true);
        expect(stamp > PREVIOUS_STAMP).toBe(true);
        const others = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && !f.endsWith(SUFFIX));
        others.filter((f) => f.slice(0, 14) <= PREVIOUS_STAMP).forEach((f) => expect(stamp > f.slice(0, 14)).toBe(true));
        others.forEach((f) => expect(f.slice(0, 14)).not.toBe(stamp));
    });

    test('the rollback file has a Batch 2 section placed above the Batch 1 section', () => {
        expect(RB_FILE.length).toBeGreaterThan(0);
        expect(RB.length).toBeGreaterThan(0);
    });

    test('the read-only audit script exists', () => {
        expect(AUDIT.length).toBeGreaterThan(0);
    });
});

describe.each([
    ['migration', () => M],
    ['rollback section', () => R],
])('%s: one transaction and only table-rights statements', (_label, get) => {
    test('exactly one BEGIN (first) and one COMMIT (last)', () => {
        const stmts = get().stmts.map((s) => s.outer);
        expect(stmts.length).toBeGreaterThan(2);
        expect(stmts.filter((s) => /^BEGIN$/i.test(s))).toHaveLength(1);
        expect(stmts.filter((s) => /^COMMIT$/i.test(s))).toHaveLength(1);
        expect(stmts[0]).toMatch(/^BEGIN$/i);
        expect(stmts[stmts.length - 1]).toMatch(/^COMMIT$/i);
    });

    test('every top-level statement is BEGIN, COMMIT, a DO block or a table default-rights change for the migration role in the app schema', () => {
        get().stmts.forEach(({ outer }) => {
            expect(outer).toMatch(/^(BEGIN|COMMIT|DO \$BODY\$|ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public (REVOKE|GRANT) [A-Z, ]+ ON TABLES (FROM|TO) [a-z_, ]+)$/);
        });
    });

    test('no data statement, no schema change and no other object kind anywhere in the code (comments and strings excluded)', () => {
        const code = stripStrings(get().codeNoDefaults);
        expect(code).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|CREATE|ALTER TABLE|ALTER FUNCTION|ALTER VIEW|COPY|NOTIFY|POLICY|LOCK|VACUUM|ANALYZE|REINDEX|CLUSTER|CALL)\b/i);
        expect(code).not.toMatch(/ROW LEVEL SECURITY/i);
        expect(code).not.toMatch(/\bSET (LOCAL )?ROLE\b/i);
    });

    test('nothing names functions, sequences, execute rights, views or every table in the schema', () => {
        const text = get().allCode;
        expect(text).not.toMatch(/\b(FUNCTIONS|SEQUENCES|VIEWS?)\b/i);
        expect(text).not.toMatch(/EXECUTE ON\b/i);
        expect(text).not.toMatch(/ON ALL TABLES/i);
        expect(text).not.toMatch(/\bTYPES\b|\bSCHEMAS\b/i);
    });

    test('every dynamic statement is a single-table rights change with format placeholders, and nothing else is executed', () => {
        const d = get();
        expect(d.dynamic.length).toBeGreaterThan(0);
        d.dynamicOps.forEach((op, i) => {
            expect(op).not.toBeNull();
            expect(op.target).toBe('TABLE %I.%I');
            expect(d.dynamic[i]).not.toMatch(QUALIFIED_NAME);
        });
        const executes = d.doBlocks.reduce((n, b) => n + (stripStrings(b.code).match(/\bEXECUTE\b/gi) || []).length, 0);
        expect(executes).toBe(d.dynamic.length);
        // Every dynamic statement takes exactly the schema literal and the loop's table name as arguments.
        const args = d.doBlocks.flatMap((b) => [...b.code.matchAll(/EXECUTE\s+format\(\s*'(?:[^']|'')*'\s*,\s*([^;]+?)\)\s*;?\s*$/gim)]);
        expect(args).toHaveLength(d.dynamic.length);
        args.forEach((m) => expect(collapse(m[1])).toBe("'public', r.relname"));
    });

    test('rights are only ever changed for the logged-out and logged-in roles, never SELECT', () => {
        [...get().dynamicOps, ...get().defaults].forEach((op) => {
            expect(op).not.toBeNull();
            op.roles.forEach((role) => expect(API_ROLES).toContain(role));
            expect(op.rights).not.toContain('SELECT');
            op.rights.forEach((r) => expect([...FOUR, ...WRITES]).toContain(r));
            if (op.rights.some((r) => WRITES.includes(r))) expect(op.roles).toEqual(['anon']);
        });
    });

    test('the table loop covers only real tables owned by the migration role in the app schema', () => {
        const loops = get().doBlocks.filter((b) => dynamicTexts(b.code).length > 0);
        expect(loops).toHaveLength(1);
        const code = norm(loops[0].code);
        LOOP_FILTER.forEach((snippet) => expect(code).toContain(norm(snippet)));
        expect(code).toMatch(/FOR r IN SELECT c\.relname FROM/);
    });

    test('string literals are only roles, rights, kinds, the schema, rights text, setting keys or self-check messages (no table names)', () => {
        literals(get().allCode).forEach((lit) => {
            const ok = !/[A-Za-z]/.test(lit)
                || ALLOWED_TOKENS.has(lit)
                || parsePriv(lit) !== null
                || /^neogleamz_b2\.[a-z0-9_]+$/.test(lit)
                || /^tighten_default_rights self-check \([a-f]\)/.test(lit);
            expect({ lit, ok }).toEqual({ lit, ok: true });
        });
    });

    test('neutral wording and no schema-qualified object name anywhere in the text', () => {
        const d = get();
        expect(d.comments.length).toBeGreaterThan(0);
        const text = (d === M ? MIG : RB).toLowerCase();
        FORBIDDEN_WORDS.forEach((w) => expect(text).not.toContain(w));
        expect(d === M ? MIG : RB).not.toMatch(QUALIFIED_NAME);
    });
});

describe('migration: what is removed and how', () => {
    test('no GRANT of any kind', () => {
        expect(stripStrings(M.allCode)).not.toMatch(/\bGRANT\b/i);
        M.dynamicOps.forEach((op) => expect(op.kind).toBe('REVOKE'));
        M.defaults.forEach((op) => expect(op.kind).toBe('REVOKE'));
    });

    test('new-table defaults: exactly the four never-used rights for both roles and the logged-out write rights', () => {
        expect(M.defaults).toHaveLength(2);
        expect(pairsOf(M.defaults)).toEqual(PLANNED_PAIRS);
        const four = M.defaults.find((op) => op.rights.includes('TRUNCATE'));
        expect(four.rights).toEqual(FOUR);
        expect(four.roles).toEqual(API_ROLES);
        const writes = M.defaults.find((op) => op.rights.includes('INSERT'));
        expect(writes.rights).toEqual(WRITES);
        expect(writes.roles).toEqual(['anon']);
    });

    test('no global default change and nothing for any other owner role', () => {
        M.stmts.filter((s) => /^ALTER DEFAULT PRIVILEGES/i.test(s.outer)).forEach((s) => {
            expect(s.outer).toMatch(/^ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public /);
        });
    });

    test('table loop: the four rights together for both roles, and each logged-out write right on its own', () => {
        expect(pairsOf(M.dynamicOps)).toEqual(PLANNED_PAIRS);
        const four = M.dynamicOps.filter((op) => op.rights.includes('TRUNCATE'));
        expect(four).toHaveLength(1);
        expect(four[0].rights).toEqual(FOUR);
        expect(four[0].roles).toEqual(API_ROLES);
        WRITES.forEach((w) => {
            const ops = M.dynamicOps.filter((op) => op.rights.includes(w));
            expect(ops).toHaveLength(1);
            expect(ops[0].rights).toEqual([w]);
            expect(ops[0].roles).toEqual(['anon']);
        });
    });

    test('keep rule: policies for the command or for all commands that name anon or every role keep the right; insert keeps update', () => {
        const code = norm(M.doBlocks.find((b) => dynamicTexts(b.code).length > 0).code);
        expect(code).toContain(norm(`v_keep_insert := ${policyExists('INSERT')}`));
        expect(code).toContain(norm(`v_keep_update := v_keep_insert OR ${policyExists('UPDATE')}`));
        expect(code).toContain(norm(`v_keep_delete := ${policyExists('DELETE')}`));
        expect(code).toContain(norm("IF NOT v_keep_insert THEN EXECUTE format('REVOKE INSERT ON TABLE %I.%I FROM anon', 'public', r.relname); END IF"));
        expect(code).toContain(norm("IF NOT v_keep_update THEN EXECUTE format('REVOKE UPDATE ON TABLE %I.%I FROM anon', 'public', r.relname); END IF"));
        expect(code).toContain(norm("IF NOT v_keep_delete THEN EXECUTE format('REVOKE DELETE ON TABLE %I.%I FROM anon', 'public', r.relname); END IF"));
    });

    test('statement order: before-record, defaults, table loop, self-check, then COMMIT', () => {
        const n = M.stmts.length;
        expect(M.doBlocks).toHaveLength(3);
        const [before, loop, check] = M.doBlocks;
        expect(before.idx).toBe(1);
        expect(dynamicTexts(loop.code).length).toBeGreaterThan(0);
        expect(check.idx).toBe(n - 2);
        const defaultIdx = M.stmts.map((s, i) => (/^ALTER DEFAULT PRIVILEGES/.test(s.outer) ? i : -1)).filter((i) => i >= 0);
        defaultIdx.forEach((i) => {
            expect(i).toBeGreaterThan(before.idx);
            expect(i).toBeLessThan(loop.idx);
        });
    });

    test('the before-record keeps its values in transaction-local settings only', () => {
        const code = M.doBlocks[0].code;
        const sets = [...code.matchAll(/set_config\('neogleamz_b2\.[a-z0-9_]+', ([\s\S]+?), (true|false)\)/g)];
        expect(sets.length).toBeGreaterThanOrEqual(8);
        sets.forEach((m) => expect(m[2]).toBe('true'));
        expect(dynamicTexts(code)).toHaveLength(0);
    });

    test('self-check: raises on any failure and covers checks (a) to (e)', () => {
        const check = M.doBlocks[2];
        const code = check.code;
        ['(a)', '(b)', '(c)', '(d)', '(e)'].forEach((k) => {
            expect(check.raw).toContain(`self-check ${k}`);
        });
        expect((code.match(/RAISE EXCEPTION/g) || []).length).toBeGreaterThanOrEqual(5);
        expect(code).toMatch(/pg_catalog\.pg_policies/);
        expect(code).toMatch(/has_table_privilege/);
        expect(code).toMatch(/'MAINTAIN'/);
        expect(code).toMatch(/'service_role'/);
        expect(code).toMatch(/current_setting\('neogleamz_b2\./);
        expect(dynamicTexts(code)).toHaveLength(0);
        // The self-check reads catalogs only; it never changes rights itself.
        expect(stripStrings(code)).not.toMatch(/\b(REVOKE|GRANT)\b/i);
    });

    test('self-check (a) expands all commands and every role, and checks the insert-or-update rule', () => {
        const code = norm(M.doBlocks[2].code);
        expect(code).toContain("WHEN 'ALL' THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']");
        expect(code).toContain("WHEN 'public' THEN ARRAY['anon', 'authenticated']");
        expect(code).toMatch(/has_table_privilege\('anon', [a-z_.]+, 'INSERT'\) AND NOT (pg_catalog\.)?has_table_privilege\('anon', [a-z_.]+, 'UPDATE'\)/);
    });

    test(`system table decision (Probe A passed = ${PROBE_A_PASSED})`, () => {
        const named = M.stmts.filter((s) => /\bON TABLE\b/i.test(s.outer));
        if (PROBE_A_PASSED) {
            expect(named).toHaveLength(1);
            expect(named[0].outer).toMatch(/^REVOKE (INSERT|UPDATE|DELETE|TRUNCATE|REFERENCES|TRIGGER|MAINTAIN)(, (INSERT|UPDATE|DELETE|TRUNCATE|REFERENCES|TRIGGER|MAINTAIN))* ON TABLE \S+ FROM anon, authenticated$/);
        } else {
            expect(named).toHaveLength(0);
        }
    });
});

describe('rollback section: restores exactly what the migration removes', () => {
    test('header says how and when to apply it (owner only, one transaction) and the one known inexactness', () => {
        const header = R.comments.join('\n');
        expect(header).toMatch(/owner/i);
        expect(header).toMatch(/npx supabase db query --linked -f/);
        expect(header).toMatch(/one transaction/i);
        expect(header).toMatch(/row security/i);
        expect(header).toMatch(/_tighten_default_rights\.sql/);
    });

    test('grants only, never a revoke', () => {
        expect(stripStrings(R.allCode)).not.toMatch(/\bREVOKE\b/i);
        R.dynamicOps.forEach((op) => expect(op.kind).toBe('GRANT'));
        R.defaults.forEach((op) => expect(op.kind).toBe('GRANT'));
    });

    test('the table loop re-grants every pair the migration loop revokes, and nothing more', () => {
        expect(pairsOf(R.dynamicOps)).toEqual(pairsOf(M.dynamicOps));
        expect(pairsOf(R.dynamicOps)).toEqual(PLANNED_PAIRS);
    });

    test('the new-table defaults are re-granted for exactly the pairs the migration removes', () => {
        expect(R.defaults.length).toBeGreaterThan(0);
        expect(pairsOf(R.defaults)).toEqual(pairsOf(M.defaults));
    });

    test('the rollback section sits above the Batch 1 section', () => {
        expect(RB_FILE.search(/^-- Batch 2 of 6:/m)).toBeLessThan(RB_FILE.search(/^-- Batch 1 of 6:/m));
    });
});

describe('audit script: read-only and name-free', () => {
    test('every statement is a SELECT or WITH query', () => {
        expect(A.stmts.length).toBeGreaterThan(0);
        A.stmts.forEach(({ outer }) => expect(outer).toMatch(/^(SELECT|WITH)\b/i));
    });

    test('no write, schema or rights keyword outside string literals, and no DO block', () => {
        const code = stripStrings(A.stmts.map((s) => s.outer).join(';\n'));
        expect(code).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|GRANT|REVOKE|TRUNCATE|COPY|NOTIFY|CALL|LOCK|VACUUM|ANALYZE)\b/i);
        expect(code).not.toMatch(/\$BODY\$/);
        expect(code).not.toMatch(/\bset_config\b|\bnextval\b|\bsetval\b|\bpg_terminate_backend\b|\bpg_cancel_backend\b/i);
    });

    test('header says how to run it; neutral wording; no schema-qualified object name', () => {
        const header = A.comments.join('\n');
        expect(header).toMatch(/npx supabase db query --linked -f scripts\/db-rights-audit\.sql/);
        expect(header).toMatch(/read-only/i);
        const text = AUDIT.toLowerCase();
        FORBIDDEN_WORDS.forEach((w) => expect(text).not.toContain(w));
        expect(AUDIT).not.toMatch(QUALIFIED_NAME);
    });
});

describe('keep rule mirror (no database needed)', () => {
    const fixtureTables = ['t_all', 't_public_insert', 't_anon_insert', 't_anon_update', 't_mixed_insert', 't_auth_only', 't_anon_select', 't_none'];
    const fixturePolicies = [
        { table: 't_all', roles: ['public'], cmd: 'ALL' },
        { table: 't_public_insert', roles: ['public'], cmd: 'INSERT' },
        { table: 't_anon_insert', roles: ['anon'], cmd: 'INSERT' },
        { table: 't_anon_update', roles: ['anon'], cmd: 'UPDATE' },
        { table: 't_mixed_insert', roles: ['anon', 'authenticated'], cmd: 'INSERT' },
        { table: 't_auth_only', roles: ['authenticated'], cmd: 'ALL' },
        { table: 't_anon_select', roles: ['anon', 'authenticated'], cmd: 'SELECT' },
    ];

    test('keeps exactly the expected pairs', () => {
        expect([...keepPairs(fixtureTables, fixturePolicies)].sort()).toEqual([
            't_all|DELETE', 't_all|INSERT', 't_all|UPDATE',
            't_anon_insert|INSERT', 't_anon_insert|UPDATE',
            't_anon_update|UPDATE',
            't_mixed_insert|INSERT', 't_mixed_insert|UPDATE',
            't_public_insert|INSERT', 't_public_insert|UPDATE',
        ].sort());
    });

    const fixture = fs.existsSync(KEEP_FIXTURE_PATH) ? JSON.parse(fs.readFileSync(KEEP_FIXTURE_PATH, 'utf8')) : null;
    (fixture ? test : test.skip)('local only: the rule applied to the saved live policy snapshot equals the saved keep list', () => {
        const mirrored = [...keepPairs(fixture.ownedTables, fixture.policies)].sort();
        const saved = fixture.keep.map((k) => `${k.table}|${k.cmd}`).sort();
        expect(mirrored).toEqual(saved);
    });

    (fixture ? test : test.skip)('local only: no table or other relation name appears in the migration, the rollback section, the audit script or this test', () => {
        const self = fs.readFileSync(path.join(__dirname, 'default-rights-migration.test.js'), 'utf8');
        const texts = [MIG, RB, AUDIT, self].map((t) => t.toLowerCase());
        [...fixture.ownedTables, ...(fixture.otherRelations || [])].forEach((name) => {
            const re = new RegExp(`\\b${name.toLowerCase()}\\b`);
            texts.forEach((t) => expect({ name, found: re.test(t) }).toEqual({ name, found: false }));
        });
    });
});
