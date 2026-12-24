#!/usr/bin/env node
/**
 * pretool-guard.js — Claude Code PreToolUse hook (reads the hook JSON on stdin).
 *
 *   Write | Edit | MultiEdit | NotebookEdit → block (exit 2) a file written directly in the repo
 *     root unless its name is in ROOT_WHITELIST (shared with .githooks/pre-commit via
 *     scripts/precommit-guards.js). CLAUDE.md § Core safety protocols → Root whitelist.
 *   Bash | PowerShell → block (exit 2) output redirected to `nul` (on Windows that can create a
 *     real, undeletable file named "nul"). Use /dev/null in Bash or $null in PowerShell.
 *
 * Exit 0 = allow, exit 2 = block (the stderr reason is shown to Claude). Fails OPEN on bad
 * input (exit 0): a broken hook must never wedge every tool call.
 */

'use strict';

const fs   = require('fs');
const path = require('path');
const { ROOT_WHITELIST } = require('../precommit-guards');

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

const NUL_REDIRECT_RE = /(^|[^\w])[12]?>>?\s*['"]?nul\b/i;
const NUL_POWERSHELL_RE = /Out-File\s+(-FilePath\s+)?['"]?nul\b|-FilePath\s+['"]?nul\b/i;

/** Pick the path module matching the platform (injectable for tests). */
function pathFor(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

/** Git-Bash style /d/foo → d:/foo on Windows. */
function normalizeForPlatform(p, platform) {
  const s = String(p || '');
  return platform === 'win32' ? s.replace(/^\/([a-zA-Z])\//, '$1:/') : s;
}

/**
 * Reason string when the target is a non-whitelisted file directly in the repo root, else null.
 * @param {string} filePath  tool_input.file_path (absolute or relative to root)
 * @param {string} root      repo root
 * @param {string} [platform=process.platform]
 */
function rootWriteViolation(filePath, root, platform = process.platform) {
  if (!filePath || !root) return null;
  const P = pathFor(platform);
  const r = P.resolve(normalizeForPlatform(root, platform));
  const target = P.resolve(r, normalizeForPlatform(filePath, platform));
  const dir = P.dirname(target);
  const same = platform === 'win32' ? dir.toLowerCase() === r.toLowerCase() : dir === r;
  if (!same) return null;
  const base = P.basename(target);
  if (ROOT_WHITELIST.has(base)) return null;
  return `Blocked: "${base}" would be a loose file in the repo root. Allowed root files are only the ` +
    `whitelist in scripts/precommit-guards.js (CLAUDE.md § Core safety protocols). Put throwaway ` +
    `files in scratch/ and keepers in scripts/, docs/ or diagnostics/.`;
}

/** Reason string when a shell command redirects to `nul`, else null. */
function nulRedirectViolation(command) {
  const c = String(command || '');
  if (!NUL_REDIRECT_RE.test(c) && !NUL_POWERSHELL_RE.test(c)) return null;
  return 'Blocked: output redirected to "nul" (on Windows this can create a real file named nul in ' +
    'the repo). Use /dev/null in Bash or $null (e.g. "| Out-Null" or "> $null") in PowerShell.';
}

/**
 * Decide for one hook payload.
 * @returns {{code:0|2, reason:string|null}}
 */
function evaluate(payload, root, platform = process.platform) {
  if (!payload || typeof payload !== 'object') return { code: 0, reason: null };
  const tool = payload.tool_name;
  const input = payload.tool_input || {};
  let reason = null;
  if (WRITE_TOOLS.has(tool)) {
    reason = rootWriteViolation(input.file_path || input.notebook_path, root, platform);
  } else if (SHELL_TOOLS.has(tool)) {
    reason = nulRedirectViolation(input.command);
  }
  return reason ? { code: 2, reason } : { code: 0, reason: null };
}

function main() {
  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch {
    return 0; // fail open on unreadable / non-JSON input
  }
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const { code, reason } = evaluate(payload, root);
  if (reason) process.stderr.write(reason + '\n');
  return code;
}

if (require.main === module) {
  let code;
  try { code = main(); } catch { code = 0; }
  process.exit(code);
}

module.exports = { rootWriteViolation, nulRedirectViolation, evaluate, normalizeForPlatform };
