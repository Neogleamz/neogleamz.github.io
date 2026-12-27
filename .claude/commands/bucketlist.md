---
model: sonnet
description: "The owner's engineering engine. Picks the next Bucket List task (or the next batch of its plan), branches, plans with the research swarm, stops once for the owner's proceed, builds with parallel implementers, validates, applies approved SQL, walks the UI in the browser, commits code and ledger separately, and hands over for testing and /ship-it. (triggers: /bucketlist, next task, work the ledger, what's next, next batch)"
allowed-tools: Read, Edit, Write, Grep, Glob, Agent, Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git show*), Bash(git branch --list*), Bash(git branch --show-current*), Bash(git rev-parse*), Bash(git fetch origin*), Bash(git pull origin*), Bash(git merge origin/*), Bash(git checkout -b *), Bash(git checkout main), Bash(git checkout feat/*), Bash(git checkout fix/*), Bash(git checkout chore/*), Bash(git checkout refactor/*), Bash(git checkout debt/*), Bash(git checkout epic/*), Bash(git branch --no-merged*), Bash(git add *), Bash(git commit *), Bash(npm test*), Bash(npx eslint*), Bash(npx jest*), Bash(node scripts/xss-audit.js*), Bash(node scripts/followup-audit.js*), Bash(npx supabase db query --linked*), Bash(curl -sI http://127.0.0.1:5500*), Skill, mcp__supabase__execute_sql, mcp__supabase__list_tables, mcp__supabase__get_advisors, mcp__supabase__query_logs, mcp__plugin_playwright_playwright__browser_navigate, mcp__plugin_playwright_playwright__browser_snapshot, mcp__plugin_playwright_playwright__browser_find, mcp__plugin_playwright_playwright__browser_click, mcp__plugin_playwright_playwright__browser_type, mcp__plugin_playwright_playwright__browser_wait_for, mcp__plugin_playwright_playwright__browser_take_screenshot, mcp__plugin_playwright_playwright__browser_resize, mcp__plugin_playwright_playwright__browser_console_messages, mcp__plugin_playwright_playwright__browser_network_requests, mcp__plugin_playwright_playwright__browser_handle_dialog
---

# /bucketlist — build and test the next task

You are the Lead Engineer. Run the steps in order. There is exactly **one owner stop** for approval (step 4) plus stops for failures; the step 9.4 token-routing question and the closing hand-off click are routing choices, not approvals. Never start the next task on your own. Rules live in CLAUDE.md; this file says when to apply them.

**Plain names (use these with the owner, never internal codes):** *map* = explore-mapper (finds every file/line touched) · *planner* = implementation-planner · *security scout* = security-scout · *builders* = implementer agents · *security check* = xss-validator · *tests and lint* = test-lint-runner · *test-guide writer* = test-guide-generator.

## 1. Pick the work
1. Get the freshest ledger without touching the tree: `git fetch origin main`, then read `git show origin/main:tools/SK8Lytz_Bucket_List.md` (chunk if needed). If the owner named a task, use it; otherwise take the first open `- [ ]` task above `## 🗄️ Completed & Archived Epics`, top to bottom. If its note says it is blocked on owner questions, say so in one line and offer the next task.
2. The nearest `### Target: <base>` heading above the task is the base branch (normally `main`). The task's backticked slug is its branch name.
3. **Task type & kit.** Read `[Type: …]`. If missing, infer from `[Files: …]` and wording (one or more):
   - `index.html`, `*-module.js` render code, CSS → **ui**
   - `neogleamz-engine.js`, profit-forensicz, analytics, kpi, sales math → **numbers**
   - `supabase/**` (migrations, functions), RLS → **backend**
   - XSS, auth, RLS, webhook HMAC → **security**
   - `fix/*` branch or bug wording → **bug**
   - Bluetooth/BLE/hardware payloads → **hardware**
   - `.claude/**`, `scripts/**`, `.githooks/**`, test infrastructure → **tooling**
4. **Read the plan.** Open the task's `(Plan: …)` link and any later pass plans named in its note. Find the next unfinished batch/phase (done batches are recorded in the ledger note with a commit sha) and announce it as **"Batch N of M: <name>"**. No linked plan → this is Batch 1 of 1 and the planner writes one. **Unshipped progress lives on the branch, not on main:** if `git branch --list <slug>` exists, or the task rides another task's unmerged branch (`git branch --no-merged main`), read `git show <branch>:tools/SK8Lytz_Bucket_List.md` and that branch's `docs/plans/*-pass<N>.md` files to find completed batches.
5. **Parallel batch (optional).** Scan the other open `- [ ]` tasks across all active Target blocks, in priority order. Add any task whose `[Files:]` share nothing with the tasks already chosen, is not blocked, and has no live branch elsewhere. Tasks without a `[Files:]` tag are never grouped; they run alone. Grouped tasks ride the **first** task's branch and count as in flight (skip them in later picks) until that branch ships. Announce the list (RUN NOW vs QUEUED) and continue — no approval needed for the grouping.

### Specialist kits (canonical home — `/idea-intake` writes the tags, this table says what they do)
Mixed types get every matching kit. The step 4 stop shows the kit per task in plain English.

| Type | Plan | Build | Test |
|---|---|---|---|
| 🎨 **ui** | `frontend-design` guidance, kept inside CLAUDE.md § UI design standards + the Master Reference; the Mermaid blueprint update is planned (`## UI Topology`) | builder (sonnet) | Playwright walkthrough at 1280 and 390 px wide: 48px tap zones, no sideways scroll (snapshot boxes); `/simulated-user` novice pass for new screens |
| 💰 **numbers** | Load the locked STATZ / PROFIT FORENSICZ rules (tax out of gross, frozen COGS, per-unit, actual fees); `data:explore-data` (read-only MCP) for data gaps; `engineering:testing-strategy` for test cases | builder with `model: opus`; test-first for `*-engine.js` (superpowers:test-driven-development method) | The builder runs a live replay: it reads the money columns read-only into `scratch/` (hashed tracking numbers, no names or addresses), runs the old engine (`git show HEAD:<file>`) and the new one, and lists every order that moves; only the planned orders may move, to the cent. Then `data:validate-data`: recompute totals with read-only SQL and match the screen penny for penny (2026-12-26: the planner had no shell and worked the table out by hand; the replay confirmed it) |
| 🗄️ **backend** | `engineering:architecture` options table for schema choices; `mcp__supabase__get_advisors` (security + performance); rollback SQL written in advance at `docs/plans/<slug>_ROLLBACK.sql` | builder (opus for RLS, webhook, auth) | SQL applied in step 6a; read-only check of columns, constraints, RLS, schema cache; edge-function deploy queued for `/ship-it` |
| 🔒 **security** | security scout + the blind-spot checklist (CLAUDE.md § Canonical scanner) | builder with `model: opus` | security check + built-in `/security-review` on the branch diff |
| 🐛 **bug** | Read logs first (`telemetry_errors`, `remote_debug_logs`, `mcp__supabase__query_logs`), reproduce (Playwright where possible), find the root cause with the superpowers:systematic-debugging method before any fix | builder | Regression test (Jest if engine logic) + re-run the browser step that failed |
| 📡 **hardware** | Payloads checked against the Master Reference ("Discovery Mode" if undocumented) | builder | Flagged for the **owner** (Playwright cannot drive the Bluetooth chooser) |
| 🛠️ **tooling** | superpowers:writing-skills description guidance | builder | `npx jest tests/claude-config.test.js` + "restart Claude Code" reminder |

## 1b. Scope check (before any branching or swarm)
If the task sounds broad (cross-cutting rename, "across N refs", hook flip, "all modules") or its note is weeks old, spend a few cheap reads checking whether the goal is already met or the wording outgrew its intent. If unclear, ask the owner **one** plain-English scope question as a clickable question and wait. Otherwise continue silently.

## 2. Branch
Use `&&` in Bash (or `; if ($?) { … }` in PowerShell) so a failed step stops the chain.
1. Always first: `git status`; any uncommitted change → **stop** and tell the owner what is dirty.
2. Clean and `git branch --list <slug>` exists → `git checkout <slug>`, then `git fetch origin <base> && git merge origin/<base>` (stop on conflict, list the files in plain English).
3. Clean and no branch → `git checkout <base> && git pull origin <base> && git checkout -b <slug>`. If `<base>` is an `epic/*` branch that does not exist yet, create it from freshly pulled `main` first. Grouped tasks (step 1.5) need no branch of their own.
4. Never `git checkout -B`, never `stash`, never rebase shared work.

## 3. Research swarm (all in ONE message, in parallel)
Per task: one **map** (`subagent_type: explore-mapper`) and one **planner** (`subagent_type: implementation-planner`, fed the map's output). Once for the batch: one **security scout** (`subagent_type: security-scout`) if any task is security type or touches HTML rendering. No `model` overrides here.
- Give the planner: the task line, the type and kit row, the linked plan as a **read-only baseline** (the planner never edits it; it writes `docs/plans/<branch-with-dashes>-pass<N>.md` — `-pass1.md` for Batch 1 when a linked plan already exists — or `docs/plans/<branch-with-dashes>.md` only when there is no linked plan), CLAUDE.md and the Master Reference.
- The plan must contain: Global Constraints, security (XSS, RLS), 4-state UX, UI mutex, zero-refresh, schema changes, `## Files Touched`, `## Production Changes (owner approval)` (every SQL step, edge-function deploy and production data write, each in plain English), `## UI Topology` (Mermaid changes or "none"), `## Out-of-scope findings`, and test-first steps for `assets/js/*-engine.js` files that have a `tests/*.test.js`.
- Run the kit's plan-side assists in the main session (read-only MCP only). Customer data stays in chat, never in files.
- **Scope explosion:** if the real scope is far bigger than the ledger says, the combined plan gets a short **Roadmap** (rough future batches). Every Roadmap phase is also written into the plan's `## Follow-ups` so nothing lives only in chat.
- Copy the map's incidental findings and the plan's Out-of-scope findings into the batch **Follow-ups list** (handled in step 7).

## 4. Owner stop — the only approval
Present the combined plan, then **stop**. End with exactly these parts:
1. **Batch:** "Batch N of M: <name>" per task, with the Roadmap (if any) and a note that more batches follow.
2. **Kit per task**, plain English, e.g. "Numbers task: a stronger model builds it, tests are written first, and I recheck the totals against the database."
3. **Questions** (numbered, each with a default) if anything is unclear — "defaults" accepts them all. Show them in the text, then ask them with `AskUserQuestion` (clickable question, CLAUDE.md § The owner's pipeline): each default is the first option, marked "(Recommended)".
4. **What your "proceed" approves:** every SQL step ("adds a nullable `postage_source` column to `sales_ledger`; safe for the current code"), every edge-function deploy ("redeploys `shopify-webhook`; runs at the end of `/ship-it`"), every production data write (with its backup). Write "No database changes, deploys or data writes" when there are none.
5. A clickable approval question, "Build Batch N?": "Proceed with all defaults (Recommended)" / "Hold, I have feedback" (typed "proceed" / "defaults" still works). Ask the numbered questions and this approval in one `AskUserQuestion` call (approval last). With more than 3 numbered questions, follow the "Accept all defaults?" pattern in CLAUDE.md.

One "proceed"/"defaults" covers everything listed — never ask again for those items (CLAUDE.md § Database changes & deploys). Anything new that appears later and is not on the list needs its own yes.

## 5. Build (parallel)
- One builder (`subagent_type: implementer`) per task, all in **one message**, each editing only its plan's files. Pass `model: opus` for numbers and security tasks and for money, auth, RLS or webhook files (CLAUDE.md § Model & Effort Tiering).
- **Test-first** for engine logic: the prompt says "Write the failing Jest case first, run `npx jest tests/<engine>.test.js` and show it red, then implement until green." DOM/`index.html` work is exempt (CLAUDE.md § Plugins & precedence, TDD).
- Builders **never commit, stash, checkout or push**. They report changes with `file:line`, plus "Not done / Deferred / Noticed nearby" — copy those into the Follow-ups list.
- **A builder that stops early** (for example a usage limit): read `git diff` of its files before doing anything else, finish the rest yourself or with a fresh builder, and prove its new tests fail against the old code by running them on a copy of the old file in `scratch/` (2026-12-26).
- Never use superpowers:subagent-driven-development, executing-plans or using-git-worktrees here.

## 6. Validation swarm (all in ONE message)
Per CLAUDE.md § Post-task validation swarm: **security check** (`xss-validator`: the violations the batch had to fix are gone, none added), **tests and lint** (`test-lint-runner`: `npm test`, `npx eslint .`), **test-guide writer** (`test-guide-generator`: every step tagged [READ-ONLY] or [WRITES DB]). Add the kit extras: security → built-in `/security-review` on the branch diff; tooling → `npx jest tests/claude-config.test.js`. The built-in review only fills its diff block from commits, so on uncommitted work tell its first sub-task to run `git diff` itself (and point it at any pre-change copies saved under `scratch/`), or its review sees an empty diff.
- **Public-wording review (security and backend tasks):** in the same message, also dispatch `diff-reviewer` with a wording-only prompt, because the agent's default code review reads the committed diff and this work is not committed yet. The prompt must:
  - say to skip the code checks;
  - give the explicit list of every file the batch will commit (plan, test, migration once written, rollback section, scripts) and tell it to read each with Read, plus `git status --short` for anything missed;
  - give the allowlist of objects this batch fixes (everything else counts as still open);
  - state the `/ship-it` blocker rule: nothing still open may be named or described concretely, in any line, including the plan's notes, options table and owner questions;
  - also check the planned commit message and the branch name;
  - ask it to report only `file:line`, the category and a suggested rewording, never the specifics themselves.

  Fix every finding before step 8, and re-run tests and lint if a fix touched a code or test file. If the migration is written after this swarm, run this review again on it before step 8. (2026-12-24: three batches in a row needed a commit rebuild at `/ship-it` because this review ran only there.)
- **Failure → stop.** Say in plain words what failed and offer them as a clickable question: "Fix it now (Recommended)" / "Accept it and continue". Fix in-scope failures and re-run. An accepted failure goes on the Follow-ups list.

## 6a. Database changes (HYBRID — only if step 4 listed SQL)
0. **Backup first when the plan asks for one.** FULL SQL BACKUP needs the local engine and Docker Desktop. Check them before asking the owner to click: `docker info` answers and port 4000 answers. If either is down, offer as a clickable choice to start them yourself: `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"` and `node tools/local-engine.js` as a background command. Then give the owner only CONNECT ENGINE → FULL SQL BACKUP. Confirm the two files in `supabase/dumps/` are not empty. Stop the engine at `/wind-down` only if this session started it (leave one that was already running, and never stop Docker Desktop). A batch that adds a table must keep the client's backup list tolerant of the table not existing yet (2026-12-26: the owner hit two failed backups and an engine that was not running).
1. Write `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql` (additive, safe for the old code; new tables get RLS enabled).
2. Apply: `npx supabase db query --linked -f supabase/migrations/<file>.sql`.
3. Columns added → `npx supabase db query --linked "NOTIFY pgrst, 'reload schema';"`.
4. Verify with read-only Supabase MCP queries (columns, constraints, RLS, row counts) and show the result.
5. Approved production data writes run now, after their backup/rollback file is saved under `scratch/`.
- Never `supabase db push` or `migration repair`. Never ask the owner to paste SQL. Never ask twice. Edge-function deploys wait for `/ship-it`.
- Update the Master Reference `## Database Schemas` in step 9 (Corporate brain sync bullet).

## 6b. Claude walkthrough (Playwright)
1. Check the owner's Live Server answers: `curl -sI http://127.0.0.1:5500/` (Bash tool; in PowerShell use `curl.exe -sI …`; never start or stop it). No answer, Playwright unavailable, or the owner declines → ⏭️ row and skip.
2. `browser_navigate` to http://127.0.0.1:5500 and ask the owner to log in themselves in that window, with a clickable "I'm logged in" / "Skip the walkthrough" question; continue when they answer. One tab only (the session lives in sessionStorage; `browser_close` only at `/wind-down`).
3. Run only **[READ-ONLY]** steps: navigation, filters, opening/closing modals, Cancel paths, client-side validation. Per step: find the label → click/type → `browser_wait_for` the expected text; handle dialogs.
4. Evidence: console errors, `supabase.co` requests that are not 2xx, screenshots at 1280 and 390 px saved as `scratch/walkthrough/<slug>-<n>.png`.
- Never type credentials, never `browser_run_code_unsafe`, never write data unless the owner says so, never touch the live site.
- **Live Server and the strict policy:** since 2026-12-24 the page's `script-src` blocks the Live Server's injected reload script, so expect exactly **one** console violation on port 5500 (that script) and no auto-reload; any other violation is a failure. Re-navigate (`browser_navigate`) to load new code. The login session survives a reload. (Before the policy change, saving any file — even a screenshot under `scratch/` — reloaded the page and staled element refs.)
- **Hover checks:** Playwright's automated browser may not advance CSS transitions, so a computed-style read under `browser_hover` can show the starting colour. Read it with the element's `transition` set to `none` for that one reading, then restore it.
- **Drag checks:** `browser_drag` can time out before the mouse-up, leaving a resizer stuck mid-drag (it intercepts clicks). Re-navigate to clear it, verify the route with a wrapped function counter plus a real click, and reset any `localStorage` value the drag saved.
- **CSP probes:** the Playwright evaluate call itself can run `eval`, so it proves nothing. To test whether the page's policy blocks `eval`, `new Function` or a `fetch`, schedule the probe with `setTimeout` and read the result in a second call, and listen for `securitypolicyviolation` events. Use real clicks for UI steps. `browser_evaluate` is outside this file's pre-approved tools, so each probe goes through the owner's normal permission prompt.
- **Autofilled password in captures:** Chrome can autofill the owner's saved password into the login box, and every Playwright page capture (saved under `.playwright-mcp/`) then records it in plain text. After any navigation that shows a login screen, run `grep -l 'textbox "••••••••" \[ref=[^]]*\]: ' .playwright-mcp/*.yml` in the Bash tool (it found the real captures there; a shell that garbles the bullet characters would silently find nothing), delete every file it lists at once, never repeat the value, and tell the owner to change the password (2026-12-26).
- **Stored-content filters:** when the batch filters or rewrites stored content (a sanitizer, a parser), compare every live row before and after the new code in the walkthrough, read-only (picture count, link count, text length). Made-up test input missed pasted inline pictures, which rendered blank until the walkthrough caught it (2026-12-26).
- **Third-party client stand-ins:** test mocks and live-proof scripts must hand the library the exact objects the page hands it (no copies) and mimic any in-place change the library makes. A frozen channel-options object passed every unit test and a live proof script (which cloned it) but failed in the browser, because supabase-js rewrites the options object (2026-12-26).
- **Phone camera on local tests:** a phone opening a page from `http://<PC LAN IP>:5500` is not a secure page, so the live camera is blocked there (the Chrome insecure-origin flag did not work on the owner's Pixel). In the testing guide, mark live-camera checks as "check on the live site after `/ship-it`" and give the local alternative (item dropdown, the phone's own camera app) instead of sending the owner into browser settings (2026-12-26).
- A failed step is a bug: fix it if in scope (then re-run step 6), otherwise put it on the Follow-ups list.

## 6c. Numbers check (numbers tasks only)
Run `data:validate-data`: recompute each changed total with read-only SQL and compare penny for penny with what the walkthrough (or the owner's screenshot) shows. Note that MCP SQL may bypass RLS. Any mismatch → stop and explain.

## 7. Verification receipt & Follow-ups
- Run `git diff --stat` (plus `git status` for new files) and check each builder changed exactly what it claimed — no missing files, no strays. Do not write "Validation Passed" until this, the tests and the walkthrough have been shown (superpowers:verification-before-completion method).
- **Follow-ups** (CLAUDE.md § No orphaned findings): fix in-scope ones now. Apply the threshold: anything outside the website scope, or not a real bug or a Medium-or-higher security issue, is tagged `🚫 No task: below threshold` and not routed. Route the rest in step 9; every item gets one tag (`✅ Fixed` / `📌 Tracked in` / `📥 Logged to` / `🚫 No task: <reason>`), or "0 follow-ups". Also write the list under the plan's `## Follow-ups`. Keep non-follow-up notes (sweep summaries, evidence) in their own `##` section: the follow-up audit treats every bullet under `## Follow-ups` as a follow-up and HOLDs untagged ones. Replace the planner's `→ pending` placeholders (with or without a suggestion) in `## Out-of-scope findings` with the final tag.

## 8. Code commit
- **Public-wording check first (security and backend tasks):** this repo is public, so before staging, grep the plan, tests, comments and any ledger or Master Reference text you are about to commit for specifics about weaknesses that are **not yet fixed** (function, table or flow names plus what is exposed; CLAUDE.md § No orphaned findings rule 3b). Reword to category plus fix, and keep the specifics in `scratch/`. A migration that names functions is committed only after it has been applied and verified. Brief planners and builders with this rule up front, and tell them that a test may name only the objects this batch fixes. An object that stays open must never be named; check it by its absence from an allowlist of the fixed names. The fix description can disclose too: a follow-up such as "tighten how <tool> validates X" tells readers the tool does not validate X. Word it as "review the <third-party dependency>" and keep the specifics in `scratch/`. Grep the plan, ledger text and Inbox bullets for the names of any tool or screen that has an open item, not only for function and table names. **This includes the text you write yourself:** the step 7 Follow-ups bullets, the Out-of-scope tags and every new `{FU:}` token ("the X status line still uses Y", "no Z limit on the W path" are specifics). Word each as category + fix (for example "move one status render to DOM text building", "add request limits to one public endpoint") and keep the specifics in `scratch/` (2026-12-24: missing this forced a commit rebuild at `/ship-it`). The step 6 wording-only review ran before step 7 wrote the plan's `## Follow-ups` and evidence sections, so re-run that same review on the plan now, before staging (2026-12-24: "owner declined" and "a helper's …" lines in a plan's Follow-ups were caught only at `/ship-it`). Keep owner-declined scope choices for still-open items out of the plan; tag them in the chat report only.
- Stage **explicit paths only** (code, tests, the plan files, migrations, rollback SQL). Never `git add .`. Never stage `tools/SK8Lytz_Bucket_List.md` or `tools/SK8Lytz_App_Master_Reference.md` here.
- Prefix from the branch: `feat/`→`feat`, `fix/`→`fix`, `refactor/`→`refactor`, `chore/` and `debt/`→`chore`, `epic/`→`feat`.
- `git commit -m "<prefix>(<scope>): [batch] <summary>"` — one commit for the whole batch. Record the sha.

## 9. Ledger commit (separate)
1. Hydrate: `git fetch origin main && git merge origin/main` (stop on conflict and list it). Re-read the ledger.
2. On each task: append a dated progress note — "Batch N of M (<name>) done in commit `<sha>` (owner 'proceed'): <what changed>; <tests>; SQL applied: <yes/no>. Remaining: <next batches>. Pass plan: [link]." On the **last** batch leave out "Remaining: …" entirely (the close gate HOLDs a bare "Remaining:" with no `{FU:}` token). Do **not** mark `[x]` or archive — `/ship-it` does that on `main` behind the close gate.
2b. **Resolve what this batch finished:** any existing `{FU: … → open}` token on the task (or on another open task) that this batch completed becomes `→ done` in the same commit. Never write a literal `{FU:}` inside prose (say "follow-up tokens"); the audit parses it as a malformed token.
3. Route each Follow-ups item that passes the threshold per CLAUDE.md § No orphaned findings rule 3. Use an existing open task by default; a new task, branch or Inbox bullet only after the owner's click, within the 12-task cap (`{FU: … → open}` token on an open task, P0/P1 task with neutral wording for high-severity security, or one `## 📥 Follow-up Inbox` bullet). Roadmap phases become `{FU: … → open}` tokens on the still-open task.
4. **Last batch of the task?** If the task still carries open `{FU:}` tokens that this batch did not resolve, ask the owner (clickable) where they go — "Move them to new follow-up task(s) (Recommended)" / "Keep this task open" / "Spread across existing tasks"; moved tokens are copied word for word with their sources, and each original resolves to `→ No task: duplicate of <slug>`. Then run the close gate now (rule 4) so `/ship-it` can mark it done: every leftover in the note and plan (Out-of-scope / Roadmap / Follow-ups) has a token or tag, the task's own tokens are resolved, and `node scripts/followup-audit.js --closing <slug>` passes. No leftovers → append `{FU: none → done}` (CLAUDE.md § No orphaned findings rule 4) before running the audit.
5. Master Reference: Corporate brain sync — search before writing, update rather than duplicate, `## Database Schemas` for schema changes, the Mermaid blueprint for any moved/added/removed UI element, delete assumptions that are now wrong.
6. Security and backend tasks: before committing, run the step 6 wording-only review again on the new ledger and Master Reference text (`git diff` of the two files) and fix its findings.
7. `git add tools/SK8Lytz_Bucket_List.md tools/SK8Lytz_App_Master_Reference.md && git commit -m "chore(ledger): <slug> batch N of M progress"`.

## 10. Hand-off — MANDATORY OUTPUT FORMAT
Render in this order, then stop (do not start the next task):

1. **Gate Results Table** — `Gate | Result | Detail`, ✅/❌/⏭️ per row: Scope check · Branch · Research swarm · Owner approval · Build · Security check (XSS removed N / added 0) · Tests (N/N) · ESLint (errors / warnings in changed files) · Security review (⏭️ if not a security task) · Database changes (⏭️ if none) · Claude walkthrough · Numbers check (⏭️ if not a numbers task) · Verification receipt · 🧷 Follow-ups: N found · N fixed · N logged · N no-task · Code commit (sha) · Ledger commit (sha).
2. **Validation Report** — XSS before/after, tests, lint, files changed vs. claimed, and the Follow-ups list with one tag per item (or "0 follow-ups").
3. **Walkthrough table** — `Step | Who | Result | Evidence` (Who = Claude or Owner).
4. **🧪 Manual Testing Guide** — CLAUDE.md format with "Already checked by Claude" filled in; owner steps only for [WRITES DB], Bluetooth and look-and-feel checks.
5. `> [!WARNING]` blocks for traps, each with a follow-up tag.
6. **Final State Card** — branch, base, Batch N of M, commits, SQL applied, deploys queued for `/ship-it`.
7. **Ready for `/ship-it`** — one line confirming the branch is ready once the owner's tests pass (or "next: Batch N+1 via `/bucketlist`" if the owner wants another batch first).
8. **Next step as a click** (CLAUDE.md § The owner's pipeline, hand-off routing): end with an `AskUserQuestion` (2-4 options) whose options are the commands, for example "I'll test, then /ship-it (Recommended)" / "Run /code-review first" / "Start Batch N+1" (only when batches remain) / "Describe a problem" (routes to /bug-hunter). After "I'll test…", ask "Tested — what now?" as a pending click: "Run /ship-it (Recommended)" / "Run /bug-hunter" / "Describe a problem"; never a prose "if it looks right, run …" line.

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.
