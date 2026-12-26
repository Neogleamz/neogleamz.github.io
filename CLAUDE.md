# Neogleamz OS — Project Guide (Claude Code)

Internal business-ops platform for Neogleamz / SK8Lytz (skate LED hardware). Pure **vanilla-JS** SPA served on **public GitHub Pages** (the repo root *is* the live site; pushing `main` auto-deploys). Backend is **Supabase** (project `qefmeivpjyaukbwadgaz`). There is no build step for the runtime.

> This file is the source of truth for Claude Code. The Gemini ruleset in [.agents/](.agents) is a **frozen legacy archive** (pre-rename command names, `file:///` links, Gemini tool names) — do not follow it or sync to it unless the owner asks.

## Architecture
- [index.html](index.html) (very large, inline `<style>`; no inline `<script>` blocks since 2026-12-24) — markup shell; the core app (Supabase init, login, tab switching) lives in [assets/js/system-app-core.js](assets/js/system-app-core.js), loaded in a fixed order with the `*-module.js` files from [assets/js/](assets/js) plus pinned CDN libs (with SRI hashes). Script order is pinned by [tests/csp-policy.test.js](tests/csp-policy.test.js).
- Backend: Supabase (60+ tables, RLS-gated — RLS is the only security boundary because the anon key is public). Edge functions: `shopify-webhook` (HMAC order ingest → `sales_ledger`), `shopify-force-sync`.
- **Source-of-truth docs** (read these; do not assume): [tools/SK8Lytz_App_Master_Reference.md](tools/SK8Lytz_App_Master_Reference.md) (schemas, BLE payloads, canonical UI labels/DOM targets, Mermaid blueprint) and [tools/SK8Lytz_Bucket_List.md](tools/SK8Lytz_Bucket_List.md) (task ledger — the only task tracker).

## Scope (owner's rule, 2026-12-25)
Work only on this website and the Supabase tables, routines and edge functions it uses. The **SK8Lytz phone app** (the LED skate controller) is a separate project, but its tables live in the same Supabase project. Never change its tables, row rules, routines, rights, edge functions, scheduled jobs or limits, and never log tasks for them. Before planning any database change, mark each object as website or SK8Lytz app. The sign-up path is shared: any change to it needs its own plain-English line ("this also affects SK8Lytz phone-app sign-ups") and the owner's yes. Always say "SK8Lytz phone app" by name, never just "the mobile app". (Added 2026-12-25 after a database batch touched phone-app objects without the owner realising it and was rolled back on the owner's choice.)

## The owner's pipeline (never change its order or names)
`/whiteboard` (discuss an idea) → `/idea-intake` (turn it into Bucket List tasks + plan docs) → `/bucketlist` (build and test each task) → owner bug-tests; fixes via `/bug-hunter` → `/ship-it` (merge to public `main`) → `/release` or `/release-silent` (versioning) → `/wind-down` (update every doc, skill, workflow and rule with the session's findings). Then repeat.
- **Approvals:** the owner approves with "proceed" or "defaults", typed or clicked. One approval per step covers everything that step listed — never ask twice for the same thing.
- **Clickable questions (owner's preference):** whenever a step stops for the owner's decision, ask with the `AskUserQuestion` tool instead of asking them to type. This covers approval gates, numbered questions with defaults, fix / abort / accept, a yes per item, A/B choices, "ready for the next step?" and the next-session priority.
  - Show the plan, report or evidence as normal text first. The question only carries the decision.
  - Format: 2–4 options per question, up to 4 questions per call. Put the default or recommended option first, labelled "(Recommended)". "Other" is added automatically for free-text feedback.
  - More than 4 questions: first ask "Accept all defaults?" ("Yes, all defaults (Recommended)" / "No, let me answer each"), then ask the rest in groups of 4.
  - A clicked answer counts as the typed word. Typed replies still work too.
  - Only the main conversation asks; subagents never do.
  - A plain-text question is fine only when the answer is truly open-ended (for example "paste the console error") or the tool is unavailable.
  - Plugin techniques that ask questions use the same form (for example the brainstorming method inside `/whiteboard`).
  - **Hand-off routing is a click too.** A workflow's closing "next step" offer is a clickable question whose options are the commands themselves (for example "Run /ship-it (Recommended)" / "Run /bug-hunter" / "Describe a problem"). A clicked command runs at once (its own approval gates still apply). This includes the wait after handing over a testing guide: ask "Tested — what now?" as a pending click, never a prose "if it looks right, run …" paragraph. An option that leads to a command with its own choice carries that choice in its label, so the click answers both (for example "Run /release — vX.Y.Z patch (Recommended)"; the release level is worked out before asking).
- **Plain English with the owner:** explain every internal label (batch ids, agent names, gate codes) in plain words. List approvals as "your proceed approves: …". No jargon without a one-line explanation.
- **Proactive routing:** if the owner seems unsure what to run next, name the right `/command` and say why in one sentence.

## Hard constraints (non-negotiable)
- **Vanilla only** — no React/Vue/jQuery/TypeScript. DOM via native JS. No `var` in new code (`const`/`let`).
- **Web Bluetooth only** (`navigator.bluetooth`); no Node shims.
- **Responsive Flexbox** (`vh`/`vw`/`%`/`calc`) — no `position:absolute` structural hacks or negative margins.
- **Dependency gate:** any new npm package or CDN library needs a `/dependency_diet` proposal and the owner's yes first (exact version pin; CDN libs get SRI `integrity` + `crossorigin`).

## Core safety protocols
- **Branching:** work goes on `feat/*`, `fix/*`, `chore/*`, `refactor/*`, `debt/*` (or `epic/*`) branches and merges via `/ship-it`. Only administrative `chore(ledger)`/`chore(release)` commits may go directly to `main`. Mid-session bug? `git checkout -b fix/...`, fix, await owner testing, then `/ship-it`.
- **Never** read/edit/delete files in `.git/hooks/` (the tracked hook is [.githooks/pre-commit](.githooks/pre-commit); `core.hooksPath` points there).
- **Secrets:** never read or edit `.env` / `.env.local`; use `.env.example` placeholders. Never hardcode credentials in JS/HTML. Never type the owner's password into a browser tool.
- **Surgical edits:** verify file structure with `Read` before `Edit`; never blind-overwrite. Check `git diff` after edits; roll back unrelated damage.
- **Root whitelist:** never write loose files to the repo root. Throwaway files go in `scratch/` (gitignored); keepers go in `scripts/`, `docs/` or `diagnostics/` (tracked). Allowed root files are exactly `ROOT_WHITELIST` in [scripts/precommit-guards.js](scripts/precommit-guards.js) (shared by the pre-commit hook and the Claude PreToolUse guard). Never redirect output to `nul` (on Windows it creates a real file); use `/dev/null` in Bash or `$null` in PowerShell.
- **Processes & ports:** look up the owning process before stopping anything. Never stop port 5500 (the owner's IDE Live Server) or any IDE process; stop only servers this session started.
- **Anti-hallucination:** verify payloads/schemas/UI labels against the Master Reference. Cite line numbers/hex/proof. If the Reference contradicts live code, HALT and ask.
- **Topological integrity:** never create, delete, or move any button, modal, or UI element without updating the Mermaid Architectural Blueprint in the Master Reference in the same task.
- **Trunk hydration:** on long-running branches, periodically `git fetch origin main` + `git merge origin/main` (never rebase shared work).
- **Ledger hydration gate:** before editing the Bucket List, get the latest `main` ledger (`git pull` on `main`; on a branch `git fetch origin main` + `git merge origin/main`), stop on conflict, then re-read the ledger before editing. (`/idea-intake` may instead read `git show origin/main:tools/SK8Lytz_Bucket_List.md` without merging, to leave the working tree untouched.)
- **Swarm lock:** before dispatching subagents via `/teamwork-preview`, mark the target task `[/]` and commit that ledger change first.
- **Discovery mode:** when charting undocumented protocols not in the Master Reference, explicitly declare "Discovery Mode".

## Database changes & deploys (HYBRID — owner's rule)
- **One approval.** The `/bucketlist` plan stop lists, in plain English, every SQL step, every edge-function deploy and every production data write. The owner's "proceed" approves all of them; never ask again.
- **SQL during `/bucketlist`.** After implementation and validation, write `supabase/migrations/<timestamp>_<name>.sql` and apply it with `npx supabase db query --linked -f <file>`. Changes must be additive and safe for the old code. If columns were added, run `NOTIFY pgrst, 'reload schema'`. Verify with read-only Supabase MCP queries. The MCP is read-only; the owner never pastes SQL into the SQL Editor.
- **Never `supabase db push`** and never `migration repair` without the owner's explicit yes (the remote migration history does not match the local folder).
- **Edge-function deploys at the end of `/ship-it`,** from `main`, after pre-flight checks (diff vs. deployed version, every written column exists, schema cache knows new columns). Then verify the live version. Stop only if a pre-flight check fails.
- **Corporate brain sync:** any schema/table/RLS change updates the `## Database Schemas` section of the Master Reference in the same task. New tables must have RLS enabled before they ship.

## No orphaned findings (follow-up capture)
A **follow-up** is anything noticed and not fixed by the current change: a non-blocking review finding, a scanner hit outside the change, a lint warning in a touched file, a failed check the owner accepted, a deferred/out-of-scope/Roadmap item in a plan, a "Remaining / Accepted / Known debt / carried over / needs its own task" note, a trap, or a bug found while testing.
**Keep the ledger small (owner's rule, 2026-12-25).** Tasks were creating tasks faster than they were finished: 21 open tasks and 109 open follow-ups before the 2026-12-25 triage.
- **Threshold:** a finding is logged only if it is in the website scope (§ Scope) **and** is either a real bug a user can hit or a Medium-or-higher security issue. Everything else is listed once in the step's report and tagged `🚫 No task: below threshold`. Lint warnings, naming, cosmetic tidy-ups, scanner tuning, workflow ideas and "review X later" notes are below threshold unless the owner asks for them.
- **No new tasks without the owner's click.** A finding that passes the threshold goes onto an existing open task as a follow-up token (no approval needed). A new task, new branch or new Inbox bullet needs the owner's yes through a clickable question. Subagents and reviews never create tasks; they only report.
- **Cap:** at most 12 active tasks (everything above the archive heading except 🧊 Parked). Before adding a task, offer to finish, merge or park another.

1. **Fix it now** if it is in scope (same files or same feature) and safe. Otherwise, if it passes the threshold, add it to the Bucket List before the step ends, under the rules above. Plan files, docs, chat output and archived ledger notes do **not** count as tracked.
2. **Every follow-up shown to the owner ends with one tag:** `✅ Fixed (<sha>)` · `📌 Tracked in <slug>` (an open task already covers it) · `📥 Logged to <slug | Inbox>` (this step wrote it) · `🚫 No task: <reason>`. Allowed reasons only: by design · false positive · duplicate of `<slug>` · one-off owner action · owner declined YYYY-MM-DD · below threshold. "Later" and "deferred" are not reasons: an item either passes the threshold and gets logged, or it is below threshold. A clean result says "0 follow-ups".
3. **Where it goes.** (a) An open (`[ ]`/`[/]`) task above the archive heading already covers it, or its `[Files:]` overlap and it has no live branch → append `{FU: <item in words, no code> (from <source>) → open}` to that task line. (b) High-severity security → its own P0/P1 task, neutral wording (no exploit details in the public ledger; details stay in `scratch/` until fixed). The same neutral wording applies to plans, tests, the Master Reference, commit messages and task slugs for anything **not yet fixed**: describe the weakness category and the fix, never the function, table or flow it is in. A migration may name functions only once it is applied. If specifics were already committed but not pushed, rebuild those commits instead of pushing them (see [ship-it.md](.claude/commands/ship-it.md) step 3). (c) Otherwise → one bullet in `## 📥 Follow-up Inbox`: `- 📥 YYYY-MM-DD · High|Med|Low · from <source> · <item> [Files: …]` (one item per bullet).
4. **Close gate.** Before any task becomes `[x]`/`[🚀]` or is archived: read its note and its plan's Out-of-scope / Roadmap / Follow-ups sections; give every leftover a token or tag; resolve its own tokens to `→ done` or `→ No task: <reason>`; then `node scripts/followup-audit.js --closing <slug>` must pass. A reviewed task with no leftovers gets `{FU: none → done}`.
5. **Inbox triage** happens in `/wind-down`: fold each bullet into an open task, or close it (`below threshold` or `owner declined`). A new task comes only from the owner's click, within the 12-task cap (via `/idea-intake`). Then move the triaged bullet under `### 📥 Triaged Follow-ups` in the archive with its tag. Required when any bullet is older than 7 days or there are more than 10; otherwise report the count.
6. **Ledger commits.** Ledger and Master Reference edits always go in their own `chore(ledger)` commit, never mixed with code (the pre-commit hook enforces this). Before force-deleting any unmerged branch, check it for ledger/plan commits not on `main` (`git log main..<branch> -- tools/ docs/plans/`) and carry them over.

## Plugins & precedence
Project workflows own the loop. Plugin skills (superpowers, engineering, data, frontend-design, skill-creator, playwright) are **techniques used inside a step** when that step's command names them — they never replace a step, its approval stops, or its output format.
- **Routing:** new idea → `/whiteboard` (the superpowers brainstorming method is used inside it). Bug report → `/bug-hunter` (superpowers systematic-debugging is its method). "Finish/merge the branch" → `/ship-it`. The superpowers "invoke a skill before any response" rule is overridden by this file.
- **Never invoke:** `superpowers:finishing-a-development-branch`, `superpowers:using-git-worktrees`, `superpowers:executing-plans`, `superpowers:subagent-driven-development`, `superpowers:requesting-code-review` (they bypass `/ship-it` gates, branch rules or the parallel implementer swarm).
- **Output locations:** plugin output goes only to `docs/architecture/<slug>.md`, `docs/plans/<slug>.md`, `docs/`, or `scratch/` — never `docs/superpowers/`, `.superpowers/`, `.playwright-mcp/`, `*-workspace/` or the repo root. Plugins never commit, push, merge or open PRs.
- **TDD:** test-first is required for pure-logic `assets/js/*-engine.js` changes that have a `tests/*.test.js` (see `/test_driven_development`); it is not required for DOM/`index.html` work.
- **Data skills:** read-only Supabase MCP only; DDL follows the HYBRID rule. No real customer data in committed files.
- **Playwright (browser):** read-only by default. The owner logs in themselves in the Playwright window; Claude never types credentials, never uses `browser_run_code_unsafe`, saves screenshots only under `scratch/`, and runs database-writing steps only if the owner says so. Never log in or mutate on the live site. Chrome autofill can put the owner's saved password into a login box that a page capture then records; delete such captures at once (check in `/bucketlist` step 6b).
- **Conflicts:** if a plugin instruction contradicts this file or a project command, follow the project and say so in one line.

## DOM security (XSS)

### Canonical scanner
Run `node scripts/xss-audit.js` for any security scan; its output is ground truth for what it covers. **Never use grep with negative-lookahead patterns** — they silently fail on long lines. The scanner has known blind spots that need a manual read: multi-line ternaries, `if (window.safeHTML) … else el.innerHTML = x` fallbacks, `${}` inside HTML attributes, bare-variable assignments, unguarded `window.open`/`href`/`src` URLs, and files it does not scan.

### ✅ Allowed patterns (only these)
```js
element.innerHTML = window.safeHTML(html);                          // direct call — correct
element.insertAdjacentHTML('pos', window.safeHTML(html));           // direct call — correct
document.body.insertAdjacentHTML('beforeend', window.safeHTML(h));  // direct call — correct
// For print windows: sanitize the assembled string first
const safe = DOMPurify.sanitize(html);
printWin.document.write(safe);
// For static/empty strings — no wrapper needed
element.innerHTML = '';
element.innerHTML = '<span>static literal only</span>';
```
`window.safeHTML` sanitizes but does **not** escape: database text placed inside a template can still inject harmless-looking markup (overlays, forms). Prefer DOM building with `textContent` for database strings.

### 🚫 Forbidden patterns (never write these)
```js
// ❌ BANNED — ternary fallback exposes raw HTML if engine.js fails to load
element.innerHTML = window.safeHTML ? window.safeHTML(x) : x;

// ❌ BANNED — dynamic data with no guard
element.innerHTML = `...${dbValue}...`;
element.insertAdjacentHTML('beforeend', `...${msg}...`);
element.outerHTML = `...${e.message}...`;

// ❌ BANNED — document.write with DB-sourced strings unescaped
win.document.write(`...${s.text}...`);   // s.text is a DB column

// ❌ BANNED — inline event handlers in HTML strings or static markup
element.innerHTML = `<button onclick="fn()">`;  // use data-click token
// In static HTML: <select onchange="fn()">      // use data-change token
```

### Why the ternary is specifically banned
`window.safeHTML` is always defined by `neogleamz-engine.js` (it has its own `innerText` escape fallback inside). The ternary's false branch (`x`) is never needed and creates an XSS gate if the engine module fails to load. Unconditional `window.safeHTML(x)` is both safer and simpler.

### Active scan mandate
During any code review, `/legacy-audit`, `/health-check` or `/red_team`:
1. Run `node scripts/xss-audit.js` first — its output is ground truth for what it covers; then check the blind spots above by hand.
2. Manually read every raw hit (do not filter with regex); confirm each is SAFE / GUARDED / UNGUARDED.
3. Any UNGUARDED assignment with dynamic data is a **Critical** finding — block the merge.
4. Log findings per **No orphaned findings** (threshold, owner click for new tasks): confirmed exploitable → its own `### 🔴 P0 Critical` task (neutral wording, with the owner's click); other Medium-or-higher findings → a token on the existing security-debt task; the rest → `🚫 No task: below threshold`.

## Coding preferences
- **4-state UX:** every data component handles `Loading` / `Error` (with fallback) / `Empty` / `Success`.
- **8-point grid:** `clamp()` scaling, min `48px` tap zones.
- **UI mutex:** any button triggering a DB mutation must lock against double-submit via `window.executeWithButtonAction('btnId','LOADING...','✅ SAVED', async () => {...})`.
- **Zero-refresh:** after an async mutation resolves, immediately re-invoke the affected render functions (e.g. `renderInventoryTable()`); propagate to all affected views — never make the user refresh.
- **ChartJS:** `.destroy()` existing instances before repaint to avoid ghosting.
- **Caching:** prefer `localStorage` (prefix `sk8lytz_`) over heavy Supabase round-trips for session config.
- **Boy Scout rule:** while in `feat/*` or `refactor/*`, fix exactly one piece of nearby debt. Disable this during bug fixes.
- **Workflow output format:** when executing any structured workflow command, render output using the file's `MANDATORY OUTPUT FORMAT` section if present — Gate Results Tables (✅/❌/⏭️ per gate), `> [!WARNING]` blocks for traps (each with a follow-up tag), `> [!TIP]` for next steps, Final State Card at the end. Never summarize a workflow result as plain prose. Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md) — never `file:///`.
- **Interrupt recovery:** if output is interrupted by a background task notification, fully reconstruct and re-emit the lost explanation and next steps. Never emit a short "ready for next command" placeholder.
- **Micro-commit cadence:** outside `/bucketlist`, after editing a source file, stage and commit it promptly with a semantic message (`feat:`, `fix:`, `refactor:`, `chore:`). Inside a `/bucketlist` batch, implementer subagents never commit; the batch gets one commit after validation.
- **Ledger exemption:** [tools/SK8Lytz_Bucket_List.md](tools/SK8Lytz_Bucket_List.md) and [tools/SK8Lytz_App_Master_Reference.md](tools/SK8Lytz_App_Master_Reference.md) edits go only in separate `chore(ledger)` commits. The ledger is immutable history: add or move text, never delete it.
- **Planning bypass override:** FORBIDDEN from skipping the implementation-plan + halt-for-approval step for any task originating from the Bucket List, no matter how small.
- **UI testing guide:** after any implementation or fix needing owner verification, output a testing guide naming the exact Hub tab (STOCKPILEZ, MAKERZ, FULFILLZ, REVENUEZ, etc.), the sub-pane, and the precise button or modal to use.
- **Anti-idle:** never launch background `echo` or `sleep` commands to stand by. Simply stop calling tools and wait.
- **Layout context:** mobile-first (high contrast, single-column, large tap zones) for hardware controller views; desktop-first (widescreen modular rows, data-dense) for executive dashboards.

## Database engineering (backend-first)
The database is the source of truth. When frontend logic needs fuzzy matching / guessing / fallback "bandages," STOP — that signals a schema gap. Fix it at the root with explicit UUIDs, foreign keys, and direct column mappings. Always read the current Supabase schema and constraints first (read-only MCP) before writing any data logic.

## UI design standards
- **Close buttons:** NEVER use "X" / "✕" / "&times;". Always the explicit word **"Close"** (styled red, e.g. `btn-red`). This supersedes stylistic preference.
- **Button progress:** action buttons must show state — `Save` → `Saving...` → `Saved!`.
- No arbitrary new utility classes; enforce Master Reference UI standards.
- **Button bounding boxes:** all buttons must have clear visual bounding boxes. Never use floating text as a button unless it is explicitly part of a contextual header design.

## Verification mandate
No unverified "it's fixed." Prove it — run the tests, a script, a read-only query or a browser check, and show the receipts. Write throwaway verification scripts to `scratch/` (gitignored).

## Model & Effort Tiering

Every command, skill, and subagent declares a `model:` in its frontmatter. Effort *is* model tier — pick the tier by cognitive load, not by how important the task feels. Frontmatter must be valid YAML: quote any `description:` that contains a colon (enforced by [tests/claude-config.test.js](tests/claude-config.test.js)).

- **`haiku` — Mechanical:** deterministic git/file/checklist ops (`/save-point`, `/status-update`, `/gitcleanup`, `/release-silent`, `/idea-intake` logging, `/jargon_brake`).
- **`sonnet` — Structured judgment:** gate-driven workflows needing real pass/fail judgment (`/ship-it`, `/release`, `/wind-down`, `/bucketlist`, `/health-check`, `/legacy-audit`, `/dependency_diet`, `/schema_diff`, `/supabase_sync`).
- **`opus` — Deep / adversarial:** creative, critical, architecture, or security reasoning (`/whiteboard`, `/devils-advocate`, `/red_team`, `/product_teardown`, `/bug-hunter`, `/panic-button`, `/meta_evolution`).

**Command/skill pairs must match:** a command and its skill share one name but are separate entry points (no aliases); the model is set by whichever file is invoked. Pin the same tier on both (the config test checks this).

**Named subagents** live in `.claude/agents/` and each carries a pinned model — dispatch them by `subagent_type` and do NOT pass a `model` override unless escalating an `implementer` to `opus` for a money, security, auth, RLS or webhook file: `explore-mapper` (haiku), `test-lint-runner` (haiku), `security-scout` (sonnet), `implementation-planner` (sonnet), `xss-validator` (sonnet), `test-guide-generator` (sonnet), `implementer` (sonnet), `checkpoint-agent` (haiku), `git-cleanup-agent` (haiku), `status-reporter` (haiku), `silent-release-agent` (haiku), `emergency-pivot-agent` (haiku), `diff-reviewer` (sonnet).

**Subagent-shell commands** (fully deterministic, dispatched whole to a named subagent so the tier is guaranteed): `/gitcleanup` → `git-cleanup-agent`, `/status-update` → `status-reporter`, `/release-silent` → `silent-release-agent`, `/save-point` Path A → `checkpoint-agent`, `/intake` step 2 (mechanical prep) → `emergency-pivot-agent`. Do NOT convert commands that need live conversation context (`/idea-intake`, `/jargon_brake`, `/echo_protocol`) or that pause for owner input (`/save-point` Path B, `/schema_diff`, `/intake` step 3, and every sonnet/opus gate-driven workflow).

**Precedence:** an explicit `/model <name>` session pin dominates command/skill `model:` hints. Named subagents are the reliably enforced tier: an agent file's `model:` wins over the session model. Note: command headers did not parse before 2026-12-24, so any earlier observation about command-level `model:` behaviour is unverified.

## Subagent mandates

### Pre-task research swarm (required for every bucket list task)
Before writing any implementation code, spawn these agents **in parallel** (named subagents in `.claude/agents/`):
1. **Explore agent** (`explore-mapper` · haiku) — map every file and line the task will touch: callers, imports, DOM IDs, delegator tokens, Supabase tables (live columns/RLS via read-only MCP).
2. **Plan agent** (`implementation-planner` · sonnet) — using the map, the task, its `[Type:]` specialist kit (see `/bucketlist`), CLAUDE.md and the Master Reference, write the plan: Global Constraints, security (XSS, RLS), Vanilla JS, 4-state UX, UI mutex, schema changes, `## Production Changes (owner approval)`, `## UI Topology`, `## Out-of-scope findings`. Save to `docs/plans/<branch-with-dashes>.md` (or `-pass<N>.md` for later batches of a multi-batch task).
3. **Security scout** (`security-scout` · sonnet; required for any XSS/security task) — run `node scripts/xss-audit.js --warn` on the target files plus the blind-spot checklist; list every violation the task must resolve.

HALT and present the plan to the owner before writing any code.

### Post-task validation swarm (required after every implementation)
After editing files but **before committing**, spawn these agents **in parallel**:
1. **XSS validator** (`xss-validator` · sonnet) — confirm (a) the violations the task was meant to fix are gone, (b) no new ones were introduced.
2. **Test + lint runner** (`test-lint-runner` · haiku) — run `npm test` and `npx eslint .`; capture counts, failures and warnings in changed files.
3. **Manual test guide generator** (`test-guide-generator` · sonnet) — produce the testing guide below for every changed surface, tagging each step **[READ-ONLY]** or **[WRITES DB]**.

Do not commit until all three have returned and their results are clean or explicitly accepted by the owner. Every out-of-scope finding they report gets a follow-up tag.

### Manual testing guide format (always required at task end)
Claude first runs the **[READ-ONLY]** steps itself in the browser (Playwright, see `/bucketlist`) and the database checks itself (read-only MCP), then hands the owner only what needs their eyes or writes data:

```
### 🧪 Manual Testing Guide — <task name>

**Browser:** Chrome 120+ (required — Web Bluetooth + DOMPurify CSP)
**Environment:** http://127.0.0.1:5500 (local) or https://neogleamz.github.io (live)
**Prerequisites:** [login state / Supabase seed data / BLE device needed / none]
**Already checked by Claude:** [steps run in the browser + DB checks, with results]

#### ✅ Happy Path
1. Navigate to **[HUB TAB]** → **[Sub-pane or section name]**
2. [Exact action: click button / fill input / scan barcode]
3. Expected result: [what the UI should show — loading state → success state]

#### ❌ Error & Edge Cases
1. [How to trigger the error] → Expected: [exact error message or UI state]
2. [Edge case e.g. empty field, duplicate entry] → Expected: [UI response]

#### 🔁 Regression Checks (nearby features — verify nothing broke)
- [Feature 1 to spot-check and how]
- [Feature 2 to spot-check and how]

#### 🗄️ Database Verification (if DB write occurred)
- Claude-run read-only query and result, or: Supabase dashboard → Table: **[table_name]**
- Verify: [specific row/column/value that should have changed]
```

## Workflows
Workflow commands live in [.claude/commands/](.claude/commands); each has a matching thin skill in `.claude/skills/<name>/SKILL.md` that points at the command file (single source of truth). After adding or renaming a command or skill, restart Claude Code so the picker sees it. The config test ([tests/claude-config.test.js](tests/claude-config.test.js)) fails on broken headers, model mismatches, dead `/command` or agent references, and banned legacy strings.
