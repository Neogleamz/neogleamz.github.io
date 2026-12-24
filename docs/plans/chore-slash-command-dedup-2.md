# Execution Plan: Slash-Command De-duplication (v2, owner decision applied)

**Branch:** NO separate branch. Per the lead's scope decision this task runs as one lane of a parallel `/bucketlist` batch on **`feat/label-cost-source`**, shared with label-cost Batch 3 (which edits only app, webhook and test files, so the two sets of files do not overlap). Because the branch is shared, this task must be staged and committed by explicit path (never `git add -A`) so it forms ONE self-contained commit that can be reverted alone. (Where the ADR or the intake plan say `chore/slash-command-dedup`, read `feat/label-cost-source`.)
**Supersedes the steps of:** [chore-slash-command-dedup.md](chore-slash-command-dedup.md) (intake plan, left untouched). Where they differ, this file wins.
**ADR:** [../architecture/slash-command-dedup.md](../architecture/slash-command-dedup.md) (Accepted)
**Planned:** 2026-12-23. Plan only. No code was written.

## 0. Scope statement (read first)

- Changes only workflow files, instructions and docs. **No SQL, no Supabase change, no edge-function deploy, no Shopify webhook, no app JS/HTML/CSS.** Nothing on the live site changes.
- Because no JS/HTML is touched: XSS rules, RLS, the 4-state UX, the button mutex, zero-refresh and the Master Reference *Database Schemas* sync do not apply. The Mermaid blueprint rule (buttons/modals) does not apply either: no UI element moves.
- Owner decision (2026-12-23, final): hyphen style. Six real files are renamed, 18 alias files are deleted, 4 skill folders are renamed, all other real workflows keep their names.
- Result: **34 command files, 16 skills, one picker entry per workflow.**

### Final names (34 command files)

`active_context_lock, bucketlist, bug-hunter, debug-drill, dependency_diet, devils-advocate, echo_protocol, finalize_epic, gitcleanup, health-check*, idea-intake*, intake, isolated-test, jargon_brake, legacy-audit, meta_evolution, panic-button, product_alignment, product_teardown, red_team, release*, release-silent*, rubber_duck, save-point, schema_diff, ship-it, simulated-user, status-update, supabase_sync, teamwork-preview*, test_driven_development, ui_xray, whiteboard*, wind-down` (`*` = renamed in this task). Underscore names that remain are deliberate (owner: "all other real workflows keep their current names").

## 1. Who does what

| Who | Does | Does NOT touch |
|---|---|---|
| **Lead** (main session) | 1) runs ALL `git rm` / `git mv` in section 3 (ordering matters, and these prompt for permission); 2) edits `CLAUDE.md` (section 5); 3) edits `tools/SK8Lytz_App_Master_Reference.md:211` (section 5; that file is also edited by the parallel label-cost task, so only the lead touches it); 4) edits the user memory folder (section 6); 5) runs the validation swarm, makes the single path-limited commit, runs the owner test guide | `tools/SK8Lytz_Bucket_List.md` (immutable), `.agents/**`, `CHANGELOG.md` |
| **Implementer subagent** (sonnet) | Content edits only, after the lead has finished section 3: `.claude/commands/*.md`, `.claude/skills/*/SKILL.md`, `.claude/agents/silent-release-agent.md` (one line), `tools/CheatSheet.md`, `README.md` (one line), and the listed `docs/**` files (section 4.4) | `CLAUDE.md`, Master Reference, memory folder, `.claude/settings*.json`, any other `tools/*.md`, app/webhook/test files (label-cost lane), `git` history commands |

The lead edits (`CLAUDE.md`, Master Reference, memory) and the implementer edits touch disjoint files, so they can run in parallel once section 3 is done.

The Master Reference is exempt from per-task micro-commits (CLAUDE.md ledger exemption): the lead makes the one-word edit but leaves it out of this commit; it syncs at `/wind-down`.

## 2. Pre-flight (lead, no edits yet)

1. Confirm the current branch is `feat/label-cost-source` (do NOT create a branch). Run `git status` and write down which files the label-cost lane already changed, so none of them is staged by this task. `git pull` first if the batch protocol asks for it.
2. Confirm counts: `.claude/commands/*.md` = 52 (34 real + 18 aliases; each alias has its stub text at line 8), `.claude/skills/*/SKILL.md` = 16.
3. Record the `model:` line of every command and skill into the scratchpad (before snapshot). Expected before-state for the 34 canonical commands: haiku 12, sonnet 14, opus 8 (table in section 7).
4. Confirm rename targets are free. Expected: `release.md` EXISTS (it is the alias, see trap below); `release-silent.md`, `whiteboard.md`, `health-check.md`, `idea-intake.md`, `teamwork-preview.md` do NOT exist; skill folders `release`, `release-silent`, `health-check`, `idea-intake` do NOT exist. If any "should not exist" target is found, STOP and ask.
5. Back up the memory folder (copy the 10 files to the scratchpad) before section 6.

## 3. Ordered git operations (lead). Run in this exact order.

**Ordering trap:** `.claude/commands/release.md` is currently an ALIAS. `git mv release-manager.md release.md` would fail or overwrite it. The alias must be removed first, so Step A (deletes) always runs before Step B (renames). Every other rename target was checked in pre-flight item 4. (Note: the intake plan missed `teamwork_preview.md` in its rename list; it is in Step B here.)

### Step A. Delete the 18 aliases (`git rm`)

```
git rm .claude/commands/wind_down.md
git rm .claude/commands/ship_it.md
git rm .claude/commands/release.md
git rm .claude/commands/release_silent.md
git rm .claude/commands/whiteboard_mode.md
git rm .claude/commands/rubber_duck_eli5.md
git rm .claude/commands/isolated_test_and_verify.md
git rm .claude/commands/product_alignment_check.md
git rm .claude/commands/supabase_schema_sync.md
git rm .claude/commands/zero_bypass_intake.md
git rm .claude/commands/legacy_audit.md
git rm .claude/commands/health_check.md
git rm .claude/commands/bug_hunter.md
git rm .claude/commands/debug_drill.md
git rm .claude/commands/devils_advocate.md
git rm .claude/commands/panic_button.md
git rm .claude/commands/simulate_ux.md
git rm .claude/commands/status_update.md
```
Check: 34 files remain in `.claude/commands/`.

### Step B. Rename the 6 real command files (`git mv`, name only)

```
git mv .claude/commands/release-manager.md   .claude/commands/release.md
git mv .claude/commands/silent-release.md    .claude/commands/release-silent.md
git mv .claude/commands/brainstorm.md        .claude/commands/whiteboard.md
git mv .claude/commands/tech-debt-janitor.md .claude/commands/health-check.md
git mv .claude/commands/idea_intake.md       .claude/commands/idea-intake.md
git mv .claude/commands/teamwork_preview.md  .claude/commands/teamwork-preview.md
```

### Step C. Rename the 4 skill folders

```
git mv .claude/skills/release-manager   .claude/skills/release
git mv .claude/skills/silent-release    .claude/skills/release-silent
git mv .claude/skills/tech-debt-janitor .claude/skills/health-check
git mv .claude/skills/idea_intake       .claude/skills/idea-intake
```
The other 12 skill folders already match their command names (verified: active_context_lock, bucketlist, bug-hunter, jargon_brake, panic-button, red_team, rubber_duck, save-point, ship-it, simulated-user, status-update, wind-down).

Do NOT rename `.claude/agents/silent-release-agent.md` (agents are not picker entries; CLAUDE.md and the ledger cite the name). Only its description line changes (section 4.3).

Do NOT commit yet. Hand over to the implementer. Content edits come after, so git keeps tracking the renames.

## 4. Implementer edits (exact; line numbers are from the files as they exist today, before Steps A-C)

Use `Read` before every `Edit`. Frontmatter is one line, so keep each description on one line. Add a "(formerly ...)" note at the END of the description, after the `(triggers: ...)` part.

### 4.1 Renamed command files (after Step B)

| New file | Line | Old | New |
|---|---|---|---|
| `release.md` | 3 | `(triggers: /release, cut a release, prepare release, draft release)` | same, then append ` (formerly /release-manager)` |
| `release.md` | 50 | `/wind_down`, `/status_update` | `/wind-down`, `/status-update` |
| `release-silent.md` | 3 | `directly after a /ship_it` ... `(triggers: /release_silent, silent release, silent sync)` | `directly after a /ship-it` ... `(triggers: /release-silent, silent release, silent sync) (formerly /silent-release, /release_silent)` |
| `release-silent.md` | 9 | `` `/release_silent` `` | `` `/release-silent` `` |
| `whiteboard.md` | 3 | `(triggers: /whiteboard, /brainstorm, let's brainstorm, lets chat, just thinking out loud)` | `(triggers: /whiteboard, let's brainstorm, lets chat, just thinking out loud) (formerly /brainstorm, /whiteboard_mode)` |
| `whiteboard.md` | 18 | two `/idea_intake` | two `/idea-intake` |
| `health-check.md` | 3 | `(triggers: /health_check, /health-check, run health check, clean the house)` | `(triggers: /health-check, run health check, clean the house) (formerly /tech-debt-janitor, /health_check)` |
| `health-check.md` | 81 | `` `/legacy_audit` `` | `` `/legacy-audit` `` |
| `idea-intake.md` | 3 | `(triggers: /idea_intake, add this idea, ...)` | `(triggers: /idea-intake, add this idea, add to bucket list, log this task) (formerly /idea_intake)` |
| `idea-intake.md` | 13 | `/whiteboard_mode` | `/whiteboard` |
| `idea-intake.md` | 25 and 47 | commit text `[/idea_intake]` | `[/idea-intake]` (lead decision: new commits use the new tag; old commits stay as history; checked that no script or hook parses this text) |
| `teamwork-preview.md` | 3 | `(triggers: /teamwork-preview)` | same, then append ` (formerly /teamwork_preview)`. Lines 3 and 8 already say `/teamwork-preview` and become correct once the file is renamed |
| `teamwork-preview.md` | 32 and 56 | `/wind_down` | `/wind-down` |

### 4.2 Other command files (names unchanged)

Dead trigger text and old spellings. The rule: a description lists the file's own slash name plus plain phrases; old spellings and slash names that never had a file are removed.

| File | Line | Change |
|---|---|---|
| `active_context_lock.md` | 3 | triggers `passive global rule` becomes `/active_context_lock, passive global rule` |
| `active_context_lock.md` | 23 | `[/ship_it]` becomes `[/ship-it]` |
| `bucketlist.md` | 3 | append ` (triggers: /bucketlist, next task, work the ledger)` (matches its skill) |
| `bucketlist.md` | 81, 82 | `[/ship_it]` becomes `[/ship-it]` (x2) |
| `bug-hunter.md` | 3 | `/bug_hunter` becomes `/bug-hunter` |
| `debug-drill.md` | 3 | `/emergency_debug_drill` becomes `/debug-drill` |
| `devils-advocate.md` | 3 | `/devils_advocate` becomes `/devils-advocate` |
| `echo_protocol.md` | 3 | add `/echo_protocol` to the trigger list |
| `finalize_epic.md` | 13 | `[/ship_it]` becomes `[/ship-it]` |
| `finalize_epic.md` | 39 | `[/release_silent]` becomes `[/release-silent]` (`[/release]` stays) |
| `finalize_epic.md` | 84 | `` `[/release_silent]` `` becomes `` `[/release-silent]` `` |
| `gitcleanup.md` | 3 | `(triggers: /repo_cleanup, /cleanup, ...)` becomes `(triggers: /gitcleanup, clean up the repository, clean up repo)` |
| `gitcleanup.md` | 9 | `` `/cleanup` `` becomes `` `/gitcleanup` `` |
| `intake.md` | 3 | `/zero_bypass_intake` becomes `/intake` and append ` (formerly /zero_bypass_intake)`. If owner Q5 = yes, also start the description with `EMERGENCY:` |
| `isolated-test.md` | 3 | `(triggers: always_on)` becomes `(triggers: /isolated-test, always_on)` and append ` (formerly /isolated_test_and_verify)` |
| `isolated-test.md` | 37 | `/isolated_test_and_verify` becomes `/isolated-test` |
| `jargon_brake.md` | 3 | remove the trigger `ELI5` (owned by `rubber_duck`, which keeps `/eli5`, `explain like im 5`) |
| `legacy-audit.md` | 3 | `(triggers: /audit, /legacy_audit, ...)` becomes `(triggers: /legacy-audit, clean up legacy, refactor old code) (formerly /legacy_audit)` |
| `legacy-audit.md` | 9 | `` `/audit [filename/directory]` `` becomes `` `/legacy-audit [filename/directory]` `` |
| `panic-button.md` | 3 | add `/panic-button` to the trigger list (keep `/panic`, see Q2) |
| `product_alignment.md` | 3 | remove the dead `/vet_idea` (keep `/product_alignment`, `vet this idea`, `check product alignment`) |
| `product_teardown.md` | 3 | description is the placeholder `Workflow: product_teardown`; append ` (triggers: /product_teardown)`. Do not rewrite it |
| `red_team.md` | 78 | `/ship_it` becomes `/ship-it` |
| `red_team.md` | 79 | `/health_check` becomes `/health-check` |
| `save-point.md` | 3 | add `/save-point` to the trigger list (keep the nicknames, see Q2) |
| `save-point.md` | 45 | `/status_update` becomes `/status-update` |
| `schema_diff.md` | 3 | remove the dead `/schema-diff` (keep `/schema_diff`) |
| `ship-it.md` | 3 | append ` (triggers: /ship-it, ship it, merge this branch, finalize branch)` (matches its skill) |
| `ship-it.md` | 45 | `` `/silent-release` `` becomes `` `/release-silent` `` (`/release` stays) |
| `simulated-user.md` | 3 | `(triggers: /simulate_ux, /ux-pass, ...)` becomes `(triggers: /simulated-user, simulate user, run a UX pass) (formerly /simulate_ux)` |
| `simulated-user.md` | 8 | `` `/ux-pass` `` becomes `` `/simulated-user` `` |
| `status-update.md` | 3 | `/status` becomes `/status-update` and append ` (formerly /status_update)` |
| `status-update.md` | 9 | `` `/status` `` becomes `` `/status-update` `` |
| `test_driven_development.md` | 3 | add `/test_driven_development` to the trigger list |
| `wind-down.md` | 3 | `(triggers: /wind_down, /wind-down, ...)` becomes `(triggers: /wind-down, end session, wind down, see you tomorrow) (formerly /wind_down)` |

Description wording left alone on purpose: `ship-it.md` line 3/10 "Release Manager sequence" (descriptive, not a command name); `release.md` heading "Release Manager Workflow".

Overlap resolution (both are in the tables): `/audit` is gone from `legacy-audit` (it now owns only file-level audit and refactor); the health-check skill drops the phrase "audit the codebase" (see 4.3). `ELI5` belongs only to `rubber_duck`.

### 4.3 Skills and agents

| File | Line | Change |
|---|---|---|
| `skills/release/SKILL.md` | 3 | `name: release-manager` becomes `name: release` |
| | 4 | description becomes `Cut a formal release with version bump and changelog. Use when the user says "release", "/release", "cut a release", or "bump the version". (formerly release-manager)` |
| | 7 | `# release-manager (skill)` becomes `# release (skill)` |
| | 9 | `.claude/commands/release-manager.md` (x2, text and link) becomes `.claude/commands/release.md` |
| `skills/release-silent/SKILL.md` | 3 | `name: silent-release` becomes `name: release-silent` |
| | 4 | description becomes `Log changes to the changelog without a version bump. Use when the user says "silent release", "/release-silent", or "log to changelog". (formerly silent-release)` |
| | 7, 9 | `silent-release` becomes `release-silent` (heading, both path occurrences) |
| `skills/health-check/SKILL.md` | 3 | `name: tech-debt-janitor` becomes `name: health-check` |
| | 4 | replace `"audit the codebase"` with `"scan the codebase"`; keep `"/health-check"`; append ` (formerly tech-debt-janitor)` |
| | 7, 9 | `tech-debt-janitor` becomes `health-check` |
| `skills/idea-intake/SKILL.md` | 3 | `name: idea_intake` becomes `name: idea-intake` |
| | 4 | add `"/idea-intake"` to the phrase list; append ` (formerly idea_intake)` |
| | 7, 9 | `idea_intake` becomes `idea-intake` |
| `skills/status-update/SKILL.md` | 4 | `"/status"` becomes `"/status-update"` |
| `agents/silent-release-agent.md` | 3 | `the /silent-release workflow` becomes `the /release-silent workflow` (agent name unchanged). Nothing else in `.claude/agents/` names a renamed command (checked) |

Keep every `model:` line byte-for-byte unchanged in all files.

### 4.4 CheatSheet, README and docs

`tools/CheatSheet.md` (the only `tools/` file the implementer may edit; the CheatSheet lives in `tools/`, not the repo root):

| Line | Old | New |
|---|---|---|
| 12 | `/intake OR /whiteboard` | `/whiteboard OR /idea-intake` |
| 15 | `/isolated_test_and_verify` | `/isolated-test` |
| 16 | `/ship_it` | `/ship-it` |
| 19 | `/wind_down` | `/wind-down` |
| 28 | `/status_update` | `/status-update` |
| 29 | `/ship_it` | `/ship-it` |
| 30 | `/release` | unchanged. Add a new bullet right after it: `/release-silent` (Silent Release: updates the ledger and CHANGELOG without a version bump or tag) |
| 33 | `/health_check` | `/health-check` |
| 34 | `/isolated_test_and_verify` | `/isolated-test` |
| 36 | `/legacy_audit` | `/legacy-audit` |
| 39 / 40 / 41 | `/bug_hunter` / `/debug_drill` / `/panic_button` | `/bug-hunter` / `/debug-drill` / `/panic-button` |
| 43 | `/wind_down` | `/wind-down` |
| 46 | `/simulate_ux` | `/simulated-user` |
| 47 | `/devils_advocate` | `/devils-advocate` |
| 55 | one bullet `/intake` or `/zero_bypass` | split in two: `/idea-intake` (passive logging to the Bucket List) and `/intake` (emergency pivot to a hotfix branch) |
| 56 | `/whiteboard` or `/brainstorm` | `/whiteboard` |

`README.md` (implementer, one line): line 12, `[/ship_it]` becomes `[/ship-it]` (`[/bucketlist]` and `[/release]` stay).

`docs/**`:

| File | Line | Change |
|---|---|---|
| `docs/ARCHITECTURE.md` | 433 (one very long line; use two small unique `Edit` strings) | `35 workflow commands` becomes `34 workflow commands`; `` `release-manager` `` becomes `` `release` `` |
| `docs/architecture/slash-command-dedup.md` | 3 | status becomes `Accepted and implemented on branch feat/label-cost-source (batch lane), 2026-12-23`. Add a short "Outcome" section: final 34 names, the six renames (including `teamwork_preview` to `teamwork-preview`), 18 deletions, no behaviour change. The history in the body stays |
| `docs/architecture/bucketlist-phase-roadmap-declaration.md` | 7, 9, 13, 17, 22, 24, 28, 35, 39, 41 (lines 9, 17, 39 are very long: `Grep` the file for the exact tokens first, then use small unique `Edit` strings) | `/idea_intake` becomes `/idea-intake`; `/whiteboard_mode` becomes `/whiteboard`; file-path citations `idea_intake.md:27-29` and `idea_intake.md:15,20-21` become `idea-intake.md:...` (the cited line numbers do not move) |

Deliberately NOT edited (lead decision): everything under `docs/plans/**` (including the intake plan `chore-slash-command-dedup.md`, `chore/agent-model-tiering.md` with about 30 hits, `chore-bucketlist-phase-roadmap-declaration.md`), `docs/archive/**`, `docs/architecture/nomenclature-audit-engine.md`, `docs/architecture/command-center-expansion-vision.md`, `docs/architecture/statz-profit-forensicz.md` (its line 3 "awaiting `/idea_intake`" will read as an old name; see Q1), `CHANGELOG.md`, `tools/SK8Lytz_Bucket_List.md`, the `scripts/xss-audit.js` comment, and all of `.agents/**` (Gemini keeps its names).

## 5. Lead edits in the repo

`CLAUDE.md` (exact lines as they are on disk today; the required lines are 70, 84, 111, 112, 113, 119; line 115 is an extra the lead may skip, see Q8):

| Line | Old | New |
|---|---|---|
| 70 | `` `/legacy-audit`, or `/health_check`: `` | `` `/legacy-audit`, or `/health-check`: `` |
| 84 | `` `/release-manager` `` | `` `/release` `` |
| 111 | `` `/silent-release`, `/idea_intake` log step `` | `` `/release-silent`, `/idea-intake` log step `` |
| 112 | `` `/tech-debt-janitor`, `/legacy-audit`, `/health_check`, `/dependency_diet` `` | `` `/health-check`, `/legacy-audit`, `/dependency_diet` `` (two names for one workflow collapse to one) |
| 113 | `` `/brainstorm`, `/whiteboard_mode`, `` | `` `/whiteboard`, `` |
| 115 | `**Alias/skill twins must match:** a command, its _/- alias, and its skill are separate entry points; ... Pin the same tier on all twins or they drift.` | `**Command/skill pairs must match:** a command and its skill share one name but are separate entry points; the model is set by whichever file is invoked. Pin the same tier on both or they drift.` (aliases no longer exist) |
| 119 | `` `/silent-release` → `silent-release-agent` `` | `` `/release-silent` → `silent-release-agent` `` (agent name stays) |
| 119 | `` (`/idea_intake`, `/jargon_brake`, ... `` | `` (`/idea-intake`, `/jargon_brake`, ... `` |
| 27 | `/teamwork-preview` | no change (correct once the file is renamed) |
| 170 | `/release` | no change (now a real file) |
| 18, 87, 117, 121 | | no change (`silent-release-agent` is an agent name, not a command; the `/model` on line 121 is Claude Code's built-in command) |

`tools/SK8Lytz_App_Master_Reference.md:211`: `/ship_it` becomes `/ship-it` (lead only; the parallel label-cost task also edits this file, so re-read it first, make a one-word surgical edit, and do not stage it in this commit).

`scripts/xss-audit.js:5` comment mentions "health_check scans" generically; leave it (no JS edits in this task).

## 6. Lead edits in the memory folder (outside the repo, `C:\Users\Chriviper\.claude\projects\d--GitHub-neogleamz-github-io\memory\`)

After the repo change is verified, and only after the backup in pre-flight item 5.

| File | Line | Change |
|---|---|---|
| `MEMORY.md` | 9 | `/wind_down` becomes `/wind-down` |
| `MEMORY.md` | 11 | `whiteboard→idea_intake→bucketlist→fix→ship-it→release→wind-down` becomes `whiteboard→idea-intake→bucketlist→fix→ship-it→release→wind-down` |
| `owner-workflow-pipeline.md` | 3 | `idea_intake` becomes `idea-intake` |
| `owner-workflow-pipeline.md` | 11 | `/whiteboard_mode` → `/whiteboard`; `/idea_intake` → `/idea-intake`; `/release_silent` → `/release-silent` |
| `project-architecture.md` | 16 | `/ship_it` becomes `/ship-it` |
| `claude-code-integration.md` | 12 | note that command names are now one name per workflow (aliases removed 2026-12-23; six renamed) |
| `claude-code-integration.md` | 13 | "8 flagship workflows" is stale: now 16 skills; names `release`, `release-silent` (were release-manager, silent-release) |
| `claude-code-integration.md` | 16 | the last sentence (`/release` → actually `/release-manager`) is now fixed; remove it. ADD a warning: `scratch/convert-workflows.mjs` is described as "re-runnable" but would recreate the old file names and aliases from `.agents/workflows`. Do NOT re-run it. |
| `feedback-ledger-section-sweep.md` | 10, 14 | `/wind_down` becomes `/wind-down` |
| `statz-profit-forensicz.md` | 14 | `/idea_intake` becomes `/idea-intake` |
| `feedback-command-picker-restart.md` | end | optionally add: also needed after DELETING or RENAMING command files |

## 7. Verification (all must pass before the lead commits)

1. **Counts.** `Glob .claude/commands/*.md` = exactly 34, names exactly the list in section 0. `.claude/skills/*/SKILL.md` = 16. `git status` shows for this task: 18 deleted, 10 renamed (6 commands + 4 skill files), plus modifications.
2. **No old names left in live files.** Use `Grep` (never negative lookahead). Scope: `.claude` (exclude `settings.local.json`), `CLAUDE.md`, `README.md`, `tools/CheatSheet.md`, `tools/SK8Lytz_App_Master_Reference.md`, `docs/ARCHITECTURE.md`, `docs/architecture/bucketlist-phase-roadmap-declaration.md`. Pattern (slash-qualified so plain words like "whiteboard session" are not flagged):
   `/(wind_down|ship_it|release_silent|release-manager|whiteboard_mode|brainstorm|rubber_duck_eli5|isolated_test_and_verify|product_alignment_check|supabase_schema_sync|zero_bypass_intake|legacy_audit|health_check|bug_hunter|debug_drill|devils_advocate|panic_button|simulate_ux|status_update|tech-debt-janitor|idea_intake|teamwork_preview|emergency_debug_drill|ux-pass|schema-diff|repo_cleanup|cleanup|vet_idea)\b`
   plus `/silent-release([^-a-z_]|$)` (so `silent-release-agent` does not false-hit), `/status([^-a-z_]|$)`, `/audit([^-a-z_]|$)`, and path forms `commands/(release-manager|silent-release|brainstorm|tech-debt-janitor|idea_intake|teamwork_preview)\.md` and `skills/(release-manager|silent-release|tech-debt-janitor|idea_intake)`.
   **Expected: zero hits**, except the "(formerly /old-name)" notes (the only allowed hits; check them by hand). Excluded from this check on purpose: this plan, the ADR history body, `docs/plans/**`, `docs/archive/**`, `nomenclature-audit-engine.md`, `command-center-expansion-vision.md`, `statz-profit-forensicz.md`, CHANGELOG, Bucket List, `.agents/**`, `scripts/xss-audit.js`.
3. **Delegation.** A throwaway script in `scratch/` (gitignored) reads each `.claude/skills/*/SKILL.md`, extracts the `.claude/commands/<x>.md` path, and checks the file exists; also checks `name:` equals the folder name and the command basename. Expected: 16 of 16.
4. **Model tiers unchanged.** Compare the before snapshot (pre-flight 3) with the after state, matched through the rename map. Expected after-state, commands: haiku 12 (`active_context_lock, echo_protocol, finalize_epic, gitcleanup, idea-intake, intake, jargon_brake, release-silent, rubber_duck, save-point, schema_diff, status-update`); sonnet 14 (`bucketlist, dependency_diet, health-check, isolated-test, legacy-audit, product_alignment, release, ship-it, simulated-user, supabase_sync, teamwork-preview, test_driven_development, ui_xray, wind-down`); opus 8 (`bug-hunter, debug-drill, devils-advocate, meta_evolution, panic-button, product_teardown, red_team, whiteboard`). Skills: haiku 7, sonnet 6, opus 3. The 13 agents are untouched (only one description line changes).
5. **Every renamed description lists its own name** and carries "(formerly ...)": release, release-silent, whiteboard, health-check, idea-intake, teamwork-preview (and the 4 renamed skills).
6. **Settings.** `.claude/settings.json` has only three Bash allow rules (`node scripts/xss-audit.js --warn`, `git checkout *`, `git pull *`). `.claude/settings.local.json` has Bash rules only (per the mapper) and was NOT read by this planner. No rule names any command or skill, so nothing to change.
7. **Loaders by filename.** Searched `scripts/`, `tests/`, `.githooks/`, `.github/`, `package.json` and configs. The only match is `tests/precommit-version-scope.test.js:51`, a fake path string `.claude/commands/x.md` used as a fixture. No code loads commands by real filename. (Watch: the pre-commit hook may treat `.claude/` or `docs/` paths specially; the lead should confirm the commit triggers no version bump, and that no label-cost file sneaks into it.)
8. `npm test` and `npx eslint .`: expected unchanged (no JS touched by this task; label-cost Batch 3 will change counts, so compare against the batch's own baseline, not this task's). `node scripts/xss-audit.js --warn`: expected unchanged.
9. Post-task swarm per CLAUDE.md: xss-validator, test-lint-runner, test-guide-generator. Then ONE path-limited commit (`git add` only the paths in Files Touched, excluding the Master Reference), for example `chore: de-duplicate slash commands (34 commands, hyphen names)`.

## 8. Rollback

- Repo: `git revert <that commit>`. Because the commit contains only this task's paths, one command restores the 52 command files, the 16 old skill names, CLAUDE.md, README.md and the docs, without disturbing the label-cost lane. If the commit has not happened yet: `git restore --staged --worktree` on this task's paths only (never a branch-wide reset on the shared branch).
- Then restart Claude Code (the picker only reads at launch).
- Master Reference one-word edit: revert by hand (it is not in the commit).
- Memory: restore from the backup copy taken in pre-flight 5.
- Nothing outside git was changed: no database, no deploy, no secrets.

## 9. Owner test guide (after the lead commits and the owner restarts Claude Code)

Prerequisite: fully close and reopen Claude Code (the `/` list is built only at startup).

1. Open the project and type `/` alone. Expected: about 34 workflow entries (plus built-in and skill entries). Each workflow appears once. No entries with underscores that duplicate a hyphen one (for example no `wind_down`, `ship_it`, `whiteboard_mode`, `release_silent`).
2. Type `/wind`. Expected: one `wind-down`. Press Enter only if you want to run it; it should start the end-of-session routine.
3. Type `/rel`. Expected: exactly two entries, `release` and `release-silent`. Pick `release`: it should start the version bump and tag routine (stop at its first question if you do not want to cut a release).
4. Type `/white`. Expected: one entry, `whiteboard`. Pick it: it should say it is in read-only brainstorming mode.
5. Type `/idea`. Expected: one entry, `idea-intake`. Run it with a throwaway sentence to confirm it logs and plans (answer no or abort if you do not want an idea logged).
6. Spot check three others by typing `/ship`, `/health`, `/status`: expect `ship-it`, `health-check`, `status-update` once each.
7. Say "wind down" and "ship it" in plain words. Expected: the same workflows start (the skills still work).
8. Old names like `/wind_down` should now report an unknown command. That is intended.

## 10. Owner questions (plain English, each with a proposed default)

1. **Old plans and past decision documents mention old names** (for example `/idea_intake` in July plans, and the STATZ idea document that says "awaiting /idea_intake"). Rewrite them? Default: **No** (the lead already decided this). They are a record of what was true then. The one exception, `bucketlist-phase-roadmap-declaration.md`, is updated because the lead listed it.
2. **Short nicknames in the descriptions** (`/panic`, `/abort`, `/checkpoint`, `/tdd`, `/eli5`, `/echo`, `/hack`, `/evolve` and similar) are not files, so typing them does nothing. Remove them? Default: **No.** Keep them as plain trigger phrases; only old spellings and the dead names you flagged are fixed (plus `/vet_idea`).
3. **Master Reference line 211** (`/ship_it`). Default: **Yes, fix it** (one word, lead only, outside this commit, because another task is editing that file).
4. **The helper robot `silent-release-agent`** keeps its old name (it is not in the `/` list). Default: **Keep.**
5. **`/intake` (emergency pivot) and `/idea-intake` (log an idea) look alike.** Default: **Keep both names, but start the `/intake` description with "EMERGENCY:"** so the picker text tells them apart. Say no if you want zero wording changes.
6. **One commit or several?** Default: **one commit**, path-limited, so a single revert undoes it without touching the label-cost work.
7. **Remaining underscore names** (`red_team`, `schema_diff`, `ui_xray`, `echo_protocol`, and 10 more) stay as they are, per your decision. Move them to hyphens in a later task? Default: **Not now.**
8. **CLAUDE.md line 115** ("alias/skill twins") describes aliases that will no longer exist. Default: **Reword it** as in section 5 (optional, but otherwise the rule talks about things that are gone).

## Files Touched

**Deleted (18):**
`.claude/commands/wind_down.md`, `ship_it.md`, `release.md` (the alias), `release_silent.md`, `whiteboard_mode.md`, `rubber_duck_eli5.md`, `isolated_test_and_verify.md`, `product_alignment_check.md`, `supabase_schema_sync.md`, `zero_bypass_intake.md`, `legacy_audit.md`, `health_check.md`, `bug_hunter.md`, `debug_drill.md`, `devils_advocate.md`, `panic_button.md`, `simulate_ux.md`, `status_update.md`

**Renamed (10), then edited:**
- `.claude/commands/release-manager.md` to `release.md`
- `.claude/commands/silent-release.md` to `release-silent.md`
- `.claude/commands/brainstorm.md` to `whiteboard.md`
- `.claude/commands/tech-debt-janitor.md` to `health-check.md`
- `.claude/commands/idea_intake.md` to `idea-intake.md`
- `.claude/commands/teamwork_preview.md` to `teamwork-preview.md`
- `.claude/skills/release-manager/SKILL.md` to `.claude/skills/release/SKILL.md`
- `.claude/skills/silent-release/SKILL.md` to `.claude/skills/release-silent/SKILL.md`
- `.claude/skills/tech-debt-janitor/SKILL.md` to `.claude/skills/health-check/SKILL.md`
- `.claude/skills/idea_intake/SKILL.md` to `.claude/skills/idea-intake/SKILL.md`

**Edited, names unchanged (23 commands):**
`.claude/commands/` `active_context_lock.md`, `bucketlist.md`, `bug-hunter.md`, `debug-drill.md`, `devils-advocate.md`, `echo_protocol.md`, `finalize_epic.md`, `gitcleanup.md`, `intake.md`, `isolated-test.md`, `jargon_brake.md`, `legacy-audit.md`, `panic-button.md`, `product_alignment.md`, `product_teardown.md`, `red_team.md`, `save-point.md`, `schema_diff.md`, `ship-it.md`, `simulated-user.md`, `status-update.md`, `test_driven_development.md`, `wind-down.md`

**Edited, other (implementer):**
- `.claude/skills/status-update/SKILL.md`
- `.claude/agents/silent-release-agent.md`
- `tools/CheatSheet.md`
- `README.md`
- `docs/ARCHITECTURE.md`
- `docs/architecture/slash-command-dedup.md`
- `docs/architecture/bucketlist-phase-roadmap-declaration.md`

**Edited (lead):** `CLAUDE.md` (in the commit); `tools/SK8Lytz_App_Master_Reference.md:211` (NOT in the commit; syncs at `/wind-down`)

**Added:** `docs/plans/chore-slash-command-dedup-2.md` (this plan)

**Outside the repo (lead):** memory folder files `MEMORY.md`, `owner-workflow-pipeline.md`, `project-architecture.md`, `claude-code-integration.md`, `feedback-ledger-section-sweep.md`, `statz-profit-forensicz.md`, `feedback-command-picker-restart.md` (optional)

**Never touched:** `tools/SK8Lytz_Bucket_List.md`, `.agents/**`, `CHANGELOG.md`, `docs/plans/**` (other than this file), `docs/archive/**`, `nomenclature-audit-engine.md`, `command-center-expansion-vision.md`, `statz-profit-forensicz.md` (docs), `.claude/settings.json`, `.claude/settings.local.json`, `.git/hooks/`, `.env`, all app/webhook/test files, Supabase.

**Totals in the commit:** 18 deleted, 10 renamed (6 command files + 4 skill files), 40 files edited by content (23 commands + 5 skills incl. 4 renamed + 1 agent + CheatSheet, README, ARCHITECTURE, dedup ADR, roadmap ADR = 5 docs + CLAUDE.md = 1; plus the 6 renamed commands) — i.e. 41 distinct modified paths including all 10 renamed files; plus the plan file added. Master Reference edit (1) and memory edits (7 files) are outside the commit.
