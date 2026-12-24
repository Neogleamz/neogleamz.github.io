#!/usr/bin/env node
/**
 * install-git-hooks.js — points git at the tracked hooks folder (.githooks/).
 *
 * Runs automatically via `npm install` ("prepare" script). It never writes or overwrites a hook
 * file: .githooks/pre-commit is tracked in git and is the single source of truth.
 */

'use strict';

const path = require('path');
const { execSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..');

try {
  execSync('git config core.hooksPath .githooks', { cwd: repoRoot, stdio: 'inherit' });
  const value = execSync('git config core.hooksPath', { cwd: repoRoot, encoding: 'utf8' }).trim();
  console.log(`core.hooksPath = ${value}`);
} catch (err) {
  // Not a git checkout (e.g. a packed tarball): nothing to install, never fail `npm install`.
  console.warn('install-git-hooks: skipped (' + err.message.split('\n')[0] + ')');
}
