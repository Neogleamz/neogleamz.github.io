---
model: sonnet
description: "Cut a formal release from main: version bump, changelog, ledger [x] to shipped, tag, push and GitHub Release. (triggers: /release, cut a release, prepare release, draft release, bump the version)"
argument-hint: "[major|minor|patch] (optional; otherwise proposed)"
allowed-tools: Read, Edit, Write, Grep, Glob, Bash(git status*), Bash(git branch --show-current), Bash(git pull origin main), Bash(git log*), Bash(git diff*), Bash(git add package.json*), Bash(git add CHANGELOG.md*), Bash(git add tools/*), Bash(git commit*), Bash(git tag v*), Bash(git push origin main), Bash(git push origin v*), Bash(git ls-remote*), Bash(npm version * --no-git-tag-version), Bash(node scripts/followup-audit.js*), Bash(gh release create*)
---

# Release

Act as the Release Manager. Requested level (if given): $1. Never force-push, never retag an existing version.

0. **Preflight** — `git branch --show-current` must be `main` and `git status --porcelain` empty; otherwise HALT and explain in plain English. Then `git pull origin main` (CLAUDE.md § Ledger hydration gate) and re-read the ledger.
1. **Propose the bump** — current version from `package.json`. Default (`major` only if the owner asks): `minor` if a new user-facing feature shipped since the last tag, else `patch`; a shipped pass of a task that is still open counts as `patch` even when it adds screens (owner, 2026-12-27: v1.6.14 for Profit Numbers Fix pass 3). Show the proposed `vX.Y.Z` with a one-line plain-English reason and stop for "proceed" / "defaults" / an explicit level. A level passed as `$1` counts as the approval, and so does a clicked hand-off option that named the level (for example "Run /release — v1.6.7 patch"): skip this stop and go straight to step 2 (owner, 2026-12-25: never ask twice).
2. **Collect what shipped** — the ledger is over 200 KB: Grep (with line numbers) for `- \[x\]` (escaped; unescaped `[x]` is a regex character class) and for `— unreleased` progress notes, then Read each hit with offset/limit. Scan globally, including `## 🧹 Technical Debt`.
3. **Close gate per task** — for every `[x]` task run CLAUDE.md § No orphaned findings rule 4 (read its note and its plan's Out-of-scope / Roadmap / Follow-ups; tag every leftover; resolve its `{FU: …}` tokens; route new follow-ups per rule 3), then `node scripts/followup-audit.js --closing <slug>`. Pass → `[x]` becomes `[🚀]` in place. Fail → **HOLD**: the task stays `[x]`, gets no changelog bullet and is listed under Held Back with the reason. If holds change the default level (e.g. the only user-facing feature is held, so `minor` would become `patch`), re-propose once and wait before step 4; a `$1` level or a clicked hand-off level still stands.
4. **Changelog** — in [CHANGELOG.md](CHANGELOG.md) turn the `## [Unreleased]` block (if any) plus bullets for passing tasks and `— unreleased` progress notes into `## [X.Y.Z] - YYYY-MM-DD` (the file's existing heading style), keeping the `### ✨ Features & Bug Fixes` / `### 🧹 Chores & Cleanup` subsections and the `` `<slug>` : **Name** — summary `` bullet style. In the ledger, each `— unreleased` becomes `— released vX.Y.Z` (never delete ledger text).
5. **Bump** — `npm version <level> --no-git-tag-version` (updates `package.json` and `package-lock.json`).
6. **Commit, tag, push** — stage only `package.json`, `package-lock.json` (if its version changed), `CHANGELOG.md`, `tools/SK8Lytz_Bucket_List.md`. `git commit -m "chore(release): bump to vX.Y.Z"`, `git tag vX.Y.Z`, `git push origin main`, `git push origin vX.Y.Z`. Verify with `git ls-remote --tags origin vX.Y.Z` and `git status -sb` (not ahead). Any rejection: HALT and report the real message.
7. **GitHub Release** — write this version's changelog section to `scratch/release-notes-vX.Y.Z.md`, then `gh release create vX.Y.Z --title "vX.Y.Z" --notes-file scratch/release-notes-vX.Y.Z.md`. If `gh` fails, report it as ❌ with the message; the tag stays.
8. **Report** — render the output format below.

## MANDATORY OUTPUT FORMAT
Never a plain-text summary. Render in order:

### 1. Gate Results Table
| Gate | Result | Detail |
|---|---|---|
| 🌿 On main, clean, pulled | ✅/❌ | |
| 🔢 Version | ✅ | `old` → `vX.Y.Z` (level + reason) |
| 🧷 Close gate | ✅/⚠️ | N passed → `[🚀]` · N held back |
| 🧷 Follow-ups | ✅/⚠️ | N found · N fixed · N logged · N no-task |
| 📝 Changelog | ✅ | N bullets · Unreleased merged? · N pass notes |
| 💾 Commit + tag | ✅/❌ | `<sha>` · `vX.Y.Z` |
| 🚀 Push | ✅/❌ | `origin/main` + tag verified by `git ls-remote` |
| 📦 GitHub Release | ✅/❌ | release URL |

### 2. Release Confirmation
```
> [!NOTE]
> 🏷️ **Tag `vX.Y.Z` pushed** to origin (verified) at commit `abc1234`, system version `v.YYYY.MM.DD.HHMM`
```

### 3. Release Notes
`## 📋 Release Notes — vX.Y.Z (YYYY-MM-DD)` with `### ✨ Features & Bug Fixes`, `### 🧹 Chores & Cleanup`, etc.; bold-titled bullets.

### 4. ⏸ Held Back
One `> [!WARNING]` per held slug: the close-gate reason in plain English and its tag (`📌 Tracked in <slug>` — it stays `[x]` for the next release), or "0 held back". Then every follow-up with its tag, or "0 follow-ups".

### 5. Next Steps
A `> [!TIP]` suggesting `/wind-down` (or the next Bucket List task), with one line on the open task queue. Then ask it as a click (CLAUDE.md § The owner's pipeline, hand-off routing): "Run /wind-down (Recommended)" / "Run /bucketlist" / "Describe a problem"; a clicked command runs at once (its own gates still apply).

Link files with relative markdown links, e.g. [CHANGELOG.md](CHANGELOG.md); never `file:///`.
