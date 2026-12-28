---
model: sonnet
description: "Audit, QA-gate and merge the current feature branch into its base, then log the ledger on main, deploy changed edge functions and smoke-check the live site. (triggers: /ship-it, ship it, merge this branch, finalize branch, ship the feature)"
argument-hint: "[base-branch] (optional; otherwise the ledger Target, else main)"
allowed-tools: Read, Edit, Write, Grep, Glob, Bash(git status*), Bash(git branch --show-current), Bash(git branch -d *), Bash(git rev-parse*), Bash(git diff*), Bash(git log*), Bash(git fetch origin*), Bash(git merge*), Bash(git checkout main), Bash(git pull origin*), Bash(git add tools/*), Bash(git add docs/plans/*), Bash(git commit*), Bash(git push origin main), Bash(npm test*), Bash(npx eslint*), Bash(node scripts/xss-audit.js*), Bash(node scripts/followup-audit.js*), Bash(npx supabase functions deploy*), Bash(gh run list*), mcp__supabase__list_edge_functions, mcp__supabase__get_edge_function, mcp__supabase__execute_sql, mcp__supabase__list_tables
---

# Ship It

Act as the Release Manager. Base branch (if given): $1. Rules live in CLAUDE.md; this file is the sequence. Never use `superpowers:finishing-a-development-branch` or `superpowers:requesting-code-review` instead of this file (CLAUDE.md § Plugins & precedence). Never force-push, never `git branch -D`, never `supabase db push`.

1. **Verify branch** — `git branch --show-current` must match `feat/*`, `fix/*`, `chore/*`, `refactor/*`, `debt/*` or `epic/*`. Otherwise HALT and explain.
2. **Find base** — `$1` if given; else the task's `### Target:` in the ledger (Grep the slug, then Read with offset/limit; the ledger is over 200 KB); else `main`. Use a Target only if it names one existing branch other than the current one (`git fetch origin` then `git rev-parse --verify origin/<target>` succeeds); otherwise (e.g. it lists work branches) use `main`.
   - **2b. Sync base first** — `git fetch origin <base>` then `git merge origin/<base>` into the feature branch, so the gates test what will actually ship. On conflict: HALT, list each conflicted file with one plain-English line on what clashes, wait for the owner.
3. **Gate swarm** — dispatch these named subagents in parallel (Agent tool, `subagent_type`; no model override). Local `<base>` may be stale, so tell every agent the base ref is `origin/<base>` (fetched in 2b): review scope is `git diff origin/<base>...HEAD` and "changed files" means `git diff --name-only origin/<base>...HEAD`.
   - `xss-validator` — tell it "blocking mode: `node scripts/xss-audit.js`" (no `--warn`). Zero violations allowed in changed files; hits outside the diff are follow-ups.
   - `test-lint-runner` — `npm test` and `npx eslint .`; errors block; warnings in changed files are follow-ups.
   - `diff-reviewer` — full `git diff origin/<base>...HEAD`.
   - If the diff touches auth, RLS, `supabase/**`, webhooks or payments, also run the built-in `/security-review`; otherwise its row is ⏭️.

   Synthesize in the main conversation. Handle findings with the `superpowers:receiving-code-review` method: verify each against the code; push back (citing the CLAUDE.md rule) on advice that conflicts with the project. Fix in-scope findings now and re-run the affected gate. If a blocker remains, HALT with a plain-English list and ask the choices **fix / abort / accept** as a clickable question (CLAUDE.md § The owner's pipeline): fix first and "(Recommended)"; abort or accept (a blocker waiver) never comes first. Everything else (reviewer minors, out-of-diff scanner hits, lint warnings in touched files, accepted blockers, the plan's Out-of-scope / Roadmap / Follow-ups items) goes on the **Follow-ups list**, routed in step 8 per CLAUDE.md § No orphaned findings.
   - **Public-wording blocker** (specifics about a weakness that is not yet fixed, in a plan, test, ledger or Master Reference text): this repo is public, so commit history counts too. Reword the files first.
     - **Already pushed?** Check with `git branch -r --contains <sha>` (empty means unpushed). If any offending commit is pushed, do not rewrite history: reword in a new commit and tell the owner in plain words what stays visible in the old history.
     - **Unpushed: rebuild the commits instead of pushing them.** These git commands (and the `git reset --hard` of a second reword pass) are outside this file's pre-approved list, so each one goes through the owner's normal permission prompt.
       1. Leave the working tree clean and note the current tip (the latest commit on the branch).
       2. `git checkout -b <slug>-rebuild origin/<base>` (a throwaway branch starting from the shared base).
       3. Recreate each original commit in order: copy in exactly that commit's files, reworded where needed, with `git checkout <old-sha> -- <files>`, then commit with `git commit -C <old-sha>` (reuses the original message). Code, tests and plans go in one commit; `tools/SK8Lytz_Bucket_List.md` and the Master Reference go in a separate `chore(ledger)` commit. Never build one "snapshot" commit that mixes them; the pre-commit hook refuses it.
       4. Prove nothing else changed: every file you did not reword must have the same contents in the old and new tip (`git rev-parse <sha>:<file>` prints the same id), and the full test suite must pass on the rebuilt branch. Exception: the pre-commit hook re-stamps the version when a rebuilt commit stages browser-served files, so `assets/js/system-version.js` and the `?v=` strings in `index.html` differ. Check that those are the only differences. For the reworded files, run the same reword script over the old copy and compare it with the new copy (`cmp`).
       5. Search every rebuilt commit for the specifics with `git grep`.
       6. Run `git branch -f <slug> <new-tip>`. This moves the unpushed local branch; it is not a force-push. Then `git checkout <slug>`. Delete the `-rebuild` branch with `git branch -d` in step 11; it refuses until the merge is pushed. Never `-D`.
     - **Second reword pass:** if sub-step 5 still finds a phrase, add it to the reword script, run `git reset --hard origin/<base>` on the throwaway `-rebuild` branch only (its commits are reproducible and the real branch is untouched), then repeat from sub-step 3 (sub-step 2 is skipped because the branch already exists).
     - **If a check in 4 or 5 fails,** stop. The original branch is untouched, so you can simply drop the `-rebuild` branch. The 2b sync merge is dropped by the rebuild, so re-run 2b afterwards.
4. **Database check** — if `supabase/migrations/**` changed, the SQL must already have been applied during `/bucketlist` (CLAUDE.md § Database changes & deploys). Confirm with read-only MCP queries (columns, constraints, RLS enabled on new tables). If anything is not applied: HALT and explain in plain English; never apply it here, never ask the owner to paste SQL, never `db push`. If migrations or `supabase/functions/**` changed, a rollback note must exist (`docs/plans/<slug>_ROLLBACK.sql`: trigger + rollback SQL); if missing, write it and commit it on the feature branch as `chore(plan): rollback note for <slug>`.
5. **Knowledge audit** — new tables, BLE commands, global contexts or UI elements must be in [tools/SK8Lytz_App_Master_Reference.md](tools/SK8Lytz_App_Master_Reference.md) (incl. the Mermaid blueprint; CLAUDE.md § Topological integrity / Corporate brain sync). If missing, update it and commit it alone on the feature branch as `chore(ledger): sync Master Reference for <feature>`.
6. **Merge** — record `git rev-parse origin/<base>` as the pre-merge sha. `git checkout <base>`, `git pull origin <base>`, `git merge --no-ff <feature> -m "chore(merge): integrate <feature>"`, `git status`. Conflicts: HALT, list them in plain English, wait.
7. **Push** — `git push origin <base>`. If rejected, HALT and report the real message; never force.
8. **Post-merge ledger (on `main`)** — per CLAUDE.md § Ledger hydration gate (main was just pulled) re-read the ledger, then in one `chore(ledger): log <feature> merge` commit + `git push origin main`:
   - **Whole task done:** run the close gate (CLAUDE.md § No orphaned findings rule 4, incl. `node scripts/followup-audit.js --closing <slug>`), then mark it `[x]` with a done-note naming the merge sha. If the gate fails, leave it open and report why.
   - **Partial batch** (plan has later passes or the task says batches remain): append `Shipped pass <N> (<summary>) in <sha> on YYYY-MM-DD — unreleased.` to the task note; leave the box as is.
   - Route every Follow-ups-list item (rule 3) and record the deployed function versions from step 9. When step 9 has a deploy to do, do it before this commit (if its pre-flight fails, still make this commit; see step 9).
   - If base is not `main`, make the same ledger commit on the base branch instead, after `git fetch origin main` + `git merge origin/main`.
   - If the push is rejected: `git pull origin main` (on conflict stop and explain), re-check the edited ledger lines, push again; never force.
9. **Edge-function deploy** (only when base is `main` and `git diff --name-only <pre-merge-sha>..HEAD -- supabase/functions/` is non-empty; a `_shared/` change deploys every function that imports it). Pre-flight per CLAUDE.md § Database changes & deploys: diff local source vs the deployed version (`get_edge_function`; the webhook is too large for chat, so the tool saves the JSON to a file — compare its `files[].content` with `git show <pre-merge-sha>:<path>` in a node script after removing `\r`, never read it into the chat), every column the function writes exists, the schema cache knows new columns. Then from `main`: `npx supabase functions deploy <name> --project-ref qefmeivpjyaukbwadgaz`, and verify the new version with `list_edge_functions`. Also confirm its `verify_jwt` matches `[functions.<name>]` in `supabase/config.toml` (`shopify-webhook` must be `false`, else every Shopify order POST gets 401); a mismatch is ❌ and needs an immediate redeploy with the right flag (`--no-verify-jwt` for `false`). No approval needed; the `/bucketlist` "proceed" covered it.
   - **If a pre-flight check fails:** do not deploy. Still make the step-8 ledger commit first: leave the task open with the note `deploy pending: <reason in plain words>`, route the failed deploy as a follow-up (`📥 Logged to <slug | Inbox>`), push, then HALT with a ❌ Edge deploy row explaining why.
10. **Live smoke check** (only when base is `main`; Playwright, read-only) — `browser_navigate` to https://neogleamz.github.io; then check three things: the login screen renders, there are zero console errors, and `window.NEOGLEAMZ_VERSION` on the page matches `assets/js/system-version.js` on `main`. Read the first and last with one `browser_evaluate`: `() => ({ ok: document.body.innerText.toLowerCase().includes('authenticate to command center'), v: window.NEOGLEAMZ_VERSION })`. The match must ignore case: `innerText` applies the login button's CSS capitals, so an exact-case `includes` reports a rendered login screen as missing (2026-12-27). Never use `browser_wait_for`, `browser_snapshot` or `browser_find` on the login screen: each prints the page or a "Snapshot changes" diff, and an autofilled password then appears in the chat (2026-12-26, twice; the second time through `browser_wait_for`). If stale, wait for Pages (`gh run list --workflow pages-build-deployment -L 1`) and re-check once. Never log in or click. Playwright unavailable → ⏭️ row. The login page can be autofilled with the owner's saved password, which the page capture records: run the autofill check from [bucketlist.md](.claude/commands/bucketlist.md) step 6b right after this step and delete any capture it lists.
11. **Clean up** — `git branch -d <feature>`. If it refuses, check `git log main..<feature> -- tools/ docs/plans/` for ledger/plan commits not on `main` (CLAUDE.md § No orphaned findings rule 6), report, and stop; never `-D`.
12. **Report** — render the output format below.

## MANDATORY OUTPUT FORMAT
Gate Results Table (never prose; plain-English detail, explain any internal label):

| Gate | Result | Detail |
|---|---|---|
| 🌿 Branch | ✅/❌ | `feat/xxx` → `main` |
| 🔄 Base synced | ✅/❌ | `origin/<base>` merged into the branch before gates |
| 🔒 XSS | ✅/❌ | N violations in changed files (0 = pass) |
| 🧪 Tests | ✅/❌ | N/N pass |
| 📏 ESLint | ✅/❌ | 0 errors (N warnings) |
| 🕵️ Diff review | ✅/❌ | blockers / minors |
| 🛡️ Security review | ✅/❌/⏭️ | built-in `/security-review`, or n/a |
| 🧷 Follow-ups | ✅/⚠️ | N found · N fixed · N logged · N no-task |
| 🗄️ DB check | ✅/❌/⏭️ | SQL already applied? rollback note? |
| 📚 Knowledge audit | ✅/⏭️ | Master Reference updated? |
| 🔀 Merge | ✅/❌ | `<sha>` clean / conflicts |
| 🚀 Push | ✅/❌ | `origin/<base>` real result |
| 📋 Ledger | ✅/❌ | N task(s) `[x]` · N pass note(s) · commit `<sha>` |
| ☁️ Edge deploy | ✅/❌/⏭️ | `<function>` vN → vN+1, or no function changes |
| 🌐 Live check | ✅/❌/⏭️ | login renders · 0 console errors · version matches |
| 🧹 Cleanup | ✅/❌ | branch deleted |

Then **### 🧷 Follow-ups**: one bullet per item ending with its tag (`✅ Fixed (<sha>)` · `📌 Tracked in <slug>` · `📥 Logged to <slug | Inbox>` · `🚫 No task: <reason>`), or "0 follow-ups". Traps go in `> [!WARNING]` blocks, each with a tag. Then a short **Boy Scout** note (debt cleaned, or why none applied) and a `> [!TIP]` next step: `/release` (version bump + tag) or `/release-silent` (changelog only), then `/wind-down`. Finish with that choice as a click (CLAUDE.md § The owner's pipeline, hand-off routing): "Run /release — vX.Y.Z patch" (or minor) / "Run /release-silent" / "Run /wind-down" / "Describe a problem", recommended option first; a clicked command runs at once (its own gates still apply). Before offering `/release`, work out the bump with the [release.md](.claude/commands/release.md) step 1 rule (current `package.json` version; minor if a user-facing feature shipped since the last tag, else patch) and put the level and version in the option label; offer the other level as a separate option only when it is plausible. That click is the version approval, so `/release` does not ask again.

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.
