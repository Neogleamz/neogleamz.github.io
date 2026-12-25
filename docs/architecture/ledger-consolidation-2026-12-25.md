# Ledger Consolidation (2026-12-25)

Owner whiteboard, 2026-12-25. Goal: cut the Bucket List down to the fewest tasks that cover real bugs and real security risks, finish them, then move on to new feature ideas.

## 1. Context & Objectives

- **Problem:** after the morning triage the ledger still held 15 open tasks (11 active, 4 parked) with 43 open follow-up items. Several had their own multi-batch plans. Some touched the same files, some depended on each other, and five had no real plan. Every batch kept adding more follow-ups.
- **Owner's criteria:**
  - **Must do before features:** real bugs (broken today, or wrong money numbers) and real security risks.
  - **Everything else goes:** polish, hygiene, "review later" items and defence-in-depth work are dropped.
  - **Feature upgrades** will be new ideas the owner brings later through `/whiteboard`. The existing PROFIT FORENSICZ feature work is parked.
- **Scope:** the website and its own tables only (CLAUDE.md § Scope). The SK8Lytz phone app is out of scope.

## 2. Architectural Overview (Context Level)

### Three active tasks, run in this order

| # | New task (slug) | Covers | Rough size |
|---|---|---|---|
| 1 | **Security Must-Fix** (`fix/security-must-fix`) | Three items. One table-access fix restricts the Hub's business data to admin accounts (one database change, HYBRID rule). One session-handling fix is in an internal tool. One input-handling fix is in the local service. Details stay in `scratch/` until fixed. | 2 batches |
| 2 | **Hub Bug Fixes** (`fix/hub-bug-fixes`) | NEXUZ → BRAINZ spreadsheet backup export refuses to run, plus a visible reason line. PACKERZ SOP uploads are filed under "unknown". Two template handlers never fire (alias barcode Enter-to-save, TIPZ save-on-click-away). Label print puts placeholder values in literally and coerces the quantity. The cycle-count phone-to-PC planning update never arrives, and the phone Close doesn't work. | 1–2 batches |
| 3 | **Profit Numbers Fix** (`feat/profit-numbers-fix`) | Profit engine corrections: refund-loss zeroing, replacements at list price, a donor label counted twice, the line-revenue fallback, and cost-only line revenue. Each needs an owner accounting answer first. Real processing fees and exact refunded tax: a database change, a webhook redeploy at `/ship-it`, and a backfill. | about 4 batches |

### Where each old task goes

| Old task | Goes to |
|---|---|
| `chore/backend-security-followups` | Closed. Its local-service input item moves to Security Must-Fix. The other website items (replay design, webhook and log reviews, retention, duplicate check) are dropped. |
| `chore/business-table-access-review` | Security Must-Fix (table access) |
| `fix/remote-tools-followups` | Security Must-Fix (session handling) and Hub Bug Fixes (the two cycle-count bugs) |
| `fix/nexuz-backup-and-webhook-ui` | Hub Bug Fixes (export + reason line); the rest is dropped |
| `fix/packerz-sop-upload-product-id` | Hub Bug Fixes (upload id only) |
| `fix/app-shell-followups` | Hub Bug Fixes (the two handlers) |
| `fix/label-print-input-quirks` | Hub Bug Fixes |
| `feat/profit-engine-corrections` | Profit Numbers Fix |
| `feat/real-fees-and-exact-refunded-tax` | Profit Numbers Fix |
| `chore/security-debt-b8` | Closed. Not reachable from outside once business data is admin-only. |
| `chore/csp-tightening`, `chore/webhook-math-test-harness`, `fix/realtime-sync-hardening` | Closed (none is a real bug or a real risk) |
| `feat/profit-forensicz-phase-2`, `feat/profit-forensicz-phase-3` | Parked as upgrade ideas |

Result: **3 active tasks, about 7–8 batches in total**, then a clear list for new features.

## 3. Industry Standard Validation

- **Agents run:**
  - `explore-mapper` inventoried every open task's plan, the batches left, the files touched and the order dependencies.
  - `security-scout` ranked every open security item by who could actually trigger it in this setup.
- **Security & Performance:**
  - Only three items were rated must-fix. The rest need an existing admin session or an existing injection to matter.
  - The table-access fix reuses the admin-only pattern that already shipped in `chore/backend-security-followups` pass 3.
  - The XSS cleanup cluster becomes unreachable once business data is admin-only, so it is dropped rather than done.
- **Vanilla JS & Data Flow:**
  - No new libraries.
  - The database change follows the HYBRID rule: applied with `npx supabase db query --linked` during `/bucketlist`, never pasted into the SQL Editor.
  - The real-fees plan's "owner applies SQL in the SQL Editor" step must be rewritten to HYBRID when the new plan is written.
- **UI/UX Strategy:**
  - The bug fixes follow the existing standards (Close label, Save → Saving... → Saved!, 48px tap zones).
  - No new screens.

## 4. Design Decisions & Trade-offs

| Option | Result | Why not / why |
|---|---|---|
| **3 tasks (chosen)** | Security, Bugs, Profit; about 7–8 batches | Each task can be tested and shipped on its own. Security goes first because it carries the highest risk. |
| 2 tasks | One big "Hub Repair" plus Profit | Fewer tasks, but one long branch that is harder to test in pieces |
| 3 tasks without money changes | Security + Bugs only | The owner wants the money numbers right, and folded real fees into that task |

- **Order:** Security Must-Fix, then Hub Bug Fixes (both touch the cycle-count tool, so security goes first), then Profit Numbers Fix.
- **Real fees** were folded into Profit Numbers Fix (owner's choice), not parked. The separate webhook math test harness is dropped; the money task writes its own focused tests.
- **New-task rule:** these three tasks may not grow new tasks. Findings follow CLAUDE.md § No orphaned findings: below threshold unless they are real bugs or real security risks, and new tasks only on the owner's click.

### Out-of-scope findings

- Seven closed tasks below the archive heading still show `[ ]`, which reads as open. Mark them as closed when the ledger is rewritten → `/idea-intake`.
- The real-fees plan has the owner paste SQL into the SQL Editor, which conflicts with the HYBRID rule. Rewrite it in the Profit Numbers Fix plan → `/idea-intake`.
- A security item was wrongly closed in the morning trim of `fix/remote-tools-followups`. It is recovered here as part of Security Must-Fix → `/idea-intake`.
