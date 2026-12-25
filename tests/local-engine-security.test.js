/**
 * @jest-environment jsdom
 */
/**
 * fix/security-must-fix Batch 2 (S3) - input handling in the local backup service (tools/local-engine.js).
 * Plan: docs/plans/fix-security-must-fix-pass2.md (Approach S3 items 1-4, Implementation Step 2, Test Plan).
 *
 * The repo-wide setup file (tests/setup.js) needs a window, so the suite runs under the repo's jsdom
 * environment and takes Node's http, Buffer and setImmediate explicitly. It starts the real HTTP server on an
 * ephemeral port with both command runners replaced by mocks, so no command is ever executed by this suite.
 *
 * What it pins:
 *  - exact-match origin and host allowlists, checked before any work (403, no cross-origin headers);
 *  - an allowed origin is echoed exactly with `Vary: Origin`; preflight cache is 10 minutes; never a wildcard;
 *  - restore input is validated (JSON only, 2 KB cap, strict backup-name pattern, file must be listed in the
 *    backups folder, target must be 'sandbox' or 'production') before any runner is called;
 *  - the restore command gets the file as its own argument and is spawned without a shell;
 *  - the shell-capable runner (needed for `npx`, a Windows .cmd) only ever receives literal or service-built
 *    arguments, and refuses any argument outside a strict character set;
 *  - error responses carry fixed sentences, never internal error text;
 *  - requiring the module neither listens nor creates a folder; start() listens on 127.0.0.1 only.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { EventEmitter } = require('events');
const { Buffer } = require('buffer');
const { setImmediate } = require('timers');

const ENGINE_PATH = path.join(__dirname, '..', 'tools', 'local-engine.js');
const SOURCE = fs.readFileSync(ENGINE_PATH, 'utf8');

// Requiring a script that listens at load time would bind port 4000 inside the test run, so the module is
// only loaded once it guards its start-up behind `require.main === module`.
const LISTENS_ONLY_WHEN_RUN_DIRECTLY = /require\.main\s*===\s*module/.test(SOURCE);
const engine = LISTENS_ONLY_WHEN_RUN_DIRECTLY ? require(ENGINE_PATH) : {};

const LIVE = 'https://neogleamz.github.io';
const GOOD_HOST = '127.0.0.1:4000';
const GOOD_DATA = 'data_2026-06-07T03-13-16-787Z.sql';
const GOOD_SCHEMA = 'schema_2026-06-07T03-13-16-787Z.sql';
const MISSING_BUT_VALID = 'data_2025-01-01T00-00-00-000Z.sql';
const SAFE_ARG = /^[A-Za-z0-9_./:=-]+$/;

const silentLogger = { log: () => {}, error: () => {}, warn: () => {} };
const allResponses = [];

function send(port, { method = 'GET', urlPath = '/ping', headers, body } = {}) {
    const finalHeaders = headers || { Host: GOOD_HOST, Origin: LIVE };
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: finalHeaders }, (res) => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { data += c; });
            res.on('end', () => {
                const out = { status: res.statusCode, headers: res.headers, body: data };
                allResponses.push(out);
                resolve(out);
            });
        });
        req.on('error', reject);
        if (body !== undefined) req.write(body);
        req.end();
    });
}

function restoreRequest(port, payload, extraHeaders = {}) {
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return send(port, {
        method: 'POST',
        urlPath: '/api/vault/sql-restore',
        headers: { Host: GOOD_HOST, Origin: LIVE, 'Content-Type': 'application/json', ...extraHeaders },
        body
    });
}

function expectNoCors(res) {
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-methods']).toBeUndefined();
    expect(res.headers['access-control-allow-headers']).toBeUndefined();
}

test('the module only listens when run directly (guarded by require.main === module)', () => {
    expect(LISTENS_ONLY_WHEN_RUN_DIRECTLY).toBe(true);
});

describe('pure helpers', () => {
    test('origin allowlist is an exact match on the three Hub origins', () => {
        expect(engine.ALLOWED_ORIGINS).toEqual([LIVE, 'http://127.0.0.1:5500', 'http://localhost:5500']);
        engine.ALLOWED_ORIGINS.forEach((o) => expect(engine.isAllowedOrigin(o)).toBe(true));
        [
            'https://neogleamz.github.io.evil.example',
            'https://evilneogleamz.github.io',
            'https://neogleamz.github.io/',
            'http://neogleamz.github.io',
            'https://NEOGLEAMZ.github.io',
            'https://neogleamz.github.io:443',
            'http://127.0.0.1:5501',
            'http://127.0.0.1',
            'http://localhost:55000',
            'http://localhost:4000',
            'null',
            '',
            ' https://neogleamz.github.io',
            undefined,
            null,
            [LIVE],
            42
        ].forEach((o) => expect(engine.isAllowedOrigin(o)).toBe(false));
    });

    test('host allowlist accepts only the service\'s own two addresses on port 4000', () => {
        expect(engine.isAllowedHost('127.0.0.1:4000')).toBe(true);
        expect(engine.isAllowedHost('localhost:4000')).toBe(true);
        ['127.0.0.1', 'localhost', '127.0.0.1:4001', 'evil.example:4000', '127.0.0.1:4000.evil.example',
            'LOCALHOST:4000', '[::1]:4000', '0.0.0.0:4000', '', undefined, null, ['127.0.0.1:4000']]
            .forEach((h) => expect(engine.isAllowedHost(h)).toBe(false));
    });

    test('backup names: the exact pattern the service writes is accepted', () => {
        expect(engine.isValidBackupName(GOOD_DATA)).toBe(true);
        expect(engine.isValidBackupName(GOOD_SCHEMA)).toBe(true);
        // Round trip: the names the service itself generates always pass its own check.
        const d = new Date(Date.UTC(2026, 11, 24, 9, 5, 7, 42));
        expect(engine.backupFileName('data', d)).toBe('data_2026-12-24T09-05-07-042Z.sql');
        expect(engine.backupFileName('schema', d)).toBe('schema_2026-12-24T09-05-07-042Z.sql');
        expect(engine.isValidBackupName(engine.backupFileName('data', new Date()))).toBe(true);
        expect(engine.isValidBackupName(engine.backupFileName('schema', new Date()))).toBe(true);
        expect(() => engine.backupFileName('other', d)).toThrow();
    });

    test('backup names: traversal, separators, quotes, shell metacharacters and other shapes are rejected', () => {
        const T = '2026-06-07T03-13-16-787Z';
        [
            '../x.sql', `../${GOOD_DATA}`, `a/${GOOD_DATA}`, 'a/b.sql', '..\\x.sql', `..\\${GOOD_DATA}`,
            `/etc/${GOOD_DATA}`, `C:\\${GOOD_DATA}`, `C:${GOOD_DATA}`,
            `data_${T}".sql`, `data_${T}'.sql`, `data_${T} .sql`, `data_ ${T}.sql`,
            `data_${T};.sql`, `data_${T}&calc.sql`, `data_${T}|x.sql`, `data_$(x)${T}.sql`, `data_\`x\`${T}.sql`,
            `${GOOD_DATA}\n`, `data_${T}\n.sql`, `${GOOD_DATA}\0`, `data_${T}.txt`, `data_${T}.SQL`,
            `data_${T}.sql.sql`, `backup_${T}.sql`, `Data_${T}.sql`, `data_${T}`, 'dump.sql', 'schema_dump.sql',
            `data_2026-06-07 03-13-16-787Z.sql`, `data_2026-06-07T03:13:16.787Z.sql`,
            'data_' + 'x'.repeat(300) + '.sql', '', null, undefined, 5, {}, [GOOD_DATA]
        ].forEach((n) => expect(engine.isValidBackupName(n)).toBe(false));
    });

    test('restore target must be exactly sandbox or production', () => {
        expect(engine.isAllowedTarget('sandbox')).toBe(true);
        expect(engine.isAllowedTarget('production')).toBe(true);
        ['SANDBOX', 'staging', ' sandbox', '', null, undefined, ['sandbox'], 1]
            .forEach((t) => expect(engine.isAllowedTarget(t)).toBe(false));
    });

    test('request parser: JSON only, 2 KB cap, strict shape', () => {
        expect(engine.MAX_BODY_BYTES).toBe(2048);
        const ok = (contentType, raw) => engine.parseRestoreRequest({ contentType, rawBody: raw });
        const good = JSON.stringify({ file: GOOD_DATA, target: 'sandbox' });

        expect(ok('application/json', good)).toEqual({ ok: true, file: GOOD_DATA, target: 'sandbox' });
        expect(ok('application/json; charset=utf-8', good).ok).toBe(true);

        expect(ok('text/plain', good)).toMatchObject({ ok: false, status: 415 });
        expect(ok(undefined, good)).toMatchObject({ ok: false, status: 415 });
        expect(ok('application/jsonp', good)).toMatchObject({ ok: false, status: 415 });
        expect(ok('application/x-www-form-urlencoded', good)).toMatchObject({ ok: false, status: 415 });

        const big = JSON.stringify({ file: GOOD_DATA, target: 'sandbox', pad: 'x'.repeat(3000) });
        expect(ok('application/json', big)).toMatchObject({ ok: false, status: 413 });

        expect(ok('application/json', '{not json')).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', '')).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', '[]')).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', 'null')).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', JSON.stringify({ file: GOOD_DATA }))).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', JSON.stringify({ file: GOOD_DATA, target: 'staging' }))).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', JSON.stringify({ file: 123, target: 'sandbox' }))).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', JSON.stringify({ file: [GOOD_DATA], target: 'sandbox' }))).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', JSON.stringify({ file: null, target: 'sandbox' }))).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', JSON.stringify({ file: '../x.sql', target: 'sandbox' }))).toMatchObject({ ok: false, status: 400 });
        expect(ok('application/json', JSON.stringify({ file: GOOD_DATA, target: 'sandbox', extra: 1 }))).toMatchObject({ ok: false, status: 400 });

        // Refusal texts are fixed sentences starting with ERROR: (the Hub terminal colours those red).
        const refusal = ok('application/json', JSON.stringify({ file: 'evil";x.sql', target: 'sandbox' }));
        expect(refusal.error).toMatch(/^ERROR: /);
        expect(refusal.error).not.toContain('evil');
    });

    test('resolveBackupPath returns a path inside the folder only for a listed, valid name', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-engine-resolve-'));
        try {
            fs.writeFileSync(path.join(dir, GOOD_DATA), '-- x\n');
            expect(engine.resolveBackupPath(dir, GOOD_DATA)).toBe(path.join(dir, GOOD_DATA));
            expect(engine.resolveBackupPath(dir, MISSING_BUT_VALID)).toBeNull();
            expect(engine.resolveBackupPath(dir, `../${GOOD_DATA}`)).toBeNull();
            expect(engine.resolveBackupPath(dir, 'dump.sql')).toBeNull();
            expect(engine.resolveBackupPath(path.join(dir, 'does-not-exist'), GOOD_DATA)).toBeNull();
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('preflight cache time is 10 minutes', () => {
        expect(engine.PREFLIGHT_MAX_AGE_SECONDS).toBe(600);
    });
});

describe('server (command runners mocked)', () => {
    let root;
    let dumpsDir;
    let server;
    let port;
    let runArgs;
    let runFixed;

    beforeAll(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-engine-srv-'));
        dumpsDir = path.join(root, 'dumps');
        fs.mkdirSync(dumpsDir);
        fs.writeFileSync(path.join(dumpsDir, GOOD_DATA), '-- data\n');
        fs.writeFileSync(path.join(dumpsDir, GOOD_SCHEMA), '-- schema\n');
        fs.writeFileSync(path.join(dumpsDir, 'dump.sql'), '-- legacy\n');
        fs.writeFileSync(path.join(dumpsDir, 'data_evil&calc.sql'), '-- junk\n');
    });

    afterAll(() => {
        fs.rmSync(root, { recursive: true, force: true });
        // No response, allowed or refused, ever carried a wildcard origin.
        expect(allResponses.length).toBeGreaterThan(0);
        allResponses.forEach((r) => expect(r.headers['access-control-allow-origin']).not.toBe('*'));
    });

    beforeEach(async () => {
        runArgs = jest.fn(async () => {});
        runFixed = jest.fn(async (args, opts) => {
            // Behave like `supabase db dump -f <file>`: write the file the service asked for.
            const i = args.indexOf('-f');
            if (i >= 0) {
                const target = path.join(opts.cwd, args[i + 1]);
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, '-- dumped\n');
            }
        });
        server = engine.createEngineServer({ dumpsDir, repoRoot: root, runArgs, runFixed, logger: silentLogger });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        port = server.address().port;
    });

    afterEach(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    test.each([
        ['a foreign origin', { Host: GOOD_HOST, Origin: 'https://evil.example' }],
        ['a look-alike origin', { Host: GOOD_HOST, Origin: 'https://neogleamz.github.io.evil.example' }],
        ['a missing origin', { Host: GOOD_HOST }],
        ['the literal null origin', { Host: GOOD_HOST, Origin: 'null' }],
        ['a bad host header', { Host: 'evil.example:4000', Origin: LIVE }],
        ['a host on another port', { Host: '127.0.0.1:4001', Origin: LIVE }]
    ])('%s gets 403 with no cross-origin headers on every route, and no runner is called', async (_label, headers) => {
        const routes = [
            ['GET', '/ping'],
            ['GET', '/api/vault/sql-backups'],
            ['POST', '/api/vault/sql-backup'],
            ['POST', '/api/sandbox/backup-and-start'],
            ['OPTIONS', '/api/vault/sql-restore']
        ];
        for (const [method, urlPath] of routes) {
            const res = await send(port, { method, urlPath, headers });
            expect(res.status).toBe(403);
            expectNoCors(res);
        }
        const restore = await send(port, {
            method: 'POST',
            urlPath: '/api/vault/sql-restore',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ file: GOOD_DATA, target: 'sandbox' })
        });
        expect(restore.status).toBe(403);
        expectNoCors(restore);
        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).not.toHaveBeenCalled();
    });

    test.each(['https://neogleamz.github.io', 'http://127.0.0.1:5500', 'http://localhost:5500'])(
        'allowed origin %s gets its exact origin echoed with Vary: Origin',
        async (origin) => {
            const res = await send(port, { headers: { Host: GOOD_HOST, Origin: origin } });
            expect(res.status).toBe(200);
            expect(res.headers['access-control-allow-origin']).toBe(origin);
            expect(res.headers.vary).toMatch(/\bOrigin\b/);
            expect(JSON.parse(res.body)).toEqual({ status: 'online', port: 4000 });
        }
    );

    test('localhost:4000 is an accepted host', async () => {
        const res = await send(port, { headers: { Host: 'localhost:4000', Origin: LIVE } });
        expect(res.status).toBe(200);
    });

    test('preflight from an allowed origin: 204, exact origin, Vary, 10-minute cache', async () => {
        const res = await send(port, {
            method: 'OPTIONS',
            urlPath: '/api/vault/sql-restore',
            headers: { Host: GOOD_HOST, Origin: 'http://127.0.0.1:5500', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
        });
        expect(res.status).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5500');
        expect(res.headers.vary).toMatch(/\bOrigin\b/);
        expect(res.headers['access-control-max-age']).toBe('600');
        expect(res.headers['access-control-allow-methods']).toMatch(/POST/);
        expect(res.headers['access-control-allow-headers']).toMatch(/Content-Type/i);
        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).not.toHaveBeenCalled();
    });

    test('the backup list only offers names the service would accept', async () => {
        const res = await send(port, { urlPath: '/api/vault/sql-backups' });
        expect(res.status).toBe(200);
        expect(res.headers['access-control-allow-origin']).toBe(LIVE);
        expect(JSON.parse(res.body).backups.sort()).toEqual([GOOD_DATA, GOOD_SCHEMA].sort());
    });

    test('the backup list reports a fixed error when the folder cannot be read', async () => {
        const broken = engine.createEngineServer({ dumpsDir: path.join(root, 'nope'), repoRoot: root, runArgs, runFixed, logger: silentLogger });
        await new Promise((resolve) => broken.listen(0, '127.0.0.1', resolve));
        try {
            const res = await send(broken.address().port, { urlPath: '/api/vault/sql-backups' });
            expect(res.status).toBe(500);
            const body = JSON.parse(res.body);
            expect(body.error).toBe('Backup folder could not be read.');
            expect(res.body).not.toMatch(/ENOENT|nope/);
        } finally {
            await new Promise((resolve) => broken.close(resolve));
        }
    });

    test.each([
        ['a traversal name', { file: `../${GOOD_DATA}`, target: 'sandbox' }, 400],
        ['a quoted name', { file: `data_2026-06-07T03-13-16-787Z".sql`, target: 'sandbox' }, 400],
        ['a name with shell characters', { file: 'data_x & calc.sql', target: 'sandbox' }, 400],
        ['a listed name outside the pattern', { file: 'data_evil&calc.sql', target: 'sandbox' }, 400],
        ['a legacy name outside the pattern', { file: 'dump.sql', target: 'sandbox' }, 400],
        ['an unknown target', { file: GOOD_DATA, target: 'staging' }, 400],
        ['a missing target', { file: GOOD_DATA }, 400],
        ['a non-string file', { file: 7, target: 'sandbox' }, 400],
        ['a valid-looking name that is not in the folder', { file: MISSING_BUT_VALID, target: 'sandbox' }, 404]
    ])('restore with %s gets an ERROR: line and no runner call', async (_label, payload, status) => {
        const res = await restoreRequest(port, payload);
        expect(res.status).toBe(status);
        expect(res.headers['access-control-allow-origin']).toBe(LIVE);
        expect(res.body).toMatch(/^ERROR: /);
        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).not.toHaveBeenCalled();
    });

    test('restore with bad JSON, wrong content type or an oversize body is refused before any runner', async () => {
        const badJson = await restoreRequest(port, '{"file":');
        expect(badJson.status).toBe(400);
        expect(badJson.body).toMatch(/^ERROR: /);

        const wrongType = await send(port, {
            method: 'POST',
            urlPath: '/api/vault/sql-restore',
            headers: { Host: GOOD_HOST, Origin: LIVE, 'Content-Type': 'text/plain' },
            body: JSON.stringify({ file: GOOD_DATA, target: 'sandbox' })
        });
        expect(wrongType.status).toBe(415);
        expect(wrongType.body).toMatch(/^ERROR: /);

        const pad = 'x'.repeat(3000);
        const oversizeChunked = await restoreRequest(port, JSON.stringify({ file: GOOD_DATA, target: 'sandbox', pad }));
        expect(oversizeChunked.status).toBe(413);
        expect(oversizeChunked.body).toMatch(/^ERROR: /);

        const bigBody = JSON.stringify({ file: GOOD_DATA, target: 'sandbox', pad });
        const oversizeDeclared = await restoreRequest(port, bigBody, { 'Content-Length': Buffer.byteLength(bigBody) });
        expect(oversizeDeclared.status).toBe(413);

        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).not.toHaveBeenCalled();
    });

    test('a valid sandbox restore passes the file as its own argument to the no-shell runner', async () => {
        const res = await restoreRequest(port, { file: GOOD_DATA, target: 'sandbox' });
        expect(res.status).toBe(200);
        expect(res.headers['access-control-allow-origin']).toBe(LIVE);
        expect(res.body).toContain('SQL RESTORE SUCCESSFUL');
        expect(runFixed).not.toHaveBeenCalled();
        expect(runArgs).toHaveBeenCalledTimes(1);

        const [program, args] = runArgs.mock.calls[0];
        expect(program).toBe('docker');
        expect(Array.isArray(args)).toBe(true);
        expect(args).toContain(`/dumps/${GOOD_DATA}`);
        expect(args[args.indexOf('-f') + 1]).toBe(`/dumps/${GOOD_DATA}`);
        expect(args).toContain(`${dumpsDir}:/dumps`);
        args.forEach((a) => {
            expect(typeof a).toBe('string');
            expect(a).not.toMatch(/["'`]/);
        });
        ['-c', '/c', '/d', '/s', '/k'].forEach((flag) => expect(args).not.toContain(flag));
        ['cmd', 'cmd.exe', 'sh', 'bash', 'powershell', 'pwsh'].forEach((sh) => expect(program).not.toBe(sh));
    });

    test('a production restore runs nothing and reports that live restore is blocked', async () => {
        const res = await restoreRequest(port, { file: GOOD_DATA, target: 'production' });
        expect(res.status).toBe(200);
        expect(res.body).toMatch(/ERROR: /);
        expect(res.body).not.toContain('SQL RESTORE SUCCESSFUL');
        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).not.toHaveBeenCalled();
    });

    test('a failed restore streams a fixed ERROR line, never the internal error text', async () => {
        runArgs.mockImplementationOnce(async () => { throw new Error('INTERNAL-DETAIL C:\\secret\\path'); });
        const res = await restoreRequest(port, { file: GOOD_DATA, target: 'sandbox' });
        expect(res.body).toMatch(/ERROR: /);
        expect(res.body).not.toContain('INTERNAL-DETAIL');
        expect(res.body).not.toContain('secret');
    });

    test('FULL SQL BACKUP runs only service-built, safe-character arguments and writes pattern names', async () => {
        const res = await send(port, { method: 'POST', urlPath: '/api/vault/sql-backup' });
        expect(res.status).toBe(200);
        expect(res.headers['access-control-allow-origin']).toBe(LIVE);
        expect(res.body).toContain('SQL BACKUP SUCCESSFUL');
        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).toHaveBeenCalledTimes(2);
        runFixed.mock.calls.forEach(([args, opts]) => {
            expect(opts.cwd).toBe(root);
            args.forEach((a) => expect(a).toMatch(SAFE_ARG));
            const f = args[args.indexOf('-f') + 1];
            expect(engine.isValidBackupName(path.basename(f))).toBe(true);
        });
        const dataArg = runFixed.mock.calls[1][0];
        expect(dataArg).toContain('--data-only');
        const written = fs.readFileSync(path.join(root, dataArg[dataArg.indexOf('-f') + 1]), 'utf8');
        expect(written.startsWith("SET session_replication_role = 'replica';")).toBe(true);
    });

    test('a failed backup streams a fixed ERROR line, never the internal error text', async () => {
        runFixed.mockImplementationOnce(async () => { throw new Error('INTERNAL-DETAIL C:\\secret\\path'); });
        const res = await send(port, { method: 'POST', urlPath: '/api/vault/sql-backup' });
        expect(res.body).toMatch(/ERROR: /);
        expect(res.body).not.toContain('INTERNAL-DETAIL');
    });

    test('DUMP & START SANDBOX passes only literal safe-character arguments to the shell-capable runner', async () => {
        const res = await send(port, { method: 'POST', urlPath: '/api/sandbox/backup-and-start' });
        expect(res.status).toBe(200);
        expect(res.body).toContain('SANDBOX READY');
        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).toHaveBeenCalled();
        runFixed.mock.calls.forEach(([args, opts]) => {
            expect(opts.cwd).toBe(root);
            args.forEach((a) => expect(a).toMatch(SAFE_ARG));
        });
        expect(runFixed.mock.calls.map(([a]) => a.join(' '))).toContain('supabase start');
    });

    test('an unknown route from an allowed origin gets 404', async () => {
        const res = await send(port, { urlPath: '/api/sandbox/status' });
        expect(res.status).toBe(404);
        expect(runArgs).not.toHaveBeenCalled();
        expect(runFixed).not.toHaveBeenCalled();
    });
});

describe('real command runners (child_process mocked)', () => {
    function loadWithSpawnMock() {
        if (!LISTENS_ONLY_WHEN_RUN_DIRECTLY) throw new Error('module listens at load time');
        const spawnMock = jest.fn(() => {
            const proc = new EventEmitter();
            proc.stdout = new EventEmitter();
            proc.stderr = new EventEmitter();
            setImmediate(() => proc.emit('close', 0));
            return proc;
        });
        let eng;
        jest.isolateModules(() => {
            jest.doMock('child_process', () => ({ spawn: spawnMock }));
            eng = require(ENGINE_PATH);
        });
        jest.dontMock('child_process');
        return { eng, spawnMock };
    }

    test('runArgs spawns the program with an argument array and no shell', async () => {
        const { eng, spawnMock } = loadWithSpawnMock();
        await eng.runArgs('docker', ['run', '--rm', '-f', `/dumps/${GOOD_DATA}`], { cwd: os.tmpdir(), onOutput: () => {} });
        expect(spawnMock).toHaveBeenCalledTimes(1);
        const [program, args, opts] = spawnMock.mock.calls[0];
        expect(program).toBe('docker');
        expect(args).toEqual(['run', '--rm', '-f', `/dumps/${GOOD_DATA}`]);
        expect(opts.shell).toBe(false);
    });

    test('runArgs refuses programs outside its allowlist and non-array arguments', async () => {
        const { eng, spawnMock } = loadWithSpawnMock();
        await expect(eng.runArgs('cmd', ['/c', 'dir'], {})).rejects.toThrow();
        await expect(eng.runArgs('docker', 'run --rm', {})).rejects.toThrow();
        await expect(eng.runArgs('docker', ['run', 5], {})).rejects.toThrow();
        expect(spawnMock).not.toHaveBeenCalled();
    });

    test('runFixedCommand refuses any argument outside the strict character set before spawning', async () => {
        const { eng, spawnMock } = loadWithSpawnMock();
        const bad = [['supabase', 'a&b'], ['supabase', 'a b'], ['supabase', 'a;b'], ['supabase', 'a|b'], ['supabase', '$(x)'],
            ['supabase', '`x`'], ['supabase', '"x"'], ['supabase', "'x'"], ['supabase', 'a\nb'], ['supabase', '%PATH%'],
            ['supabase', 'a^b'], ['supabase', 'a>b'], ['supabase', 'a<b'], ['supabase', ''], [], 'supabase start', [5]];
        for (const args of bad) {
            await expect(eng.runFixedCommand(args, {})).rejects.toThrow();
        }
        expect(spawnMock).not.toHaveBeenCalled();
    });

    test('runFixedCommand runs npx with the literal array (shell needed for the Windows npx.cmd launcher)', async () => {
        const { eng, spawnMock } = loadWithSpawnMock();
        await eng.runFixedCommand(['supabase', 'db', 'dump', '-f', 'supabase/dumps/x.sql'], { cwd: os.tmpdir(), onOutput: () => {} });
        const [program, args] = spawnMock.mock.calls[0];
        expect(program).toBe('npx');
        expect(args).toEqual(['supabase', 'db', 'dump', '-f', 'supabase/dumps/x.sql']);
    });
});

describe('module shape and source checks', () => {
    test('requiring the module neither starts a server nor creates a folder', () => {
        if (!LISTENS_ONLY_WHEN_RUN_DIRECTLY) throw new Error('module listens at load time');
        const listenSpy = jest.spyOn(http.Server.prototype, 'listen');
        const mkdirSpy = jest.spyOn(fs, 'mkdirSync');
        try {
            jest.isolateModules(() => { require(ENGINE_PATH); });
            expect(listenSpy).not.toHaveBeenCalled();
            expect(mkdirSpy).not.toHaveBeenCalled();
        } finally {
            listenSpy.mockRestore();
            mkdirSpy.mockRestore();
        }
    });

    test('start() creates the backups folder and listens on 127.0.0.1 only', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neo-engine-start-'));
        const dumps = path.join(dir, 'dumps');
        const srv = engine.start({ port: 0, dumpsDir: dumps, repoRoot: dir, logger: silentLogger });
        try {
            await new Promise((resolve) => (srv.listening ? resolve() : srv.once('listening', resolve)));
            expect(srv.address().address).toBe('127.0.0.1');
            expect(fs.existsSync(dumps)).toBe(true);
        } finally {
            await new Promise((resolve) => srv.close(resolve));
            fs.rmSync(dir, { recursive: true, force: true });
        }
        expect(SOURCE).toMatch(/\.listen\(\s*port\s*,\s*LISTEN_HOST/);
        expect(SOURCE).toMatch(/const LISTEN_HOST = '127\.0\.0\.1';/);
    });

    test('no wildcard cross-origin value appears anywhere in the script', () => {
        expect(SOURCE).not.toMatch(/Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*['"]/i);
    });

    test('the shell-capable runner is only ever handed literal or service-built argument arrays', () => {
        // Direct calls to the real shell-capable runner: only its definition and the default wiring.
        const direct = [...SOURCE.matchAll(/\brunFixedCommand\b/g)].length;
        const defined = /async function runFixedCommand\(/.test(SOURCE) || /function runFixedCommand\(/.test(SOURCE);
        expect(defined).toBe(true);
        expect(SOURCE).toMatch(/runFixed\s*=\s*options\.runFixed\s*\|\|\s*runFixedCommand/);
        // definition + default wiring + export entry
        expect(direct).toBeLessThanOrEqual(3);

        // Every call through the injected runner passes an inline array literal.
        const SERVICE_BUILT = ['schemaArg', 'dataArg'];
        const calls = [...SOURCE.matchAll(/\brunFixed\s*\(/g)];
        expect(calls.length).toBeGreaterThanOrEqual(5);
        calls.forEach((m) => {
            const rest = SOURCE.slice(m.index + m[0].length);
            expect(rest.startsWith('[')).toBe(true);
            const inner = rest.slice(1, rest.indexOf(']'));
            inner.split(',').map((t) => t.trim()).filter(Boolean).forEach((token) => {
                const literal = /^'[A-Za-z0-9_./:=-]+'$/.test(token);
                const built = SERVICE_BUILT.includes(token);
                if (!literal && !built) throw new Error(`runFixed receives a non-literal argument: ${token}`);
            });
        });
        // The two service-built values come only from the service's own timestamped backup names.
        SERVICE_BUILT.forEach((id) => {
            const decl = new RegExp(`const ${id} = toCommandPath\\(repoRoot, path\\.join\\(dumpsDir, backupFileName\\('(schema|data)', now\\)\\)\\);`);
            expect(SOURCE).toMatch(decl);
        });
    });

    test('the restore command never reaches a shell-capable spawn', () => {
        expect(SOURCE).toMatch(/spawn\(program, args, \{[^}]*shell: false/);
        // Exactly one spawn with shell: true, inside the literal-array runner.
        expect([...SOURCE.matchAll(/shell: true/g)].length).toBe(1);
        const fixedBody = SOURCE.slice(SOURCE.indexOf('function runFixedCommand('), SOURCE.indexOf('function runArgs('));
        expect(fixedBody).toContain('shell: true');
    });
});
