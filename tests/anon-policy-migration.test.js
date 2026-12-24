/**
 * chore/backend-security-hardening Batch 1 (Group B) - static guards for the anonymous-policy migration
 * and its rollback file. The SQL is never executed here; the test reads both files as text, strips SQL
 * comments, splits statements and checks the structural rules from the plan:
 * docs/plans/chore-backend-security-hardening-pass1.md (Test Plan + Database Changes, decisions V and 1-6).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MIG_DIR = path.join(ROOT, 'supabase', 'migrations');
const SUFFIX = '_harden_remaining_anon_policies.sql';
const ROLLBACK_PATH = path.join(ROOT, 'docs', 'plans', 'chore-backend-security-hardening_ROLLBACK.sql');

const VIEWS = ['view_crash_aggregates', 'view_telemetry_errors_aggregates'];

/** Original live policies the plan drops (and the rollback must recreate), keyed "table|name". */
const DROPPED_ORIGINALS = [
    'feature_flags|Admins can manage feature flags',
    'discovered_devices_telemetry|Allow public inserts to telemetry',
    'remote_debug_logs|Anyone can insert logs',
    'telemetry_errors|Enable anon insert for telemetry_errors',
    'telemetry_errors|allow_all_insert_telemetry_errors',
    'crash_telemetry|Allow anonymous telemetry inserts',
    'telemetry_snapshots|Enable anon insert for telemetry_snapshots',
    'telemetry_snapshots|Enable insert for authenticated users',
];

/** New policies the migration creates (and the rollback must drop). */
const NEW_POLICIES = [
    'feature_flags|feature_flags_admin_manage',
    'discovered_devices_telemetry|discovered_devices_telemetry_insert_clients',
    'remote_debug_logs|remote_debug_logs_insert_clients',
    'telemetry_errors|telemetry_errors_insert_clients',
];

/** Live policies that must survive untouched (the consolidation keeps them on purpose). */
const MUST_KEEP = [
    'Anyone can view feature flags',
    'Enable anon insert for crash_telemetry',
    'Users can insert their own crash reports',
    'Enable insert for authenticated users and anon',
    'Admins can view and manage crash reports',
    'Admins can view and manage telemetry errors',
    'Only admins can select telemetry',
];

const CONSTRAINTS = [
    'telemetry_errors|ck_telemetry_errors_size',
    'remote_debug_logs|ck_remote_debug_logs_size',
    'discovered_devices_telemetry|ck_discovered_devices_telemetry_size',
    'crash_telemetry|ck_crash_telemetry_size',
    'telemetry_snapshots|ck_telemetry_snapshots_size',
];

function findMigration() {
    const hits = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith(SUFFIX));
    return hits.length === 1 ? path.join(MIG_DIR, hits[0]) : null;
}

/** Remove `-- ...` line comments (the files contain no string literal with `--`). */
function stripComments(sql) {
    return sql.replace(/--[^\n]*/g, '');
}

/** Statements in order, whitespace-collapsed. */
function statements(sql) {
    return stripComments(sql)
        .split(';')
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
}

/** Strip optional quotes / `public.` schema prefix from an identifier. */
function bare(id) {
    return id.replace(/"/g, '').replace(/^public\./i, '');
}

const POLICY_RE = /^(CREATE|DROP) POLICY (?:IF EXISTS )?"([^"]+)" ON ((?:"?public"?\.)?"?\w+"?)/i;

function policyOps(stmts) {
    const ops = [];
    stmts.forEach((s, idx) => {
        const m = s.match(POLICY_RE);
        if (m) ops.push({ kind: m[1].toUpperCase(), name: m[2], table: bare(m[3]), idx, text: s });
    });
    return ops;
}

const migPath = findMigration();
const MIG = migPath ? fs.readFileSync(migPath, 'utf8') : '';
const RB = fs.existsSync(ROLLBACK_PATH) ? fs.readFileSync(ROLLBACK_PATH, 'utf8') : '';
const MIG_STMTS = statements(MIG);
const RB_STMTS = statements(RB);
const MIG_POLICIES = policyOps(MIG_STMTS);
const RB_POLICIES = policyOps(RB_STMTS);

describe('anonymous-policy hardening migration: files exist', () => {
    test('exactly one migration file ends with the planned suffix, newer than 20261223071428 and uniquely stamped', () => {
        expect(migPath).not.toBeNull();
        const stamp = path.basename(migPath).slice(0, 14);
        expect(/^\d{14}$/.test(stamp)).toBe(true);
        expect(stamp > '20261223071428').toBe(true);
        // Later batches add newer migrations, so only require that no other file shares this stamp.
        const others = fs.readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && !f.endsWith(SUFFIX));
        others.forEach((f) => expect(f.slice(0, 14)).not.toBe(stamp));
    });

    test('the rollback file exists', () => {
        expect(RB.length).toBeGreaterThan(0);
    });
});

describe.each([
    ['migration', () => MIG_STMTS],
    ['rollback', () => RB_STMTS],
])('%s: one transaction and no destructive statements', (_label, getStmts) => {
    test('exactly one BEGIN (first) and one COMMIT (last)', () => {
        const stmts = getStmts();
        expect(stmts.filter((s) => /^BEGIN$/i.test(s))).toHaveLength(1);
        expect(stmts.filter((s) => /^COMMIT$/i.test(s))).toHaveLength(1);
        expect(stmts[0]).toMatch(/^BEGIN$/i);
        expect(stmts[stmts.length - 1]).toMatch(/^COMMIT$/i);
    });

    test('no DROP TABLE, TRUNCATE statement, DELETE FROM, UPDATE or INSERT data writes', () => {
        getStmts().forEach((s) => {
            expect(s).not.toMatch(/\bDROP TABLE\b/i);
            expect(s).not.toMatch(/^TRUNCATE\b/i);
            expect(s).not.toMatch(/\bDELETE FROM\b/i);
            expect(s).not.toMatch(/^(UPDATE|INSERT INTO)\b/i);
            expect(s).not.toMatch(/\bDROP VIEW\b/i);
        });
    });
});

describe('migration: policies', () => {
    test('every CREATE POLICY is preceded by DROP POLICY IF EXISTS of the same name on the same table', () => {
        const creates = MIG_POLICIES.filter((p) => p.kind === 'CREATE');
        expect(creates.length).toBeGreaterThan(0);
        creates.forEach((c) => {
            const drop = MIG_POLICIES.find((p) => p.kind === 'DROP' && p.name === c.name && p.table === c.table && p.idx < c.idx);
            expect(drop).toBeDefined();
            expect(drop.text).toMatch(/^DROP POLICY IF EXISTS /i);
        });
    });

    test('every DROP POLICY uses IF EXISTS', () => {
        MIG_POLICIES.filter((p) => p.kind === 'DROP').forEach((d) => expect(d.text).toMatch(/^DROP POLICY IF EXISTS /i));
    });

    test('no new policy is granted TO public; every new policy names its roles explicitly', () => {
        MIG_POLICIES.filter((p) => p.kind === 'CREATE').forEach((c) => {
            expect(c.text).not.toMatch(/\bTO "?public"?\b/i);
            expect(c.text).toMatch(/\bFOR (?:ALL|SELECT|INSERT|UPDATE|DELETE) TO "?(anon|authenticated)"?/i);
        });
    });

    test('creates exactly the planned new policies with the planned roles', () => {
        const created = MIG_POLICIES.filter((p) => p.kind === 'CREATE').map((p) => `${p.table}|${p.name}`).sort();
        expect(created).toEqual([...NEW_POLICIES].sort());
        const admin = MIG_POLICIES.find((p) => p.kind === 'CREATE' && p.name === 'feature_flags_admin_manage');
        expect(admin.text).toMatch(/FOR ALL TO authenticated USING/i);
        expect(admin.text).toMatch(/'admin'::user_role/);
        MIG_POLICIES.filter((p) => p.kind === 'CREATE' && p.name.endsWith('_insert_clients')).forEach((p) => {
            expect(p.text).toMatch(/FOR INSERT TO anon, authenticated WITH CHECK \(true\)$/i);
        });
    });

    test('drops every planned original policy (so no looser duplicate survives)', () => {
        const dropped = MIG_POLICIES.filter((p) => p.kind === 'DROP').map((p) => `${p.table}|${p.name}`);
        DROPPED_ORIGINALS.forEach((key) => expect(dropped).toContain(key));
    });

    test('never touches daemon_status or the policies the plan keeps', () => {
        expect(stripComments(MIG)).not.toMatch(/daemon_status/i);
        MIG_POLICIES.forEach((p) => expect(MUST_KEEP).not.toContain(p.name));
    });
});

describe('migration: telemetry views', () => {
    test.each(VIEWS)('%s gets security_invoker = true, REVOKE ALL from anon, write privileges revoked from authenticated', (view) => {
        const stmts = MIG_STMTS;
        expect(stmts.some((s) => new RegExp(`^ALTER VIEW (?:public\\.)?${view} SET \\(security_invoker = true\\)$`, 'i').test(s))).toBe(true);
        expect(stmts.some((s) => new RegExp(`^REVOKE ALL ON (?:TABLE )?(?:public\\.)?${view} FROM anon$`, 'i').test(s))).toBe(true);
        const authRevoke = stmts.find((s) => new RegExp(`^REVOKE .* ON (?:TABLE )?(?:public\\.)?${view} FROM authenticated$`, 'i').test(s));
        expect(authRevoke).toBeDefined();
        ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'].forEach((priv) => expect(authRevoke).toMatch(new RegExp(`\\b${priv}\\b`)));
        expect(authRevoke).not.toMatch(/\bSELECT\b/i);
        expect(authRevoke).not.toMatch(/\bREVOKE ALL\b/i);
    });

    test('no view is granted anything in the migration', () => {
        MIG_STMTS.forEach((s) => expect(s).not.toMatch(/^GRANT\b/i));
    });
});

describe('migration: size constraints', () => {
    test.each(CONSTRAINTS)('%s is added NOT VALID, then validated later', (key) => {
        const [table, name] = key.split('|');
        const addIdx = MIG_STMTS.findIndex((s) => new RegExp(`^ALTER TABLE (?:public\\.)?${table} ADD CONSTRAINT ${name} CHECK \\(.*\\) NOT VALID$`, 'i').test(s));
        expect(addIdx).toBeGreaterThan(-1);
        const valIdx = MIG_STMTS.findIndex((s) => new RegExp(`^ALTER TABLE (?:public\\.)?${table} VALIDATE CONSTRAINT ${name}$`, 'i').test(s));
        expect(valIdx).toBeGreaterThan(addIdx);
        const dropIdx = MIG_STMTS.findIndex((s) => new RegExp(`^ALTER TABLE (?:public\\.)?${table} DROP CONSTRAINT IF EXISTS ${name}$`, 'i').test(s));
        expect(dropIdx).toBeGreaterThan(-1);
        expect(dropIdx).toBeLessThan(addIdx);
    });

    test('every ADD CONSTRAINT has a matching VALIDATE CONSTRAINT after it', () => {
        const adds = MIG_STMTS.map((s, i) => ({ m: s.match(/ADD CONSTRAINT (\w+)/i), i })).filter((x) => x.m);
        expect(adds.length).toBe(CONSTRAINTS.length);
        adds.forEach(({ m, i }) => {
            const v = MIG_STMTS.findIndex((s, j) => j > i && new RegExp(`VALIDATE CONSTRAINT ${m[1]}$`, 'i').test(s));
            expect(v).toBeGreaterThan(i);
        });
    });

    test('every column cap is null-safe and JSON columns are measured with octet_length(col::text)', () => {
        const adds = MIG_STMTS.filter((s) => /ADD CONSTRAINT/i.test(s));
        adds.forEach((s) => {
            const lengthCalls = s.match(/(char_length|octet_length)\(\w+(::text)?\)/gi) || [];
            expect(lengthCalls.length).toBeGreaterThan(0);
            lengthCalls.forEach((call) => {
                const col = call.match(/\((\w+)/)[1];
                expect(s).toMatch(new RegExp(`\\(${col} IS NULL OR `));
            });
        });
        const jsonCols = ['raw_context', 'data', 'device_info', 'breadcrumbs', 'environment_state', 'metadata'];
        jsonCols.forEach((col) => expect(stripComments(MIG)).toMatch(new RegExp(`octet_length\\(${col}::text\\)`)));
        expect(stripComments(MIG)).toMatch(/rssi BETWEEN -128 AND 127/);
    });
});

describe('rollback: inverse of every change', () => {
    test('every original policy the migration drops is recreated in the rollback', () => {
        DROPPED_ORIGINALS.forEach((key) => {
            const [table, name] = key.split('|');
            const rec = RB_POLICIES.find((p) => p.kind === 'CREATE' && p.name === name && p.table === table);
            expect(rec).toBeDefined();
            const drop = RB_POLICIES.find((p) => p.kind === 'DROP' && p.name === name && p.table === table && p.idx < rec.idx);
            expect(drop).toBeDefined();
        });
    });

    test('every policy the migration creates is dropped in the rollback', () => {
        MIG_POLICIES.filter((p) => p.kind === 'CREATE').forEach((c) => {
            expect(RB_POLICIES.some((p) => p.kind === 'DROP' && p.name === c.name && p.table === c.table)).toBe(true);
        });
    });

    test('every policy the migration drops (that it does not recreate) is recreated in the rollback', () => {
        const createdInMig = new Set(MIG_POLICIES.filter((p) => p.kind === 'CREATE').map((p) => `${p.table}|${p.name}`));
        MIG_POLICIES.filter((p) => p.kind === 'DROP' && !createdInMig.has(`${p.table}|${p.name}`)).forEach((d) => {
            expect(RB_POLICIES.some((p) => p.kind === 'CREATE' && p.name === d.name && p.table === d.table)).toBe(true);
        });
    });

    test('rollback recreates the originals with their live roles', () => {
        const roleOf = (name) => {
            const p = RB_POLICIES.find((x) => x.kind === 'CREATE' && x.name === name);
            return p.text.match(/\bFOR (?:ALL|SELECT|INSERT|UPDATE|DELETE) TO (\w+(?:, \w+)*)/i)[1];
        };
        expect(roleOf('Admins can manage feature flags')).toBe('public');
        expect(roleOf('Allow public inserts to telemetry')).toBe('public');
        expect(roleOf('Anyone can insert logs')).toBe('public');
        expect(roleOf('Enable anon insert for telemetry_errors')).toBe('anon');
        expect(roleOf('allow_all_insert_telemetry_errors')).toBe('public');
        expect(roleOf('Allow anonymous telemetry inserts')).toBe('anon');
        expect(roleOf('Enable anon insert for telemetry_snapshots')).toBe('anon');
        expect(roleOf('Enable insert for authenticated users')).toBe('authenticated');
    });

    test('rollback recreates the feature_flags admin policy with the same USING expression as the migration', () => {
        const usingOf = (stmts) => {
            const s = stmts.find((x) => /^CREATE POLICY "(feature_flags_admin_manage|Admins can manage feature flags)"/i.test(x));
            return s.slice(s.search(/USING/i));
        };
        expect(usingOf(RB_STMTS)).toBe(usingOf(MIG_STMTS));
    });

    test.each(CONSTRAINTS)('constraint %s is dropped in the rollback', (key) => {
        const [table, name] = key.split('|');
        expect(RB_STMTS.some((s) => new RegExp(`^ALTER TABLE (?:public\\.)?${table} DROP CONSTRAINT IF EXISTS ${name}$`, 'i').test(s))).toBe(true);
    });

    test.each(VIEWS)('view %s: option reset and grants restored to anon and authenticated', (view) => {
        expect(RB_STMTS.some((s) => new RegExp(`^ALTER VIEW (?:public\\.)?${view} RESET \\(security_invoker\\)$`, 'i').test(s))).toBe(true);
        expect(RB_STMTS.some((s) => new RegExp(`^GRANT ALL ON (?:TABLE )?(?:public\\.)?${view} TO anon, authenticated$`, 'i').test(s))).toBe(true);
    });

    test('rollback never touches daemon_status', () => {
        expect(stripComments(RB)).not.toMatch(/daemon_status/i);
    });
});
