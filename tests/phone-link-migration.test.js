/**
 * fix/hub-followups Batch 2 of 2 - static checks for the Hub phone-link authorization migration.
 * The SQL is never executed here: the file is read as text, tokenized (dollar-quoted bodies respected,
 * comments removed from statements) and checked against the plan docs/plans/fix-hub-followups-pass2.md
 * (Database Changes, Builder D1). The rollback file is checked once it is saved after the apply, and the
 * local dry-run copy is checked when it is present in scratch/.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const SUFFIX = '_hub_link_authorization.sql';
const PREVIOUS_STAMP = '20261226100000';
const ROLLBACK_PATH = path.join(ROOT, 'docs', 'plans', 'fix-hub-followups_ROLLBACK.sql');
const DRYRUN_PATH = path.join(ROOT, 'scratch', 'hub-link-authorization-dryrun.sql');
/** The neutral-wording word list is shared with an earlier migration test (read from there, not copied). */
const WORDING_SOURCE = path.join(__dirname, 'read-access-migration.test.js');
const SETTING_PREFIX = 'neogleamz_hl';

const TABLE = 'public.phone_links';
const HELPER = 'public.phone_link_is_live()';
const LINK_SHAPE = '^neogleamz-(cc|camera)-sync-[0-9a-f]{32}$';
const ADMIN_EXPR = '(SELECT public.is_admin())';
const LINK_EXPR = `realtime.messages.extension = 'broadcast' AND realtime.topic() ~ '${LINK_SHAPE}' AND (SELECT public.phone_link_is_live())`;

const collapse = (s) => s.replace(/\s+/g, ' ').trim();
/** Collapse whitespace and drop spaces around opening and before closing parentheses. */
const norm = (s) => collapse(s).replace(/\s*\(\s*/g, '(').replace(/\s+\)/g, ')');

/**
 * Tokenize SQL into top-level statements. Comments outside dollar quotes are collected separately and
 * removed; dollar-quoted bodies are kept verbatim in `bodies` and replaced by a placeholder in `outer`.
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

function findMigration() {
    const hits = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith(SUFFIX));
    return hits.length === 1 ? path.join(MIG_DIR, hits[0]) : null;
}

const migPath = findMigration();
const MIG = migPath ? fs.readFileSync(migPath, 'utf8') : '';
const M = tokenize(MIG);
const STMTS = M.stmts.map((s) => s.outer);
const NSTMTS = STMTS.map(norm);
/** All code (top-level statements and dollar-quoted bodies), comments removed. */
const CODE = M.stmts.map((s) => [s.outer, ...s.bodies.map(bodyCode)].join('\n')).join('\n');
const POLICIES = STMTS.filter((s) => /^CREATE POLICY\b/i.test(s)).map(parseCreatePolicy);
const DO_STMTS = M.stmts.filter((s) => /^DO\b/i.test(s.outer));
const BEFORE = DO_STMTS[0] ? bodyCode(DO_STMTS[0].bodies[0]) : '';
const CHECK = DO_STMTS[1] ? bodyCode(DO_STMTS[1].bodies[0]) : '';
const idx = (re) => NSTMTS.findIndex((s) => re.test(s));

describe('phone link migration: file', () => {
    test(`exactly one migration ends with the planned suffix, newer than ${PREVIOUS_STAMP} and with a unique stamp`, () => {
        expect(migPath).not.toBeNull();
        const stamp = path.basename(migPath).slice(0, 14);
        expect(/^\d{14}$/.test(stamp)).toBe(true);
        expect(stamp > PREVIOUS_STAMP).toBe(true);
        const others = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && !f.endsWith(SUFFIX));
        others.forEach((f) => expect(f.slice(0, 14)).not.toBe(stamp));
        others.filter((f) => f.slice(0, 14) <= PREVIOUS_STAMP).forEach((f) => expect(stamp > f.slice(0, 14)).toBe(true));
    });

    test('the header names the plan, the rollback file and the apply command', () => {
        const header = M.comments.join('\n');
        expect(header).toContain('docs/plans/fix-hub-followups-pass2.md');
        expect(header).toContain('docs/plans/fix-hub-followups_ROLLBACK.sql');
        expect(header).toContain(`npx supabase db query --linked -f supabase/migrations/${path.basename(migPath)}`);
    });
});

describe('pins link authorization migration shape', () => {
    test('one transaction: BEGIN first, COMMIT last, no ROLLBACK', () => {
        expect(NSTMTS.filter((s) => /^BEGIN$/i.test(s))).toHaveLength(1);
        expect(NSTMTS.filter((s) => /^COMMIT$/i.test(s))).toHaveLength(1);
        expect(NSTMTS[0]).toBe('BEGIN');
        expect(NSTMTS[NSTMTS.length - 1]).toBe('COMMIT');
        expect(CODE).not.toMatch(/\bROLLBACK\b/i);
    });

    test('statements appear in the planned order and nothing else', () => {
        const planned = [
            /^BEGIN$/,
            /^DO \$BODY\$$/,
            /^CREATE TABLE public\.phone_links\(/,
            /^ALTER TABLE public\.phone_links ENABLE ROW LEVEL SECURITY$/,
            /^REVOKE ALL ON TABLE public\.phone_links FROM PUBLIC, anon, authenticated$/,
            /^GRANT SELECT, DELETE ON TABLE public\.phone_links TO authenticated$/,
            /^GRANT INSERT\(topic\) ON TABLE public\.phone_links TO authenticated$/,
            /^CREATE POLICY phone_links_admin_all ON public\.phone_links /,
            /^CREATE FUNCTION public\.phone_link_is_live\(\) /,
            /^REVOKE ALL ON FUNCTION public\.phone_link_is_live\(\) FROM PUBLIC, anon, authenticated$/,
            /^GRANT EXECUTE ON FUNCTION public\.phone_link_is_live\(\) TO anon, authenticated$/,
            /^CREATE POLICY phone_link_receive ON realtime\.messages /,
            /^CREATE POLICY phone_link_send ON realtime\.messages /,
            /^NOTIFY pgrst, 'reload schema'$/,
            /^DO \$BODY\$$/,
            /^COMMIT$/,
        ];
        expect(NSTMTS).toHaveLength(planned.length);
        planned.forEach((re, i) => expect({ i, s: NSTMTS[i], ok: re.test(NSTMTS[i]) }).toEqual({ i, s: NSTMTS[i], ok: true }));
    });

    test('never changes anything outside the new objects', () => {
        const banned = [
            /\bDROP\b/i,
            /\bTRUNCATE\s+(TABLE\s+)?(ONLY\s+)?[a-z_"]+\./i,
            /\bCREATE OR REPLACE\b/i,
            /\bALTER TABLE realtime\b/i,
            /\bALTER PUBLICATION\b/i,
            /\bCREATE PUBLICATION\b/i,
            /\bALTER DEFAULT PRIVILEGES\b/i,
            /\bALTER (ROLE|USER|FUNCTION|POLICY|SCHEMA)\b/i,
            /\bSET (LOCAL )?ROLE\b/i,
            /\bSET SESSION AUTHORIZATION\b/i,
            /FUNCTION public\.is_admin\b/i,
            /\bcron\.(schedule|unschedule|alter_job|schedule_in_database)\b/i,
            /\b(INSERT INTO|UPDATE|DELETE FROM) cron\./i,
            /\b(GRANT|REVOKE)\b[^;\n]*\bON (TABLE |SCHEMA |FUNCTION |ALL [A-Z]+ IN SCHEMA )?realtime\b/i,
            /\bGRANT\b[^;\n]*\bTO\b[^;\n]*\bPUBLIC\b(?!\.)/,
            /\bSECURITY INVOKER\b/i,
        ];
        banned.forEach((re) => expect({ re: String(re), found: re.test(CODE) }).toEqual({ re: String(re), found: false }));
    });

    test('creates no catch-all rule', () => {
        expect(CODE).not.toMatch(/USING\s*\(\s*true\s*\)/i);
        expect(CODE).not.toMatch(/WITH CHECK\s*\(\s*true\s*\)/i);
        POLICIES.forEach((p) => {
            expect(p).not.toBeNull();
            expect(p.permissive).toBe(true);
            [p.using, p.check].filter((x) => x !== null).forEach((x) => expect(norm(x)).not.toMatch(/^\(?true\)?$/i));
        });
    });

    test('asks the API layer to reload its schema cache', () => {
        expect(idx(/^NOTIFY pgrst, 'reload schema'$/)).toBeGreaterThan(idx(/^CREATE POLICY phone_link_send /));
    });
});

describe('pins the link table', () => {
    const create = NSTMTS[idx(/^CREATE TABLE public\.phone_links\(/)] || '';

    test('columns: topic primary key, server-set owner, creation time and expiry', () => {
        expect(create).toContain('topic text PRIMARY KEY');
        expect(create).toContain('created_by uuid NOT NULL DEFAULT auth.uid()');
        expect(create).toContain('created_at timestamptz NOT NULL DEFAULT now()');
        expect(create).toContain("expires_at timestamptz NOT NULL DEFAULT(now() + interval '4 hours 10 minutes')");
    });

    test('the topic shape is fixed by a CHECK and the expiry window is bounded', () => {
        expect(create).toContain(`CONSTRAINT phone_links_topic_shape CHECK(topic ~ '${LINK_SHAPE}')`);
        expect(create).toContain("CONSTRAINT phone_links_expiry_window CHECK(expires_at > created_at AND expires_at <= created_at + interval '5 hours')");
    });

    test('row security is enabled', () => {
        expect(idx(/^ALTER TABLE public\.phone_links ENABLE ROW LEVEL SECURITY$/)).toBeGreaterThan(idx(/^CREATE TABLE public\.phone_links\(/));
    });

    test('rights: none for the logged-out role; the logged-in role reads, deletes and writes only the topic column', () => {
        const grants = NSTMTS.filter((s) => /^GRANT\b/.test(s) && s.includes(TABLE));
        expect(grants).toEqual([
            'GRANT SELECT, DELETE ON TABLE public.phone_links TO authenticated',
            'GRANT INSERT(topic) ON TABLE public.phone_links TO authenticated',
        ]);
        expect(idx(/^REVOKE ALL ON TABLE public\.phone_links FROM PUBLIC, anon, authenticated$/))
            .toBeLessThan(idx(/^GRANT SELECT, DELETE ON TABLE public\.phone_links/));
        NSTMTS.filter((s) => /^GRANT\b/.test(s)).forEach((s) => expect(s).not.toMatch(/\bUPDATE\b/));
    });

    test('exactly one rule on the table, admin-only for every command', () => {
        const rules = POLICIES.filter((p) => p && p.table === TABLE);
        expect(rules).toHaveLength(1);
        expect(rules[0]).toEqual({
            name: 'phone_links_admin_all',
            table: TABLE,
            permissive: true,
            cmd: 'ALL',
            roles: ['authenticated'],
            using: ADMIN_EXPR,
            check: ADMIN_EXPR,
        });
    });
});

describe('pins the check routine', () => {
    const create = NSTMTS[idx(/^CREATE FUNCTION public\.phone_link_is_live\(\) /)] || '';
    const fnStmt = M.stmts.find((s) => /^CREATE FUNCTION\b/i.test(s.outer));
    const body = fnStmt ? norm(bodyCode(fnStmt.bodies[0])) : '';

    test('takes no argument, returns boolean, stable security definer with an empty search path', () => {
        expect(create).toBe("CREATE FUNCTION public.phone_link_is_live() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $BODY$");
        expect(M.stmts.filter((s) => /^CREATE FUNCTION\b/i.test(s.outer))).toHaveLength(1);
    });

    test('is true only for a registered, unexpired topic of the current join', () => {
        expect(body).toBe('SELECT EXISTS(SELECT 1 FROM public.phone_links l WHERE l.topic = realtime.topic() AND l.expires_at > pg_catalog.now())');
    });

    test('execute rights: revoked from every role first, then granted to exactly the logged-out and logged-in roles', () => {
        const revoke = idx(/^REVOKE ALL ON FUNCTION public\.phone_link_is_live\(\) FROM PUBLIC, anon, authenticated$/);
        const grant = idx(/^GRANT EXECUTE ON FUNCTION public\.phone_link_is_live\(\) TO anon, authenticated$/);
        expect(revoke).toBeGreaterThan(idx(/^CREATE FUNCTION public\.phone_link_is_live\(\) /));
        expect(grant).toBeGreaterThan(revoke);
        expect(NSTMTS.filter((s) => /^GRANT\b/.test(s) && s.includes(HELPER))).toHaveLength(1);
    });
});

describe('pins the realtime link rules', () => {
    const rt = POLICIES.filter((p) => p && p.table === 'realtime.messages');

    test('exactly two rules on realtime.messages and three rules in total', () => {
        expect(POLICIES).toHaveLength(3);
        expect(rt).toHaveLength(2);
    });

    test('receive rule: SELECT for the logged-out and logged-in roles, scoped to the link shapes and the check routine', () => {
        expect(rt.find((p) => p.name === 'phone_link_receive')).toEqual({
            name: 'phone_link_receive',
            table: 'realtime.messages',
            permissive: true,
            cmd: 'SELECT',
            roles: ['anon', 'authenticated'],
            using: norm(LINK_EXPR),
            check: null,
        });
    });

    test('send rule: INSERT for the logged-out and logged-in roles, scoped to the link shapes and the check routine', () => {
        expect(rt.find((p) => p.name === 'phone_link_send')).toEqual({
            name: 'phone_link_send',
            table: 'realtime.messages',
            permissive: true,
            cmd: 'INSERT',
            roles: ['anon', 'authenticated'],
            using: null,
            check: norm(LINK_EXPR),
        });
    });

    test('the table CHECK and both rules use one and the same topic shape', () => {
        const shapes = [...CODE.matchAll(/'(\^neogleamz-[^']*)'/g)].map((m) => m[1]);
        expect(shapes.length).toBeGreaterThanOrEqual(3);
        shapes.forEach((s) => expect(s).toBe(LINK_SHAPE));
    });
});

describe('pins the before-record and self-check', () => {
    const written = [...BEFORE.matchAll(new RegExp(`set_config\\('${SETTING_PREFIX}\\.([a-z_0-9]+)'`, 'g'))].map((m) => m[1]).sort();
    const read = [...new Set([...CHECK.matchAll(new RegExp(`current_setting\\('${SETTING_PREFIX}\\.([a-z_0-9]+)'\\)`, 'g'))].map((m) => m[1]))].sort();

    test('two DO blocks: the before-record ahead of the first object, the self-check after the last rule', () => {
        expect(DO_STMTS).toHaveLength(2);
        const doIdx = NSTMTS.map((s, i) => (/^DO\b/.test(s) ? i : -1)).filter((i) => i >= 0);
        expect(doIdx[0]).toBeLessThan(idx(/^CREATE TABLE\b/));
        expect(doIdx[1]).toBeGreaterThan(idx(/^CREATE POLICY phone_link_send /));
        expect(doIdx[1]).toBe(NSTMTS.length - 2);
    });

    test('every recorded value is read back by the self-check', () => {
        expect(written).toEqual(['admin_md5', 'cron', 'pub_md5', 'rm_state', 'routine_acl_md5', 'rule_count', 'rule_md5', 'table_acl_md5']);
        expect(read).toEqual(written);
        expect(BEFORE).toMatch(/set_config\('neogleamz_hl\.[a-z_0-9]+', [a-z_]+, true\)/);
    });

    test('the before-record stops when a realtime rule or a new name already exists', () => {
        expect(BEFORE).toContain("p.schemaname = 'realtime' AND p.tablename = 'messages'");
        expect(BEFORE).toMatch(/IF v_rm_rules <> 0 THEN\s+RAISE EXCEPTION/);
        expect(BEFORE).toMatch(/to_regclass\('public\.phone_links'\) IS NOT NULL THEN\s+RAISE EXCEPTION/);
        expect(BEFORE).toMatch(/to_regprocedure\('public\.phone_link_is_live\(\)'\) IS NOT NULL THEN\s+RAISE EXCEPTION/);
    });

    test('the self-check raises on each planned difference', () => {
        ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].forEach((k) => {
            expect({ k, found: CHECK.includes(`RAISE EXCEPTION 'hub_link_authorization self-check (${k})`) }).toEqual({ k, found: true });
        });
        expect(CHECK).toMatch(/realtime\.messages has % rules, expected 2/);
        expect(CHECK).toContain("ARRAY['anon', 'authenticated']::name[]");
        expect(CHECK).toContain("ARRAY['search_path=\"\"']::text[]");
        expect(CHECK).toContain("has_function_privilege('public', v_fn, 'EXECUTE')");
        expect(CHECK).toContain("has_table_privilege('anon', v_tbl,");
        expect(CHECK).toContain("has_column_privilege('authenticated', v_tbl, 'expires_at', 'INSERT')");
    });

    test('the self-check compares the admin check routine, publications, scheduled jobs and every other rule', () => {
        expect(CHECK).toMatch(/to_regprocedure\('public\.is_admin\(\)'\)/);
        expect(CHECK).toMatch(/pg_catalog\.pg_publication_tables/);
        expect(CHECK).toMatch(/FROM cron\.job j/);
        expect(CHECK).toMatch(/NOT \(p\.schemaname = 'public' AND p\.tablename = 'phone_links'\)/);
    });
});

describe('neutral wording', () => {
    test('the migration contains none of the shared forbidden words', () => {
        const src = fs.readFileSync(WORDING_SOURCE, 'utf8');
        const m = src.match(/const FORBIDDEN_WORDS = \[([^\]]*)\]/);
        expect(m).not.toBeNull();
        const words = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
        expect(words.length).toBeGreaterThan(5);
        const text = MIG.toLowerCase();
        words.forEach((w) => expect({ w, found: text.includes(w) }).toEqual({ w, found: false }));
    });
});

describe('rollback and dry-run copies (checked when present)', () => {
    const rbTest = fs.existsSync(ROLLBACK_PATH) ? test : test.skip;
    const dryTest = fs.existsSync(DRYRUN_PATH) ? test : test.skip;

    rbTest('the rollback removes exactly the added objects, in dependency order, in one transaction', () => {
        const rb = tokenize(fs.readFileSync(ROLLBACK_PATH, 'utf8')).stmts.map((s) => norm(s.outer));
        expect(rb[0]).toBe('BEGIN');
        expect(rb[rb.length - 1]).toBe('COMMIT');
        const drops = rb.filter((s) => /^DROP\b/.test(s));
        expect(drops).toEqual([
            'DROP POLICY IF EXISTS phone_link_receive ON realtime.messages',
            'DROP POLICY IF EXISTS phone_link_send ON realtime.messages',
            'DROP FUNCTION IF EXISTS public.phone_link_is_live()',
            'DROP TABLE IF EXISTS public.phone_links',
        ]);
        rb.forEach((s) => expect(s).not.toMatch(/\b(ALTER|CREATE|GRANT|REVOKE|TRUNCATE)\b/));
    });

    dryTest('the dry-run copy equals the migration except that it ends with ROLLBACK', () => {
        const dry = fs.readFileSync(DRYRUN_PATH, 'utf8').replace(/\r\n/g, '\n');
        const mig = MIG.replace(/\r\n/g, '\n');
        expect(mig.trimEnd().endsWith('\nCOMMIT;')).toBe(true);
        expect(dry).toBe(mig.replace(/\nCOMMIT;\n?$/, '\nROLLBACK;\n'));
    });
});
