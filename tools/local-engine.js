/**
 * Neogleamz local engine: a small HTTP service on 127.0.0.1:4000 that the Hub's NEXUZ -> BRAINZ panel uses
 * for FULL SQL BACKUP, the backup list, sandbox restore and DUMP & START SANDBOX.
 * Started by START_NEO_ENGINE.bat (`node tools/local-engine.js`).
 *
 * Request handling (see tests/local-engine-security.test.js):
 *  - Every request must carry an Origin from ALLOWED_ORIGINS and a Host from ALLOWED_HOSTS (exact match),
 *    otherwise it gets 403 with no cross-origin headers before any work starts. Allowed requests get their
 *    exact origin echoed back with `Vary: Origin`.
 *  - Restore input is validated before anything runs: JSON only, at most MAX_BODY_BYTES, the file name must
 *    match the exact name pattern this service writes and be listed in the backups folder, and the target
 *    must be 'sandbox' or 'production'.
 *  - Commands get their arguments as separate values. The restore command is spawned without a shell, with
 *    the file as its own argument. The fixed `npx` commands (backup, sandbox start) need a shell on Windows
 *    because npx is a .cmd launcher there, so they go through a separate runner that only accepts literal
 *    argument arrays written in this file (or names built from this service's own timestamp) and refuses any
 *    argument outside a strict character set.
 *  - Refusals and failures are fixed `ERROR: ...` sentences; details are printed only in the engine window.
 *  - The module exports its helpers and a server factory; it listens only when run directly.
 */
const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { Buffer } = require('buffer');

const PORT = 4000;
const LISTEN_HOST = '127.0.0.1';
const REPO_ROOT = path.join(__dirname, '..');
const DUMPS_DIR = path.join(REPO_ROOT, 'supabase', 'dumps');

const ALLOWED_ORIGINS = Object.freeze(['https://neogleamz.github.io', 'http://127.0.0.1:5500', 'http://localhost:5500']);
const ALLOWED_HOSTS = Object.freeze([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_TARGETS = Object.freeze(['sandbox', 'production']);
const MAX_BODY_BYTES = 2048;
const PREFLIGHT_MAX_AGE_SECONDS = 600;
// Names this service writes: `<schema|data>_` + `new Date().toISOString()` with ':' and '.' replaced by '-' + `.sql`.
const BACKUP_NAME_PATTERN = /^(schema|data)_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.sql$/;
// Arguments the shell-capable runner accepts: no spaces, quotes or shell metacharacters.
const SAFE_FIXED_ARG = /^[A-Za-z0-9_./:=-]+$/;
const ARGV_PROGRAMS = Object.freeze(['docker']);
const SANDBOX_DB_URL = 'postgresql://postgres:postgres@host.docker.internal:54322/postgres';

// ---------- pure helpers ----------

function isAllowedOrigin(origin) {
    return typeof origin === 'string' && ALLOWED_ORIGINS.includes(origin);
}

function isAllowedHost(host) {
    return typeof host === 'string' && ALLOWED_HOSTS.includes(host);
}

function isValidBackupName(name) {
    return typeof name === 'string' && name.length <= 64 && BACKUP_NAME_PATTERN.test(name);
}

function isAllowedTarget(target) {
    return typeof target === 'string' && ALLOWED_TARGETS.includes(target);
}

function backupFileName(kind, date) {
    if (kind !== 'schema' && kind !== 'data') throw new Error('Unknown backup kind');
    return `${kind}_${date.toISOString().replace(/[:.]/g, '-')}.sql`;
}

function isJsonContentType(contentType) {
    if (typeof contentType !== 'string') return false;
    return contentType.split(';')[0].trim().toLowerCase() === 'application/json';
}

function refuse(status, sentence) {
    return { ok: false, status, error: `ERROR: ${sentence}` };
}

/** Validates a restore request. Returns { ok: true, file, target } or { ok: false, status, error }. */
function parseRestoreRequest({ contentType, rawBody }) {
    if (!isJsonContentType(contentType)) return refuse(415, 'Restore requests must be sent as JSON.');
    const raw = typeof rawBody === 'string' ? rawBody : '';
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return refuse(413, 'Restore request is too large.');
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch (_e) {
        return refuse(400, 'Restore request is not valid JSON.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return refuse(400, 'Restore request has the wrong shape.');
    const keys = Object.keys(parsed);
    if (keys.some((k) => k !== 'file' && k !== 'target')) return refuse(400, 'Restore request has the wrong shape.');
    if (!isAllowedTarget(parsed.target)) return refuse(400, 'Restore target must be sandbox or production.');
    if (!isValidBackupName(parsed.file)) return refuse(400, 'Backup file name is not a valid backup name.');
    return { ok: true, file: parsed.file, target: parsed.target };
}

/** Lists the backup names in a folder that match the service's own name pattern. Throws if the folder cannot be read. */
function listBackupNames(dumpsDir) {
    return fs.readdirSync(dumpsDir).filter(isValidBackupName);
}

/** Returns the absolute path of a listed, valid backup inside dumpsDir, or null. */
function resolveBackupPath(dumpsDir, name) {
    if (!isValidBackupName(name)) return null;
    let listed;
    try {
        listed = listBackupNames(dumpsDir);
    } catch (_e) {
        return null;
    }
    if (!listed.includes(name)) return null;
    const base = path.resolve(dumpsDir);
    const resolved = path.resolve(base, name);
    if (path.dirname(resolved) !== base) return null;
    return resolved;
}

/** Converts an absolute path to a forward-slash path relative to cwd (for the fixed npx commands). */
function toCommandPath(cwd, absPath) {
    return path.relative(cwd, absPath).split(path.sep).join('/');
}

function corsHeadersFor(origin) {
    return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        Vary: 'Origin'
    };
}

// ---------- command runners ----------

function attachOutput(proc, onOutput, resolve, reject) {
    const forward = (stream, data) => {
        const str = data.toString();
        stream.write(str);
        if (onOutput) onOutput(str);
    };
    proc.stdout.on('data', (data) => forward(process.stdout, data));
    proc.stderr.on('data', (data) => forward(process.stderr, data));
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Command failed with code ${code}`));
    });
}

/**
 * Runs `npx <args>` for the fixed backup and sandbox commands. A shell is used because npx is a .cmd launcher
 * on Windows; therefore this runner only accepts arrays of strings from SAFE_FIXED_ARG, and its callers pass
 * literal arrays from this file (the source check in the test enforces that).
 */
async function runFixedCommand(args, { cwd = REPO_ROOT, onOutput } = {}) {
    if (!Array.isArray(args) || args.length === 0) throw new Error('Fixed command needs a literal argument array');
    if (!args.every((a) => typeof a === 'string' && SAFE_FIXED_ARG.test(a))) throw new Error('Fixed command argument refused');
    return new Promise((resolve, reject) => {
        const proc = spawn('npx', args, { cwd, shell: true, windowsHide: true });
        attachOutput(proc, onOutput, resolve, reject);
    });
}

/** Runs an allowlisted program with an argument array and no shell: each value reaches the program as-is. */
async function runArgs(program, args, { cwd = REPO_ROOT, onOutput } = {}) {
    if (!ARGV_PROGRAMS.includes(program)) throw new Error('Program not allowed');
    if (!Array.isArray(args) || !args.every((a) => typeof a === 'string')) throw new Error('Arguments must be an array of strings');
    return new Promise((resolve, reject) => {
        const proc = spawn(program, args, { cwd, shell: false, windowsHide: true });
        attachOutput(proc, onOutput, resolve, reject);
    });
}

// ---------- server ----------

function createEngineServer(options = {}) {
    const dumpsDir = options.dumpsDir || DUMPS_DIR;
    const repoRoot = options.repoRoot || REPO_ROOT;
    const runFixed = options.runFixed || runFixedCommand;
    const runCmd = options.runArgs || runArgs;
    const logger = options.logger || console;

    function makeLog(res) {
        return function log(msg) {
            const formatted = `[${new Date().toLocaleTimeString()}] ${msg}`;
            logger.log(formatted);
            if (res && !res.writableEnded) res.write(formatted + '\n');
        };
    }

    function startStream(res, cors) {
        res.writeHead(200, { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    }

    function sendText(res, status, cors, text) {
        res.writeHead(status, { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(text + '\n');
    }

    function sendJson(res, status, cors, obj) {
        res.writeHead(status, { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(JSON.stringify(obj));
    }

    async function handleSandboxStart(res, cors) {
        startStream(res, cors);
        const log = makeLog(res);
        const onOutput = (str) => { if (!res.writableEnded) res.write(str); };
        try {
            log(`=== STARTING SANDBOX WORKFLOW ===`);
            log(`Step 0: Checking local data cache...`);
            const schemaFile = path.join(repoRoot, 'supabase', 'migrations', '00000000000000_schema.sql');
            const seedFile = path.join(repoRoot, 'supabase', 'seed.sql');

            if (fs.existsSync(schemaFile) && fs.existsSync(seedFile)) {
                log(`[CACHE HIT] Found existing local clone data. Skipping download to save bandwidth!`);
            } else {
                log(`Step 1: Pulling live database structure (Schema)...`);
                fs.mkdirSync(path.dirname(schemaFile), { recursive: true });
                log(`Executing: npx supabase db dump -f supabase/migrations/00000000000000_schema.sql`);
                await runFixed(['supabase', 'db', 'dump', '-f', 'supabase/migrations/00000000000000_schema.sql'], { cwd: repoRoot, onOutput });

                log(`Step 2: Dumping live database data to seed.sql...`);
                log(`Executing: npx supabase db dump --data-only -f supabase/seed.sql`);
                await runFixed(['supabase', 'db', 'dump', '--data-only', '-f', 'supabase/seed.sql'], { cwd: repoRoot, onOutput });

                const seedContent = fs.readFileSync(seedFile, 'utf8');
                fs.writeFileSync(seedFile, "SET session_replication_role = 'replica';\n\n" + seedContent);
            }

            log(`Step 3: Injecting .env secrets into Sandbox...`);
            const rootEnv = path.join(repoRoot, '.env');
            if (fs.existsSync(rootEnv)) {
                fs.copyFileSync(rootEnv, path.join(repoRoot, 'supabase', '.env'));
                fs.copyFileSync(rootEnv, path.join(repoRoot, 'supabase', '.env.local'));
                fs.mkdirSync(path.join(repoRoot, 'supabase', 'functions'), { recursive: true });
                fs.copyFileSync(rootEnv, path.join(repoRoot, 'supabase', 'functions', '.env.local'));
            }

            log(`Step 4: Starting local Docker Sandbox...`);
            log(`Executing: npx supabase start`);
            await runFixed(['supabase', 'start'], { cwd: repoRoot, onOutput });

            log(`=== SANDBOX READY! ===`);
            log(`You can now safely test using the local database.`);
        } catch (error) {
            logger.error(error);
            log(`❌ ERROR: Sandbox start failed. Details are in the engine window.`);
        }
        res.end();
    }

    async function handleSqlBackup(res, cors) {
        startStream(res, cors);
        const log = makeLog(res);
        const onOutput = (str) => { if (!res.writableEnded) res.write(str); };
        try {
            fs.mkdirSync(dumpsDir, { recursive: true });
            const now = new Date();
            const schemaArg = toCommandPath(repoRoot, path.join(dumpsDir, backupFileName('schema', now)));
            const dataArg = toCommandPath(repoRoot, path.join(dumpsDir, backupFileName('data', now)));

            log(`=== STARTING FULL SQL BACKUP ===`);
            log(`Step 1: Dumping LIVE Schema to ${schemaArg}...`);
            await runFixed(['supabase', 'db', 'dump', '-f', schemaArg], { cwd: repoRoot, onOutput });

            log(`Step 2: Dumping LIVE Data to ${dataArg}...`);
            await runFixed(['supabase', 'db', 'dump', '--data-only', '-f', dataArg], { cwd: repoRoot, onOutput });

            log(`Step 3: Hardening data dump against circular foreign keys...`);
            const dataPath = path.join(repoRoot, dataArg);
            const sqlContent = fs.readFileSync(dataPath, 'utf8');
            fs.writeFileSync(dataPath, "SET session_replication_role = 'replica';\n\n" + sqlContent);

            log(`=== SQL BACKUP SUCCESSFUL! ===`);
        } catch (error) {
            logger.error(error);
            log(`❌ ERROR: SQL backup failed. Details are in the engine window.`);
        }
        res.end();
    }

    function handleBackupList(res, cors) {
        try {
            sendJson(res, 200, cors, { backups: listBackupNames(dumpsDir) });
        } catch (error) {
            logger.error(error);
            sendJson(res, 500, cors, { error: 'Backup folder could not be read.' });
        }
    }

    function handleRestore(req, res, cors) {
        const contentType = req.headers['content-type'];
        if (!isJsonContentType(contentType)) {
            req.resume();
            sendText(res, 415, cors, 'ERROR: Restore requests must be sent as JSON.');
            return;
        }
        const declared = Number(req.headers['content-length']);
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
            req.resume();
            sendText(res, 413, cors, 'ERROR: Restore request is too large.');
            return;
        }

        const chunks = [];
        let size = 0;
        let tooLarge = false;
        req.on('data', (chunk) => {
            if (tooLarge) return;
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                tooLarge = true;
                return;
            }
            chunks.push(chunk);
        });
        req.on('error', (error) => logger.error(error));
        req.on('end', async () => {
            if (tooLarge) {
                sendText(res, 413, cors, 'ERROR: Restore request is too large.');
                return;
            }
            const parsed = parseRestoreRequest({ contentType, rawBody: Buffer.concat(chunks).toString('utf8') });
            if (!parsed.ok) {
                sendText(res, parsed.status, cors, parsed.error);
                return;
            }
            const filePath = resolveBackupPath(dumpsDir, parsed.file);
            if (!filePath) {
                sendText(res, 404, cors, 'ERROR: Backup file was not found in the backups folder.');
                return;
            }

            startStream(res, cors);
            const log = makeLog(res);
            const onOutput = (str) => { if (!res.writableEnded) res.write(str); };
            try {
                log(`=== STARTING SQL RESTORE ===`);
                log(`Targeting: ${parsed.target.toUpperCase()}`);
                log(`File: ${parsed.file}`);

                if (parsed.target === 'sandbox') {
                    const args = ['run', '--rm', '-i', '-v', `${path.resolve(dumpsDir)}:/dumps`, 'postgres:latest',
                        'psql', SANDBOX_DB_URL, '-f', `/dumps/${parsed.file}`];
                    log(`Executing: docker ${args.join(' ')}`);
                    await runCmd('docker', args, { cwd: repoRoot, onOutput });
                    log(`=== SQL RESTORE SUCCESSFUL! ===`);
                } else {
                    // Live restore is never run from here.
                    log(`⚠️ To restore to LIVE PRODUCTION, you must run this manually in terminal using psql:`);
                    log(`psql -h aws-0-REGION.pooler.supabase.com -p 6543 -d postgres -U postgres.PROJECT_REF -f "${filePath}"`);
                    log(`❌ ERROR: Live restore blocked for safety. Must use psql natively.`);
                }
            } catch (error) {
                logger.error(error);
                log(`❌ ERROR: SQL restore failed. Details are in the engine window.`);
            }
            res.end();
        });
    }

    return http.createServer((req, res) => {
        const origin = req.headers.origin;
        const host = req.headers.host;
        const method = req.method;
        const route = String(req.url || '').split('?')[0];

        if (!isAllowedOrigin(origin) || !isAllowedHost(host)) {
            logger.log(`[${new Date().toLocaleTimeString()}] Refused request: ${method} (origin or host not allowed)`);
            req.resume();
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end('ERROR: Forbidden\n');
            return;
        }

        logger.log(`[${new Date().toLocaleTimeString()}] Incoming request: ${method} ${route.replace(/[^\x20-\x7e]/g, '?')}`);
        const cors = corsHeadersFor(origin);

        if (method === 'OPTIONS') {
            res.writeHead(204, { ...cors, 'Access-Control-Max-Age': String(PREFLIGHT_MAX_AGE_SECONDS) });
            res.end();
            return;
        }

        if (route === '/ping' && method === 'GET') {
            sendJson(res, 200, cors, { status: 'online', port: PORT });
            return;
        }
        if (route === '/api/sandbox/backup-and-start' && method === 'POST') {
            req.resume();
            handleSandboxStart(res, cors);
            return;
        }
        if (route === '/api/vault/sql-backup' && method === 'POST') {
            req.resume();
            handleSqlBackup(res, cors);
            return;
        }
        if (route === '/api/vault/sql-backups' && method === 'GET') {
            handleBackupList(res, cors);
            return;
        }
        if (route === '/api/vault/sql-restore' && method === 'POST') {
            handleRestore(req, res, cors);
            return;
        }

        req.resume();
        sendText(res, 404, cors, 'ERROR: Not found.');
    });
}

/** Creates the backups folder and starts listening on 127.0.0.1. */
function start(options = {}) {
    const port = options.port === undefined ? PORT : options.port;
    const dumpsDir = options.dumpsDir || DUMPS_DIR;
    const logger = options.logger || console;
    fs.mkdirSync(dumpsDir, { recursive: true });
    const server = createEngineServer({ ...options, dumpsDir, logger });
    server.listen(port, LISTEN_HOST, () => {
        logger.log(`\n=================================================`);
        logger.log(`🟢 NEOGLEAMZ ENGINE ONLINE - AWAITING COMMANDS...`);
        logger.log(`=================================================\n`);
        logger.log(`Listening on http://${LISTEN_HOST}:${server.address().port}`);
        logger.log(`Accepting requests from: ${ALLOWED_ORIGINS.join(', ')}`);
        logger.log(`Keep this window open while testing.\n`);
    });
    return server;
}

module.exports = {
    PORT,
    LISTEN_HOST,
    ALLOWED_ORIGINS,
    ALLOWED_HOSTS,
    ALLOWED_TARGETS,
    MAX_BODY_BYTES,
    PREFLIGHT_MAX_AGE_SECONDS,
    BACKUP_NAME_PATTERN,
    isAllowedOrigin,
    isAllowedHost,
    isValidBackupName,
    isAllowedTarget,
    backupFileName,
    parseRestoreRequest,
    resolveBackupPath,
    corsHeadersFor,
    runFixedCommand,
    runArgs,
    createEngineServer,
    start
};

if (require.main === module) {
    start();
}
