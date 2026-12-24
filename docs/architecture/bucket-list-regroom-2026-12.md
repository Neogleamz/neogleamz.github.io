# Bucket List Regroom — December 2026

**Status:** Proposed by `/whiteboard` on 2026-12-24. The owner chose every key decision (money scope **B**, security first **A**, Real Fees **defaults**). `/idea-intake` applies the changes on the owner's go-ahead.
**Scope:** Ledger structure only: order, merges, closes, parking and Inbox triage. No code, schema or deploy changes.

---

## 1. Context & Objectives

The owner asked to review the Bucket List because it "keeps expanding". On 2026-12-24 it held **15 open tasks and 8 Follow-up Inbox bullets**.

**Findings that frame the problem:**
- **No task is old.** Every open task was written on 2026-12-23 or 2026-12-24.
- **Most of the growth is recovered work, not new work.** 9 of the 15 tasks were logged by the 2026-12-24 lost-items audit, which recovered work that had previously lived only in plan notes and reviews.
- **There are no stale branches.** `main` is the only branch, local and remote.
- **Every recovered task is still real.** The read-only staleness audit confirmed all 18 checked claims as still true or partly true. None were already fixed, so nothing can be dropped as obsolete.
- **The current order would run the wrong task first.** The `🟢 P3 Backlog` section sits above `🟠 P1`, and `/bucketlist` takes the first open task top to bottom. The next run would therefore start PF Phase 3, then the Webhook Harness, and only then the P1 work.
- **Six files are shared by 3 to 5 tasks each.** These are `neogleamz-engine.js`, `profit-forensicz-module.js`, `sales-module.js`, `analytics-module.js`, `system-event-delegator.js` and `shopify-webhook/index.ts`. The order in which tasks run matters more than their priority labels.

**Objectives:**
1. Put the tasks in an order that avoids wasted or conflicting work.
2. Merge tasks that are the same job.
3. Close the work that is finished.
4. Park the nice-to-have work.
5. Turn the Inbox into real tasks.

---

## 2. Architectural Overview (Context Level)

### Owner decisions (2026-12-24)
| # | Question | Owner's answer |
|---|---|---|
| D1 | How much accounting precision is needed now (about 93 orders)? | **B:** keep Profit Engine Corrections and Real Fees; **park PF Phase 3** |
| D2 | Should Backend Security Hardening or finishing PF Phase 2 go first? | **A:** security first |
| D3 | Unblock Real Fees? | eBay rate answered from a sample order (see below); **defaults** for everything else |

### D3 detail: real eBay fee structure (answers Real Fees Q-C)
This was worked out from one owner-supplied promoted eBay order. No buyer data is recorded here.
- **Transaction fee = 13.6% of the order total (item + shipping) + $0.40 per order.** On the sample: 13.6% × $151.07 + $0.40 = $20.95. This matches the order exactly.
- **Ad fee (only on sales made "via Promoted Listings") = the listing's promotion rate × the order total.** The sample rate was 9%: 9% × $151.07 = $13.60. This also matches.
- **Today's flat 23.88% estimate is right only on promoted sales.** For a non-promoted sale the real rate is about 13.9%, so the app overstates those fees.
- **Not proven by this sample:** whether eBay charges its fee on sales tax too. The buyer was in Oregon, which has no sales tax. eBay's published policy says it does. Confirm this with a taxed order or the eBay report import.
- **Effect on the Real Fees plan:** the eBay fee is two parts, a fixed-rate transaction fee and a variable per-listing ad fee, not one flat rate. The exact per-order figures come from the eBay report importer.
- **Open choice for the Real Fees plan stop:** seed the rate table with today's constant, so nothing moves on deploy and the owner switches later, or seed it with 13.6% + $0.40 plus the imported ad fees. The proposed default is to seed today's constant and show the real implied rate in the import review.
- **Pre-approved defaults:** the owner approved the defaults for Q-S, Q-H, Q-F1 to Q-F7 and Q-E. Q-S (payout review before any data repair) and Q-E (confirm sign-ups are disabled before merge) still run as safety gates during the build. Q-F5: the importers ship locked (fail-closed) until the owner supplies redacted report samples. The order screenshot is not a report sample.

### Target ledger layout (top-to-bottom = execution order)
| Order | Section | Task | Change |
|---|---|---|---|
| — | 🔴 P0 | *(empty)* | — |
| 1 | 🟠 P1 | `chore/backend-security-hardening` | Stays first. Scope narrows to items 1–4 and 6 (webhook replay path, allowed origins, anon-access tables, CSP plan); item 5 (scanner channel authorization) moves to `fix/remote-tools-followups` |
| 2 | 🟠 P1 | `feat/profit-forensicz-phase-2` | **Promoted from P2.** Finish B3.1–B3.3. Must run **before b8**, because B3.1 deletes the `#actual-net-modal` code that b8 plans to fix |
| 3 | 🟠 P1 | `chore/security-debt-b8` | **Promoted from Tech Debt.** Adds the `escHTML` / print-window / safe-open helpers that b9 depends on |
| 4 | 🟠 P1 | `chore/webhook-math-test-harness` | **Promoted from P3.** A safety net before any money-math change; no behavior change |
| 5 | 🟠 P1 | `feat/profit-engine-corrections` | **Promoted from P2.** Protected by the harness |
| 6 | 🟠 P1 | `feat/real-fees-and-exact-refunded-tax` | Unblocked (D3). **Absorbs Label-Cost B4d** (Etsy/eBay/TikTok statement importer: the same job as its report importers) |
| 7 | 🟡 P2 | `chore/security-debt-b9` | **Promoted from Tech Debt.** Strictly after b8; stays a separate task (the security scout advised against one giant branch) |
| 8 | 🟡 P2 | `fix/realtime-sync-hardening` | **Demoted from P1.** Real bug, but exploiting it needs the device or a debugger, and RLS still guards the server |
| 9 | 🟡 P2 | `fix/remote-tools-followups` | **Gains a final batch:** scanner bridge channel authorization, moved from backend item 5. This must follow the broadcast fix in the same task, because the lock-down can only be tested on a working channel. That batch needs owner-approved SQL/Realtime changes at its plan stop |
| 10 | 🟡 P2 | `fix/packerz-sop-upload-product-id` | Add `assets/js/system-tools-module.js` to `[Files:]` (the upload button is built at about line 2730). **Absorbs the naming-baseline refresh** for the removed `packerzAdminRecipeSelect` dropdown |
| 11 | 🧹 Tech Debt | `chore/docs-and-audit-baseline-hygiene` | **Absorbs `chore/migration-history-repair`** as its second batch. Both make the records match reality and both touch the Master Reference migration wording. The `migration repair` step still needs the owner's explicit yes |
| 12 | 🧹 Tech Debt | `chore/lint-and-test-hygiene` *(new, from Inbox)* | Lint the `scripts/` folder; decide on linting `supabase/` and the webhook; remove or explain the dead `.eslintrc.json`; fix the incomplete test mock that prints "Print Queue Error"; quiet the sandbox-mode backup-service ping (it fires only when the owner's own `neogleamz_sandbox_mode` flag is on, not for every visitor). Also absorbs PF Phase 2's flaky 20,000-order timing-test follow-up if PF2 has not fixed it by then |
| 13 | 🧹 Tech Debt | `chore/workflow-polish` *(new, from Inbox)* | `/ship-it` rule for a gate agent that dies mid-run (never count it as a pass); delete `.playwright-mcp/` after browser steps; `/wind-down` offers to delete a leftover branch that has no unique work (owner yes) |
| — | 🧊 Parked *(new section, below Tech Debt, above the Inbox)* | `feat/profit-forensicz-phase-3` | Note: "Parked by owner 2026-12-24 — do not start until un-parked." `/bucketlist` already skips tasks marked as waiting on the owner |
| — | Close | `feat/label-cost-source` | Mark `[x]` (Batches 1–3 shipped: `61159d4`, `69fdca8`, `7cfb55e`). Leftovers: B4c owner CSV backfill → `🚫 No task: one-off owner action` (the X-RAY "Label cost" box is the manual alternative); B4d → `📌 Tracked in feat/real-fees-and-exact-refunded-tax`; B4h, B4i → `🚫 No task: owner declined 2026-12-23`. Must pass `node scripts/followup-audit.js --closing feat/label-cost-source` |

**Result:** 15 tasks + 8 Inbox bullets → **13 active tasks in one order, 1 parked, 1 closed, 0 Inbox bullets.**

### How `/idea-intake` applies this (ledger mechanics)
- **Hydrate first:** `git pull --ff-only origin main` on `main`.
- **Immutable ledger:** move text, never delete it.
- **Folded tasks** (`chore/migration-history-repair`; the B4d part of the Label-Cost note):
  1. Append `{Folded from <slug> 2026-12-24: <one-line scope>}` to the host task's note.
  2. Move the folded task's original line into the archive under a `### 🔀 Folded Tasks` heading, tagged `🔀 Folded into <host slug>`.
- **Inbox bullets** (all 8):
  1. Move each bullet under `### 📥 Triaged Follow-ups` in the archive, tagged `📥 Logged to <slug>`.
  2. Write the two new tasks through Inbox batch mode, with plans written by `implementation-planner`.
- **Plan updates owed:**
  - **Real Fees plan:** record the Q-C answer and the two-part eBay fee model; mark the defaults as pre-approved.
  - **Backend Hardening plan:** item 5 removed.
  - **Remote Tools plan:** new final batch.
  - **Docs Hygiene plan:** migration-repair batch.
  - **PACKERZ plan:** extra file and baseline refresh.
- **Commits:** one `chore(ledger)` commit for the ledger and plan files only.
- **Parallel-batch caution:** `scripts/xss-audit.js` is edited by both b9 and Remote Tools, and `assets/js/inventory-module.js` by b8, b9, Backend Hardening and Remote Tools. Never group these into the same `/bucketlist` parallel batch.

---

## 3. Industry Standard Validation

### Security & Performance
The `security-scout` ran `node scripts/xss-audit.js --warn` and spot-checked the security tasks.

**Scanner result:**
- **2 violations, both advisory:** the banned ternary in `qa-dashboard.html` at lines 120 and 125.
- **Blocking violations: 0.**
- **The clean scan does not cover b8 and b9.** Their sites are multi-line, in attribute position, or bare-variable shapes the scanner cannot see.

**b8 spot-check:** every site b8 claims is still present.
- **socialz ternaries:** 5 sites, at lines 92, 203, 209, 280 and 288.
- **SOP token renderers:** the raw URL is written into `src` / `data-url` at `packerz-module.js:764,1718` and `production-module.js:2684,2700`.
- **system-tools fallback:** the `if (window.safeHTML) … else` fallback is at `system-tools-module.js:2147-2155`.
- **system-tools error message:** raw `e.message` is now at `system-tools-module.js:2988` (the ledger says about 2963).
- **Print windows:** 5 still lose `<head>`.
- **Missing helper:** `window.escHTML` does not exist yet.

**Risk ranking for a public Pages site whose only boundary is RLS:**
1. Backend Security Hardening
2. b8
3. b9
4. Realtime Sync Hardening
5. Remote Tools Follow-ups

**Remote Tools vs Backend Hardening:** keep them as separate tasks. Backend Hardening needs production SQL and deploy approvals, and Remote Tools is a static-page fix. Run them in sequence because of the scanner-channel dependency, which is why backend item 5 moves into Remote Tools.

### Vanilla JS & Data Flow
The `explore-mapper` re-verified every recovered task's claims against `main`:

| Task | Claims checked | Detail |
|---|---|---|
| PACKERZ | 3 / 3 true | Fallback reads the missing `packerzAdminRecipeSelect` at `production-module.js:363`; the button has no `data-prodid` at `system-tools-module.js:2730`; the baseline has 2 stale entries |
| Remote Tools | 6 / 6 true | Duplicate `mobileWrapper_audit` id; a "✕ Close" label; 45px steppers; div tabs without keyboard focus; `window.syncChannel` is never assigned while the desktop listens on `window.ccSyncChannel` (`inventory-module.js:1490`); `tools/` scan findings are advisory-only |
| Realtime | 3 / 4 true, 1 partly | Caches are not cleared on sign-out; delete-miss triggers a full reload; no sign-out → sign-in test. The TASKZ catch-up is partly handled by the Tier 2 `loadData` (the planner should confirm) |
| Docs | 2 / 2, 1 partly | 5 duplicate Master Reference headings; §10.D missing; the "remote migration history is empty" wording is still at about :542 (fixed at :580) |
| PF2 vs b8 | — | PF2 vs b8 overlap is confirmed: `#actual-net-modal` sinks at `sales-module.js:1871,1873,1911,1969` are planned for fixing in b8 and for deletion in PF2 B3.1 |

### UI/UX Strategy
- This regroom changes no UI.
- One UI-standard item stays tracked: Remote Tools removes the "✕ Close" label and brings the 45px steppers up to the 48px tap-zone minimum.

---

## 4. Design Decisions & Trade-offs

| Decision | Chosen | Alternatives rejected and why |
|---|---|---|
| Money scope | Keep Engine Corrections and Real Fees; park PF3 | Keeping everything spends effort on reporting extras for about 93 orders. Parking Real Fees too leaves about $393 of eBay fee guesswork and the now-known overstatement on non-promoted sales |
| First task | Backend Security Hardening | Finishing PF2 first is quicker and visible, but leaves the server-side boundary gaps open longer |
| Remote Tools + Backend Hardening | Separate tasks; backend item 5 moves into Remote Tools as its final batch | One merged task would hold the static-page fixes behind production SQL/deploy approvals |
| b8 + b9 | Separate, b9 strictly after b8 | One huge branch is harder to review; b9 depends on b8's helpers |
| Webhook Harness position | Before Engine Corrections and Real Fees | Building it after the money-math changes would let drift ship untested |
| Docs Hygiene + Migration Repair | Merge | They are small, share the Master Reference migration wording, and have the same "records match reality" goal; the owner gate on `migration repair` is kept |
| Label-Cost Fix | Close | Its remaining items were parked, declined, or duplicated Real Fees |
| Parking mechanism | `🧊 Parked` section plus a "waiting on owner" note | A new checkbox marker would need `/bucketlist`, `followup-audit.js` and test changes |

### Out-of-scope findings (for `/idea-intake` to log; not tracked until then)
1. **b8 plan line numbers are stale.**
   - The `sales-module.js` sinks are now at 1871, 1873, 1911 and 1969.
   - The system-tools `e.message` sink is now at about 2988.
   - The `#actual-net-modal` items should be dropped from b8 once PF2 B3.1 deletes that code.
   - Severity Low. Fold into `chore/security-debt-b8`.
2. **qa-dashboard ternaries have no clear owner.** The b9 stub says they were folded into b8, but the b8 plan defers them (D4). b8 owns them: its ledger line already carries the follow-up, and its plan should be updated at the plan stop. Severity Low. Fold into `chore/security-debt-b8`.
3. **The Master Reference has two sections numbered "8."** These are Automated Testing (about :739) and Supplementary (about :925). Severity Low. Fold into `chore/docs-and-audit-baseline-hygiene`.
4. **The PACKERZ task's `[Files:]` misses `assets/js/system-tools-module.js`.** Severity Med (scope gap). Fold into `fix/packerz-sop-upload-product-id`. It is listed in the table above.
5. **The Inbox note "public site calls 127.0.0.1:4000 on page load" is overstated.** The call happens only when the owner's own browser has sandbox mode on. Severity Low. Its item moves into `chore/lint-and-test-hygiene` with corrected wording.
6. **The Realtime "TASKZ has no catch-up" claim is only partly confirmed.** Tier 2 `loadData` runs after a gap of more than 120 seconds, and the planner must check whether that refreshes TASKZ. Severity Low. Fold into `fix/realtime-sync-hardening`.
