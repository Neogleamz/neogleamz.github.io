---
model: sonnet
description: "Test-first workflow for pure logic: engine calculations, data maths and utility functions in assets/js/*-engine.js. Write a failing Jest test against the real engine, then the smallest code that passes. (triggers: /test_driven_development, write a test first, use tdd, test-driven, red green)"
allowed-tools: Read, Grep, Glob, Edit, Write, Bash(npx jest*), Bash(npm test*), Bash(git status*), Bash(git diff*)
---

# Test-First Standard

**Scope.** Required for pure-logic changes in `assets/js/*-engine.js` (and other pure helpers) that have or should have a `tests/*.test.js`. Not required for DOM / `index.html` / CSS work (CLAUDE.md § Plugins & precedence, TDD bullet).
**Precedence.** This is the project's version of `superpowers:test-driven-development` and it wins. You may use that skill's red-green-refactor method; its "always, no exceptions" and "delete code written before the test" rules do not apply outside the scope above.

**Project setup (already in place — do not ask about it).** Jest 30 + `jest-environment-jsdom` ([jest.config.js](jest.config.js): `testEnvironment: 'jsdom'`, `setupFiles: tests/setup.js`, `testMatch: tests/**/*.test.js`). Tests live in `tests/<module>.test.js`.
**Real engine, never a replica.** Tests load the real file (`require('../assets/js/<engine>.js')`) after stubbing the globals it needs (e.g. `window.sysLog = jest.fn()`, a minimal `document.body.innerHTML`). Never copy the function under test into the test file. See [tests/forensic-engine.test.js](tests/forensic-engine.test.js) for the pattern.

1. **Find the home.** Locate the engine function and its existing `tests/<module>.test.js`; create that file only if none exists.
2. **Write the test first.** Describe the expected behaviour with concrete numbers (for money: penny-exact expected values, following the locked STATZ / PROFIT FORENSICZ rules in memory).
3. **Red.** `npx jest tests/<module>.test.js`. Show the output: it must fail **for the right reason** (wrong value / missing function), not a load or syntax error.
4. **Green.** Write the smallest engine change that makes it pass. No extra features.
5. **Verify.** Re-run the file, then the full suite with `npm test`; show the pass counts (CLAUDE.md § Verification mandate).
6. **Refactor** only while green, re-running after each change.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

| Phase | Command | Result |
|---|---|---|
| 🔴 Red | `npx jest tests/<module>.test.js` | ❌ N failed — reason in one line |
| 🟢 Green | `npx jest tests/<module>.test.js` | ✅ N passed |
| 🧪 Full suite | `npm test` | ✅ N passed / ❌ N failed |

Then the test and the engine change as fenced code blocks, and a `> [!TIP]` with the next step (back to `/bucketlist` validation or `/bug-hunter` step 7).
