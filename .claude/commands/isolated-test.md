---
model: sonnet
description: "QA check of the current branch's changes on the owner's local server (127.0.0.1:5500): scope the diff, generate the testing guide, run the read-only browser and database checks Claude can do itself, then hand the owner only what needs their eyes. (triggers: /isolated-test, test this, check the browser, verify the change)"
allowed-tools: Read, Grep, Glob, Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git branch*), Bash(curl -s*)
---

# Isolated Test & Verify Protocol

When the owner runs `/isolated-test` (or says "test this", "check the browser", "verify the change"), pause development and run this QA pass. It is read-only: no code edits and no commits here.

1. **Scope (the diff).** `git diff main...HEAD --stat` (committed on this branch) plus `git diff HEAD --stat` (uncommitted), then read those diffs. Test only what changed; do not evaluate or refactor code outside it.
2. **Server check.** `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5500/`. Port 5500 is the owner's IDE Live Server: **never start a server on 5500 and never stop it** (CLAUDE.md § Processes & ports). If it does not answer, ask the owner to start Live Server and wait.
3. **Testing guide.** Dispatch the `test-guide-generator` agent with the diff scope; it returns the CLAUDE.md § Manual testing guide format with every step tagged **[READ-ONLY]** or **[WRITES DB]**.
4. **Database checks (Claude runs them).** For Supabase/API changes, verify with read-only Supabase MCP queries yourself (columns, constraints, RLS, the rows the change reads). Never hand the owner a console snippet to run.
5. **Claude walkthrough.** Run the `/bucketlist` step 6b walkthrough on the diff's surfaces: Playwright, owner logs in themselves, [READ-ONLY] steps only, console/network evidence, screenshots at 1280 and 390 in `scratch/walkthrough/`. Skip with a ⏭️ row if Playwright is unavailable or the owner declines.
6. **Halt for the owner.** Hand over the shortened guide ([WRITES DB], Bluetooth and look-and-feel steps only) and wait for "pass" or a bug report, asked as a clickable question: "Pass (Recommended)" / "Found a bug" ("Other" for the description). Do not commit and do not move to the next Bucket List task.
7. **Bugs and follow-ups.** A reported bug goes to `/bug-hunter` (it fixes on the branch, scoped to the lines from step 1). Anything else noticed is handled per CLAUDE.md § No orphaned findings, each with one tag.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`. Never summarise as plain prose.

> [!NOTE]
> 🧪 **Scope (diff check)**
> Files and areas changed on `<branch>` (committed + uncommitted), and confirmation that testing stays inside them.

> [!NOTE]
> 🛠️ **Server**
> `127.0.0.1:5500` answered (HTTP <code>) / not running — owner asked to start Live Server.

#### Claude-run checks
| Step | Who | Result | Evidence |
|---|---|---|---|
| 1 | Claude | ✅ / ❌ / ⏭️ | console clean · request 2xx · `scratch/walkthrough/<slug>-1.png` · query result |

> [!IMPORTANT]
> 🚦 **Your turn: owner-only steps**
> Run these on `127.0.0.1:5500` (they write data, need Bluetooth, or need your eye):
> 1. *(step)*
> 2. *(step)*
>
> Pass, or describe what went wrong (it goes straight to `/bug-hunter`); asked as the step 6 clickable question.

| Gate | Result |
|---|---|
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |
