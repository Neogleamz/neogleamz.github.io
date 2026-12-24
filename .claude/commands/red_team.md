---
model: opus
description: "Security review of the owner's own code from an attacker's point of view: finds and proves injection, URL, database-permission and edge-function weaknesses before release, without publishing exploit details. (triggers: /red_team, pentest this, attack surface, security audit, check for XSS)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git fetch*), Bash(git merge origin/main*), Bash(git add tools/SK8Lytz_Bucket_List.md), Bash(git commit*), Bash(node scripts/xss-audit.js*), Read, Edit, Write, Grep, Glob, mcp__supabase__execute_sql, mcp__supabase__list_tables, mcp__supabase__get_advisors, mcp__supabase__list_edge_functions, mcp__supabase__get_edge_function
---

# Red Team Security Review

When the owner invokes `/red_team` (or asks for a security audit or "attack surface" review), take the attacker's point of view on the owner's own code. This is authorized, read-only analysis: probes run only against local code and read-only Supabase queries, never against the live site.

1. **Mindset.** While scanning, do not fix code, propose features or optimize. The goal is to find and prove weaknesses before release. At the debrief (step 5) drop this mindset and return to the normal rules.
2. **Attack surface discovery.**
   - Scope: the current branch's diff and recently edited modules (or the module the owner names).
   - **First:** `node scripts/xss-audit.js --warn` is ground truth for DOM injection (CLAUDE.md § DOM security (XSS)). Read every hit by hand and classify it SAFE / GUARDED / UNGUARDED. Use Grep/Read only for vectors the script does not cover; never grep with negative-lookahead patterns.
   - **Vector classes beyond the scanner:**
     - (a) Database strings placed inside `window.safeHTML` templates (it sanitizes but does not escape: overlay, form or attribute-breakout injection; the iframe tag is allowed), multi-line ternaries, `${}` inside attributes.
     - (b) `window.open` / `href` / `src` targets with no URL-scheme guard (e.g. `javascript:` or `data:` URLs from database fields).
     - (c) Database permissions: per table, read-only probes of anon-role access and RLS (`pg_policies`, `relrowsecurity`) via `mcp__supabase__execute_sql`, plus `mcp__supabase__get_advisors` (security). RLS is the only security boundary because the anon key is public.
     - (d) Edge-function auth: HMAC verification (constant-time compare, replay branches), CORS settings, secrets handling.
     - (e) Hardcoded endpoints or keys, and raw form input flowing into Supabase.
   - Also run the built-in `/security-review` on the branch diff and merge its findings into your list.
3. **Prove each finding (zero false positives).** Do not passively warn. For each confirmed weakness, work out the exact trigger and its impact. Keep proof-of-concept payloads **in chat or in `scratch/` (gitignored) only**; the repo is public.
4. **Log findings per CLAUDE.md § No orphaned findings.** Hydrate the ledger first (CLAUDE.md § Ledger hydration gate: fetch and merge `origin/main`, re-read), skip duplicates of open tasks (fold with a `{FU: … → open}` token instead), then edit [tools/SK8Lytz_Bucket_List.md](tools/SK8Lytz_Bucket_List.md):
   - **Confirmed exploitable** → its own task under `### 🔴 P0 Critical (Blockers & Hotfixes)` (never inside an Epic block, which archiving can bury). **Neutral wording only, for every security entry (P0 and Technical Debt alike):** e.g. "Security hardening: unescaped database value in <module>", `[Type: security] [Files: …]`. No payload, exploit steps or exploitability detail.
   - **Warnings and plausible-but-unproven vectors** → `## 🧹 Technical Debt` (Target/Epic format, `[Files:]` tag), with the same neutral wording (the ledger is public).
   - Commit only the ledger as `chore(ledger): log red-team findings`.
5. **Debrief halt.** Present the report below, then ask, as a clickable question ("Patch it (Recommended)" / "Defer"), whether the owner authorizes patches (a `/bucketlist` task with `[Type: security]`, built on opus). Record the owner's answer: append `{FU: owner chose patch or defer for this finding (from red_team) → open}` to the P0 line (hydrate again if needed), then commit the ledger as `chore(ledger): record red-team decision`.

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Render exactly this structure. Do not output a plain list of findings. This report appears in chat only; payload detail never goes into committed files.

### 🔴 Red Team Vulnerability Report

#### Attack Surface Summary
```
| Metric | Value |
|---|---|
| 🎯 Modules Scanned | N |
| 🔍 Vector classes tested | DOM injection (xss-audit), URL targets, safeHTML templates, RLS, edge-function auth, hardcoded endpoints, form inputs |
| 🔴 Critical Exploits Found | N |
| 🟡 Warnings Found | N |
| ✅ Clean Modules | N |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |
```

#### Vulnerability Matrix
```
| # | Severity | File | Line | Vector | Class | Follow-up |
|---|---|---|---|---|---|---|
| 1 | 🔴 Critical | `module.js` | L123 | Database string in `innerHTML` template | UNGUARDED | 📥 Logged to <slug> (P0) |
| 2 | 🟡 Warning | `utils.js` | L45 | Hardcoded endpoint | — | 📥 Logged to Inbox |
```

#### Proof of Concept (chat only)
For each 🔴 Critical finding, a `> [!CAUTION]` block with the file and line, the vulnerable snippet, how it is triggered, and the impact (e.g. session theft, DOM overlay, data exposure). Say plainly that details were kept out of the ledger.

#### ✅ Clean Bill of Health (only if nothing was found)
`> [!NOTE]` block: "Scan complete. The scanner reported no UNGUARDED hits and no issues were found in the other vector classes tested." Name the classes tested; never claim blanket safety from `window.safeHTML` or `DOMPurify` alone.

#### 🎯 Recommended Next Actions
`> [!TIP]` blocks: which to patch first (by severity), whether to run `/ship-it` or keep scanning, and modules to add to the next `/health-check`. Each non-immediate item carries a follow-up tag.
