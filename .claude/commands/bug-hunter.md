---
model: opus
description: "Find the real root cause of a reported bug from logs and a reproduction, propose a plain-English fix, wait for approval, then fix it on a branch with a regression test. Has a deep mode (three theories + sysLog probes) for hard bugs. (triggers: /bug-hunter, this is broken, bug, error, fix this error, fix this crash, fix this bug, debug this, critical bug, let's debug)"
allowed-tools: Read, Grep, Glob, Edit, Write, Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git branch*), Bash(git fetch*), Bash(git checkout -b*), Bash(git add*), Bash(git commit*), Bash(npm test*), Bash(npx jest*), Bash(npx eslint*), Bash(node scripts/xss-audit.js*), Bash(node scripts/followup-audit.js*), Bash(curl -s*)
---

# Bug Hunter Workflow

Runs when the owner reports a bug in any words ("this is broken: …", a stack trace, an error message, "debug this", "critical bug", "let's debug"). This command owns bugs: `superpowers:systematic-debugging` is the **method** inside steps 2-3; it never replaces this workflow's approval stop or output format (CLAUDE.md § Plugins & precedence). Do not use `engineering:debug`.

## Standard mode

1. **Logs first (before asking the owner anything).** Read what the system already recorded, via the read-only Supabase MCP:
   - `telemetry_errors` and `remote_debug_logs` — newest 20 rows (check the columns with `list_tables` first; select only the columns you need, no customer data in chat).
   - Edge-function logs (`get_logs`, service `edge-function`) when the bug touches order ingest / `shopify-webhook` / `shopify-force-sync`; API/Postgres logs for RLS or query errors.
   - `git log -10 --oneline` and `git diff main...HEAD --stat` for recent changes near the symptom.
2. **Reproduce.** Where possible reproduce it yourself with Playwright per CLAUDE.md § Plugins & precedence (Playwright rules): confirm `http://127.0.0.1:5500` answers (never start or stop that server), `browser_navigate`, ask the owner to log in themselves in that window, then run only read-only steps. Quote the evidence: `browser_console_messages` (error level) and any failing `supabase.co` request from `browser_network_requests`. If it needs a database write, Bluetooth, a print window or a download, ask the owner to reproduce it and paste the console output. Only ask the owner when steps 1-2 come back empty.
3. **Root cause (systematic-debugging phases 1-3).** Trace from the evidence to the exact file and line; compare with nearby working code; form one hypothesis and confirm it before proposing anything. No guess-fixes. If the first hypothesis fails or the evidence is ambiguous, switch to **Deep mode** below.
4. **Explain and propose (HALT).** Render the diagnosis (output format below): what broke and why in plain English, then the proposed fix. Wait for the owner, asking with a clickable question: "Apply the recommended fix (Recommended)" / "Hold, I have feedback". Approval words, typed or clicked: **"proceed"**, **"defaults"** (use the recommended fix) or **"apply fix"** (kept as an alias). The one approval covers everything listed under "your proceed approves".
5. **Branch.** If the current branch is the `feat/*`/`fix/*`/`chore/*`/`refactor/*`/`debt/*` branch of the task the bug belongs to, fix it there. Otherwise (on `main`, or an unrelated branch) start fresh: `git fetch origin main` then `git checkout -b fix/<slug> origin/main`. If the working tree is dirty on an unrelated branch, stop and ask (never stash).
6. **Fix + regression test.** Apply the smallest fix that removes the root cause (CLAUDE.md § Hard constraints, § DOM security, § Coding preferences). Add a short comment above the fix saying what was patched. If the bug is in engine logic (`assets/js/*-engine.js`), write the failing Jest test first per `/test_driven_development`; for DOM bugs, the regression check is re-running the failing browser step.
7. **Validate.** Run CLAUDE.md § Post-task validation swarm (`xss-validator`, `test-lint-runner`, `test-guide-generator` in parallel). Re-run the step-2 reproduction and quote the now-clean console/network evidence (§ Verification mandate).
8. **Commit.** Stage only the fixed files plus the test: `fix(<module>): <what was fixed>`. If an earlier attempt failed, make the next attempt a new commit; never amend.
9. **Testing guide.** Output the guide in CLAUDE.md § Manual testing guide format (Claude-run checks first, owner-only steps after).
10. **Follow-ups.** Every secondary bug, unchosen theory that points at a real defect, declined or partial fix, and warning in a touched file is handled per CLAUDE.md § No orphaned findings (fix now if in scope, else log to the Bucket List before this step ends, hydrating first and committing as `chore(ledger): …`). Each item gets one tag.
11. **Hand-off.** Back to owner testing; when the branch is good, `/ship-it` (optional built-in `/code-review` first for big fixes).

## Deep mode (hard or intermittent bugs; also the old "debug this" / "critical bug" / "let's debug" entry)

- **No logic edits yet.** Diagnosis only until the owner approves a theory.
- **Probes.** Inject `sysLog` probes into the suspect code with the real signature `sysLog(msg, isError = false, payload = null, isTelemetry = false)`:
  - state: `sysLog('Cart Check', false, { cartArray }); // BUGHUNT-PROBE`
  - crash context: `sysLog('CRASH CONTEXT', true, { stateObject }); // BUGHUNT-PROBE`
  - Never plain `console.log()`. `sysLog` already mirrors to the browser console, so read the output with Playwright `browser_console_messages`; ask the owner to paste it only if Playwright can't trigger the bug.
- **Three theories.** From the real probe output and code only, write exactly three distinct theories (Theory Matrix below). "defaults" = the highest-confidence theory; the owner may also pick 1, 2 or 3 or describe their own.
- **Probes out before any commit.** Remove every probe, then prove it: Grep for `BUGHUNT-PROBE` returns nothing and `git diff` shows no `sysLog` lines you added. Then continue at standard step 5.
- The two theories not chosen are follow-ups if they point at a real defect (step 10).

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

### 🐛 Bug Hunter Diagnosis (step 4)

#### Bug Summary Card
```
| Field | Value |
|---|---|
| 🔴 Symptom | What the owner sees, in plain words |
| 🧾 Evidence | telemetry_errors row / console error / failing request / owner paste |
| 🔴 Error Type | TypeError / ReferenceError / RLS denial / wrong number / etc. |
| 📁 Source File | [file.js](assets/js/file.js) L123 |
| 🌿 Active Branch | current branch → branch the fix will go on |
| 🔬 Mode | Standard / Deep |
```

#### Root Cause
A `> [!WARNING]` block: why it broke, in plain English first, then the exact variable, function and line.

#### Proposed Fix
A `> [!NOTE]` block saying what changes and why, then the code in a fenced block with the language.

#### 🎯 Approval Gate
A `> [!IMPORTANT]` block: "Your proceed approves: the code change in <files>, a regression test, and one fix commit on `<branch>`." Then ask the clickable approval question from step 4.

### 🔬 Theory Matrix (deep mode, replaces Proposed Fix)

| sysLog probe | File | Line | Payload tracked |
|---|---|---|---|

Then one `> [!WARNING]` card per theory: **Theory N: title** · Root cause · Evidence (from the probe output) · Fix approach (one sentence) · Confidence 🔴 High / 🟡 Medium / 🟢 Low. Approval gate: a clickable question with one option per theory (highest confidence first, "(Recommended)"; "Other" lets the owner describe their own). Typed **1** / **2** / **3** / **defaults** still works.

### ✅ Fix Result (after step 9)

| Gate | Result |
|---|---|
| 🌿 Branch | ✅ `<branch>` (new from main / existing task branch) |
| 🧹 Probes removed | ✅ / ⏭️ standard mode |
| 🧪 Regression test | ✅ `<test file>` fails before, passes after / ⏭️ DOM bug, browser re-check below |
| 🛡️ XSS | ✅ / ❌ |
| 🧪 Tests | ✅ N passed / ❌ |
| 🧹 ESLint | ✅ / ❌ |
| 🌐 Browser re-check | ✅ console clean, request 2xx / ⏭️ owner must re-test (why) |
| 💾 Commit | ✅ `<sha>` fix(<module>): … |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |

Then the Manual Testing Guide, then each follow-up with its tag, then `> [!TIP]` "Re-test it. More bugs → describe them or run /bug-hunter. All good → /ship-it (optional /code-review first for big fixes)."
