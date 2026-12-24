/**
 * chore/backend-security-hardening Batch 2 - static checks for the database-function execute-rights
 * migration and its rollback file. The SQL is never executed here; the test reads both files as text,
 * tokenizes them (respecting dollar-quoted function bodies), and checks the structural rules from the plan:
 * docs/plans/chore-backend-security-hardening-pass2.md (Test Plan + Database Changes, categories 1 to 7).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const SUFFIX = '_harden_definer_function_access.sql';
const PREVIOUS_STAMP = '20261224120000';
const ROLLBACK_PATH = path.join(ROOT, 'docs', 'plans', 'chore-backend-security-hardening-pass2_ROLLBACK.sql');
const BEFORE_IMAGE_PATH = path.join(ROOT, 'scratch', 'pass2-before-image.sql');

/** Identity signatures (no schema prefix, no spaces), grouped by plan category. */
const CAT1 = ['delete_account()', 'is_admin()'];
const CAT2 = ['handle_auto_promotion()', 'handle_new_user()', 'rls_auto_enable()'];
const CAT3 = ['resolve_crash_signature(text,uuid)', 'resolve_telemetry_error(text,uuid)', 'get_nearby_push_tokens(uuid,integer)', 'get_active_schema_tables()'];
const CAT4 = ['increment_scene_download(uuid)', 'increment_scene_upvote(uuid)', 'flush_telemetry(jsonb)'];
const CAT7 = ['upsert_group_with_devices(text,text,text,text[])'];
/** Every statement may target only the planned functions; categories 5 and 6 are never touched. */
const TOUCHED_NAMES = [...CAT1, ...CAT2, ...CAT3, ...CAT4, ...CAT7].map((s) => s.slice(0, s.indexOf('(')));

/** Functions that had no fixed search path live and get `SET search_path = ''`. */
const SEARCH_PATH_FIXED = ['delete_account()', 'is_admin()', 'resolve_crash_signature(text,uuid)', 'resolve_telemetry_error(text,uuid)', 'get_active_schema_tables()', 'upsert_group_with_devices(text,text,text,text[])'];

/**
 * Rewritten bodies: exact live argument list and result (pg_get_function_arguments / pg_get_function_result,
 * captured read-only 2026-12-24) and the sha256 of the live pg_get_functiondef text (CRLF normalized to LF),
 * which the rollback must restore.
 */
const REWRITTEN = {
    resolve_crash_signature: {
        args: 'target_signature text, resolver_id uuid DEFAULT NULL::uuid',
        result: 'void',
        beforeSha: '99218fa6e30ef9bd2e153102f4e2b22bd07fd394e2b4bbd2540789106cd5c3ae',
    },
    resolve_telemetry_error: {
        args: 'target_signature text, resolver_id uuid DEFAULT NULL::uuid',
        result: 'void',
        beforeSha: '88d0c39a4fc755a92d24a77f74f253975f8c501ebc632f1b5efa39cb60005cf1',
    },
    get_nearby_push_tokens: {
        args: 'p_session_id uuid, p_max_tokens integer DEFAULT 200',
        result: 'TABLE(token text, platform text)',
        beforeSha: 'de11f92663bc445c0ffab3f1dfcdc7a71eac3fc789beadc130c4e07cf423d4bb',
    },
    get_active_schema_tables: {
        args: '',
        result: 'TABLE(table_name text)',
        beforeSha: 'db5ca87553be949a5273da1ac12e3e3929d75fb612c96b46f3ff65c65d51d317',
    },
    increment_scene_download: {
        args: 'scene_id uuid',
        result: 'void',
        beforeSha: '17e58f1bdb4e5f1e11047517c177888c911d80f4d33c1103f71a7210ca6b9f29',
    },
    increment_scene_upvote: {
        args: 'scene_id uuid',
        result: 'void',
        beforeSha: '099c9394f3c1b86e15fbf090dc5055f4113bae26200ba03240176ad5a804f855',
    },
    flush_telemetry: {
        args: 'payload jsonb',
        result: 'void',
        beforeSha: 'ef10767a881ef4166b3c42d9efd9d43acc72a04ee704a0459dd13363acd0b817',
    },
    upsert_group_with_devices: {
        args: 'p_group_id text, p_group_name text, p_type text, p_device_ids text[]',
        result: 'void',
        beforeSha: '5cd28ee1449e2854ab168f0f794cb20a82bc7f5bb81b7c77b7a250fc915871af',
    },
};

/** sha256 of the whitespace-collapsed logged-in branch of the intake function (after the logged-out branch). */
const FLUSH_LOGGED_IN_BRANCH_SHA = '808bdcb5f604ffe961c57f6072e6a95ee33ad9a507d2f518415122d23b866166';

const FORBIDDEN_WORDS = ['exploit', 'vulnerab', 'attack', 'leak', 'steal', 'inject', 'bypass', 'abuse', 'weakness', 'malicious', 'hijack', 'spoof', 'escalat', 'harvest', 'insecure'];

const sha256 = (s) => crypto.createHash('sha256').update(s.replace(/\r\n/g, '\n')).digest('hex');
const collapse = (s) => s.replace(/\s+/g, ' ').trim();
const normSig = (s) => s.replace(/"/g, '').replace(/^public\./i, '').replace(/\s+/g, '').toLowerCase();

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

/** Parse `CREATE OR REPLACE FUNCTION` statements into name, args, result, header attributes and body. */
function functionDefs(stmts) {
    return stmts
        .filter((s) => /^CREATE OR REPLACE FUNCTION /i.test(s.outer))
        .map((s) => {
            const m = s.full.match(/^CREATE OR REPLACE FUNCTION public\.(\w+)\(/i);
            const open = m[0].length - 1;
            let depth = 0;
            let close = open;
            for (let k = open; k < s.full.length; k += 1) {
                if (s.full[k] === '(') depth += 1;
                if (s.full[k] === ')') depth -= 1;
                if (depth === 0) {
                    close = k;
                    break;
                }
            }
            const args = collapse(s.full.slice(open + 1, close));
            const header = collapse(s.outer);
            const resultMatch = header.match(/\bRETURNS (.+?) LANGUAGE /i);
            return { name: m[1], args, result: resultMatch ? resultMatch[1] : null, header, body: s.bodies[0] || '' };
        });
}

/** `REVOKE|GRANT EXECUTE ON FUNCTION <sig> FROM|TO <roles>` statements. */
function privilegeOps(stmts) {
    return stmts
        .map((s) => s.outer.match(/^(REVOKE|GRANT) EXECUTE ON FUNCTION (.+\)) (FROM|TO) (.+)$/i))
        .filter(Boolean)
        .map((m) => ({
            kind: m[1].toUpperCase(),
            sig: normSig(m[2]),
            roles: m[4].split(',').map((r) => r.trim().toLowerCase()).sort(),
        }));
}

/** `ALTER FUNCTION <sig> SET search_path = ''` / `RESET search_path`. */
function searchPathOps(stmts, verb) {
    const re = verb === 'SET' ? /^ALTER FUNCTION (.+\)) SET search_path = ''$/i : /^ALTER FUNCTION (.+\)) RESET search_path$/i;
    return stmts.map((s) => s.outer.match(re)).filter(Boolean).map((m) => normSig(m[1]));
}

/** First index of a data statement (write or returned query) inside a function body. */
function firstDataIndex(body) {
    const m = body.search(/\b(INSERT INTO|UPDATE public\.|DELETE FROM|RETURN QUERY)\b/i);
    return m;
}

/** Raw `CREATE OR REPLACE FUNCTION ... $function$` blocks in pg_get_functiondef layout, keyed by name. */
function rawDefBlocks(text) {
    const out = {};
    const re = /CREATE OR REPLACE FUNCTION public\.(\w+)\([\s\S]*?AS \$function\$[\s\S]*?\$function\$\r?\n/g;
    let m;
    while ((m = re.exec(text)) !== null) out[m[1]] = m[0];
    return out;
}

function findMigration() {
    const hits = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith(SUFFIX));
    return hits.length === 1 ? path.join(MIG_DIR, hits[0]) : null;
}

const migPath = findMigration();
const MIG = migPath ? fs.readFileSync(migPath, 'utf8') : '';
const RB = fs.existsSync(ROLLBACK_PATH) ? fs.readFileSync(ROLLBACK_PATH, 'utf8') : '';
const MIG_T = tokenize(MIG);
const RB_T = tokenize(RB);
const MIG_FUNCS = functionDefs(MIG_T.stmts);
const RB_FUNCS = functionDefs(RB_T.stmts);
const MIG_PRIVS = privilegeOps(MIG_T.stmts);
const RB_PRIVS = privilegeOps(RB_T.stmts);
const migFn = (name) => MIG_FUNCS.find((f) => f.name === name);

describe('function execute-rights migration: files exist', () => {
    test(`exactly one migration file ends with the planned suffix, newer than ${PREVIOUS_STAMP} (the latest when written) and with a unique stamp`, () => {
        expect(migPath).not.toBeNull();
        const stamp = path.basename(migPath).slice(0, 14);
        expect(/^\d{14}$/.test(stamp)).toBe(true);
        expect(stamp > PREVIOUS_STAMP).toBe(true);
        // Later migrations may be newer; only the ones that existed when this batch was written must be older.
        const others = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && !f.endsWith(SUFFIX));
        others.filter((f) => f.slice(0, 14) <= PREVIOUS_STAMP).forEach((f) => expect(stamp > f.slice(0, 14)).toBe(true));
        others.forEach((f) => expect(f.slice(0, 14)).not.toBe(stamp));
    });

    test('the rollback file exists', () => {
        expect(RB.length).toBeGreaterThan(0);
    });
});

describe.each([
    ['migration', () => MIG_T],
    ['rollback', () => RB_T],
])('%s: one transaction and only function-level statements', (_label, getT) => {
    test('exactly one BEGIN (first) and one COMMIT (last)', () => {
        const stmts = getT().stmts.map((s) => s.outer);
        expect(stmts.length).toBeGreaterThan(2);
        expect(stmts.filter((s) => /^BEGIN$/i.test(s))).toHaveLength(1);
        expect(stmts.filter((s) => /^COMMIT$/i.test(s))).toHaveLength(1);
        expect(stmts[0]).toMatch(/^BEGIN$/i);
        expect(stmts[stmts.length - 1]).toMatch(/^COMMIT$/i);
    });

    test('no top-level DROP, TRUNCATE, DELETE, INSERT or UPDATE (function bodies excluded)', () => {
        getT().stmts.forEach(({ outer }) => {
            expect(outer).not.toMatch(/\bDROP (FUNCTION|TABLE|VIEW|POLICY)\b/i);
            expect(outer).not.toMatch(/^TRUNCATE\b/i);
            expect(outer).not.toMatch(/\bDELETE FROM\b/i);
            expect(outer).not.toMatch(/^(UPDATE|INSERT INTO)\b/i);
        });
    });

    test('no default-privilege, policy, table, ownership or row-security change', () => {
        getT().stmts.forEach(({ outer }) => {
            expect(outer).not.toMatch(/ALTER DEFAULT PRIVILEGES/i);
            expect(outer).not.toMatch(/\b(CREATE|ALTER) (POLICY|TABLE)\b/i);
            expect(outer).not.toMatch(/\bOWNER TO\b/i);
            expect(outer).not.toMatch(/ROW LEVEL SECURITY/i);
            expect(outer).not.toMatch(/NOTIFY pgrst/i);
        });
    });

    test('every statement is BEGIN, COMMIT, CREATE OR REPLACE FUNCTION, ALTER FUNCTION, GRANT/REVOKE EXECUTE ON FUNCTION', () => {
        getT().stmts.forEach(({ outer }) => {
            expect(outer).toMatch(/^(BEGIN|COMMIT|CREATE OR REPLACE FUNCTION public\.|ALTER FUNCTION public\.|(GRANT|REVOKE) EXECUTE ON FUNCTION public\.)/i);
        });
    });

    test('targets only the planned functions (categories 5 and 6 are never touched)', () => {
        let targeted = 0;
        getT().stmts.forEach(({ outer }) => {
            const m = outer.match(/FUNCTION\s+public\.([a-z0-9_]+)\s*\(/i);
            if (m) {
                targeted += 1;
                expect(TOUCHED_NAMES).toContain(m[1].toLowerCase());
            }
        });
        expect(targeted).toBeGreaterThan(0);
    });

    test('comments outside function bodies use neutral wording', () => {
        const text = getT().comments.join('\n').toLowerCase();
        expect(getT().comments.length).toBeGreaterThan(0);
        FORBIDDEN_WORDS.forEach((w) => expect(text).not.toContain(w));
    });
});

describe('migration: execute rights', () => {
    test('no GRANT of any kind', () => {
        MIG_T.stmts.forEach(({ outer }) => expect(outer).not.toMatch(/^GRANT\b/i));
    });

    test('every revoke names PUBLIC and anon together and never service_role', () => {
        expect(MIG_PRIVS.length).toBeGreaterThan(0);
        MIG_PRIVS.forEach((op) => {
            expect(op.kind).toBe('REVOKE');
            expect(op.roles).toContain('public');
            expect(op.roles).toContain('anon');
            expect(op.roles).not.toContain('service_role');
        });
    });

    test('categories 1 and 3 revoke from exactly PUBLIC and anon', () => {
        [...CAT1, ...CAT3].forEach((sig) => {
            const op = MIG_PRIVS.find((p) => p.sig === normSig(sig));
            expect(op).toBeDefined();
            expect(op.roles).toEqual(['anon', 'public']);
        });
    });

    test('category 2 revokes from exactly PUBLIC, anon and authenticated', () => {
        CAT2.forEach((sig) => {
            const op = MIG_PRIVS.find((p) => p.sig === normSig(sig));
            expect(op).toBeDefined();
            expect(op.roles).toEqual(['anon', 'authenticated', 'public']);
        });
    });

    test('the set of revoked signatures equals the planned set (categories 4, 7 untouched)', () => {
        const revoked = MIG_PRIVS.map((p) => p.sig).sort();
        expect(revoked).toEqual([...CAT1, ...CAT2, ...CAT3].map(normSig).sort());
        [...CAT4, ...CAT7].forEach((sig) => expect(revoked).not.toContain(normSig(sig)));
    });
});

describe('migration: search path', () => {
    test("the 6 planned ALTER FUNCTION ... SET search_path = '' statements exist, and no others", () => {
        expect(searchPathOps(MIG_T.stmts, 'SET').sort()).toEqual(SEARCH_PATH_FIXED.map(normSig).sort());
    });

    test('ALTER FUNCTION statements only set the search path', () => {
        MIG_T.stmts.filter((s) => /^ALTER FUNCTION/i.test(s.outer)).forEach((s) => expect(s.outer).toMatch(/ SET search_path = ''$/i));
    });
});

describe('migration: rewritten function bodies', () => {
    test('rewrites exactly the 8 planned functions', () => {
        expect(MIG_FUNCS.map((f) => f.name).sort()).toEqual(Object.keys(REWRITTEN).sort());
    });

    test.each(Object.keys(REWRITTEN))('%s keeps the exact live signature and result, SECURITY DEFINER and a fixed search path', (name) => {
        const f = migFn(name);
        expect(f).toBeDefined();
        expect(f.args).toBe(REWRITTEN[name].args);
        expect(f.result).toBe(REWRITTEN[name].result);
        expect(f.header).toMatch(/\bSECURITY DEFINER\b/i);
        expect(f.header).toMatch(/\bSET search_path = ''/i);
        expect(f.header).toMatch(/\bLANGUAGE plpgsql\b/i);
    });

    test.each(['resolve_crash_signature', 'resolve_telemetry_error', 'get_active_schema_tables'])('%s checks the admin role before any data statement', (name) => {
        const body = migFn(name).body;
        const guard = body.search(/IF NOT COALESCE\(public\.is_admin\(\), false\) THEN\s+RAISE EXCEPTION/i);
        expect(guard).toBeGreaterThan(-1);
        expect(firstDataIndex(body)).toBeGreaterThan(guard);
    });

    test('the two resolve functions write the real caller id and never use the supplied one', () => {
        const crash = migFn('resolve_crash_signature').body;
        expect(crash).toMatch(/resolved_by = auth\.uid\(\)/);
        expect(crash).not.toMatch(/resolver_id/);
        expect(migFn('resolve_telemetry_error').body).not.toMatch(/resolver_id/);
    });

    test('get_nearby_push_tokens requires the session leader and bounds the result before returning rows', () => {
        const body = migFn('get_nearby_push_tokens').body;
        const authCheck = body.search(/IF auth\.uid\(\) IS NULL THEN\s+RAISE EXCEPTION/i);
        const leaderCheck = body.search(/IF v_leader IS NULL OR v_leader <> auth\.uid\(\) THEN\s+RAISE EXCEPTION/i);
        const cap = body.search(/v_limit := LEAST\(GREATEST\(COALESCE\(p_max_tokens, 0\), 0\), 200\)/i);
        const data = firstDataIndex(body);
        [authCheck, leaderCheck, cap].forEach((idx) => {
            expect(idx).toBeGreaterThan(-1);
            expect(data).toBeGreaterThan(idx);
        });
        expect(body).toMatch(/LIMIT v_limit/);
        expect(body).not.toMatch(/LIMIT p_max_tokens/);
    });

    test('upsert_group_with_devices checks login and ownership before any write, and the upsert is owner-conditional', () => {
        const body = migFn('upsert_group_with_devices').body;
        const authCheck = body.search(/IF auth\.uid\(\) IS NULL THEN\s+RAISE EXCEPTION/i);
        const ownerCheck = body.search(/IF EXISTS \(\s*SELECT 1 FROM public\.registered_groups g\s+WHERE g\.id = p_group_id AND g\.user_id IS DISTINCT FROM auth\.uid\(\)\s*\) THEN\s+RAISE EXCEPTION/i);
        const data = firstDataIndex(body);
        expect(authCheck).toBeGreaterThan(-1);
        expect(ownerCheck).toBeGreaterThan(authCheck);
        expect(data).toBeGreaterThan(ownerCheck);
        expect(body).toMatch(/ON CONFLICT \(id\) DO UPDATE SET group_name = EXCLUDED\.group_name, type = EXCLUDED\.type\s+WHERE public\.registered_groups\.user_id = auth\.uid\(\)/i);
        const notFound = body.search(/IF NOT FOUND THEN\s+RAISE EXCEPTION/i);
        expect(notFound).toBeGreaterThan(data);
        expect(body.search(/DELETE FROM public\.device_group_members/i)).toBeGreaterThan(notFound);
    });

    test.each(['increment_scene_download', 'increment_scene_upvote'])('%s only updates public rows and has no logged-out refusal', (name) => {
        const body = migFn(name).body;
        expect(body).toMatch(/WHERE id = scene_id AND is_public IS TRUE/);
        expect(body).not.toMatch(/RAISE/i);
        expect(body).not.toMatch(/auth\.uid\(\)/i);
    });

    test('flush_telemetry caps the payload size inside the logged-out branch only, before its insert', () => {
        const body = migFn('flush_telemetry').body;
        const branchStart = body.search(/IF v_user_id IS NULL THEN/);
        const branchEnd = body.indexOf('RETURN;', branchStart);
        expect(branchStart).toBeGreaterThan(-1);
        expect(branchEnd).toBeGreaterThan(branchStart);
        expect(body.match(/16384/g)).toHaveLength(1);
        expect(body.match(/RAISE/gi)).toHaveLength(1);
        const cap = body.search(/IF octet_length\(payload::text\) > 16384 THEN\s+RAISE EXCEPTION/);
        const insert = body.indexOf('INSERT INTO public.telemetry_snapshots');
        expect(cap).toBeGreaterThan(branchStart);
        expect(insert).toBeGreaterThan(cap);
        expect(branchEnd).toBeGreaterThan(insert);
    });

    test('flush_telemetry logged-in branch is unchanged from the live definition', () => {
        const body = migFn('flush_telemetry').body;
        const branchStart = body.search(/IF v_user_id IS NULL THEN/);
        const afterBranch = body.slice(body.indexOf('END IF;', body.indexOf('RETURN;', branchStart)) + 'END IF;'.length);
        expect(sha256(collapse(afterBranch))).toBe(FLUSH_LOGGED_IN_BRANCH_SHA);
    });

    test('no rewritten body raises on a logged-out caller for category 4', () => {
        ['increment_scene_download', 'increment_scene_upvote', 'flush_telemetry'].forEach((name) => {
            expect(migFn(name).body).not.toMatch(/auth\.uid\(\) IS NULL THEN\s+RAISE/i);
        });
    });
});

describe('rollback: restores the live state', () => {
    const blocks = rawDefBlocks(RB);

    test('restores exactly the 8 rewritten functions and nothing else', () => {
        expect(RB_FUNCS.map((f) => f.name).sort()).toEqual(Object.keys(REWRITTEN).sort());
        expect(Object.keys(blocks).sort()).toEqual(Object.keys(REWRITTEN).sort());
    });

    test.each(Object.keys(REWRITTEN))('%s is restored from the saved live definition (sha256 match)', (name) => {
        expect(blocks[name]).toBeDefined();
        expect(sha256(blocks[name])).toBe(REWRITTEN[name].beforeSha);
    });

    const beforeImage = fs.existsSync(BEFORE_IMAGE_PATH) ? fs.readFileSync(BEFORE_IMAGE_PATH, 'utf8') : null;
    (beforeImage ? test : test.skip)('when the local before-image is present, every restored definition equals it', () => {
        const saved = rawDefBlocks(beforeImage);
        Object.keys(REWRITTEN).forEach((name) => {
            expect(saved[name]).toBeDefined();
            expect(blocks[name].replace(/\r\n/g, '\n')).toBe(saved[name].replace(/\r\n/g, '\n'));
        });
    });

    test('resets the search path on the 6 functions that had none', () => {
        expect(searchPathOps(RB_T.stmts, 'RESET').sort()).toEqual(SEARCH_PATH_FIXED.map(normSig).sort());
    });

    test('re-grants PUBLIC and anon on categories 1 and 3, PUBLIC and authenticated on category 2, and nothing else', () => {
        expect(RB_PRIVS.every((p) => p.kind === 'GRANT')).toBe(true);
        [...CAT1, ...CAT3].forEach((sig) => {
            const op = RB_PRIVS.find((p) => p.sig === normSig(sig));
            expect(op).toBeDefined();
            expect(op.roles).toEqual(['anon', 'public']);
        });
        CAT2.forEach((sig) => {
            const op = RB_PRIVS.find((p) => p.sig === normSig(sig));
            expect(op).toBeDefined();
            expect(op.roles).toEqual(['authenticated', 'public']);
        });
        expect(RB_PRIVS.map((p) => p.sig).sort()).toEqual([...CAT1, ...CAT2, ...CAT3].map(normSig).sort());
    });

    test('every function the migration revokes is re-granted by the rollback', () => {
        MIG_PRIVS.forEach((m) => expect(RB_PRIVS.some((r) => r.sig === m.sig)).toBe(true));
    });
});
