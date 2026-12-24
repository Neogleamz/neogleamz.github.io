---
model: haiku
description: "Log a new idea, feature or bug to the Bucket List without interrupting the current work. Checks the latest ledger for duplicates and overlapping tasks, has the implementation-planner agent write the plan, and commits only the ledger and plan files. (triggers: /idea-intake, add this idea, add to bucket list, log this idea, log this task, log the inbox)"
allowed-tools: Read, Edit, Write, Grep, Glob, Bash(git status*), Bash(git branch --show-current*), Bash(git rev-parse*), Bash(git log*), Bash(git diff*), Bash(git fetch origin main*), Bash(git pull --ff-only origin main*), Bash(git show origin/main:tools/SK8Lytz_Bucket_List.md*), Bash(git add tools/SK8Lytz_Bucket_List.md*), Bash(git add docs/plans/*), Bash(git add docs/architecture/*), Bash(git commit*), Bash(node scripts/followup-audit.js*)
---

# The Passive Idea Intake Protocol

Step 2 of the owner's pipeline (CLAUDE.md § The owner's pipeline). Record the idea as a ledger task with a plan, without touching the owner's current branch or working tree. Logging needs no extra approval (CLAUDE.md § No orphaned findings rule 1).

1. **The Intercept:** say *"Logging idea to the Bucket List..."*

2. **Hydrate & check for duplicates** (CLAUDE.md § Ledger hydration gate, adapted so the working tree is never changed):
   - On `main`: `git pull --ff-only origin main` (if it cannot fast-forward, HALT and explain). On any other branch: `git fetch origin main` and read the latest ledger with `git show origin/main:tools/SK8Lytz_Bucket_List.md`. Never checkout, stash or merge.
   - Search that ledger (open tasks and the archive) for the idea's files, functions, DOM IDs and keywords:
     - **Already covered by an open task** → do not create a task; report `📌 Tracked in <slug>`.
     - **Done in the archive** → tell the owner which task shipped it and ask (clickable) whether this is a regression or a new idea.
     - **Overlapping open task** (its `[Files:]` overlap and it has no live branch) → offer to fold the idea into it (append to its note and update its plan) instead of a new task, as a clickable question: "Fold into <slug> (Recommended)" / "Make a new task". On "defaults" or "proceed", fold.
     - Otherwise create a new task.

3. **Plan** (the `superpowers:writing-plans` layout only — no execution handoff, never `docs/superpowers/`):
   - If a `/whiteboard` architecture doc exists (`docs/architecture/<slug>.md`), it is the plan's input.
   - Dispatch the `implementation-planner` agent (Agent tool, `subagent_type: implementation-planner`, sonnet) with the idea, the architecture doc, the ledger context and the section list below. Write the plan inline only for a trivial idea (one file, no database, no deploy, no security surface) — same sections either way.
   - Save to `docs/plans/<branch-with-dashes>.md` (e.g. `feat/foo-bar` → `docs/plans/feat-foo-bar.md`). Required sections:
     - Goal / Architecture (links the architecture doc if any) and **Type** (`ui`, `numbers`, `backend`, `security`, `bug`, `hardware`, `tooling` — one or more; kits are defined in [bucketlist.md](.claude/commands/bucketlist.md)).
     - **Global Constraints** — point to CLAUDE.md § Hard constraints, § DOM security (XSS), § Coding preferences (4-state UX, UI mutex, zero-refresh) and § UI design standards (Close buttons).
     - **Files Touched** — every file the task will modify (`/bucketlist` uses it to batch tasks).
     - **Approach** and **Test Plan** (test-first only for `assets/js/*-engine.js` files that have a `tests/*.test.js`).
     - **Database Changes** — plain-English DDL, additive and safe for the old code, plus a read-only verification query; or "None". Applied later per CLAUDE.md § Database changes & deploys.
     - **Deploys & Owner Approvals** — edge functions redeployed at the end of `/ship-it`, production data writes, files the owner must supply; or "None".
     - **UI Topology** — any button/modal added, removed or moved (Mermaid blueprint update, CLAUDE.md § Topological integrity); or "None".
     - **Review Focus** — the 5 riskiest things to test.
     - **Out-of-scope findings** — problems noticed but not part of this task.
   - Plan files do not count as tracked: route every Out-of-scope finding per CLAUDE.md § No orphaned findings rule 3 now, and tag it.

4. **Ledger injection:**
   - Pick the priority section from the ledger's Prioritization Protocol (P0–P3; `## 🧹 Technical Debt` for debt). High-severity security uses neutral wording (rule 3b); details stay in `scratch/`.
   - Add a ``### Target: `main` `` block (the ledger's existing heading form) with `**Epic: <Name> (branch \`<slug>\`)**`, a `*(Logged by \`/idea-intake\` — YYYY-MM-DD)*` line, then the task line, exactly:
     `- [ ] \`<slug>\` : **Name** - Description. (Plan: [docs/plans/x.md](../docs/plans/x.md)) [Type: …] [Files: …]`
   - `[Type:]` and `[Files:]` are machine-readable for `/bucketlist`; always include both, even for single-file tasks. `[Files:]` lists every file from the plan's Files Touched.
   - **Inbox batch mode** (when the owner asks to log Inbox items, or `/wind-down` triage sends them): group the `## 📥 Follow-up Inbox` bullets by file area into one task per area with one plan listing every item, then move each bullet under `### 📥 Triaged Follow-ups` in the archive tagged `📥 Logged to <slug>` (rule 5). The ledger is immutable: move text, never delete it.
   - **Findings-only mode** (e.g. `/whiteboard` ADR findings when the owner declined a full intake): route each finding per CLAUDE.md § No orphaned findings rule 3a/3c (fold into an open task, or write a `## 📥 Follow-up Inbox` bullet) and tag it; no new task or plan is needed (high-severity security still gets its own task per rule 3b). Skip step 3 and commit only the ledger.

5. **Commit (exact paths only):**
   - `git add tools/SK8Lytz_Bucket_List.md docs/plans/<file>.md` (+ `docs/architecture/<file>.md` only if this intake used it and it is uncommitted). Never stage whole folders or anything else.
   - `git commit -m "chore(ledger): [/idea-intake] log <slug> + plan"`. Do not push.
   - On a feature branch, the task reaches `main` when that branch ships; if the branch is ever abandoned, its ledger commit must be carried over first (CLAUDE.md § No orphaned findings rule 6). Say so in the card.

6. **Hard stop (context preservation):** render the card below. Never `git checkout`, `git stash`, `git merge`, or change the working tree context.

---

## 🛑 MANDATORY OUTPUT FORMAT

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`. Render the confirmation as a compact card, never a plain paragraph:

```
> [!NOTE]
> 📥 **Idea & Plan Logged** — `<slug>`
> - **Task:** <1-sentence plain-English description>
> - **Duplicate check:** New task / Folded into `<slug>` / 📌 Already tracked in `<slug>` (checked against latest `main` ledger)
> - **Assigned To:** <priority section> → ``### Target: `main` ``
> - **Type / Files:** `[Type: …]` · N files
> - **Plan:** [docs/plans/<file>.md](docs/plans/<file>.md) — written by implementation-planner / inline (trivial)
> - **Database / Deploys:** None, or a plain-English one-liner of what `/bucketlist` will ask the owner to approve
> - **🧷 Follow-ups:** N found · N fixed · N logged · N no-task (or "0 follow-ups")
> - **Commit:** `abc1234` — `chore(ledger): [/idea-intake] log <slug> + plan` on `<branch>` — feature branch: "(reaches `main` when this branch ships)"; on `main`: "(local, not pushed; `/wind-down` or `/ship-it` pushes it)"
> - **Context Preserved:** ✅ No branch or working-tree changes
```
