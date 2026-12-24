---
model: haiku
description: "Safety checkpoints and rollbacks. Default is a checkpoint commit; rollback or abort only when the owner says so. (triggers: /save-point, save point, checkpoint, save my progress, abort, revert, rollback, restart)"
allowed-tools: Bash(git status*), Bash(git log*), Bash(git diff*), Bash(git cherry*), Bash(git branch --list*), Bash(git branch --no-merged*), Bash(git checkout*), Bash(git revert*), Bash(git fetch*), Bash(git add tools/SK8Lytz_Bucket_List.md*), Bash(git commit*), Read, Edit, Grep, Glob
---

# The Save Point & Abort Workflow

Act as the Version Control Manager. **Default to Path A.** Use Path B only when the owner's words say abort, revert, rollback or restart.

### Path A: The Checkpoint (default; "save point", "checkpoint", "save my progress")
Immediately dispatch the whole task to the **`checkpoint-agent`** subagent (Agent tool, `subagent_type: checkpoint-agent`, haiku). It is a mechanical git snapshot with no interactivity. Do not run git add/commit yourself. Relay its confirmation verbatim. If the agent returns an "Out-of-scope findings" section, tag each item per CLAUDE.md § No orphaned findings (log via `/idea-intake`; logging needs no approval) and add a `🧷 Follow-ups: N found · N fixed · N logged · N no-task` line (or "0 follow-ups").

### Path B: The Abort (only on "abort", "revert", "rollback", "restart")
**Do NOT delegate this path to a subagent.** It is destructive and needs a live permission gate. For **every** level below: first show the owner, in plain English, exactly what will be lost (`git status`, `git log <hash>..HEAD --oneline`, `git cherry -v main`), then wait for an explicit yes **for that level**, asked as a clickable question whose first option is the safe "No, keep my work (Recommended)". Ask one question per level, never batched in one call. One yes never covers a second level.

0. **Assess:** `git status` and `git log --oneline -5` to see the tree and recent commits.
1. **Salvage gate (all levels, before anything is destroyed):** read the bullets under any Out-of-scope / Roadmap / Follow-ups section of `docs/plans/<branch-with-dashes>*.md` and any `[/]` lock for this branch in the ledger. Route each per CLAUDE.md § No orphaned findings (via `/idea-intake`), and give the aborted task `{FU: aborted at <sha> because <why> → open}` while flipping its `[/]` back to `[ ]` so it is not stuck in progress (both in one `chore(ledger)` commit, ledger hydrated first). If the branch has ledger or plan commits not on `main` (`git log main..<branch> -- tools/ docs/plans/`), carry them over before deleting it.
2. **Choose the level:**
   - **Level 1 — uncommitted mess:** warn *"This permanently deletes untracked files and discards all current work."* After an explicit yes, run `git reset --hard HEAD` and `git clean -fd` (each will ask the permission system too).
   - **Level 2 — roll back to a specific state:** find the commit hash. **If any of those commits are already pushed, or you are on `main`, use `git revert` (new commits that undo the old ones), never a reset**, because a reset diverges from the remote and needs a force push. A revert of pushed or `main` commits is a code change: make it on a `fix/revert-<sha>` branch and ship it with `/ship-it` (pushing `main` is what actually deploys the rollback to the live site). Only in a live emergency may you revert directly on `main`, and push it only after a separate explicit yes. Use `git reset --hard <hash>` only for local-only commits on a feature branch, after an explicit yes.
   - **Level 3 — branch burn-down:** the base branch defaults to `main` (check the ledger `### Target:` only if it names something else). `git checkout <base>`, then delete the branch with `git branch -D <bad-branch>` only after the salvage gate and an explicit yes. If the branch was pushed, ask separately before deleting the remote branch.
3. **Confirm:** render the output format below.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

For Path A, relay the `checkpoint-agent` output verbatim (it already renders the `> [!NOTE]` confirmation block).

### For Path B (Abort):
```
> [!CAUTION]
> 🔥 **Abort Level N Executed**
> - **Action Taken:** `git reset --hard HEAD` / `git revert <hash>` / `git branch -D xxx`
> - **Data Lost:** N uncommitted file(s) / N commit(s) discarded (or "nothing: revert keeps history")
> - **Current State:** Branch `main`, commit `abc1234`
> - **Working Tree:** Clean
> - **Follow-ups:** N found · N fixed · N logged · N no-task (each shown with its tag)
```

Then a `> [!TIP]` block suggesting the next workflow (e.g. `/status-update` or `/bucketlist`).
