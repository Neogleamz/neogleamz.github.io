/**
 * feat/profit-forensicz-phase-3 Batch 1 of 5 - static checks for the order header table migration, its backfill
 * and the rollback written in advance. The SQL is never executed here: the files are read as text, tokenized
 * (dollar-quoted bodies respected, comments removed from statements) and checked against the plan
 * docs/plans/feat-profit-forensicz-phase-3-pass1.md (Database Changes, Implementation Steps 1d, 2 and 3).
 *
 * Website objects only: the new public.sales_orders table, read-only use of public.sales_ledger and the existing
 * admin check routine. Nothing here names or reads a SK8Lytz phone app object, apart from the guard that the
 * two phone-app preset tables are never mentioned by these files.
 *
 * Batch 3 (docs/plans/feat-profit-forensicz-phase-3-pass3.md, cases 1-7): the ship-to state migration (one
 * text-in, text-out routine and one generated column on the header table) and the rollback's Section B.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const CREATE_NAME = '20261228150000_create_sales_orders.sql';
const BACKFILL_NAME = '20261228150100_backfill_sales_orders.sql';
/** Batch 3: the stored ship-to state (one routine and one generated column on the header table). */
const SHIP_STATE_NAME = '20261228180000_sales_orders_ship_state.sql';
const PREVIOUS_STAMP = '20261227130000';
const PLAN_REL = 'docs/plans/feat-profit-forensicz-phase-3-pass1.md';
const PLAN3_REL = 'docs/plans/feat-profit-forensicz-phase-3-pass3.md';
const ROLLBACK_REL = 'docs/plans/feat-profit-forensicz-phase-3_ROLLBACK.sql';
const CREATE_PATH = path.join(MIG_DIR, CREATE_NAME);
const BACKFILL_PATH = path.join(MIG_DIR, BACKFILL_NAME);
const SHIP_STATE_PATH = path.join(MIG_DIR, SHIP_STATE_NAME);
const ROLLBACK_PATH = path.join(ROOT, ...ROLLBACK_REL.split('/'));
/** The neutral-wording word list is shared with an earlier migration test (read from there, not copied). */
const WORDING_SOURCE = path.join(__dirname, 'read-access-migration.test.js');
const SETTING_PREFIX = 'neogleamz_pf3';

const TABLE = 'public.sales_orders';
const ADMIN_EXPR = '(SELECT public.is_admin())';
/** SK8Lytz phone app tables that must never be reused or touched by this work. */
const PHONE_APP_TABLES = ['user_saved_presets', 'custom_builder_presets'];
/** The only app-schema names these files may reference. */
const ALLOWED_PUBLIC_NAMES = ['is_admin', 'sales_ledger', 'sales_orders', 'us_state_code'];

/** Money columns that are NOT NULL, default 0, and capped 0 to 10,000,000. */
const MONEY = ['shipping_collected', 'tax_collected', 'order_total', 'outstanding_balance', 'refunded_amount'];
/** Planned columns, in order, as they appear in the CREATE TABLE statement (whitespace collapsed). */
const COLUMNS = [
    'id uuid NOT NULL DEFAULT gen_random_uuid()',
    'order_id text NOT NULL',
    'sale_date date',
    'source text',
    ...MONEY.map((c) => `${c} numeric(12,2) NOT NULL DEFAULT 0`),
    'refunded_tax numeric(12,2)',
    'ship_province text',
    'ship_country text',
    'written_by text NOT NULL',
    'created_at timestamptz NOT NULL DEFAULT now()',
    'updated_at timestamptz NOT NULL DEFAULT now()',
];
const CONSTRAINTS = [
    'CONSTRAINT sales_orders_pkey PRIMARY KEY(id)',
    'CONSTRAINT sales_orders_order_id_key UNIQUE(order_id)',
    'CONSTRAINT sales_orders_order_id_length_check CHECK(char_length(order_id) BETWEEN 1 AND 64)',
    ...MONEY.map((c) => `CONSTRAINT sales_orders_${c}_check CHECK(${c} BETWEEN 0 AND 10000000)`),
    'CONSTRAINT sales_orders_refunded_tax_check CHECK(refunded_tax IS NULL OR refunded_tax BETWEEN 0 AND 10000000)',
    'CONSTRAINT sales_orders_ship_province_length_check CHECK(ship_province IS NULL OR char_length(ship_province) <= 64)',
    'CONSTRAINT sales_orders_ship_country_length_check CHECK(ship_country IS NULL OR char_length(ship_country) <= 64)',
    "CONSTRAINT sales_orders_written_by_check CHECK(written_by IN('backfill', 'webhook', 'csv_import'))",
];
/** Columns the backfill writes (never id). */
const INSERT_COLUMNS = ['order_id', 'sale_date', 'source', ...MONEY, 'refunded_tax', 'ship_province', 'ship_country', 'written_by', 'created_at', 'updated_at'];
/** Columns a re-run refreshes on a backfill-written row (never id, order_id or created_at). */
const UPDATE_COLUMNS = ['sale_date', 'source', ...MONEY, 'refunded_tax', 'ship_province', 'ship_country', 'written_by', 'updated_at'];
/** Header money column -> ledger source column alias inside the backfill's line subquery. */
const MONEY_SOURCE = {
    shipping_collected: 'shipping',
    tax_collected: 'taxes',
    order_total: 'total',
    outstanding_balance: 'outstanding_balance',
    refunded_amount: 'refunded_amount',
};

const collapse = (s) => s.replace(/\s+/g, ' ').trim();
/** Collapse whitespace and drop spaces around opening and before closing parentheses. */
const norm = (s) => collapse(s).replace(/\s*\(\s*/g, '(').replace(/\s+\)/g, ')');

/**
 * Tokenize SQL into top-level statements. Comments outside dollar quotes are collected separately and
 * removed; dollar-quoted bodies are kept verbatim in `bodies` and replaced by a placeholder in `outer`.
 * @param {string} sql - Raw SQL text.
 * @returns {{stmts: Array<{outer: string, bodies: string[]}>, comments: string[]}}
 */
function tokenize(sql) {
    const src = sql.replace(/\r\n/g, '\n');
    const stmts = [];
    const comments = [];
    let outer = '';
    let bodies = [];
    let i = 0;
    const flush = () => {
        if (outer.trim()) stmts.push({ outer: collapse(outer), bodies });
        outer = '';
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
            i = j + 1;
            continue;
        }
        if (ch === '$') {
            const m = src.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
            if (m) {
                const tag = m[0];
                const end = src.indexOf(tag, i + tag.length);
                bodies.push(src.slice(i + tag.length, end === -1 ? src.length : end));
                outer += ' $BODY$ ';
                i = end === -1 ? src.length : end + tag.length;
                continue;
            }
        }
        if (ch === ';') {
            flush();
            i += 1;
            continue;
        }
        outer += ch;
        i += 1;
    }
    flush();
    return { stmts, comments };
}

/** Code of a dollar-quoted body with its comments removed (string literals kept). */
const bodyCode = (body) => tokenize(body).stmts.map((s) => s.outer).join(';\n');

/** Take a balanced `KW(...)` clause from the start of `rest`; returns [inner, remaining] or [null, rest]. */
function takeClause(rest, kw) {
    const m = rest.match(new RegExp(`^ ${kw}\\(`));
    if (!m) return [null, rest];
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
    return [rest.slice(start + 1, i), rest.slice(i + 1)];
}

/** Parse `CREATE POLICY ...` into its parts, or null for any other shape. */
function parseCreatePolicy(outer) {
    const s = norm(outer);
    const head = s.match(/^CREATE POLICY ([a-z_][a-z0-9_]*) ON ([a-z_]+\.[a-z_][a-z0-9_]*)(?: AS (PERMISSIVE|RESTRICTIVE))? FOR (SELECT|INSERT|UPDATE|DELETE|ALL) TO ([a-z_]+(?:, [a-z_]+)*)(.*)$/);
    if (!head) return null;
    let rest = head[6];
    let using;
    let check;
    [using, rest] = takeClause(rest, 'USING');
    [check, rest] = takeClause(rest, 'WITH CHECK');
    if (rest !== '') return null;
    return {
        name: head[1],
        table: head[2],
        permissive: head[3] !== 'RESTRICTIVE',
        cmd: head[4],
        roles: head[5].split(', ').sort(),
        using,
        check,
    };
}

/** Split the inside of a balanced parenthesised list at top-level commas. */
function splitTopLevel(inner) {
    const out = [];
    let depth = 0;
    let quote = false;
    let cur = '';
    for (const ch of inner) {
        if (ch === "'") quote = !quote;
        if (!quote && ch === '(') depth += 1;
        if (!quote && ch === ')') depth -= 1;
        if (!quote && depth === 0 && ch === ',') {
            out.push(cur.trim());
            cur = '';
        } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

/** Inside of the first balanced parenthesis group that starts at or after `from` in `s`. */
function firstGroup(s, from = 0) {
    const start = s.indexOf('(', from);
    if (start === -1) return null;
    let depth = 0;
    for (let i = start; i < s.length; i += 1) {
        if (s[i] === '(') depth += 1;
        else if (s[i] === ')') {
            depth -= 1;
            if (depth === 0) return s.slice(start + 1, i);
        }
    }
    return null;
}

/** Load one SQL file and derive the views the tests use. */
function load(file) {
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const t = tokenize(text);
    const stmts = t.stmts.map((s) => s.outer);
    const nstmts = stmts.map(norm);
    const code = t.stmts.map((s) => [s.outer, ...s.bodies.map(bodyCode)].join('\n')).join('\n');
    const doStmts = t.stmts.filter((s) => /^DO\b/i.test(s.outer));
    return { text, t, stmts, nstmts, code, doStmts, idx: (re) => nstmts.findIndex((s) => re.test(s)) };
}

const C = load(CREATE_PATH);
const B = load(BACKFILL_PATH);
const R = load(ROLLBACK_PATH);
const S = load(SHIP_STATE_PATH);

/** Writes and definitions that must never target the ledger (it is read only). */
const LEDGER_WRITES = [
    /\bALTER TABLE (ONLY )?public\.sales_ledger\b/i,
    /\bUPDATE (ONLY )?public\.sales_ledger\b/i,
    /\bDELETE FROM (ONLY )?public\.sales_ledger\b/i,
    /\bINSERT INTO public\.sales_ledger\b/i,
    /\bTRUNCATE\b[^;\n]*\bsales_ledger\b/i,
    /\b(CREATE|DROP|ALTER) POLICY\b[^;\n]*\bON public\.sales_ledger\b/i,
    /\b(GRANT|REVOKE)\b[^;\n]*\bpublic\.sales_ledger\b/i,
    /\bCREATE (UNIQUE )?INDEX\b[^;\n]*\bON public\.sales_ledger\b/i,
    /\bCREATE TRIGGER\b[^;\n]*\bsales_ledger\b/i,
];

/** Shapes that would reach outside the new table. */
const OUTSIDE_CHANGES = [
    /\bCREATE OR REPLACE\b/i,
    /\bCREATE (TRIGGER|FUNCTION|PROCEDURE|VIEW|MATERIALIZED VIEW|RULE|EXTENSION)\b/i,
    /\bALTER DEFAULT PRIVILEGES\b/i,
    /\bALTER (ROLE|USER|FUNCTION|SCHEMA|PUBLICATION|POLICY)\b/i,
    /\b(CREATE|ALTER) PUBLICATION\b/i,
    /\bSET (LOCAL )?ROLE\b/i,
    /\bSET SESSION AUTHORIZATION\b/i,
    /FUNCTION public\.is_admin\b/i,
    /\bcron\.(schedule|unschedule|alter_job|schedule_in_database)\b/i,
    /\bDROP (TABLE|FUNCTION|VIEW|INDEX|SCHEMA|TRIGGER)\b/i,
    /\bSECURITY DEFINER\b/i,
    /\bGRANT\b[^;\n]*\bTO\b[^;\n]*\banon\b/i,
    /\bGRANT\b[^;\n]*\bTO\b[^;\n]*\bPUBLIC\b(?!\.)/,
];

/** Replace every single-quoted literal with an empty literal (so catalog privilege names are not read as code). */
const stripStrings = (s) => s.replace(/'(?:[^']|'')*'/g, "''");

const publicNames = (code) => [...new Set([...code.matchAll(/\bpublic\.("?)([A-Za-z_][A-Za-z0-9_]*)\1/g)].map((m) => m[2]))].sort();

describe('sales order header: files', () => {
    test('both migration files exist with unique stamps, newer than the last migration, create before backfill', () => {
        expect(fs.existsSync(CREATE_PATH)).toBe(true);
        expect(fs.existsSync(BACKFILL_PATH)).toBe(true);
        const stamps = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, 14));
        [CREATE_NAME, BACKFILL_NAME].forEach((f) => {
            const stamp = f.slice(0, 14);
            expect(stamp > PREVIOUS_STAMP).toBe(true);
            expect(stamps.filter((s) => s === stamp)).toHaveLength(1);
        });
        expect(CREATE_NAME.slice(0, 14) < BACKFILL_NAME.slice(0, 14)).toBe(true);
    });

    test('each migration header names the plan, the rollback file and its own apply command', () => {
        [[C, CREATE_NAME], [B, BACKFILL_NAME]].forEach(([f, name]) => {
            const header = f.t.comments.join('\n');
            expect(header).toContain(PLAN_REL);
            expect(header).toContain(ROLLBACK_REL);
            expect(header).toContain(`npx supabase db query --linked -f supabase/migrations/${name}`);
            expect(header).toMatch(/never `supabase db push`/);
        });
    });

    test('the create header carries the backup ordering note; the backfill header names the create file', () => {
        const ch = C.t.comments.join('\n');
        expect(ch).toMatch(/FULL SQL BACKUP/);
        expect(ch).toMatch(/backup list/);
        expect(B.t.comments.join('\n')).toContain(CREATE_NAME);
    });

    test('neither migration nor the rollback mentions a SK8Lytz phone app preset table', () => {
        [C.text, B.text, R.text].forEach((text) => {
            PHONE_APP_TABLES.forEach((n) => expect({ n, found: text.toLowerCase().includes(n) }).toEqual({ n, found: false }));
        });
    });

    test('code references only the new table, the ledger and the admin check routine', () => {
        [C, B, R].forEach((f) => {
            publicNames(f.code).forEach((n) => expect({ n, allowed: ALLOWED_PUBLIC_NAMES.includes(n) }).toEqual({ n, allowed: true }));
        });
        expect(publicNames(C.code)).toEqual(['is_admin', 'sales_ledger', 'sales_orders']);
        expect(publicNames(B.code)).toEqual(['sales_ledger', 'sales_orders']);
    });

    test('the ledger is only ever read (no write, rule, right, index or trigger on it) in any of the three files', () => {
        [C, B, R].forEach((f, k) => {
            LEDGER_WRITES.forEach((re) => expect({ k, re: String(re), found: re.test(f.code) }).toEqual({ k, re: String(re), found: false }));
        });
    });

    test('neutral wording: the migrations contain none of the shared forbidden words', () => {
        const src = fs.readFileSync(WORDING_SOURCE, 'utf8');
        const m = src.match(/const FORBIDDEN_WORDS = \[([^\]]*)\]/);
        expect(m).not.toBeNull();
        const words = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
        expect(words.length).toBeGreaterThan(5);
        [C.text, B.text].forEach((t, k) => {
            const text = t.toLowerCase();
            words.forEach((w) => expect({ k, w, found: text.includes(w) }).toEqual({ k, w, found: false }));
        });
    });
});

describe('create migration: shape', () => {
    test('one transaction: BEGIN first, one COMMIT, no ROLLBACK, schema reload after COMMIT', () => {
        expect(C.nstmts.filter((s) => /^BEGIN$/i.test(s))).toHaveLength(1);
        expect(C.nstmts.filter((s) => /^COMMIT$/i.test(s))).toHaveLength(1);
        expect(C.nstmts[0]).toBe('BEGIN');
        expect(C.code).not.toMatch(/\bROLLBACK\b/i);
        expect(C.nstmts[C.nstmts.length - 2]).toBe('COMMIT');
        expect(C.nstmts[C.nstmts.length - 1]).toBe("NOTIFY pgrst, 'reload schema'");
    });

    test('statements appear in the planned order (comments on the new table aside) and nothing else', () => {
        const planned = [
            /^BEGIN$/,
            /^DO \$BODY\$$/,
            /^CREATE TABLE IF NOT EXISTS public\.sales_orders\(/,
            /^CREATE INDEX IF NOT EXISTS sales_orders_sale_date_idx ON public\.sales_orders\(sale_date\)$/,
            /^ALTER TABLE public\.sales_orders ENABLE ROW LEVEL SECURITY$/,
            /^DROP POLICY IF EXISTS sales_orders_admin_all ON public\.sales_orders$/,
            /^CREATE POLICY sales_orders_admin_all ON public\.sales_orders /,
            /^REVOKE ALL ON TABLE public\.sales_orders FROM PUBLIC, anon, authenticated$/,
            /^GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.sales_orders TO authenticated$/,
            /^GRANT ALL ON TABLE public\.sales_orders TO service_role$/,
            /^DO \$BODY\$$/,
            /^COMMIT$/,
            /^NOTIFY pgrst, 'reload schema'$/,
        ];
        const main = C.nstmts.filter((s) => !/^COMMENT ON\b/.test(s));
        expect(main).toHaveLength(planned.length);
        planned.forEach((re, i) => expect({ i, s: main[i], ok: re.test(main[i] || '') }).toEqual({ i, s: main[i], ok: true }));
    });

    test('comments target only the new table and its columns, after it is created', () => {
        const comments = C.nstmts.map((s, i) => ({ s, i })).filter((x) => /^COMMENT ON\b/.test(x.s));
        expect(comments.length).toBeGreaterThan(0);
        comments.forEach(({ s, i }) => {
            expect(s).toMatch(/^COMMENT ON (TABLE public\.sales_orders|COLUMN public\.sales_orders\.[a-z_]+) IS '/);
            expect(i).toBeGreaterThan(C.idx(/^CREATE TABLE\b/));
        });
    });

    test('never changes anything outside the new table', () => {
        OUTSIDE_CHANGES.forEach((re) => expect({ re: String(re), found: re.test(C.code) }).toEqual({ re: String(re), found: false }));
        const drops = C.nstmts.filter((s) => /^DROP\b/.test(s));
        expect(drops).toEqual(['DROP POLICY IF EXISTS sales_orders_admin_all ON public.sales_orders']);
    });
});

describe('create migration: the table', () => {
    const create = C.nstmts[C.idx(/^CREATE TABLE IF NOT EXISTS public\.sales_orders\(/)] || '';
    const items = splitTopLevel(firstGroup(create) || '');
    const cols = items.filter((s) => !/^CONSTRAINT\b/.test(s));
    const cons = items.filter((s) => /^CONSTRAINT\b/.test(s));

    test('exactly the planned fifteen columns with their types, null settings and defaults', () => {
        expect(cols).toEqual(COLUMNS);
    });

    test('order_id is unique and 1 to 64 characters; money is 0 to 10,000,000; refunded tax may be unknown (NULL)', () => {
        expect(cons).toEqual(CONSTRAINTS);
    });

    test('no foreign key (a header never blocks a ledger write)', () => {
        expect(create).not.toMatch(/\bREFERENCES\b/i);
        expect(create).not.toMatch(/\bFOREIGN KEY\b/i);
    });

    test('row security is enabled after the table is created', () => {
        expect(C.idx(/^ALTER TABLE public\.sales_orders ENABLE ROW LEVEL SECURITY$/)).toBeGreaterThan(C.idx(/^CREATE TABLE\b/));
    });

    test('exactly one rule on the table: admin-only for every command, logged-in role only', () => {
        const rules = C.stmts.filter((s) => /^CREATE POLICY\b/i.test(s)).map(parseCreatePolicy);
        expect(rules).toEqual([{
            name: 'sales_orders_admin_all',
            table: TABLE,
            permissive: true,
            cmd: 'ALL',
            roles: ['authenticated'],
            using: ADMIN_EXPR,
            check: ADMIN_EXPR,
        }]);
        expect(C.idx(/^DROP POLICY IF EXISTS sales_orders_admin_all\b/)).toBeLessThan(C.idx(/^CREATE POLICY sales_orders_admin_all\b/));
    });

    test('rights: revoked from the logged-out role, PUBLIC and the logged-in role first; then only the planned grants', () => {
        const revoke = C.idx(/^REVOKE ALL ON TABLE public\.sales_orders FROM PUBLIC, anon, authenticated$/);
        expect(revoke).toBeGreaterThan(C.idx(/^CREATE TABLE\b/));
        const grants = C.nstmts.filter((s) => /^GRANT\b/.test(s));
        expect(grants).toEqual([
            'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_orders TO authenticated',
            'GRANT ALL ON TABLE public.sales_orders TO service_role',
        ]);
        C.nstmts.map((s, i) => ({ s, i })).filter((x) => /^GRANT\b/.test(x.s)).forEach((x) => expect(x.i).toBeGreaterThan(revoke));
        expect(C.nstmts.filter((s) => /^REVOKE\b/.test(s))).toHaveLength(1);
    });

    test('creates no catch-all rule', () => {
        expect(C.code).not.toMatch(/USING\s*\(\s*true\s*\)/i);
        expect(C.code).not.toMatch(/WITH CHECK\s*\(\s*true\s*\)/i);
    });
});

describe('create migration: before-record and self-check', () => {
    const before = C.doStmts[0] ? bodyCode(C.doStmts[0].bodies[0]) : '';
    const check = C.doStmts[1] ? bodyCode(C.doStmts[1].bodies[0]) : '';
    const written = [...before.matchAll(new RegExp(`set_config\\('${SETTING_PREFIX}\\.([a-z_0-9]+)'`, 'g'))].map((m) => m[1]).sort();
    const read = [...new Set([...check.matchAll(new RegExp(`current_setting\\('${SETTING_PREFIX}\\.([a-z_0-9]+)'\\)`, 'g'))].map((m) => m[1]))].sort();

    test('two DO blocks: the before-record ahead of the table, the self-check right before COMMIT', () => {
        expect(C.doStmts).toHaveLength(2);
        const doIdx = C.nstmts.map((s, i) => (/^DO\b/.test(s) ? i : -1)).filter((i) => i >= 0);
        expect(doIdx[0]).toBeLessThan(C.idx(/^CREATE TABLE\b/));
        expect(doIdx[1]).toBeGreaterThan(C.idx(/^GRANT ALL ON TABLE public\.sales_orders TO service_role$/));
        expect(doIdx[1]).toBe(C.idx(/^COMMIT$/) - 1);
    });

    test('every recorded value is read back by the self-check (transaction-local settings)', () => {
        expect(written).toEqual(['ledger_acl', 'ledger_rows', 'ledger_rules_md5', 'outside_count', 'outside_md5', 'rights_counts', 'rights_md5', 'rls_md5', 'routine_acl_md5']);
        expect(read).toEqual(written);
        written.forEach((k) => expect(before).toMatch(new RegExp(`set_config\\('${SETTING_PREFIX}\\.${k}', v_[a-z_0-9]+(::text)?, true\\)`)));
    });

    test('the before-record and self-check read the ledger only (count, rules, rights)', () => {
        expect(before).toMatch(/count\(\*\)[^;]*FROM public\.sales_ledger/);
        expect(check).toMatch(/count\(\*\)[^;]*FROM public\.sales_ledger/);
        [before, check].forEach((b) => expect(stripStrings(b)).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|EXECUTE)\b/i));
    });

    test('the self-check raises on each planned difference', () => {
        ['a', 'b', 'c', 'd', 'e', 'f'].forEach((k) => {
            expect({ k, found: check.includes(`RAISE EXCEPTION 'create_sales_orders self-check (${k})`) }).toEqual({ k, found: true });
        });
        expect(check).toContain('relrowsecurity');
        expect(check).toContain("p.policyname = 'sales_orders_admin_all'");
        expect(check).toContain("p.roles = ARRAY['authenticated']::name[]");
        expect(check).toContain("has_table_privilege('anon', v_rel, v_priv)");
        expect(check).toContain("has_table_privilege('public', v_rel, v_priv)");
        expect(check).toMatch(/x\.grantee = 0/);
        expect(check).toContain("'sales_orders_sale_date_idx'");
        expect(check).toMatch(/contype = 'f'/);
        expect(check).toMatch(/to_regprocedure\('public\.is_admin\(\)'\)/);
    });

    test('the self-check names the ledger rules, rights and row count explicitly', () => {
        expect(check).toMatch(/sales_ledger row count is %/);
        expect(check).toMatch(/sales_ledger rules changed/);
        expect(check).toMatch(/sales_ledger rights changed/);
    });
});

describe('backfill migration', () => {
    const ins = B.nstmts[B.idx(/^INSERT INTO public\.sales_orders\b/)] || '';

    test('one transaction: BEGIN, pre-check, one INSERT, self-check, COMMIT; nothing else', () => {
        const planned = [/^BEGIN$/, /^DO \$BODY\$$/, /^INSERT INTO public\.sales_orders AS h\(/, /^DO \$BODY\$$/, /^COMMIT$/];
        expect(B.nstmts).toHaveLength(planned.length);
        planned.forEach((re, i) => expect({ i, s: B.nstmts[i], ok: re.test(B.nstmts[i] || '') }).toEqual({ i, s: B.nstmts[i], ok: true }));
        expect(B.code).not.toMatch(/\bROLLBACK\b/i);
    });

    test('the only write is the insert into the new table; the DO blocks only read and raise', () => {
        OUTSIDE_CHANGES.forEach((re) => expect({ re: String(re), found: re.test(B.code) }).toEqual({ re: String(re), found: false }));
        B.doStmts.forEach((d) => {
            const body = stripStrings(bodyCode(d.bodies[0]));
            expect(body).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|EXECUTE)\b/i);
        });
        expect(B.nstmts.filter((s) => /^(UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|TRUNCATE|NOTIFY)\b/.test(s))).toEqual([]);
    });

    test('inserts exactly the planned columns (never id) from the ledger grouped by order', () => {
        const head = ins.match(/^INSERT INTO public\.sales_orders AS h\(([^)]*)\) SELECT /);
        expect(head).not.toBeNull();
        expect(head[1].split(', ')).toEqual(INSERT_COLUMNS);
        expect(ins).toMatch(/ FROM public\.sales_ledger l\b/);
        expect(ins).toMatch(/ GROUP BY o\.order_id ON CONFLICT\(order_id\) DO UPDATE SET /);
        expect(ins).toContain("'backfill'");
    });

    test('money: the largest value across the order lines, at least 0, rounded to cents', () => {
        Object.entries(MONEY_SOURCE).forEach(([dst, src]) => {
            expect({ dst, found: ins.includes(`round(GREATEST(0, max(o.${src})), 2)`) }).toEqual({ dst, found: true });
        });
        expect(ins).toContain('l."Outstanding Balance" AS outstanding_balance');
    });

    test('refunded tax: the largest value at least 0, else unknown (NULL)', () => {
        expect(ins).toContain('round(max(o.refunded_tax) FILTER(WHERE o.refunded_tax >= 0), 2)');
        expect(ins).not.toMatch(/coalesce\(max\(o\.refunded_tax\)/i);
    });

    test('text: first non-empty value in (line_item_id blanks last, then id) order, trimmed and capped at 64', () => {
        expect(ins).toMatch(/row_number\(\) OVER\(PARTITION BY l\.order_id ORDER BY\(coalesce\(btrim\(l\.line_item_id\), ''\) = ''\)/);
        expect(ins).toContain('l.id::text COLLATE "C"');
        expect(ins).toContain('(array_agg(o.sale_date ORDER BY o.line_rank) FILTER(WHERE o.sale_date IS NOT NULL))[1]');
        expect(ins).toContain("left(btrim((array_agg(o.source ORDER BY o.line_rank) FILTER(WHERE btrim(o.source) <> ''))[1]), 64)");
        expect(ins).toContain("left(btrim((array_agg(o.shipping_province ORDER BY o.line_rank) FILTER(WHERE btrim(o.shipping_province) <> ''))[1]), 64)");
        expect(ins).toContain("left(btrim((array_agg(o.shipping_country ORDER BY o.line_rank) FILTER(WHERE btrim(o.shipping_country) <> ''))[1]), 64)");
    });

    test('a re-run refreshes only rows the backfill wrote (never a webhook or CSV import row)', () => {
        const m = ins.match(/ ON CONFLICT\(order_id\) DO UPDATE SET (.*) WHERE h\.written_by = 'backfill'$/);
        expect(m).not.toBeNull();
        const sets = m[1].split(', ');
        expect(sets).toEqual(UPDATE_COLUMNS.map((c) => `${c} = EXCLUDED.${c}`));
    });

    test('the pre-check needs the new table with row security on and order ids that fit', () => {
        const pre = B.doStmts[0] ? bodyCode(B.doStmts[0].bodies[0]) : '';
        expect(pre).toMatch(/to_regclass\('public\.sales_orders'\)/);
        expect(pre).toContain('relrowsecurity');
        expect(pre).toMatch(/char_length\(order_id\) NOT BETWEEN 1 AND 64/);
        expect(pre).toMatch(/set_config\('neogleamz_pf3bf\.ledger_rows', [a-z_:]+, true\)/);
    });

    test('the self-check raises unless header rows equal ledger orders, values and sums match, and text agrees', () => {
        const check = B.doStmts[1] ? bodyCode(B.doStmts[1].bodies[0]) : '';
        ['a', 'b', 'c', 'd', 'e', 'f'].forEach((k) => {
            expect({ k, found: check.includes(`RAISE EXCEPTION 'backfill_sales_orders self-check (${k})`) }).toEqual({ k, found: true });
        });
        expect(check).toMatch(/count\(DISTINCT order_id\)[^;]*FROM public\.sales_ledger/);
        expect(check).toMatch(/current_setting\('neogleamz_pf3bf\.ledger_rows'\)/);
        expect(check).toMatch(/sum\(h\.shipping_collected\)/);
        expect(check).toMatch(/sum\(x\.s\)/);
        expect(check).toMatch(/count\(DISTINCT[^)]*shipping_province\)/);
        expect(check).toMatch(/count\(DISTINCT[^)]*"Source"\)/);
        expect(check).toMatch(/count\(DISTINCT[^)]*sale_date\)/);
        expect(check).toContain("h.written_by = 'backfill'");
    });
});

describe('rollback file (written in advance)', () => {
    test('the active section drops only the new table, in one transaction, then reloads the schema', () => {
        expect(R.nstmts[0]).toBe('BEGIN');
        expect(R.nstmts.filter((s) => /^COMMIT$/.test(s))).toHaveLength(1);
        expect(R.nstmts.filter((s) => /^DROP\b/.test(s))).toEqual(['DROP TABLE IF EXISTS public.sales_orders']);
        R.nstmts.forEach((s) => expect(s).not.toMatch(/^(ALTER|CREATE|GRANT|REVOKE|TRUNCATE|INSERT|UPDATE|DELETE)\b/));
        expect(R.nstmts[R.nstmts.length - 1]).toBe("NOTIFY pgrst, 'reload schema'");
    });
});

describe('Batch 3: ship_state migration', () => {
    /** The routine statement, its body (comments removed) and the two DO blocks (before-record, self-check). */
    const fnIdx = S.idx(/^CREATE OR REPLACE FUNCTION public\.us_state_code\(/);
    const fnStmt = fnIdx >= 0 ? S.t.stmts[fnIdx] : { outer: '', bodies: [] };
    const fnBody = fnStmt.bodies[0] ? bodyCode(fnStmt.bodies[0]) : '';
    const fnFlat = collapse(fnBody);
    const before = S.doStmts[0] ? bodyCode(S.doStmts[0].bodies[0]) : '';
    const checkRaw = S.doStmts[1] ? S.doStmts[1].bodies[0] : '';
    const check = S.doStmts[1] ? bodyCode(checkRaw) : '';
    const SETTING3 = 'neogleamz_pf3b3';
    /** The province and country expressions pinned by plan D-3 (JavaScript trim parity: no btrim). */
    const PROVINCE_EXPR = String.raw`pg_catalog.regexp_replace(pg_catalog.regexp_replace(pg_catalog.replace(pg_catalog.lower(pg_catalog.left(province, 64)), '.', ''), '^\s+|\s+$', '', 'g'), '\s+', '-', 'g')`;
    const COUNTRY_EXPR = String.raw`pg_catalog.regexp_replace(pg_catalog.regexp_replace(pg_catalog.replace(pg_catalog.lower(pg_catalog.left(country, 64)), '.', ''), '\s+', ' ', 'g'), '^\s+|\s+$', '', 'g')`;
    const US_SPELLINGS = "IN ('us', 'usa', 'united states', 'united states of america')";
    /** Variant rows (province, country, expected) the self-check must compare with the routine (plan Step 2.6d). */
    const VARIANTS = [
        String.raw`('TX', 'United States', 'TX')`,
        String.raw`('Texas', 'United States', 'TX')`,
        String.raw`('tExAs', 'UNITED STATES', 'TX')`,
        String.raw`('  new   york ', 'united states', 'NY')`,
        String.raw`('D.C.', 'United States', 'DC')`,
        String.raw`('Washington DC', 'United States', 'DC')`,
        String.raw`('District of Columbia', 'US', 'DC')`,
        String.raw`('Washington', 'United States', 'WA')`,
        String.raw`('Puerto Rico', 'USA', 'PR')`,
        String.raw`('TX', 'U.S.A.', 'TX')`,
        String.raw`('TX', 'United States of America', 'TX')`,
        String.raw`('Virgin Islands', 'US', 'VI')`,
        String.raw`('U.S. Virgin Islands', 'US', 'VI')`,
        String.raw`(E'\tTexas\n', 'United States', 'TX')`,
        String.raw`(E'Ohio\t', 'United States', 'OH')`,
        String.raw`(E'Texas\r\n', 'US', 'TX')`,
        String.raw`('Texas', E'United\tStates', 'TX')`,
        String.raw`(E'New\nYork', 'United States', 'NY')`,
        String.raw`('Ohio', E'\tUnited  States ', 'OH')`,
        String.raw`('WA', 'Australia', NULL)`,
        String.raw`('TX', NULL, NULL)`,
        String.raw`('TX', '', NULL)`,
        String.raw`('Texass', 'United States', NULL)`,
        String.raw`('<img src=x onerror=alert(1)>', 'United States', NULL)`,
        String.raw`(pg_catalog.repeat('Texas', 100), 'United States', NULL)`,
        String.raw`(NULL, 'United States', NULL)`,
        String.raw`(NULL, NULL, NULL)`,
        String.raw`('Ohio' || pg_catalog.repeat(' ', 70) || 'x', 'United States', 'OH')`,
    ];

    test('case 1: the file exists with a unique stamp after the backfill; the header names the plan, rollback and apply command', () => {
        expect(fs.existsSync(SHIP_STATE_PATH)).toBe(true);
        const files = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql')).sort();
        const stamp = SHIP_STATE_NAME.slice(0, 14);
        expect(stamp > '20261228150100').toBe(true);
        expect(stamp > BACKFILL_NAME.slice(0, 14)).toBe(true);
        expect(files.map((f) => f.slice(0, 14)).filter((s) => s === stamp)).toHaveLength(1);
        expect(files.indexOf(SHIP_STATE_NAME)).toBeGreaterThan(files.indexOf(BACKFILL_NAME));
        const header = S.t.comments.join('\n');
        expect(header).toContain(PLAN3_REL);
        expect(header).toContain(ROLLBACK_REL);
        expect(header).toContain(`npx supabase db query --linked -f supabase/migrations/${SHIP_STATE_NAME}`);
        expect(header).toMatch(/never `supabase db push`/);
    });

    test('case 2: the routine is a pure, immutable, parallel-safe SQL function with an empty search path and qualified built-ins', () => {
        expect(fnIdx).toBeGreaterThan(-1);
        const outer = fnStmt.outer;
        expect(outer).toContain('CREATE OR REPLACE FUNCTION public.us_state_code(province text, country text)');
        expect(outer).toMatch(/\bRETURNS text\b/);
        expect(outer).toMatch(/\bLANGUAGE sql\b/);
        expect(outer).toMatch(/\bIMMUTABLE\b/);
        expect(outer).toMatch(/\bPARALLEL SAFE\b/);
        expect(outer).toContain("SET search_path = ''");
        expect(S.code).not.toMatch(/\bSECURITY DEFINER\b/i);
        expect(fnBody.length).toBeGreaterThan(0);
        // Every built-in call in the body is schema-qualified.
        ['lower', 'replace', 'regexp_replace', 'left'].forEach((n) => {
            expect({ n, qualified: fnBody.includes(`pg_catalog.${n}(`) }).toEqual({ n, qualified: true });
        });
        ['lower', 'upper', 'replace', 'regexp_replace', 'left', 'btrim', 'trim', 'ltrim', 'rtrim', 'substr', 'substring', 'translate'].forEach((n) => {
            const bare = new RegExp(`(?<!pg_catalog\\.)\\b${n}\\s*\\(`, 'i');
            expect({ n, bare: bare.test(fnBody) }).toEqual({ n, bare: false });
        });
        // JavaScript trim parity: the regular-expression trim, never btrim (which trims plain spaces only).
        expect(fnBody).toContain(String.raw`'^\s+|\s+$'`);
        expect(fnBody).not.toMatch(/btrim\s*\(/i);
        expect(fnFlat).toContain(PROVINCE_EXPR);
        expect(fnFlat).toContain(COUNTRY_EXPR);
        expect(fnFlat).toContain(`${COUNTRY_EXPR} ${US_SPELLINGS}`);
        // The fixed key list: 115 unique keys in sorted order, 56 distinct codes (compared with the module elsewhere).
        const pairs = [...fnBody.matchAll(/\('([a-z-]+)', '([A-Z]{2})'\)/g)].map((m) => [m[1], m[2]]);
        expect(pairs).toHaveLength(115);
        expect(new Set(pairs.map((p) => p[0])).size).toBe(115);
        expect(new Set(pairs.map((p) => p[1])).size).toBe(56);
        expect(pairs.map((p) => p[0])).toEqual(pairs.map((p) => p[0]).slice().sort());
        expect(pairs).toEqual(expect.arrayContaining([['washington-dc', 'DC'], ['virgin-islands', 'VI'], ['united-states-virgin-islands', 'VI'], ['us-virgin-islands', 'VI'], ['washington', 'WA'], ['dc', 'DC']]));
    });

    test('case 3: rights are revoked from PUBLIC and the logged-out role, then EXECUTE is granted to the logged-in and service roles only', () => {
        const revokes = S.nstmts.filter((s) => /^REVOKE\b/.test(s));
        const grants = S.nstmts.filter((s) => /^GRANT\b/.test(s));
        expect(revokes).toEqual(['REVOKE ALL ON FUNCTION public.us_state_code(text, text) FROM PUBLIC, anon']);
        expect(grants).toEqual(['GRANT EXECUTE ON FUNCTION public.us_state_code(text, text) TO authenticated, service_role']);
        const rIdx = S.idx(/^REVOKE\b/);
        expect(rIdx).toBeGreaterThan(fnIdx);
        expect(S.idx(/^GRANT\b/)).toBeGreaterThan(rIdx);
        // The existing "no grant to the logged-out role or PUBLIC" checks hold for this file too.
        expect(S.code).not.toMatch(/\bGRANT\b[^;\n]*\bTO\b[^;\n]*\banon\b/i);
        expect(S.code).not.toMatch(/\bGRANT\b[^;\n]*\bTO\b[^;\n]*\bPUBLIC\b(?!\.)/);
        // Nothing reaches outside the routine and the column (one CREATE, no role switch, no default rights).
        OUTSIDE_CHANGES.filter((re) => !/CREATE/.test(String(re))).forEach((re) => {
            expect({ re: String(re), found: re.test(S.code) }).toEqual({ re: String(re), found: false });
        });
        expect(S.nstmts.filter((s) => /^CREATE\b/.test(s))).toHaveLength(1);
    });

    test('case 4: the column is generated by the routine and stored, with a two-capital-letter check', () => {
        const add = S.nstmts.filter((s) => /^ALTER TABLE public\.sales_orders ADD COLUMN\b/.test(s));
        expect(add).toEqual(['ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS ship_state text GENERATED ALWAYS AS(public.us_state_code(ship_province, ship_country)) STORED']);
        expect(S.code).toContain('ADD COLUMN IF NOT EXISTS ship_state text GENERATED ALWAYS AS (public.us_state_code(ship_province, ship_country)) STORED');
        const dropIdx = S.idx(/^ALTER TABLE public\.sales_orders DROP CONSTRAINT IF EXISTS sales_orders_ship_state_check$/);
        const addIdx = S.idx(/^ALTER TABLE public\.sales_orders ADD CONSTRAINT sales_orders_ship_state_check CHECK\(/);
        expect(dropIdx).toBeGreaterThan(S.idx(/^ALTER TABLE public\.sales_orders ADD COLUMN\b/));
        expect(addIdx).toBeGreaterThan(dropIdx);
        expect(S.stmts[addIdx]).toContain("ship_state IS NULL OR ship_state ~ '^[A-Z]{2}$'");
        expect(S.nstmts.filter((s) => /^ALTER TABLE\b/.test(s))).toHaveLength(3);
        expect(S.nstmts.filter((s) => /^COMMENT ON COLUMN public\.sales_orders\.ship_state IS '/.test(s))).toHaveLength(1);
    });

    test('case 5: one locked transaction, read-only before-record and self-check, variant rows, ledger read only, neutral wording', () => {
        expect(S.nstmts.filter((s) => /^BEGIN$/.test(s))).toHaveLength(1);
        expect(S.nstmts.filter((s) => /^COMMIT$/.test(s))).toHaveLength(1);
        expect(S.code).not.toMatch(/\bROLLBACK\b/i);
        expect(S.nstmts.slice(0, 5)).toEqual([
            'BEGIN',
            "SET LOCAL lock_timeout = '5s'",
            'LOCK TABLE public.sales_ledger IN SHARE MODE',
            'LOCK TABLE public.sales_orders IN ACCESS EXCLUSIVE MODE',
            'DO $BODY$',
        ]);
        expect(S.nstmts[S.nstmts.length - 2]).toBe('COMMIT');
        expect(S.nstmts[S.nstmts.length - 1]).toBe("NOTIFY pgrst, 'reload schema'");
        // Planned statement order (comments aside).
        const planned = [
            /^BEGIN$/, /^SET LOCAL lock_timeout = '5s'$/, /^LOCK TABLE public\.sales_ledger IN SHARE MODE$/,
            /^LOCK TABLE public\.sales_orders IN ACCESS EXCLUSIVE MODE$/, /^DO \$BODY\$$/,
            /^CREATE OR REPLACE FUNCTION public\.us_state_code\(/, /^REVOKE ALL ON FUNCTION /, /^GRANT EXECUTE ON FUNCTION /,
            /^ALTER TABLE public\.sales_orders ADD COLUMN /, /^ALTER TABLE public\.sales_orders DROP CONSTRAINT IF EXISTS /,
            /^ALTER TABLE public\.sales_orders ADD CONSTRAINT /, /^DO \$BODY\$$/, /^COMMIT$/, /^NOTIFY pgrst, 'reload schema'$/,
        ];
        const main = S.nstmts.filter((s) => !/^COMMENT ON\b/.test(s));
        expect(main).toHaveLength(planned.length);
        planned.forEach((re, i) => expect({ i, s: main[i], ok: re.test(main[i] || '') }).toEqual({ i, s: main[i], ok: true }));
        S.nstmts.map((s, i) => ({ s, i })).filter((x) => /^COMMENT ON\b/.test(x.s)).forEach(({ s, i }) => {
            expect(s).toMatch(/^COMMENT ON (FUNCTION public\.us_state_code\(text, text\)|COLUMN public\.sales_orders\.ship_state) IS '/);
            expect(i).toBeGreaterThan(fnIdx);
        });
        // Self-check right before COMMIT; the two DO blocks only read and raise.
        expect(S.doStmts).toHaveLength(2);
        expect(S.idx(/^COMMIT$/) - 1).toBe(S.nstmts.lastIndexOf('DO $BODY$'));
        [before, check].forEach((b) => {
            expect(b.length).toBeGreaterThan(0);
            expect(stripStrings(b)).not.toMatch(/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|EXECUTE)\b/i);
        });
        const written = [...before.matchAll(new RegExp(`set_config\\('${SETTING3}\\.([a-z_0-9]+)'`, 'g'))].map((m) => m[1]).sort();
        const read = [...new Set([...check.matchAll(new RegExp(`current_setting\\('${SETTING3}\\.([a-z_0-9]+)'\\)`, 'g'))].map((m) => m[1]))].sort();
        expect(written.length).toBeGreaterThan(5);
        expect(read).toEqual(written);
        ['a', 'b', 'c', 'd', 'e', 'f'].forEach((k) => {
            expect({ k, found: check.includes(`RAISE EXCEPTION 'sales_orders_ship_state self-check (${k})`) }).toEqual({ k, found: true });
        });
        expect(check).toContain(`p.proconfig @> ARRAY['search_path=""']::text[]`);
        expect(check).toMatch(/attgenerated = 's'/);
        expect(check).toMatch(/RAISE NOTICE/);
        VARIANTS.forEach((row) => expect({ row, found: checkRaw.includes(row) }).toEqual({ row, found: true }));
        // The ledger is only read; no phone-app table; neutral wording.
        LEDGER_WRITES.forEach((re) => expect({ re: String(re), found: re.test(S.code) }).toEqual({ re: String(re), found: false }));
        PHONE_APP_TABLES.forEach((n) => expect({ n, found: S.text.toLowerCase().includes(n) }).toEqual({ n, found: false }));
        const src = fs.readFileSync(WORDING_SOURCE, 'utf8');
        const m = src.match(/const FORBIDDEN_WORDS = \[([^\]]*)\]/);
        expect(m).not.toBeNull();
        const words = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
        const text = S.text.toLowerCase();
        words.forEach((w) => expect({ w, found: text.includes(w) }).toEqual({ w, found: false }));
    });

    test('case 6: the file names only the header table, the ledger, the admin check routine and the new routine', () => {
        expect(publicNames(S.code)).toEqual(['is_admin', 'sales_ledger', 'sales_orders', 'us_state_code']);
    });

    test('case 7: rollback Section B (commented) holds the two drops in order and names this file; Section A is unchanged', () => {
        const text = R.text.replace(/\r\n/g, '\n');
        const at = text.indexOf('-- Section B');
        expect(at).toBeGreaterThan(-1);
        const secB = text.slice(at);
        const lines = secB.split('\n');
        const iBegin = lines.indexOf('-- BEGIN;');
        const iCol = lines.indexOf('-- ALTER TABLE public.sales_orders DROP COLUMN IF EXISTS ship_state;');
        const iFn = lines.indexOf('-- DROP FUNCTION IF EXISTS public.us_state_code(text, text);');
        const iCommit = lines.indexOf('-- COMMIT;');
        const iNotify = lines.indexOf("-- NOTIFY pgrst, 'reload schema';");
        expect(iBegin).toBeGreaterThan(-1);
        expect(iCol).toBe(iBegin + 1);
        expect(iFn).toBe(iCol + 1);
        expect(iCommit).toBe(iFn + 1);
        expect(iNotify).toBe(iCommit + 1);
        const secBHead = lines.slice(0, iBegin).join('\n');
        expect(secBHead).toContain(`supabase/migrations/${SHIP_STATE_NAME}`);
        expect(secBHead).not.toMatch(/not written yet/);
        expect(secBHead).toMatch(/revert[^\n]*(screen|client)[^\n]*first|(screen|client)[^\n]*revert[^\n]*first/i);
        // The active section is exactly the Batch 1 table drop with its guard and check.
        expect(R.nstmts).toEqual(['BEGIN', 'DO $BODY$', 'DROP TABLE IF EXISTS public.sales_orders', 'DO $BODY$', 'COMMIT', "NOTIFY pgrst, 'reload schema'"]);
        expect(publicNames(R.code)).toEqual(['sales_ledger', 'sales_orders']);
    });
});
