/**
 * scripts/claude-hooks/pretool-guard.js — Claude Code PreToolUse hook: blocks loose repo-root
 * writes and `nul` redirects; fails open on bad input.
 */
const path = require('path');
const { spawnSync } = require('child_process');
const { rootWriteViolation, nulRedirectViolation, evaluate } = require('../scripts/claude-hooks/pretool-guard');

const HOOK = path.join(__dirname, '..', 'scripts', 'claude-hooks', 'pretool-guard.js');
const WIN_ROOT = 'D:\\GitHub\\neogleamz.github.io';
const POSIX_ROOT = '/home/u/repo';

describe('rootWriteViolation (win32)', () => {
  it.each([
    'D:\\GitHub\\neogleamz.github.io\\foo.txt',
    'd:\\github\\NEOGLEAMZ.github.io\\notes.md',
    'D:/GitHub/neogleamz.github.io/nul',
    'D:\\GitHub\\neogleamz.github.io\\.env',
    'D:\\GitHub\\neogleamz.github.io\\.env.local',
    '/d/GitHub/neogleamz.github.io/scratch.js',
    'loose.txt'
  ])('blocks %s', (p) => expect(rootWriteViolation(p, WIN_ROOT, 'win32')).toMatch(/repo root/));

  it.each([
    'D:\\GitHub\\neogleamz.github.io\\CLAUDE.md',
    'd:\\GitHub\\neogleamz.github.io\\index.html',
    'D:\\GitHub\\neogleamz.github.io\\scratch\\a.txt',
    'D:\\GitHub\\neogleamz.github.io\\.claude\\commands\\x.md',
    'C:\\Users\\me\\AppData\\Local\\Temp\\x.txt',
    'D:\\GitHub\\other-repo\\foo.txt',
    'scripts/x.js'
  ])('allows %s', (p) => expect(rootWriteViolation(p, WIN_ROOT, 'win32')).toBeNull());
});

describe('rootWriteViolation (posix)', () => {
  it('blocks a loose root file', () => expect(rootWriteViolation('/home/u/repo/a.txt', POSIX_ROOT, 'linux')).toMatch(/repo root/));
  it('allows a whitelisted root file', () => expect(rootWriteViolation('/home/u/repo/README.md', POSIX_ROOT, 'linux')).toBeNull());
  it('allows a subfolder file', () => expect(rootWriteViolation('/home/u/repo/docs/a.md', POSIX_ROOT, 'linux')).toBeNull());
  it('ignores missing input', () => expect(rootWriteViolation(undefined, POSIX_ROOT, 'linux')).toBeNull());
});

describe('nulRedirectViolation', () => {
  it.each([
    'ls > nul',
    'ls >nul',
    'ls 2>nul',
    'ls 2> NUL',
    'cmd >> nul',
    'cmd &>nul',
    'cmd > "nul"',
    'Get-Item x | Out-File nul',
    'Out-File -FilePath nul',
    'Set-Content -FilePath "nul" -Value 1'
  ])('blocks %s', (c) => expect(nulRedirectViolation(c)).toMatch(/\/dev\/null/));

  it.each([
    'ls > /dev/null 2>&1',
    'ls 2>/dev/null',
    'Get-Item x | Out-Null',
    'Get-Item x > $null',
    'echo null',
    'node -e "x = null"',
    'cat nullable.txt',
    'grep -n nul file.txt'
  ])('allows %s', (c) => expect(nulRedirectViolation(c)).toBeNull());
});

describe('evaluate', () => {
  it('routes Write/Edit/MultiEdit/NotebookEdit to the root check', () => {
    for (const tool of ['Write', 'Edit', 'MultiEdit']) {
      expect(evaluate({ tool_name: tool, tool_input: { file_path: 'x.txt' } }, WIN_ROOT, 'win32').code).toBe(2);
    }
    expect(evaluate({ tool_name: 'NotebookEdit', tool_input: { notebook_path: 'x.ipynb' } }, WIN_ROOT, 'win32').code).toBe(2);
  });
  it('routes Bash/PowerShell to the nul check', () => {
    expect(evaluate({ tool_name: 'Bash', tool_input: { command: 'x 2>nul' } }, WIN_ROOT, 'win32').code).toBe(2);
    expect(evaluate({ tool_name: 'PowerShell', tool_input: { command: 'x | Out-Null' } }, WIN_ROOT, 'win32').code).toBe(0);
  });
  it('allows other tools and bad payloads', () => {
    expect(evaluate({ tool_name: 'Read', tool_input: { file_path: 'x.txt' } }, WIN_ROOT, 'win32').code).toBe(0);
    expect(evaluate(null, WIN_ROOT).code).toBe(0);
    expect(evaluate({ tool_name: 'Write' }, WIN_ROOT).code).toBe(0);
  });
});

describe('CLI (stdin)', () => {
  const run = (input, env = {}) => spawnSync(process.execPath, [HOOK], {
    input, encoding: 'utf8', env: { ...process.env, ...env }
  });
  const root = path.resolve(__dirname, '..');

  it('exits 2 with a reason for a loose root write', () => {
    const r = run(JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(root, 'loose.txt') } }), { CLAUDE_PROJECT_DIR: root });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/repo root/);
  });
  it('exits 0 for an allowed write', () => {
    const r = run(JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(root, 'scratch', 'a.txt') } }), { CLAUDE_PROJECT_DIR: root });
    expect(r.status).toBe(0);
  });
  it.each(['not json', '', '{"tool_name":'])('fails open on %j', (input) => {
    expect(run(input).status).toBe(0);
  });
});
