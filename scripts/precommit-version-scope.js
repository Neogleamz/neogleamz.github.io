'use strict';
/**
 * Pure decision helper for .githooks/pre-commit step 3 (automated version bump).
 * No I/O, no child_process, no side effects on require.
 *
 * The bump rewrites assets/js/system-version.js and index.html. Those bytes only matter to
 * browser clients when a browser-served path changed, so docs/ledger/tests/scripts-only commits
 * must not trigger it.
 *
 * ALLOWLIST: if a new served root (e.g. a css/ dir) is ever added to the site, add it to
 * VERSION_SCOPE below, or commits touching it will silently skip the bump.
 * (tests/precommit-version-scope.test.js has a drift guard for assets referenced by index.html.)
 *
 * Paths are repo-relative, forward-slash, case-sensitive (GitHub Pages is a case-sensitive host).
 */

const VERSION_SCOPE = Object.freeze({
  // Exact repo-relative file paths that are served to browsers.
  exactFiles: Object.freeze(['index.html', 'qa-dashboard.html']),
  // Directory prefixes: anything beneath them is served.
  dirPrefixes: Object.freeze(['assets/']),
  // Top-level-only HTML pages under tools/ (tools/sub/x.html does NOT count).
  toolsHtml: /^tools\/[^/]+\.html$/
});

function normalizePath(p) {
  if (typeof p !== 'string') return '';
  let out = p.trim().replace(/\\/g, '/');
  while (out.startsWith('./')) out = out.slice(2);
  return out;
}

// Parses NUL-delimited `git diff -z --name-only` output into normalized, non-empty paths.
function parseNameList(stdout) {
  if (typeof stdout !== 'string') return [];
  return stdout
    .split('\0')
    .map(normalizePath)
    .filter(Boolean);
}

function isBrowserServedPath(p) {
  const n = normalizePath(p);
  if (!n) return false;
  if (VERSION_SCOPE.exactFiles.includes(n)) return true;
  if (VERSION_SCOPE.dirPrefixes.some(prefix => n.startsWith(prefix) && n.length > prefix.length)) return true;
  return VERSION_SCOPE.toolsHtml.test(n);
}

function shouldBumpVersion(paths) {
  if (!Array.isArray(paths)) return false;
  return paths.some(isBrowserServedPath);
}

module.exports = {
  VERSION_SCOPE,
  normalizePath,
  parseNameList,
  isBrowserServedPath,
  shouldBumpVersion
};
