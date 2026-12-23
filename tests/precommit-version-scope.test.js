/**
 * chore/precommit-version-bump-scope - pure path-class logic used by .githooks/pre-commit step 3.
 * No git, no child_process; the drift guard only reads index.html.
 * (Runs in the default jsdom env: jest setupFiles tests/setup.js touches `window`, so `node` env fails.)
 */
const fs = require('fs');
const path = require('path');
const {
  normalizePath,
  parseNameList,
  isBrowserServedPath,
  shouldBumpVersion
} = require('../scripts/precommit-version-scope');

const ROOT = path.join(__dirname, '..');

describe('shouldBumpVersion - degenerate input', () => {
  it.each([
    ['empty array', []],
    ['undefined', undefined],
    ['null', null],
    ['string', 'index.html'],
    ['object', { 0: 'index.html' }],
    ['number', 5]
  ])('%s returns false', (_label, input) => {
    expect(shouldBumpVersion(input)).toBe(false);
  });
});

describe('shouldBumpVersion - skip classes', () => {
  it.each([
    'tools/SK8Lytz_Bucket_List.md',
    'tools/SK8Lytz_App_Master_Reference.md',
    'docs/plans/x.md',
    'CHANGELOG.md',
    'README.md',
    'CLAUDE.md',
    'tests/a.test.js',
    'scripts/x.js',
    '.githooks/pre-commit',
    'package.json',
    'package-lock.json',
    'jest.config.js',
    'eslint.config.mjs',
    'supabase/functions/shopify-webhook/index.ts',
    'supabase/migrations/001.sql',
    'data/x.json',
    'tools/Math_Validator.js',
    'tools/x.json',
    'tools/x.txt',
    '.claude/commands/x.md',
    '.agents/rules/x.md'
  ])('%s alone does not bump', (p) => {
    expect(shouldBumpVersion([p])).toBe(false);
  });
});

describe('shouldBumpVersion - runtime classes', () => {
  it.each([
    'index.html',
    'qa-dashboard.html',
    'assets/js/inventory-module.js',
    'assets/js/system-version.js',
    'assets/images/neo_logo_white.png',
    'tools/remote-scanner.html',
    'tools/remote-capture.html'
  ])('%s bumps', (p) => {
    expect(shouldBumpVersion([p])).toBe(true);
  });
});

describe('shouldBumpVersion - near-miss negatives', () => {
  it.each([
    'tools/remote-scanner.html.md',
    'docs/index.html',
    'docs/assets/js/x.js',
    'tests/assets/js/x.js',
    'myindex.html',
    'index.html.bak',
    'assets',
    'assets/',
    'tools/sub/x.html',
    'Assets/JS/x.js',
    'Index.html'
  ])('%s does not bump', (p) => {
    expect(shouldBumpVersion([p])).toBe(false);
  });
});

describe('shouldBumpVersion - Windows separators', () => {
  it('backslash runtime path bumps', () => {
    expect(shouldBumpVersion(['assets\\js\\inventory-module.js'])).toBe(true);
  });
  it('backslash docs path does not bump', () => {
    expect(shouldBumpVersion(['docs\\plans\\x.md'])).toBe(false);
  });
  it('leading ./ is stripped', () => {
    expect(shouldBumpVersion(['.\\index.html'])).toBe(true);
    expect(shouldBumpVersion(['./index.html'])).toBe(true);
  });
  it('normalizePath trims and converts', () => {
    expect(normalizePath('  .\\assets\\js\\a.js ')).toBe('assets/js/a.js');
    expect(normalizePath(null)).toBe('');
  });
});

describe('shouldBumpVersion - mixed sets, renames, deletions', () => {
  it('docs + one runtime file bumps, order independent', () => {
    expect(shouldBumpVersion(['docs/a.md', 'assets/js/b.js'])).toBe(true);
    expect(shouldBumpVersion(['assets/js/b.js', 'docs/a.md'])).toBe(true);
  });
  it('rename out of runtime (--no-renames emits both paths) bumps', () => {
    expect(shouldBumpVersion(['assets/js/a.js', 'docs/a.js'])).toBe(true);
  });
  it('deletion-only of a served file bumps', () => {
    expect(shouldBumpVersion(['assets/js/old-module.js'])).toBe(true);
  });
  it('a pure-skip multi-file set does not bump', () => {
    expect(shouldBumpVersion(['docs/a.md', 'tests/b.test.js', 'scripts/c.js', '.githooks/pre-commit'])).toBe(false);
  });
});

describe('parseNameList', () => {
  it('splits NUL-delimited output', () => {
    expect(parseNameList('a.md\0assets/js/b.js\0')).toEqual(['a.md', 'assets/js/b.js']);
  });
  it('empty or non-string input gives []', () => {
    expect(parseNameList('')).toEqual([]);
    expect(parseNameList(undefined)).toEqual([]);
    expect(parseNameList(null)).toEqual([]);
  });
  it('ignores trailing, double and whitespace-only segments', () => {
    expect(parseNameList('a.md\0\0  \0b.md\0\0')).toEqual(['a.md', 'b.md']);
  });
  it('preserves non-ASCII names', () => {
    expect(parseNameList('docs/café.md\0')).toEqual(['docs/café.md']);
  });
  it('splits on NUL only, not on newlines', () => {
    expect(parseNameList('a\r\nb.md\0c.md\0')).toEqual(['a\r\nb.md', 'c.md']);
  });
});

describe('purity / loop-safety invariant', () => {
  it('index.html alone bumps (finite: the hook decides from one snapshot)', () => {
    expect(shouldBumpVersion(['index.html'])).toBe(true);
  });
  it('is pure: same result twice, input not mutated', () => {
    const input = Object.freeze(['docs/a.md', 'assets/js/x.js']);
    expect(shouldBumpVersion(input)).toBe(true);
    expect(shouldBumpVersion(input)).toBe(true);
    expect(input).toEqual(['docs/a.md', 'assets/js/x.js']);
  });
});

describe('repo drift guard', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const localRefs = [...html.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g)]
    .map(m => m[1])
    .filter(u => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u))
    .map(u => u.split(/[?#]/)[0])
    .filter(Boolean);

  it('finds local asset references in index.html', () => {
    expect(localRefs.length).toBeGreaterThan(0);
  });

  it('every local src/href in index.html classifies as browser-served', () => {
    const missed = localRefs.filter(u => !isBrowserServedPath(u));
    expect(missed).toEqual([]);
  });

  it('system-version.js itself is browser-served', () => {
    expect(isBrowserServedPath('assets/js/system-version.js')).toBe(true);
  });
});
