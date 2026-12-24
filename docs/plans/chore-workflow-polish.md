# Plan: chore/workflow-polish

Branch: `chore/workflow-polish` · Ledger line: new task, no earlier plan or ADR to build on · Planner note: no database queries were needed (workflow text only). The Supabase tools were not used.

## Goal / Architecture

Three small gaps in the owner's workflow commands, each checked against the real files before planning:

1. **A gate agent dies mid-run.** [ship-it.md](../../.claude/commands/ship-it.md) step 3 starts three review agents (`xss-validator`, `test-lint-runner`, `diff-reviewer`) in parallel. Nothing says what happens if one stops early (usage limit or error). Today a missing result could be read as a pass. New rule: a dead gate agent is never a pass. Either re-run it after the limit resets, or the main session does that check by hand and says so in the gate row.
2. **Playwright leaves a `.playwright-mcp/` folder in the repo root.** It holds browser snapshots and console logs. It is gitignored (`.gitignore` line 38), so it is harmless to git but it piles up. [wind-down.md](../../.claude/commands/wind-down.md) step 4 currently lists it as a "trap" to report, and step 8 closes the browser but never removes the folder. New rule: `/wind-down` deletes it right after closing the browser. `/ship-it` step 10 (the live-site browser check) gets one line saying the folder will appear and must never be committed.
3. **A leftover branch can sit for months.** `/gitcleanup` (via `git-cleanup-agent`) only removes branches that git calls merged (`git branch --merged origin/main`). Work redone on `main` by another route never counts as merged, so such a branch stays forever. `/wind-down` step 4 only lists it as a trap. New rule: when nothing unique or ledger-related is on the branch, the `/wind-down` report offers to delete it. Only after the owner's explicit yes does it run a forced delete (`git branch -D`). The cleanup agent gets the matching read-only evidence block so both commands use the same checks.

Architecture: edits to four Markdown instruction files only. No runtime code, no database, no UI. The two skill files (`ship-it`, `wind-down`) are thin pointers ("Follow .claude/commands/<x>.md exactly"), so they stay untouched. `/gitcleanup` has no skill file. I checked [tests/claude-config.test.js](../../tests/claude-config.test.js): the command/skill pair rule only compares the `model:` value in the two headers and that the pointer target exists. Neither changes here.

## Type: tooling

`[Type: tooling]` kit: workflow/command text edits, validated by `tests/claude-config.test.js` and the full `npm test`. No test-first step (that is only for `assets/js/*-engine.js` files).

## Global Constraints

- CLAUDE.md § Model & Effort Tiering: keep every file's `model:` unchanged (`ship-it` sonnet, `wind-down` sonnet, `gitcleanup` haiku, `git-cleanup-agent` haiku). A command and its skill must keep the same tier. Frontmatter must stay valid YAML (quote any `description:` containing a colon).
- CLAUDE.md § Workflow output format: keep each file's `MANDATORY OUTPUT FORMAT` section. The new dead-agent wording goes into the existing Gate Results Table rows (✅/❌/⏭️ plus a detail), never prose. Traps stay in `> [!WARNING]` blocks, each ending with a follow-up tag. Links are relative markdown links, never `file:///`.
- CLAUDE.md § Subagent mandates: dispatch by `subagent_type`, no model override. The post-task validation swarm runs before the batch commit, and implementers never commit.
- Plain English, per the pipeline rules: explain any internal label (gate, batch id, agent name) in a few words where the new text introduces one.
- Reuse existing rules by pointing at CLAUDE.md § No orphaned findings (rules 3 and 6) rather than restating them.
- The config test bans some words and shapes. Avoid the literal `db push` outside a "never" sentence, avoid `file:///`, and use only real `/command` names. Every `/something` token must resolve to a command file or a built-in.
- The existing safety rules stay in force: `/ship-it` still says never `git branch -D`; `/gitcleanup` and the agent still never delete unmerged branches on their own. The one new exception lives in `/wind-down` and `/gitcleanup`'s main session, and only after an explicit owner yes.
- DOM/XSS, 4-state UX, 48px tap zones, `executeWithButtonAction`, zero-refresh and RLS do not apply: no app code or database is touched.

## Files Touched

`.claude/commands/ship-it.md`, `.claude/commands/wind-down.md`, `.claude/commands/gitcleanup.md`, `.claude/agents/git-cleanup-agent.md`

Not touched, with the reason: `.claude/skills/ship-it/SKILL.md` and `.claude/skills/wind-down/SKILL.md` (thin pointers, nothing to sync); `.gitignore` (already ignores `.playwright-mcp/`); CLAUDE.md (the three rules live in the commands that own those steps, and CLAUDE.md already points at them). These four files are one batch with no overlap with other parallel work.

## Approach

All edits are surgical (Read, then Edit). Each file is one agent's work, but the four files share one design, so a single implementer should do them in order.

### 1. `.claude/commands/ship-it.md` (items 1 and 2)

- **Step 3 (Gate swarm), new bullet after the synthesis paragraph.** A dead gate agent is one that stops without a final report (usage limit, error, timeout, or an empty or cut-off reply). Rule text, in plain words:
  - Never count it as a pass, and never fill its row with ✅ from a partial reply.
  - Option A: re-run that one gate after the limit resets (HALT and tell the owner when to resume). Option B: the main session runs the same check itself (`npm test` and `npx eslint .` for the test gate, `node scripts/xss-audit.js` for the XSS gate, a full read of `git diff origin/<base>...HEAD` for the diff review) and writes in the gate row's Detail column: `manual review (agent stopped: <reason>)`.
  - If neither can be done, the row is ❌ and the ship stops at the existing fix / abort / accept choice.
  - Keep step 3's wording that the gates test `origin/<base>`.
- **Output format, Gate Results Table.** Add one sentence under the table: a gate that was reviewed by hand shows ✅ only with the `manual review (agent stopped: …)` note in its Detail; a gate that did not run shows ❌. Do not add or rename table rows, so the table shape stays identical.
- **Step 10 (Live smoke check).** Add one sentence: Playwright writes snapshots and console logs into `.playwright-mcp/` in the repo root. That folder is gitignored, never staged or committed, and `/wind-down` deletes it after closing the browser.
- `allowed-tools` header: no change (`/ship-it` does not delete anything).

### 2. `.claude/commands/wind-down.md` (items 2 and 3)

- **Step 4, Traps bullet.** `.playwright-mcp/` is currently listed as a plugin leftover to report. Reword so it is reported only if it is still there after step 8. Step 8 removes it, so it is not a follow-up. The other leftovers (`.superpowers/`, `*-workspace/`) stay traps.
- **Step 4, first bullet (unmerged local branches).** Keep `git branch --no-merged main` plus `git cherry main <branch>` and the rule-6 check. Then add a decision for each leftover branch:
  - **Offer delete** only if all of these hold: (a) `git log main..<branch> -- tools/ docs/plans/` is empty (no ledger or plan commits that exist only on the branch); (b) it is not the current branch and not `main` or `epic/*`; (c) `git cherry main <branch>` shows no `+` commit, or every `+` commit's subject and files were already redone on `main` by another route. The report lists each such commit so the owner can judge.
  - Otherwise it stays a trap and gets the normal follow-up tag. If rule-6 commits exist, say they must be carried over first.
- **Step 6, new bullet "Leftover-branch delete offer".** For each branch that passed the check, the traps report shows: branch name, tip commit sha (so it can be restored with `git branch <name> <sha>` if needed), last commit date, the list of commit subjects, and the result of the ledger/plan check. Then it asks the owner one yes/no per branch. Only an explicit yes for that branch leads to `git branch -D <branch>` (local only, one branch at a time, never a wildcard, never a pipe). A remote copy is a separate question (as `/gitcleanup` already does for merged remote branches). No answer or a no leaves the branch as a trap, tagged `📥 Logged to Inbox` or `🚫 No task: owner declined YYYY-MM-DD`. A deleted branch is tagged `✅ Fixed (branch deleted, tip <sha>)`.
- **Step 8 (Hard Freeze).** After `browser_close`, add: delete the repo-root `.playwright-mcp/` folder. Safety: delete only that exact folder by absolute path (repo root plus `.playwright-mcp`), first confirm `git check-ignore .playwright-mcp` says it is ignored, never anything under `scratch/`, and report "folder removed" or "not present". Do this only after the browser is closed, because the browser can still be writing to it.
- **`allowed-tools` header.** Add `Bash(git branch -D *)`, `Bash(git check-ignore*)` and a narrowly scoped `PowerShell(Remove-Item*playwright-mcp*)`. These are the only new permissions. `git cherry`, `git log*` and `git branch --no-merged*` are already allowed.
- **Gate checklist row.** Extend the existing `🧵 Loose ends` row detail with "N leftover branches deleted with owner yes" and the `🔌 Hard Freeze` row with "`.playwright-mcp` removed". No new rows.

### 3. `.claude/commands/gitcleanup.md` (item 3)

- Keep it a thin shell: the agent stays read-only and cannot ask questions, so it gets the evidence and the main session asks.
- Add to the "Relay the agent's report" section: for each leftover the agent marks `OFFER DELETE`, ask the owner one yes/no per branch, exactly as the merged-remote-branch offers already work. Only an explicit yes runs `git branch -D <branch>` for that branch (never a wildcard, never remote in the same breath).
- Before the forced delete, the main session re-runs `git log main..<branch> -- tools/ docs/plans/` itself (CLAUDE.md § No orphaned findings rule 6). If anything shows, stop and carry the commits over instead.
- Header changes: add `Bash(git branch -D *)` and `Bash(git log*)` to `allowed-tools`, and extend the `description:` to mention offering to delete stale leftover branches (keep it quoted and keep the `(triggers: …)` list).
- Follow-ups paragraph: a deleted leftover is tagged `✅ Fixed (branch deleted, tip <sha>)`; a declined one keeps its normal tag.

### 4. `.claude/agents/git-cleanup-agent.md` (item 3)

- Step 5 (unmerged leftovers): keep "Never delete these". Add per-branch evidence the agent can gather read-only: tip sha, last commit date, the commit subjects behind each `+` line from `git cherry`, and the `git log origin/main..<branch> -- tools/ docs/plans/` result.
- New proposed tag `OFFER DELETE` for a branch with: no ledger/plan commits, not protected, and either every commit patch-equivalent (`-`) or the `+` commits listed for the owner to confirm as already redone on `main`. Anything with ledger/plan commits is `NEEDS TAG` with the reason "carry over first". The agent still never runs `-D` and still cannot ask; its report's Unmerged Leftovers table gains one column, "Evidence".
- The hard rule at the top stays: the agent only deletes with `git branch -d`, never `-D`. Add one sentence saying forced deletes are the main session's job after an owner yes.
- `description:` and `model: haiku` unchanged apart from, at most, one clause about "offering" leftovers. The agent keeps `tools: Bash, Read`.

## Test Plan

All checks run from `D:/GitHub/neogleamz.github.io`, from the new branch, after the four edits and before the batch commit.

1. `npx jest tests/claude-config.test.js` must pass (frontmatter parses, skill and command models match, every `/command` and `subagent_type` resolves, banned strings absent, roster matches). Re-run after each file edit so a failure points at one file.
2. `npm test` must stay green (same pass count as before; record the count before and after).
3. `npx eslint .` shows no new warnings (no JS is touched, so the count must be unchanged).
4. `git diff --stat` shows exactly the four files in Files Touched, and nothing else.
5. Manual wording checks (read the diff): `/ship-it` still says never `git branch -D`; the only forced delete is in `/wind-down` and `/gitcleanup`'s main session, both behind "explicit yes" and the rule-6 `git log main..<branch> -- tools/ docs/plans/` check; the `.playwright-mcp` delete names the exact folder and only runs after `browser_close`.
6. `node scripts/followup-audit.js` exits 0 once the ledger entry is added (done by the caller in a separate `chore(ledger)` commit, not in this batch).
7. After merge, remind the owner to restart Claude Code (command files changed). No browser or database checks are needed, so there is no owner testing guide beyond "run `/wind-down` once and confirm the report shows the delete offer and folder removal".

## Database Changes

None. Only read-only reasoning; no schema, RLS or data is touched. No rollback SQL file is needed. Rollback for this task is `git revert` of the batch commit.

## Deploys & Owner Approvals

None. No SQL, no edge function deploy, no production data write. Your proceed approves only these four file edits, committed on `chore/workflow-polish` and merged later by `/ship-it`.

## UI Topology

None. No button, modal or element is added, removed or moved, so the Mermaid blueprint in the Master Reference stays as is.

## Review Focus

1. **Forced delete safety (highest risk).** `git branch -D` must appear only behind an explicit per-branch owner yes, one branch at a time, with the rule-6 check `git log main..<branch> -- tools/ docs/plans/` run first. Confirm no wording lets the haiku agent or `/ship-it` force-delete, and that "ledger/plan commits found" stops the delete.
2. **"Nothing unique" definition.** Work redone by another route will still show `+` in `git cherry`, so the offer relies on the owner reading the listed commit subjects. Confirm the report gives enough evidence (tip sha, date, commit list) to decide, and that the tip sha is shown so a wrong yes can be undone with `git branch <name> <sha>`.
3. **`.playwright-mcp` delete scope.** It must delete only that one root folder, by absolute path, only after `browser_close`, only if `git check-ignore` confirms it is ignored, and never touch `scratch/` or anything else. Check the narrow `PowerShell(Remove-Item*playwright-mcp*)` permission is not broader than intended.
4. **Dead gate agent rule.** A died agent must never produce ✅ from a partial reply. Confirm both exits (re-run after reset, or manual review labelled in the gate row) are written clearly, that the table keeps the same rows, and that unfinished work ends at the existing fix / abort / accept choice.
5. **Config test and tier drift.** `tests/claude-config.test.js` must pass after every edit: no new `/token` that does not resolve, no banned string without a "never" on the line, `model:` unchanged in all four files, and skill files untouched.

## Out-of-scope findings

- Other gate-driven commands that launch parallel agents (the `/bucketlist` validation swarm and any other review gate) have the same missing "agent died is never a pass" rule; also a candidate for one line in CLAUDE.md § Subagent mandates [Files: .claude/commands/bucketlist.md, CLAUDE.md] — 📌 Tracked in chore/workflow-polish
- Playwright could be told to write its snapshots and logs to `scratch/` (its own output-directory setting) so the root folder is never created; needs a look at the Playwright MCP config, which this plan did not read [Files: .claude/settings.json] — 📌 Tracked in chore/workflow-polish
- `git cherry` cannot see work that was redone on `main` by hand, so the agent still needs the owner's eyes for those branches; a smarter "are these changes already on main" check (compare file contents, not commit patches) would remove the guesswork [Files: .claude/agents/git-cleanup-agent.md] — 📌 Tracked in chore/workflow-polish
- The new `Bash(git branch -D *)` permission in two commands cannot be narrowed to "owner said yes"; the yes is enforced only by the command text. Accepted risk, but worth a review of whether a permission hook should gate it [Files: .claude/commands/wind-down.md, .claude/commands/gitcleanup.md] — 📌 Tracked in chore/workflow-polish
