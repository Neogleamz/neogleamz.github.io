/**
 * scripts/precommit-guards.js — pure checks used by .githooks/pre-commit and the Claude
 * PreToolUse hook. Secret fixtures are built by concatenation so no credential-shaped
 * string ever appears literally in this file (the pre-commit secret scan would block it).
 */
const { Buffer } = require('buffer');
const {
  ROOT_WHITELIST, isRootPath, isForbiddenEnvFile, findSecrets, addedLinesFromDiff,
  isMixedLedgerCommit, mixedLedgerOffenders
} = require('../scripts/precommit-guards');

const LEDGER = 'tools/SK8Lytz_Bucket_List.md';
const MASTER = 'tools/SK8Lytz_App_Master_Reference.md';

describe('ROOT_WHITELIST', () => {
  it('no longer allows .env.local', () => {
    expect(ROOT_WHITELIST.has('.env.local')).toBe(false);
  });
  it.each(['.gitignore', '.env.example', 'index.html', 'qa-dashboard.html', 'CLAUDE.md', 'package.json', 'START_NEO_ENGINE.bat'])(
    'allows %s', (f) => expect(ROOT_WHITELIST.has(f)).toBe(true));
});

describe('isRootPath', () => {
  it.each([['foo.txt', true], ['scripts/a.js', false], ['scripts\\a.js', false], ['./foo', true], ['', false]])(
    '%s → %s', (p, want) => expect(isRootPath(p)).toBe(want));
});

describe('isForbiddenEnvFile', () => {
  it.each(['.env', '.env.local', '.env.production', 'supabase/functions/.env', 'a/b/.env.dev',
    '.envrc', '.env-backup', '.env_old', '.ENV.LOCAL', 'docs/.envrc.md'])(
    'rejects %s', (p) => expect(isForbiddenEnvFile(p)).toBe(true));
  it.each(['.env.example', 'docs/.env.example', '.ENV.EXAMPLE', 'env.js', 'scripts/dotenv-loader.js', 'a/my.env'])(
    'allows %s', (p) => expect(isForbiddenEnvFile(p)).toBe(false));
});

describe('findSecrets', () => {
  const hex = (n) => 'a1b2c3d4e5f60789'.repeat(4).slice(0, n);
  const cases = [
    ['Supabase secret', 'const k = "' + 'sb_' + 'secret_' + 'Abc123XyZ987wxyz"'],
    ['Supabase secret with a leading -', 'k=' + 'sb_' + 'secret_' + '-wsts8Q7fAbCdEfGh12'],
    ['Supabase secret with _ inside', 'k=' + 'sb_' + 'secret_' + 'Ab_cd-ef' + 'GhIjKlMn34'],
    ['Shopify shared secret', 'SECRET=' + 'shp' + 'ss_' + hex(32)],
    ['Shopify access token', 'token: ' + 'shp' + 'at_' + hex(32)],
    ['Google API key', 'key=' + 'AI' + 'za' + 'SyA-1234567890abcdefghijklmnopqrs'],
    ['private key', '-----BEGIN ' + 'RSA PRIVATE' + ' KEY-----']
  ];
  it.each(cases)('flags a %s', (_label, line) => {
    const hits = findSecrets(['+' + line]);
    expect(hits).toHaveLength(1);
    expect(hits[0].index).toBe(0);
  });
  it('masks the preview (never echoes the full secret)', () => {
    const secret = 'sb_' + 'secret_' + 'Abc123XyZ9876543';
    const [hit] = findSecrets([secret]);
    expect(hit.preview).not.toContain('XyZ987654');
    expect(hit.preview.startsWith('sb_sec')).toBe(true);
  });
  it.each([
    'SUPABASE_SECRET=sb_secret_xx',          // too short to be real
    'SUPABASE_SECRET=sb_secret_<your-key>',  // placeholder
    'shpss_ZZZZ',                            // not hex
    'const AIza = 1;',
    'BEGIN PUBLIC KEY',
    'const anonKey = window.SUPABASE_ANON;'
  ])('ignores %s', (line) => expect(findSecrets([line])).toEqual([]));
  // JWTs are assembled at runtime from JSON so no token-shaped literal sits in this file.
  const b64u = (s) => Buffer.from(s).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const jwt = (payload) => b64u('{"alg":"HS256","typ":"JWT"}') + '.' + b64u(payload) + '.' + 'c2lnbmF0dXJlLXBsYWNlaG9sZGVy';
  it.each(['', 'x', 'xy'])('flags a service_role JWT (payload alignment pad %j)', (pad) => {
    const line = 'const k = "' + jwt('{"iss":"supabase","p":"' + pad + '","role":"service_role"}') + '"';
    const hits = findSecrets([line]);
    expect(hits.map(h => h.name)).toEqual(['Supabase service_role JWT']);
  });
  it.each(['', 'x', 'xy'])('ignores an anon JWT (payload alignment pad %j)', (pad) => {
    expect(findSecrets(['k="' + jwt('{"iss":"supabase","p":"' + pad + '","role":"anon"}') + '"'])).toEqual([]);
  });
  it('handles bad input', () => {
    expect(findSecrets(undefined)).toEqual([]);
    expect(findSecrets('x')).toEqual([]);
  });
});

describe('addedLinesFromDiff', () => {
  it('returns added lines with their file and skips headers/removals', () => {
    const diff = [
      'diff --git a/x.js b/x.js',
      '--- a/x.js',
      '+++ b/x.js',
      '@@ -1 +1 @@',
      '-old',
      '+new line',
      'diff --git a/y.md b/y.md',
      '--- /dev/null',
      '+++ b/y.md',
      '+++plus content'
    ].join('\n');
    expect(addedLinesFromDiff(diff)).toEqual([
      { file: 'x.js', text: 'new line' },
      { file: 'y.md', text: '++plus content' }
    ]);
  });
});

describe('isMixedLedgerCommit', () => {
  it.each([
    [[LEDGER]],
    [[LEDGER, MASTER]],
    [[LEDGER, 'CHANGELOG.md', 'package.json', 'package-lock.json']],
    [[LEDGER, 'docs/plans/x.md', '.claude/commands/ship-it.md', 'CLAUDE.md']],
    [[MASTER, 'scripts/nomenclature-baseline.json', 'tools/SK8Lytz_Other.md']],
    [['assets/js/a.js', 'index.html']],
    [[]]
  ])('not mixed: %j', (files) => expect(isMixedLedgerCommit(files)).toBe(false));

  it.each([
    [[LEDGER, 'assets/js/sales-module.js']],
    [[MASTER, 'index.html']],
    [[LEDGER, 'scripts/followup-audit.js']],
    [[LEDGER, 'tests/a.test.js']],
    [[LEDGER, 'tools/remote-scanner.html']]
  ])('mixed: %j', (files) => expect(isMixedLedgerCommit(files)).toBe(true));

  it('lists the offending files', () => {
    expect(mixedLedgerOffenders([LEDGER, 'docs/x.md', 'index.html'])).toEqual(['index.html']);
    expect(mixedLedgerOffenders([LEDGER])).toEqual([]);
  });
  it('handles bad input', () => expect(isMixedLedgerCommit(null)).toBe(false));
});
