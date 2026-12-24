#!/usr/bin/env node
/**
 * precommit-guards.js — pure checks shared by .githooks/pre-commit and
 * scripts/claude-hooks/pretool-guard.js. No git, no child_process, no I/O.
 *
 * Exports:
 *   ROOT_WHITELIST            — the ONLY files allowed directly in the repo root
 *                               (CLAUDE.md § Core safety protocols → Root whitelist).
 *   isRootPath(path)          — true when a repo-relative path has no directory part.
 *   isForbiddenEnvFile(path)  — any .env* file except .env.example (at any depth).
 *   findSecrets(addedLines)   — credential-shaped strings in added diff lines.
 *   isMixedLedgerCommit(files)— ledger/Master Reference staged together with code
 *                               (CLAUDE.md § No orphaned findings rule 6).
 */

'use strict';

// '.env.local' was removed on 2026-12-24: it is gitignored and must never be committed, even with -f.
const ROOT_WHITELIST = new Set([
  '.gitignore', '.env.example', '.eslintrc.json', 'eslint.config.mjs',
  '.hintrc', '.htmlhintrc', '.prettierignore', '.prettierrc', 'jest.config.js',
  'package.json', 'package-lock.json', 'index.html', 'qa-dashboard.html',
  'README.md', 'CHANGELOG.md', 'CLAUDE.md', 'START_NEO_ENGINE.bat'
]);

const LEDGER_FILES = new Set([
  'tools/SK8Lytz_Bucket_List.md',
  'tools/SK8Lytz_App_Master_Reference.md'
]);

/** Normalise a git path: forward slashes, no leading "./". */
function normalizePath(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function basename(p) {
  const n = normalizePath(p);
  return n.slice(n.lastIndexOf('/') + 1);
}

/** True when the repo-relative path sits directly in the repo root. */
function isRootPath(p) {
  const n = normalizePath(p);
  return n.length > 0 && !n.includes('/');
}

/** Any staged .env* file (any folder) except .env.example. */
function isForbiddenEnvFile(p) {
  const b = basename(p);
  return /^\.env/i.test(b) && b.toLowerCase() !== '.env.example';
}

// Credential shapes. Keep these specific: a false positive blocks a commit.
// Supabase keys are base64url, so "-" and "_" are part of the key body. The service_role JWT
// pattern matches the three base64 alignments of "service_role" in the payload, so the public
// anon JWT (role "anon") is never flagged.
const SECRET_PATTERNS = [
  { name: 'Supabase secret key (sb_secret_)', re: /sb_secret_[A-Za-z0-9_-]{16,}/ },
  { name: 'Supabase service_role JWT', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*(c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG)[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+/ },
  { name: 'Shopify shared secret (shpss_)', re: /shpss_[a-f0-9]{16,}/ },
  { name: 'Shopify access token (shpat_)', re: /shpat_[a-f0-9]{16,}/ },
  { name: 'Google API key (AIza)', re: /AIza[0-9A-Za-z_-]{30,}/ },
  { name: 'Private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ }
];

/** Show only the first 6 characters of a match so the hook never echoes a full secret. */
function mask(s) {
  return s.length <= 6 ? s : s.slice(0, 6) + '…(' + s.length + ' chars)';
}

/**
 * Scan added diff lines for credential-shaped strings.
 * @param {string[]} addedLines raw lines (a leading '+' is tolerated and stripped)
 * @returns {{index:number, name:string, preview:string}[]}
 */
function findSecrets(addedLines) {
  const hits = [];
  if (!Array.isArray(addedLines)) return hits;
  addedLines.forEach((raw, index) => {
    const line = String(raw).replace(/^\+/, '');
    for (const { name, re } of SECRET_PATTERNS) {
      const m = line.match(re);
      if (m) hits.push({ index, name, preview: mask(m[0]) });
    }
  });
  return hits;
}

/**
 * Pull the added lines (without the leading '+') out of `git diff --cached -U0` output,
 * tagged with the file they belong to.
 * @returns {{file:string, text:string}[]}
 */
function addedLinesFromDiff(diffText) {
  const out = [];
  let file = '';
  let prev = '';
  for (const line of String(diffText || '').split(/\r?\n/)) {
    // A file header is "+++ b/<path>" right after "--- a/<path>"; an added line that merely
    // starts with "++" is still content.
    if (line.startsWith('+++ ') && prev.startsWith('--- ')) {
      file = line.slice(4).replace(/^b\//, '');
    } else if (line.startsWith('+')) {
      out.push({ file, text: line.slice(1) });
    }
    prev = line;
  }
  return out;
}

/** Files allowed to ride along with a ledger / Master Reference edit. */
function isLedgerCompanion(p) {
  const n = normalizePath(p);
  return /^tools\/SK8Lytz_[^/]*\.md$/.test(n) ||
    n === 'CHANGELOG.md' || n === 'package.json' || n === 'package-lock.json' ||
    n === 'CLAUDE.md' || n === 'scripts/nomenclature-baseline.json' ||
    n.startsWith('docs/') || n.startsWith('.claude/');
}

/** True when a ledger file is staged together with any non-companion (code) file. */
function isMixedLedgerCommit(stagedFiles) {
  if (!Array.isArray(stagedFiles)) return false;
  const files = stagedFiles.map(normalizePath).filter(Boolean);
  if (!files.some(f => LEDGER_FILES.has(f))) return false;
  return files.some(f => !isLedgerCompanion(f));
}

/** The staged files that make a ledger commit mixed (for the error message). */
function mixedLedgerOffenders(stagedFiles) {
  if (!isMixedLedgerCommit(stagedFiles)) return [];
  return stagedFiles.map(normalizePath).filter(f => f && !isLedgerCompanion(f));
}

module.exports = {
  ROOT_WHITELIST,
  LEDGER_FILES,
  SECRET_PATTERNS,
  normalizePath,
  isRootPath,
  isForbiddenEnvFile,
  findSecrets,
  addedLinesFromDiff,
  isLedgerCompanion,
  isMixedLedgerCommit,
  mixedLedgerOffenders
};
