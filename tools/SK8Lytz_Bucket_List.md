# 🦅 Neogleamz Master Bucket List

This document acts as the permanent, living task tracker integrated directly with your autonomous AI development agents. 

> [!CAUTION]
> **THE IMMUTABLE LEDGER DIRECTIVE:** You are STRICTLY FORBIDDEN from deleting history in this file. Even if this file becomes extremely long, do NOT "clean up" the history or truncate the `🗄️ Completed & Archived Epics` section. Completed items must remain exactly as they are until the `/release` workflow tags them with `[🚀]`.

> [!NOTE]
> **Archiving Protocol:** When all items in an Epic are marked `[x]`, the entire block is moved to the **🗄️ Completed & Archived Epics** section at the bottom of this file. This provides a clean active workspace while preserving a permanent historical record of our accomplishments!

> [!IMPORTANT]
> **Prioritization Protocol:** The AI executes tasks strictly top-to-bottom to guarantee stability.
> * **🔴 P0 Critical:** System blockers, hotfixes, data corruption risks. Drop everything to fix.
> * **🟠 P1 High Priority:** Core application features, necessary infrastructure, and major business logic. 
> * **🟡 P2 Medium Priority:** UI enhancements, workflow automations, and quality-of-life updates.
> * **🟢 P3 Backlog:** Approved ideas and long-term targets pending active development.
### 🔴 P0 Critical (Blockers & Hotfixes)
*Clean sweep — all P0 blockers/hotfixes successfully completed and archived!* ✅

### 🟠 P1 High Priority (Active Epics)
### Target: `main`
**Epic: Backend Security Hardening (branch `chore/backend-security-hardening`)**
*(Recovered by the 2026-12-24 lost-items audit — these items lived only in security notes and an archived plan's recommendation. Neutral wording on purpose: details stay out of the public ledger until fixed.)*

- [ ] `chore/backend-security-hardening` : **Backend Security Hardening** - Tighten the server side: the Shopify webhook's admin replay path (chosen from the request body and skipping the signature step; verify and narrow it), the wildcard allowed-origins setting on both edge functions (the signature check itself is already constant-time and force-sync already requires an admin login — confirm with regression tests), the few tables that still accept anonymous reads or inserts (decide per table), server-side authorization for the phone-to-PC scanner bridge channel, and the long-term Content-Security-Policy plan. Needs owner approval for RLS SQL and function deploys at the plan stop. (Plan: [docs/plans/chore-backend-security-hardening.md](../docs/plans/chore-backend-security-hardening.md)) [Type: security, backend] [Files: supabase/functions/shopify-webhook/index.ts, supabase/functions/shopify-force-sync/index.ts, supabase/migrations/, assets/js/inventory-module.js, index.html, tools/remote-scanner.html] Update 2026-12-24 (regroom): scanner bridge channel authorization (former item 5) moved to fix/remote-tools-followups as its final batch. Position 1 in the regroom order. {FU: review how the restore request to the local backup service is handled, together with the local service (from lint-and-test-hygiene planner 2026-12-24) → open} *Batch 1 of 5 (server-side lockdown) done in commit `831d6f4` (owner "proceed", all defaults): both edge functions get an exact-match origin allowlist (live site + local Live Server, never a wildcard), OPTIONS 204/403 and a force-sync method guard; admin replay reviewed as sound and now checks the event id and writes a fail-closed audit row; signature check pinned by a behavioural test; migration `20261224120000_harden_remaining_anon_policies.sql` APPLIED 2026-12-24 (two telemetry summary views now apply the caller's permissions and are closed to logged-out visitors; one insert policy per logging table with size limits; feature-flag admin policy limited to logged-in users) and verified read-only plus a rolled-back logged-out insert probe (13/13 as expected, row counts unchanged); 1201/1201 tests, ESLint 0, XSS unchanged, security review clean. Edge-function deploys (shopify-webhook with --no-verify-jwt, shopify-force-sync with JWT on) run at the end of /ship-it. Remaining: Batches 2-5 (tokens below). Pass plan: [docs/plans/chore-backend-security-hardening-pass1.md](../docs/plans/chore-backend-security-hardening-pass1.md).* {FU: Batch 2, review database function permissions plus related database advisor warnings; details kept outside the public repository (from backend-hardening batch 1 2026-12-24) → open} {FU: Batch 3, first CSP step with additive directives and a browser test of which library still needs unsafe-eval; also review the local backup address and the third-party proxy host in connect-src (from backend-hardening batch 1 2026-12-24) → done} {FU: Batch 4, move the 6 inline script blocks and the inline key handler on the Force Sync input out of index.html (from backend-hardening batch 1 2026-12-24) → open} {FU: Batch 5, remove unsafe-inline from script-src after Batch 4 (from backend-hardening batch 1 2026-12-24) → open} {FU: bring the two deployed edge functions that have no source in the repository under version control and review their configuration (from backend-hardening batch 1 2026-12-24) → open} {FU: review row security on one system table and the default table privileges for the database roles (from backend-hardening batch 1 2026-12-24) → open} {FU: review read access on two tables, after confirming which screens need them (from backend-hardening batch 1 2026-12-24) → open} {FU: review how telemetry rows record the user and which app tables are meant to be publicly readable (from backend-hardening batch 1 2026-12-24) → open} {FU: replay design: optional separate re-signing replay function, rate limit, keep the original log status, guard against re-applying an old payload (from backend-hardening batch 1 2026-12-24) → open} {FU: webhook: reorder the input checks, use generic error text, review which request headers it trusts (from backend-hardening batch 1 2026-12-24) → open} {FU: force-sync error replies: consistent JSON content type and generic text; include the database error code in the replay audit-failure log line (from backend-hardening batch 1 2026-12-24) → open} Shipped pass 1 (server-side lockdown) in `fe4053a` on 2026-12-24 — released v1.6.5. Deployed `shopify-webhook` v56 (verify_jwt off) and `shopify-force-sync` v16 (verify_jwt on) from main after pre-flight (deployed v55/v15 matched pre-merge source; audit columns present; no new columns); live check: allowed origins 204, other origins 403 with no allow-origin header, GET 405, unsigned POST 401. {FU: add a header comment to the rollback SQL file saying how and when to apply it (owner only) (from ship-it diff review 2026-12-24) → open} *Batch 2 of 5 (execute rights for owner-rights database functions) done in commit `418a3ca` (owner "proceed", all defaults): migration `20261224180000_harden_definer_function_access.sql` APPLIED 2026-12-24 and verified read-only (logged-out execute removed from 10 functions; caller, leader and ownership checks added; public-rows-only counters; a size cap on the logged-out telemetry branch; fixed search path on every owner-rights function we own; exactly 7 owner-rights functions remain logged-out callable, as planned); rolled-back live probe 69/69 PASS with row counts unchanged; 1255/1255 tests, ESLint 0, XSS unchanged, security review clean. No deploys. One function was left for its own task `chore/mobile-auth-path-review`. Remaining: Batches 3-5 (CSP tokens above). Pass plan: [docs/plans/chore-backend-security-hardening-pass2.md](../docs/plans/chore-backend-security-hardening-pass2.md).* {FU: decide the default execute rights for new database functions, after confirming the mobile app needs (from backend-hardening batch 2 2026-12-24) → open} {FU: add a further input check to the device group save (from backend-hardening batch 2 2026-12-24) → open} {FU: review one sign-up trigger and the related Auth settings (owner confirmed email confirmation is on, 2026-12-24) (from backend-hardening batch 2 2026-12-24) → open} {FU: review read access on one crew table (from backend-hardening batch 2 2026-12-24) → open} {FU: review the result scope of one crew function and an edge case in its member handling (from backend-hardening batch 2 2026-12-24) → open} {FU: consolidate redundant broad policies on two device-group tables (from backend-hardening batch 2 2026-12-24) → open} {FU: harden the sign-up trigger against unusual input (from backend-hardening batch 2 2026-12-24) → open} {FU: review limits on the logged-out intake paths and whether the scene counters need a login (from backend-hardening batch 2 2026-12-24) → open} {FU: plan moving the PostGIS extension out of the public schema (from backend-hardening batch 2 2026-12-24) → open} Shipped pass 2 (execute rights for owner-rights database functions) in `8fb31b5` on 2026-12-24 — released v1.6.5. No edge-function deploy needed; migration re-confirmed live before merge (7 owner-rights functions logged-out callable, as planned). Public wording reviewed: unpushed commits rebuilt with neutral wording before push. {FU: Batch 4, move the policy tag above the version script at the top of index.html so the policy also covers that script (from backend-hardening batch 3 security review 2026-12-24) → open} *Batch 3 of 5 (CSP first step) done in commit `68b6f70` (owner "proceed", all defaults): the policy tag now blocks plug-in content, base-address changes and off-site form posts; unsafe-eval removed after a browser sweep showed every pinned library runs with 0 policy violations (SRI-matched files screened, real draw/encode paths exercised, PDF iframe still renders, eval now blocked); four unused connection hosts removed; local backup address and the avatar proxy kept on purpose. New tests/csp-policy.test.js pins the policy against the scripts and fetch origins the app uses; 1279/1279 tests, ESLint 0, XSS unchanged, security review clean. SQL applied: no. No deploys. Remaining: Batches 4-5 (tokens above). Pass plan: [docs/plans/chore-backend-security-hardening-pass3.md](../docs/plans/chore-backend-security-hardening-pass3.md).* {FU: Batch 5 prep, convert the four remaining inline event-handler attributes in index.html to delegator tokens (from backend-hardening batch 3 2026-12-24) → open} {FU: drop the unused style and font hosts from the policy once the icon source is confirmed (from backend-hardening batch 3 2026-12-24) → open} {FU: narrow the broad image and frame sources to the hosts actually used (from backend-hardening batch 3 2026-12-24) → open} {FU: review the third-party host dependency in connect-src, or retire the one admin tool that uses it (from backend-hardening batch 3 2026-12-24) → open} Shipped pass 3 (CSP first step) in `a33e44a` on 2026-12-24 — logged to Unreleased. No edge-function deploy or SQL needed. Public wording reviewed: unpushed commits rebuilt with neutral wording before push. {FU: make the CSP test's markup guard case-insensitive (from ship-it diff review 2026-12-24) → open}

### Target: `main`
**Epic: Mobile Auth Path Review (branch `chore/mobile-auth-path-review`)**
*(Logged by `/bucketlist` backend-hardening Batch 2 — 2026-12-24; follow-up, neutral wording on purpose)*

- [ ] `chore/mobile-auth-path-review` : **Mobile Auth Path Review** - Review one authentication path used by the SK8Lytz mobile app, move it to a server-side function, release the app update, then retire the old path (details kept outside the public repository). Needs the owner's input on the app flow and an app release first. (Plan: [docs/plans/chore-mobile-auth-path-review.md](../docs/plans/chore-mobile-auth-path-review.md)) [Type: security, backend] [Files: supabase/functions/, supabase/migrations/, tools/SK8Lytz_App_Master_Reference.md]

### Target: `main`
**Epic: PROFIT FORENSICZ Phase 2 (operators, pivots, STATZ compact bridge, retire ACTUAL NET) (branch `feat/profit-forensicz-phase-2`)**
*(Logged by `/idea_intake` following the PROFIT FORENSICZ ship + planning sweep — 2026-12-23)*

- [ ] `feat/profit-forensicz-phase-2` : **PROFIT FORENSICZ Phase 2 (operators, pivots, STATZ compact bridge, retire ACTUAL NET)** - 5 sequential batches: allowlisted search operators (`net:`, `type:`, `ch:`, `state:`, `month:`, `fees:`), group-by pivots, quarters and custom ranges, 4 more Red Flagz (stored-net drift, unknown type, COGS fallback, tax on a cost-only row); STATZ-pane compact bridge plus monthly trends; repoint the ORDERZ ACTUAL NET button to the dialog and retire `#actual-net-modal` (removes its unescaped order-id/SKU interpolation) and the legacy Gross/Net KPI generators; Mermaid update removing `ActualNetModal`. Ledger totals row must equal the bridge for every scope. 12 owner decisions with defaults. *In progress — pass 1 (B2.1 + B2.2) done in commit `283261a` (owner "proceed", all defaults): search filters in the PF search box (money: net/gross/charges/residual; positive costs: fees/postage/cogs/refunds/tax; units, type, ch, state, flag, month, q, date, sku/recipe/order; max 8; invalid pieces warned, not applied; Export/Print paused while invalid), This quarter / Last quarter / Custom ranges, Group by Month/Product/Channel/Type/State with drill-in and 200-group fold, 4 new Red Flagz (unknowntype, drift 5c, taxcostonly, cogsfallback info), `resolveScope` keeps ledger totals == Penny Bridge for every scope; filtered exports get a `-filtered` filename. Client-only. 888/888 tests. Note: `drift` fires on ~22 older orders and on hand-entered label-cost orders by design (stored net_profit not rewritten). State data: shipping_country is "United States" (74 orders) or NULL (9). Remaining: B3.1 repoint ORDERZ ACTUAL NET to the dialog and retire `#actual-net-modal` (owner accepted the raw per-line column loss, Q-12), B3.2 STATZ-pane compact summary + monthly trends, B3.3 dead-code removal, lint globals, docs (also update `repaintAfterLabelSave` and tests/order-postage-entry.test.js :580/:733). Pass 1 merged to `main` in `48a0e5c` (2026-12-24; gates: XSS 0, 888/888, ESLint 0, diff review PASS); not yet in a versioned release (`/release-silent` found no `[x]` to tag because the epic is still open). Ship-review minors to fold into B3.3: (1) the pivot "All groups" footer sums `groupSource` and ignores the drill, so with a drill active it differs from the ledger totals/Penny Bridge, also on print (`profit-forensicz-module.js` ~1710/~2890) — relabel "(all groups, before drill-in)"; (2) a drilled group that later folds into "All other" (>200 groups) stays active with no highlighted row (~1345/~1696-1698); (3) the invalid-filter hint names only Export/Print — add that Copy summary (per order) is unaffected. Pass 1 plan: [docs/plans/feat-profit-forensicz-phase-2-1.md](../docs/plans/feat-profit-forensicz-phase-2-1.md).* (Plan: [docs/plans/feat-profit-forensicz-phase-2.md](../docs/plans/feat-profit-forensicz-phase-2.md)) [Type: ui, numbers] [Files: assets/js/profit-forensicz-module.js, assets/js/kpi-reports-module.js, assets/js/analytics-module.js, assets/js/sales-module.js, assets/js/system-event-delegator.js, assets/js/system-realtime-sync.js, index.html, eslint.config.mjs, tests/profit-journal.test.js, tools/SK8Lytz_App_Master_Reference.md, docs/architecture/statz-profit-forensicz.md] {FU: the 20,000-order performance test in tests/profit-journal.test.js about line 1196 uses fixed wall-clock limits of 450 and 300 milliseconds and can fail on a slow or busy machine, make the limits relative or report-only (from workflow-overhaul build review 2026-12-24) → open} Update 2026-12-24 (regroom): promoted to position 2, before chore/security-debt-b8 (which must not fix the #actual-net-modal code this task deletes).

### Target: `main`
**Epic: Security Debt Cluster (unescaped interpolation, print-window head loss, forbidden ternaries) (branch `chore/security-debt-b8`)**
*(Logged by `/idea_intake` following the PROFIT FORENSICZ ship + planning sweep — 2026-12-23)*

- [ ] `chore/security-debt-b8` : **Security Debt Cluster (unescaped interpolation, print-window head loss, forbidden ternaries)** - MEDIUM security debt in 4 batches of at most 4 files: add `window.escHTML` plus safe-open and print-window helpers; fix database values interpolated into HTML strings/attributes in `sales-module.js` (order/SKU data attributes, tracking href, selector built from an order id), `kpi-reports-module.js` report builders and `analytics-module.js`; fix print windows that drop `<head>` (inventory, production, packerz); fix 5 multi-line FORBIDDEN_TERNARY sites in `socialz-module.js` the scanner misses; replace the wrong apostrophe-only attribute escape. Manual blind-spot review checklist included. *Carried over from the `fix/click-openpdf-scheme-check` ship review (2026-12-23): SOP token renderers (`packerz-module.js` ~764/~1718, `production-module.js` ~2678-2700) interpolate the regex-captured URL raw into `<img src>` / `data-url="..."` (the regex allows `"`, so attribute breakout is possible even though the click sinks are now guarded); `REMOTE_PHOTO_DELETE` still uses the raw `imageUrl`; the SOP-save refusal toast should name the offending step. Also from the `feat/label-cost-source` Batch 1 security scout: `system-tools-module.js` ~2147-2155 uses an `if (window.safeHTML) … else tbody.innerHTML = h` fallback (banned ternary shape, missed by the scanner) and ~2963 concatenates raw `e.message` into `innerHTML +=` (QA Chaos Monkey).* (Plan: [docs/plans/chore-security-debt-b8.md](../docs/plans/chore-security-debt-b8.md)) [Type: security] [Files: assets/js/neogleamz-engine.js, assets/js/socialz-module.js, assets/js/analytics-module.js, assets/js/sales-module.js, assets/js/kpi-reports-module.js, assets/js/system-event-delegator.js, assets/js/inventory-module.js, assets/js/production-module.js, assets/js/packerz-module.js, assets/js/profit-forensicz-module.js, qa-dashboard.html, tests/xss-escape.test.js, tests/sales-render-xss.test.js, tests/kpi-report-xss.test.js, tests/print-window.test.js] {FU: the label-cost before-values audit log line writes the order id without filtering it, profit-forensicz-module.js about line 2577 (from label-cost review follow-ups ship review 2026-12-23) → open} {FU: rich-text image insert lost Ctrl+Z undo after the DOM-built insert, and the rich-text image insert branch has no UI trigger, decide wire up or remove (from fix/click-openpdf-scheme-check note, routed to b8 but never absorbed) → open} {FU: qa-dashboard.html lines 120 and 125 use the banned safeHTML ternary fallback, rebuild logToPanel with DOM nodes and textContent (from 2026-12-24 workflow audit) → open} Update 2026-12-24 (regroom): position 3. The #actual-net-modal sinks drop out of this task once feat/profit-forensicz-phase-2 deletes that code. The two qa-dashboard.html ternaries are owned here, not by b9. The sales-module.js line references are stale (current 1871, 1873, 1911, 1969). {FU: the local-engine terminal in system-tools-module.js about lines 2874-2923 appends text with innerHTML += and no safeHTML (low risk, forbidden pattern) (from lint-and-test-hygiene planner 2026-12-24) → open}

### Target: `main`
**Epic: Webhook Math Test Harness (roadmap batch B10) (branch `chore/webhook-math-test-harness`)**
*(Recovered by the 2026-12-24 lost-items audit — roadmap batch never logged)*

- [ ] `chore/webhook-math-test-harness` : **Webhook Math Test Harness** - A Deno test harness for the Shopify webhook's money math, and a shared pure-math module used by both the webhook and the browser engine so the two can never drift. (Plan: [docs/plans/chore-webhook-math-test-harness.md](../docs/plans/chore-webhook-math-test-harness.md)) [Type: backend, numbers, tooling] [Files: supabase/functions/shopify-webhook/index.ts, supabase/functions/_shared/, assets/js/neogleamz-engine.js, tests/] Update 2026-12-24 (regroom): promoted to position 4 (before Profit Engine Corrections and Real Fees). {FU: add Deno lint and type-check for the Shopify webhook as the replacement for ESLint on the edge functions (from lint-and-test-hygiene planner 2026-12-24) → open} {FU: move the duplicated admin check and origin-allowlist block of both edge functions into a shared module (from backend-hardening batch 1 2026-12-24) → open} {FU: fix the existing Deno type-check errors in the signature verify call and the force-sync base64 encode once a Deno check runs (from backend-hardening batch 1 2026-12-24) → open}

### Target: `main`
**Epic: Profit Engine Corrections (roadmap batch B7) (branch `feat/profit-engine-corrections`)**
*(Recovered by the 2026-12-24 lost-items audit — the PROFIT FORENSICZ roadmap said "each its own ledger item" but B7 was never logged)*

- [ ] `feat/profit-engine-corrections` : **Profit Engine Corrections** - Engine behavior fixes from the PROFIT FORENSICZ roadmap (D19/D20/D21): refund-loss zeroing, replacements valued at list price, a donor label counted twice, the lineRevenue=total fallback, cost-only line revenue inside net; plus a replay of refund-bearing orders. Owner's locked accounting rules apply; every change starts with a failing test. (Plan: [docs/plans/feat-profit-engine-corrections.md](../docs/plans/feat-profit-engine-corrections.md)) [Type: numbers] [Files: assets/js/neogleamz-engine.js, assets/js/profit-forensicz-module.js, tests/profit-journal.test.js, tests/forensic-engine.test.js] Update 2026-12-24 (regroom): promoted to position 5 (protected by the webhook harness).

### Target: `main`
**Epic: Real Processing Fees & Exact Refunded Tax (branch `feat/real-fees-and-exact-refunded-tax`)**
*(Logged by `/idea_intake` following the PROFIT FORENSICZ ship + planning sweep — 2026-12-23)*

- [ ] `feat/real-fees-and-exact-refunded-tax` : **Real Processing Fees & Exact Refunded Tax** - Discovery Mode. Every fee is an estimate today and `actual_payout` is a webhook estimate. Use Shopify order-transaction fees (already queried by the backfill script, then discarded), add `fee_source` and `refunded_tax` columns, stop the webhook overwriting real payouts, add an effective-dated `channel_fee_rates` table (seeded with today's constants, so nothing moves on deploy) and eBay/Etsy/TikTok report importers. Exact refunded tax (Block B) can ship first. Step 0 is a gated read-only spike. *Also owns the payout cleanup deferred from `chore/profit-forensicz-go-live` step 2 (2026-12-23): rework `scripts/backfill-shopify-operational-data.js` (A6) before any `--apply`. Must `git merge main` and rebase its webhook edits (dbShippingCost/net recompute, insert literal, updatePayload) on the LABEL POSTAGE PRECEDENCE block shipped in webhook v55 (2026-12-23); its plan's index.ts line refs are stale. Blocked on Q-C (eBay rate), Q-S (were real payouts ever stored), Q-F1..F7.* (Plan: [docs/plans/feat-real-fees-and-exact-refunded-tax.md](../docs/plans/feat-real-fees-and-exact-refunded-tax.md)) [Type: numbers, backend] [Files: supabase/migrations/20261224000000_real_fees_and_refunded_tax.sql, assets/js/neogleamz-engine.js, assets/js/sales-module.js, assets/js/analytics-module.js, assets/js/profit-forensicz-module.js, assets/js/system-tools-module.js, assets/js/system-event-delegator.js, index.html, supabase/functions/shopify-webhook/index.ts, scripts/backfill-shopify-operational-data.js, .env.example, tools/SK8Lytz_App_Master_Reference.md, docs/architecture/statz-profit-forensicz.md, tests/forensic-engine.test.js, tests/profit-journal.test.js, tests/channel-fee-import.test.js, tests/shopify-fee-backfill.test.js] Update 2026-12-24 (regroom, supersedes the 'Blocked on' note above): Q-C answered by the owner from one sample promoted eBay order (order total $151.07; transaction fee $20.95 = 13.6% of order total + $0.40; ad fee $13.60 = 9% promotion rate × order total). Still unproven: whether eBay charges its fee on sales tax (needs a taxed order or the eBay report). Owner approved the defaults for the other questions; Q-S and Q-E stay as build gates; importers stay fail-closed until redacted samples arrive (Q-F5). Absorbs the Etsy/eBay/TikTok statement importer (B4d) from feat/label-cost-source. Position 6 in the regroom order.

### 🟡 P2 Medium Priority (Enhancements & Automation)
### Target: `main`
**Epic: Security Debt Cluster b9 (b8's out-of-scope list) (branch `chore/security-debt-b9`)**
*(Recovered by the 2026-12-24 lost-items audit — b8's plan said "log as new ledger items, owner to prioritise", never logged)*

- [ ] `chore/security-debt-b9` : **Security Debt Cluster b9** - The items b8's plan left out of scope: social card/table renderers and avatar attributes, the full SOP viewer and rich-text rendering, a manual taint review of the labelz/ceo/bom/task-engine modules, the alias-modal SKU bug, the displayName global, 4-state error gaps in sales/analytics catch blocks, and teaching the XSS scanner its multi-line-ternary and bare-variable blind spots. (Plan: [docs/plans/chore-security-debt-b9.md](../docs/plans/chore-security-debt-b9.md)) [Type: security] [Files: assets/js/socialz-module.js, assets/js/production-module.js, assets/js/labelz-module.js, assets/js/ceo-module.js, assets/js/bom-module.js, assets/js/task-engine.js, assets/js/sales-module.js, assets/js/analytics-module.js, scripts/xss-audit.js] Update 2026-12-24 (regroom): position 7; strictly after b8 and never in the same batch (shared files).

### Target: `main`
**Epic: Realtime Sync Hardening (branch `fix/realtime-sync-hardening`)**
*(Recovered by the 2026-12-24 lost-items audit — these leftovers were only written in the archived `fix/orderz-live-sync-followups` note and two ship reviews, never on an open task)*

- [ ] `fix/realtime-sync-hardening` : **Realtime Sync Hardening** - Close the live-update gaps left after the ORDERZ live-sync fixes: cached order data (salesDB and friends) stays in browser memory after sign-out; TASKZ has no catch-up after a long absence; a sales delete that misses the cache triggers a full reload; cascade deletes cause reload bursts; a quick sign-out/in can leave a stale red "load error" label; no sign-out → sign-in test exists. (Plan: [docs/plans/fix-realtime-sync-hardening.md](../docs/plans/fix-realtime-sync-hardening.md)) [Type: bug, backend, security] [Files: assets/js/system-realtime-sync.js, index.html, assets/js/sales-module.js, assets/js/task-engine.js, tests/realtime-sync.test.js] Update 2026-12-24 (regroom): demoted to position 8 (exploiting it needs the device or a debugger; RLS still guards the server). {FU: confirm whether the existing catch-up reload after a gap of more than 120 seconds already refreshes TASKZ before building a new TASKZ catch-up; the staleness audit could only partly confirm the gap (from bucket-list regroom whiteboard 2026-12-24) → open}

### Target: `main`
**Epic: Remote Tools Follow-ups (branch `fix/remote-tools-followups`)**
*(Recovered by the 2026-12-24 lost-items audit — listed as not fixed in the archived `chore/remote-tools-inline-handlers` note)*

- [ ] `fix/remote-tools-followups` : **Remote Tools Follow-ups** - Remote scanner page fixes: a duplicated element id, a "✕ Close" label that breaks the Close-button rule, 45px steppers under the 48px minimum and tabs that cannot take keyboard focus, a phone-to-PC planning update that never arrives (wrong channel variable), a Close that may not work on phones opened from the QR code; plus teach the naming scanner the el() pattern and make tools/ XSS findings blocking. (Plan: [docs/plans/fix-remote-tools-followups.md](../docs/plans/fix-remote-tools-followups.md)) [Type: ui, security] [Files: tools/remote-scanner.html, assets/js/inventory-module.js, scripts/nomenclature-audit.js, scripts/xss-audit.js] Update 2026-12-24 (regroom): position 9. Final batch adds scanner bridge channel authorization (moved from chore/backend-security-hardening). It follows the broadcast fix in this same task and needs owner approval at its plan stop for any SQL or Realtime policy change. {FU: the tools pages load the Supabase client by an unpinned major version without integrity hashes and have no CSP; pin, add integrity and a CSP (dependency gate applies) (from backend-hardening batch 1 2026-12-24) → open}

### Target: `main`
**Epic: PACKERZ SOP Upload Product Id (branch `fix/packerz-sop-upload-product-id`)**
*(Recovered by the 2026-12-24 lost-items audit — nomenclature remediation Batch 6 said "needs its own fix/* task", never logged)*

- [ ] `fix/packerz-sop-upload-product-id` : **PACKERZ SOP Upload Product Id** - Media uploaded from a PACKERZ SOP step is filed under `sops/packerz/unknown/` because the upload button never carries its product id and the fallback looks up a dropdown that no longer exists. Also decide whether the dormant inline SOP QA preview feature is finished or removed. (Plan: [docs/plans/fix-packerz-sop-upload-product-id.md](../docs/plans/fix-packerz-sop-upload-product-id.md)) [Type: bug, ui] [Files: assets/js/production-module.js, assets/js/packerz-module.js, assets/js/system-tools-module.js, scripts/nomenclature-baseline.json] Update 2026-12-24 (regroom): position 10. Scope adds assets/js/system-tools-module.js (the upload button is built near line 2730 without data-prodid) and refreshes scripts/nomenclature-baseline.json for the removed dropdown.

### 🟢 P3 Backlog (Ideas & Sandbox)
*Empty after the 2026-12-24 regroom: Webhook Math Test Harness promoted to P1, PROFIT FORENSICZ Phase 3 parked below.*

## 🧹 Technical Debt
### Target: `main`
**Epic: Docs & Audit Baseline Hygiene (branch `chore/docs-and-audit-baseline-hygiene`)**
*(Recovered by the 2026-12-24 lost-items audit — from the PROFIT FORENSICZ plan and nomenclature remediation Batch 4)*

- [ ] `chore/docs-and-audit-baseline-hygiene` : **Docs & Audit Baseline Hygiene** - Remove the duplicated Master Reference blocks (the whole §2 appears twice, plus repeated Event Delegation, Real-Time Sync, DOM Security, Caching Matrix, live-sync hardening and version-bumping blocks), add the missing §10.D "Known deviation" paragraph, correct the "remote migration history is empty" wording, and refresh the naming-scanner baseline (still its first capture; includes a stale entry for a dropdown that no longer exists). The earlier wrong §10.B/§10.C sections and the close-button standard were already fixed. (Plan: [docs/plans/chore-docs-and-audit-baseline-hygiene.md](../docs/plans/chore-docs-and-audit-baseline-hygiene.md)) [Type: tooling] [Files: tools/SK8Lytz_App_Master_Reference.md, scripts/nomenclature-baseline.json, supabase/migrations/] Update 2026-12-24 (regroom): batch 1 fixes the duplicated Master Reference headings and the duplicate section number 8. Batch 2 absorbs chore/migration-history-repair (folded; plan docs/plans/chore-migration-history-repair.md); its migration repair step still needs the owner's explicit yes. Position 11. {FU: migration history batch must also capture the live-only security objects (profile role guard trigger, crash telemetry table and its policies, extra telemetry policies) (from backend-hardening batch 1 2026-12-24) → open} {FU: stale docs: architecture notes claiming a plain string signature compare, webhook v54 references (live v55) and old line numbers in docs/ARCHITECTURE.md (from backend-hardening batch 1 2026-12-24) → open} {FU: migration history must also capture four live-only functions and the live grant differences on one admin function and three trigger helpers (from backend-hardening batch 2 2026-12-24) → open} {FU: correct screen labels in plans and the Master Reference: the SOCIALZ roster export is CSV (not the Excel library), and DATAZ and VELOCITYZ draw no charts (from backend-hardening batch 3 test guide 2026-12-24) → open}

### Target: `main`
**Epic: Lint & Test Hygiene (branch `chore/lint-and-test-hygiene`)**
*(Logged by `/idea-intake` on 2026-12-24 — regroom batch from the Follow-up Inbox. The backup-service bullet is confirmed: fetchSqlBackups calls the local service on every page load with no sandbox check; the separate engine ping is already sandbox-gated.)*

- [ ] `chore/lint-and-test-hygiene` : **Lint & Test Hygiene** - Include the scripts folder in linting (or a light config), decide whether the Shopify webhook and types are linted, remove or explain the dead legacy ESLint config, complete the incomplete test database stand-in that prints a "Print Queue Error", and guard the load-time call to the local backup service so ordinary visitors do not hit it. Position 12 in the regroom order. (Plan: [docs/plans/chore-lint-and-test-hygiene.md](../docs/plans/chore-lint-and-test-hygiene.md)) [Type: tooling] [Files: eslint.config.mjs, .eslintrc.json, scripts/, tests/comment-sync.test.js, assets/js/system-tools-module.js] {FU: decide on a TypeScript lint setup for types/types.ts and the edge functions; needs a /dependency_diet proposal first (from lint-and-test-hygiene planner 2026-12-24) → open} {FU: about 250 app function names are hand-listed as writable lint globals, hiding real undefined-name bugs; replace with a generated list or per-file globals (from lint-and-test-hygiene planner 2026-12-24) → open} {FU: no-redeclare is off and no-undef is only a warning, so duplicate or undefined names never fail lint (from lint-and-test-hygiene planner 2026-12-24) → open} {FU: the Prettier ignore list also skips scripts and supabase; align it with the lint list (from lint-and-test-hygiene planner 2026-12-24) → open} {FU: the sysLog stand-in in the comment-sync test prints every message, so passing runs stay noisy (from lint-and-test-hygiene planner 2026-12-24) → open} {FU: test coverage is collected on every run, slowing tests; consider coverage only on request (from lint-and-test-hygiene planner 2026-12-24) → open} {FU: the local QA logger in scripts answers every origin; restrict it to the local origins (from backend-hardening batch 1 2026-12-24) → open} {FU: profit-journal tests print DOMPurify-fallback warnings on every run (from backend-hardening batch 1 2026-12-24) → open} {FU: the Hub backup test mocks the table-list function, so its new admin-only rule has no automated coverage (from backend-hardening batch 2 2026-12-24) → open} {FU: a Jest worker does not exit cleanly (likely an open timer in a test); index.html has no lint coverage (from backend-hardening batch 3 tests 2026-12-24) → open}

### Target: `main`
**Epic: Workflow Polish (branch `chore/workflow-polish`)**
*(Logged by `/idea-intake` on 2026-12-24 — regroom batch from the Follow-up Inbox.)*

- [ ] `chore/workflow-polish` : **Workflow Polish** - Written rule for a gate agent that dies mid-run (never counted as a pass), delete the Playwright snapshot folder after browser steps, and let /wind-down offer to delete a leftover branch that has no unique work (owner yes first). Position 13 in the regroom order. (Plan: [docs/plans/chore-workflow-polish.md](../docs/plans/chore-workflow-polish.md)) [Type: tooling] [Files: .claude/commands/ship-it.md, .claude/commands/wind-down.md, .claude/commands/gitcleanup.md, .claude/agents/git-cleanup-agent.md] {FU: the other gate swarms in /bucketlist and CLAUDE.md lack the same "a dead gate agent is never a pass" rule (from workflow-polish planner 2026-12-24) → open} {FU: point Playwright output at scratch/ in the Claude settings so the root .playwright-mcp folder is never created (from workflow-polish planner 2026-12-24) → open} {FU: the branch check cannot detect work redone by hand on main, so the leftover-branch offer must leave the judgement to the owner (from workflow-polish planner 2026-12-24) → open} {FU: the forced branch-delete permission cannot be narrowed to "owner said yes"; review whether a hook should gate it (from workflow-polish planner 2026-12-24) → open}

## 🧊 Parked
*Parked by owner 2026-12-24. `/bucketlist` skips these until the owner un-parks them.*

### Target: `main`
**Epic: PROFIT FORENSICZ Phase 3 (roadmap batch B9) (branch `feat/profit-forensicz-phase-3`)**
*(Recovered by the 2026-12-24 lost-items audit — roadmap batch never logged)*

- [ ] `feat/profit-forensicz-phase-3` : **PROFIT FORENSICZ Phase 3** - A `sales_orders` header table, a `v_profit_journal` security-invoker view, period-over-period comparison, tax by state and saved views. Needs owner approval for the schema changes at the plan stop. (Plan: [docs/plans/feat-profit-forensicz-phase-3.md](../docs/plans/feat-profit-forensicz-phase-3.md)) [Type: numbers, backend, ui] [Files: supabase/migrations/, assets/js/profit-forensicz-module.js, assets/js/neogleamz-engine.js, index.html, tests/profit-journal.test.js, tools/SK8Lytz_App_Master_Reference.md] Parked by owner 2026-12-24 — do not start until un-parked.

## 📥 Follow-up Inbox
*Anything noticed and not fixed lands here (one bullet per item) unless it fits an open task. `/wind-down` triages it into tasks — see CLAUDE.md § No orphaned findings.*

- 📥 2026-12-24 · Low · from backend-hardening batch 2 test guide · a refused Hub backup export shows only "Export Error" in the status bar, with no message next to the button [Files: assets/js/system-tools-module.js]
- 📥 2026-12-24 · Low · from backend-hardening batch 2 test guide · the Backup & Restore button column uses a fixed 220px width instead of responsive sizing [Files: index.html]
- 📥 2026-12-24 · Low · from backend-hardening batch 1 test guide · the Webhook Events Log close button shows the ✕ symbol instead of the word Close (index.html about line 7587) [Files: index.html]
- 📥 2026-12-24 · Low · from backend-hardening batch 1 test guide · webhook replay success uses a blocking alert() instead of the status bar (sales-module.js about line 3086) [Files: assets/js/sales-module.js]
- 📥 2026-12-24 · High · from backend-hardening batch 3 walkthrough · Hub backup export (NEXUZ → BRAINZ → EXPORT BACKUP) stops before writing because two database tables (crash_telemetry, spot_sessions) are on neither of its known-table lists; decide back up or ignore for each [Files: assets/js/system-tools-module.js]
- 📥 2026-12-24 · Low · from backend-hardening batch 3 walkthrough · the Hub calls the local backup service on every page load, logging a connection error when it is off; call it only when the panel opens [Files: assets/js/system-tools-module.js]
- 📥 2026-12-24 · Med · from backend-hardening batch 3 test guide · the media rule in the policy may block SOP videos served from storage; compare with a baseline run [Files: index.html, assets/js/production-module.js]
- 📥 2026-12-24 · Low · from backend-hardening batch 3 test guide · an unused chart helper in the SOCIALZ module references an undefined variable [Files: assets/js/socialz-module.js]
- 📥 2026-12-24 · Low · from backend-hardening batch 3 scout · the camera scanner library is loaded twice from two hosts; keep one [Files: index.html]
- 📥 2026-12-24 · Low · from backend-hardening batch 3 scout · the PDF library is loaded but nothing calls it; remove it (dependency diet) [Files: index.html]
- 📥 2026-12-24 · Low · from backend-hardening batch 3 scout · the browser loads an older sanitizer version than package.json; align them with a new SRI hash (dependency gate applies) [Files: index.html, package.json]
- 📥 2026-12-24 · Low · from backend-hardening batch 3 map · sandbox mode points at a local address the policy does not allow; decide whether sandbox mode is still used [Files: index.html, assets/js/system-tools-module.js]



---

## 🗄️ Completed & Archived Epics

### Target: `main`
**Epic: Label-Cost Source Fix (missing postage since 2026-06-05) (branch `feat/label-cost-source`)**
*(Logged by `/idea_intake` following the PROFIT FORENSICZ ship + planning sweep — 2026-12-23)*

- [🚀] `feat/label-cost-source` : **Label-Cost Source Fix (missing postage since 2026-06-05)** - About 40 of 71 revenue orders carry $0 label postage (every order since 2026-06-05 plus all Etsy orders), overstating net profit by roughly $364. Phase 0 is a read-only root-cause check (likeliest: the manual `Label:` tag / Billing CSV step lapsed; rule out a lapsed `orders/updated` webhook or a stale deployed webhook). Fix: harden the Billing CSV importer and the tag parser, add a `postage_source` basis column (migration via SQL Editor BEFORE any webhook deploy), backfill from owner CSVs. *In progress — Batch 1/5 (B4a) done in commit `61159d4` (all owner questions answered "defaults"): strict cents Billing CSV parsing with every reject/unmatched order reported, `/^#\d+$/` order tags, chunked keyset ledger lookup (no 1k cap), rollback CSV before the first write, in-flight guard; webhook `Label:`/`Cost:` parser sums in cents (live since webhook v54, 2026-12-23); migration `20261224010000_add_sales_ledger_postage_source.sql` authored, then APPLIED to production 2026-12-23 at the owner's request via `npx supabase db query --linked` (gate G1 done; verified column + CHECK, 0 violators, 93/93 NULL; gate G2 done the same day: webhook v54 deployed with the summed `Label:`/`Cost:` parser — see `chore/profit-forensicz-go-live` step 1); engine/PF read-side source passthrough; 449/449 tests, 0 ESLint, XSS 0. Phase 0 (read-only, 2026-12-23): Q-D answered — the Billing CSV import habit lapsed (H1). Last order with any postage is 2026-05-26; no order ever carried a `Label:` tag (all pre-June costs came from Billing CSV); all 93 `order_id`s are `#`-prefixed; deployed webhook = `b9ec924` (not stale). (Batch 1 "remaining" list superseded by the Batch 2 note below.) Execution plan: [docs/plans/feat-label-cost-source-1.md](../docs/plans/feat-label-cost-source-1.md). Batch 2/5 (B4b + B4f) done in commit `69fdca8` (owner answered all Q-B2 questions "defaults"): webhook order-level postage precedence in a new LABEL POSTAGE PRECEDENCE sentinel block (billing_csv/manual/etsy_statement/legacy cost never overwritten by a tag; label_tag replaceable with the old tag row cleared; inserted lines into protected orders get $0; ghost removal keeps protected costs; webhook writes only label_tag/NULL) — DEPLOYED as webhook v55 on 2026-12-23 with the owner's yes, after `/ship-it` and the v1.6.3 release (pre-check: PostgREST schema cache knows `postage_source`; rollback = redeploy v54 from `61159d4`); Billing CSV importer stamps `billing_csv`, clears zeroed siblings, skips+reports manual/etsy_statement orders, rollback CSV has old/new source; recurrence warning "Newest order with a label cost: <date> · N shipped orders since have none" on the STATZ hub card (`statStatzLabelRow`) and the Red Flagz subtext. 601/601 tests, ESLint 0, XSS 0. Accepted: full-backup restore writes cost+source; webhook-vs-importer race (roadmap B4i). Remaining: B4c (owner CSV backfill — parked), B4d (Etsy/eBay/TikTok statements — needs a sample), B4e (per-order set-cost UI), B4h (true "recorded on" column), B4i (compare-and-set). Batch 2 plan: [docs/plans/feat-label-cost-source-2.md](../docs/plans/feat-label-cost-source-2.md). Batch 3/5 (B4e) done in commit `7cfb55e` (owner "proceed", all Q-B3 defaults): "Label cost" box in the PROFIT FORENSICZ ORDER X-RAY drawer ("Save label cost" / "No label was needed") — the only writer of `manual`/`not_required`; per-row compare-and-set; refuses billing_csv/etsy_statement; confirms before replacing tag/manual/legacy; stored net_profit not rewritten. No SQL, no deploy. 673/673 tests. B4h and B4i declined for now (low value vs. DDL + webhook deploy). Remaining: B4c (owner Billing CSV backfill — parked; the box is the manual alternative), B4d (statement importer — needs a sample), B4h, B4i. Batch 3 plan: [docs/plans/feat-label-cost-source-3.md](../docs/plans/feat-label-cost-source-3.md).* (Plan: [docs/plans/feat-label-cost-source.md](../docs/plans/feat-label-cost-source.md)) [Type: backend, numbers] [Files: supabase/migrations/<timestamp>_add_sales_ledger_postage_source.sql, supabase/functions/shopify-webhook/index.ts, assets/js/system-tools-module.js, assets/js/neogleamz-engine.js, assets/js/profit-forensicz-module.js, types/types.ts, tests/billing-import.test.js, tests/profit-journal.test.js, tools/SK8Lytz_App_Master_Reference.md] {FU: owner Billing CSV backfill of pre-June label costs, B4c (from feat/label-cost-source) → No task: one-off owner action} {FU: Etsy/eBay/TikTok statement importer, B4d (from feat/label-cost-source) → No task: duplicate of feat/real-fees-and-exact-refunded-tax} {FU: true "recorded on" timestamp column, B4h (from feat/label-cost-source) → No task: owner declined 2026-12-23} {FU: compare-and-set hardening for the webhook race, B4i (from feat/label-cost-source) → No task: owner declined 2026-12-23} Closed 2026-12-24 (regroom): batches 1–3 shipped; leftovers tokened above.

### 🔀 Folded Tasks
### Target: `main`
**Epic: Migration History Repair (branch `chore/migration-history-repair`)**
*(Logged 2026-12-24 at the owner's "defaults" on the workflow overhaul, decision #13)*

- [ ] `chore/migration-history-repair` : **Migration History Repair** - The database's record of applied migrations does not match the migration files (changes were applied with `db query --linked`), which is why `db push` is banned. Compare read-only, then register the already-applied migrations with `migration repair` — only on the owner's explicit yes. (Plan: [docs/plans/chore-migration-history-repair.md](../docs/plans/chore-migration-history-repair.md)) [Type: backend, tooling] [Files: supabase/migrations/, tools/SK8Lytz_App_Master_Reference.md] Folded 2026-12-24 (regroom) into chore/docs-and-audit-baseline-hygiene. 🔀 Folded into `chore/docs-and-audit-baseline-hygiene`.

### 📥 Triaged Follow-ups
- 📥 2026-12-24 · Low · from /ship-it tests gate (chore/workflow-overhaul) · the passing test run prints error noise such as "Print Queue Error: supabaseClient.from(...).select(...).order is not a function", meaning one test's database stand-in is incomplete; complete the mock or silence the expected log so real errors stand out [Files: tests/] — 📥 Logged to chore/lint-and-test-hygiene
- 📥 2026-12-24 · Low · from /ship-it live smoke check (chore/workflow-overhaul) · the public site calls the local backup service at 127.0.0.1 port 4000 on page load, before login, so every visitor without the local engine gets a console error; only call it when the owner opens the backup tools or the local engine ping succeeds [Files: assets/js/system-tools-module.js] — 📥 Logged to chore/lint-and-test-hygiene
- 📥 2026-12-24 · Med · from /wind-down tests-and-lint run · the whole scripts folder is excluded from the linter, so the new follow-up audit, commit guards and Claude hook guard (all added today) are never lint-checked; include scripts in the lint run or add a light config for them [Files: eslint.config.mjs, scripts/] — 📥 Logged to chore/lint-and-test-hygiene
- 📥 2026-12-24 · Low · from /wind-down tests-and-lint run · the supabase folder (including the shopify-webhook function) and types/types.ts are excluded from the linter and there is no TypeScript lint setup; decide whether the webhook should be linted [Files: eslint.config.mjs, supabase/functions/shopify-webhook/index.ts] — 📥 Logged to chore/lint-and-test-hygiene
- 📥 2026-12-24 · Low · from /wind-down tests-and-lint run · the old .eslintrc.json is ignored by the current flat ESLint config, so it is dead config that can mislead readers; remove it or note why it stays [Files: .eslintrc.json] — 📥 Logged to chore/lint-and-test-hygiene
- 📥 2026-12-24 · Low · from /ship-it gate swarm (chore/workflow-overhaul) · when a gate agent dies mid-run (usage limit or error) /ship-it has no written rule; add "never count it as a pass: re-run after the reset, or review manually and say so in the gate row" [Files: .claude/commands/ship-it.md] — 📥 Logged to chore/workflow-polish
- 📥 2026-12-24 · Low · from /ship-it live smoke check (chore/workflow-overhaul) · Playwright saves snapshots and console logs into a .playwright-mcp folder in the repo root (gitignored); /wind-down should delete that folder after closing the browser, and the browser steps should mention it [Files: .claude/commands/wind-down.md, .claude/commands/ship-it.md] — 📥 Logged to chore/workflow-polish
- 📥 2026-12-24 · Med · from the stranded-branch question after /wind-down · a leftover branch can sit for months because /gitcleanup only removes branches git considers merged, and work that was redone on main by another route never counts as merged; make /wind-down's loose-ends scan offer to delete a leftover branch right in its report when nothing unique is on it (owner yes, then a forced delete), instead of only listing it as a trap [Files: .claude/commands/wind-down.md, .claude/commands/gitcleanup.md, .claude/agents/git-cleanup-agent.md] — 📥 Logged to chore/workflow-polish
- 📥 2026-12-24 · Low · from backend-hardening batch 1 validation · the tests-and-lint agent sent ESLint JSON output to a file named nul in the repo root (Windows reserved name, needed a long-path delete); its instructions should forbid redirecting to nul [Files: .claude/agents/test-lint-runner.md] — ✅ Fixed (test-lint-runner now forbids writing to nul; rides `chore/wip-2026-12-24`, ships via /ship-it)
- 📥 2026-12-24 · Med · from /wind-down workspace sync · branch `chore/wip-2026-12-24` holds 4 rule and workflow edits from this session (CLAUDE.md public-wording rule, /bucketlist public-wording check, /ship-it rebuild recipe for unpushed commits, test-lint-runner nul rule); it ships via /ship-it and the config test passes 47/47 [Files: CLAUDE.md, .claude/commands/bucketlist.md, .claude/commands/ship-it.md, .claude/agents/test-lint-runner.md] — ✅ Fixed (27c0fc9; shipped via /ship-it on 2026-12-24 with the diff-review refinements)

### Target: `main`
**Epic: Workflow & Rules Overhaul (branch `chore/workflow-overhaul`)**
*(Owner "defaults" on 2026-12-24 after a full audit of every command, skill, agent and rule file plus a plugin integration map)*

- [🚀] `chore/workflow-overhaul` : **Workflow & Rules Overhaul** - Fixed the invalid headers on 36 workflow files (trigger phrases and model hints now load); rewrote CLAUDE.md with the owner's pipeline, the HYBRID database/deploy rule, the no-orphaned-findings rule and plugin precedence; rebuilt /ship-it, /bucketlist (task-type specialist kits, one plain-English approval, Claude browser walkthrough), /release (real tag push + GitHub Release), /wind-down (no blind push to main, never stops the IDE), /idea-intake and /whiteboard; merged /debug-drill into /bug-hunter and /rubber_duck into /jargon_brake, retired /finalize_epic; added the follow-up audit, workflow config test, commit guards (secret scan, .env, mixed ledger commits) and the repo-root/nul guard hook; project settings pre-approve routine pipeline commands and block db push, force push and .env reads; recovered 16 lost follow-ups onto tasks. Merged in `2fe3d85` (9 commits), 1114/1114 tests, ESLint 0, XSS 0 blocking. {FU: ship-it follow-ups routed, test log noise to the Inbox and qa-dashboard ternaries tracked on chore/security-debt-b8 → done}

### Target: `main`
**Epic: ORDERZ Live-Sync Follow-ups (branch `fix/orderz-live-sync-followups`)**
*(Archived — 2026-12-23; both follow-up tasks shipped together on `fix/orderz-live-sync-followups`)*
*(Logged by `/idea-intake` after the v1.6.2 ORDERZ live-sync release — 2026-12-23)*

#### 🧹 Technical Debt
- [🚀] `fix/orderz-live-sync-followups` : **ORDERZ Live-Sync Follow-ups** - Gaps left in the live-update path after `fix/orderz-missing-latest-orders`: dead refetch names in `system-realtime-sync.js` `getGlobal` (`teFetchTaskEngineData`, `fetchWorkOrders`, `fetchInventoryData`) so DELETE misses do nothing for those tables; `task_comments`/`task_activity` events dropped by wrong cache keys; `loadData` failures are silent (stale cache, no state shown); `renderSalesTable` errors only log and leave the old table; queued repaints can fire up to 10 s after sign-out; an in-flight catch-up can leave a stale red label after logout. Fix at the root with fixed-text error states on the existing `#liveSyncStatus` label and the ORDERZ table area. *Done — commit `bdcf850` (owner "proceed", all defaults): task DELETE miss → `teFetchAllData`, work_orders → `loadData`, dead names removed; task_comments/task_activity mapped to the comments/activity caches (own activity row adopted, not duplicated; publication verified); `loadData` returns `{ok}` + `neogleamz:ledger-loaded`/`-load-failed` events → fixed-text `loadError` sync-label state; failed ORDERZ render keeps the last table + one notice; sign-out discards queued renders/timers, `authEpoch` ignores late catch-ups; debounced renders wrapped. 745/745 tests. Logged as debt, not fixed: a sales DELETE miss still triggers a full reload; `salesDB` stays in memory after sign-out; TASKZ has no long-absence catch-up. Execution plan: [docs/plans/fix-orderz-live-sync-followups-1.md](../docs/plans/fix-orderz-live-sync-followups-1.md).* (Plan: [docs/plans/fix-orderz-live-sync-followups.md](../docs/plans/fix-orderz-live-sync-followups.md)) [Files: assets/js/system-realtime-sync.js, assets/js/sales-module.js, index.html, tests/realtime-sync.test.js, tests/orderz-ledger-visibility.test.js]
- [🚀] `chore/label-cost-review-followups` : **Label-Cost Box Review Follow-ups** - Minor findings from the diff review of label-cost Batch 3 (shipped v1.6.4): log before-values when a save partly fails (cleared sibling rows are otherwise unrecoverable without a CSV or Shopify); "numbers were refreshed" wording shown even if the refresh failed; zero-cost rows marked billing_csv/etsy_statement could be re-stamped `manual`; a `not_required` sibling marker is left behind after a save; design docs and the xss-audit comment still name `/idea_intake` and `/health_check`. *Done — commit `b585e22` (owner "proceed", all defaults): before-values audit line in the session System Log (token-filtered row ids, old cents, allowlisted source keys; failures log an error code only); "were refreshed" wording only when the refresh succeeded; protection is source-based (billing_csv/etsy_statement/unrecognised locks the order even at $0); zero-cost not_required/label_tag sibling markers cleared on save; 6 doc lines renamed. 745/745 tests. Execution plan: [docs/plans/chore-label-cost-review-followups-2.md](../docs/plans/chore-label-cost-review-followups-2.md).* (Plan: [docs/plans/chore-label-cost-review-followups.md](../docs/plans/chore-label-cost-review-followups.md)) [Files: assets/js/neogleamz-engine.js, assets/js/profit-forensicz-module.js, tests/order-postage-entry.test.js, docs/architecture/command-center-expansion-vision.md, docs/architecture/nomenclature-audit-engine.md, docs/architecture/statz-profit-forensicz.md, scripts/xss-audit.js]

### Target: `main`
**Epic: Slash-Command De-duplication (one picker entry per workflow) (branch `chore/slash-command-dedup`)**
*(Archived — 2026-12-23)*
*(Logged by `/idea_intake` from the `/whiteboard_mode` session — 2026-12-23)*

#### 🧹 Technical Debt
- [🚀] `chore/slash-command-dedup` : **Slash-Command De-duplication (one picker entry per workflow)** - The `/` picker lists 52 entries for 34 workflows: 18 one-line alias files (`wind_down`, `ship_it`, `release`, `release_silent`, `whiteboard_mode`, `health_check`, and 12 more) point at the real files, so each shows twice. Recommended: delete the aliases, rename the real files to the names the owner types (`/release`, `/release-silent`, `/whiteboard`, `/health-check`, `/idea-intake`), rename the matching skills, update live references (CLAUDE.md, CheatSheet, workflow files), fix dead trigger text, and restart Claude Code. No behaviour lost: aliases never forwarded arguments and have no tool permissions of their own. Owner confirmed hyphen style and the proposed names (2026-12-23). Architecture: [docs/architecture/slash-command-dedup.md](../docs/architecture/slash-command-dedup.md). *Done — commit `1cc5bea` (owner "proceed", all defaults): 18 aliases deleted; 6 commands renamed (release, release-silent, whiteboard, health-check, idea-intake, teamwork-preview) and 4 skills to match; ~44 files of live references, dead trigger text and "(formerly …)" notes updated; CLAUDE.md, Master Reference :212 and user memory updated by the lead. 34 commands + 16 skills, model tiers unchanged, every skill delegates to an existing command. Owner must restart Claude Code (reload window) to refresh the picker. Execution plan: [docs/plans/chore-slash-command-dedup-2.md](../docs/plans/chore-slash-command-dedup-2.md).* (Plan: [docs/plans/chore-slash-command-dedup.md](../docs/plans/chore-slash-command-dedup.md)) [Files: .claude/commands/, .claude/skills/, CLAUDE.md, CheatSheet.md, docs/architecture/bucketlist-phase-roadmap-declaration.md, docs/plans/chore/agent-model-tiering.md, docs/architecture/slash-command-dedup.md, docs/plans/chore-slash-command-dedup.md]

### Target: `main`
**Epic: Tooling Hygiene — Scoped Version Bump & Remote Tools Inline Handlers (branches `chore/precommit-version-bump-scope`, `chore/remote-tools-inline-handlers`)**
*(Archived — 2026-12-23; moved out of the `chore/security-debt-b8` block by `/wind-down`, where `/idea_intake` had placed them)*

#### 🧹 Technical Debt
- [🚀] `chore/precommit-version-bump-scope` : **Scope the Pre-Commit Version Bump** - `.githooks/pre-commit` bumps `system-version.js` and re-stages `index.html` on every commit, including ledger and docs-only commits, and pushing `main` deploys. Run the bump only when a browser-served path is staged; keep the XSS and nomenclature gates unchanged on every commit. Owner must confirm the path classes first. *Done — commit `61159d4` (batched on `feat/label-cost-source`; path classes = defaults: bump on `index.html`, `qa-dashboard.html`, `assets/**`, top-level `tools/*.html`). New pure helper `scripts/precommit-version-scope.js` + 63 tests; only step 3 of the hook changed (staged list read once via `--no-renames -z`, helper required inside the existing try so a missing helper fails closed). Verified on a throwaway local branch (deleted, never pushed): docs-only, tests-only, scripts-only, ledger-only and `--allow-empty` skip; `assets/js`, `tools/*.html` and a rename out of `assets/js` bump; loose root file still rejected; XSS/nomenclature audits still run. Note: the stamp has minute resolution, so two runtime commits in the same minute produce no second stamp change (unchanged from before). Follow-up: `scripts/install-git-hooks.js` is stale and would overwrite the hook with a gate-less 4-line version — fix or delete it. Master Reference lines about "manual" version bumping (~308/~441) to be corrected at `/wind-down`. Execution plan: [docs/plans/chore-precommit-version-bump-scope-2.md](../docs/plans/chore-precommit-version-bump-scope-2.md).* (Plan: [docs/plans/chore-precommit-version-bump-scope.md](../docs/plans/chore-precommit-version-bump-scope.md)) [Files: .githooks/pre-commit]
- [🚀] `chore/remote-tools-inline-handlers` : **Remove Inline Handlers from Remote Tools and Clear Unused Phase 2 Styles** - Replace the 15 inline `onclick`/`oninput` handlers in `tools/remote-capture.html` (1) and `tools/remote-scanner.html` (14) with delegated tokens or `addEventListener`, against CLAUDE.md's no-inline-handler rule. Decide the ~13 unused `.pf-*` classes flagged by `N6_UNUSED_CSS`: keep for Phase 2, or delete. *Done — commit `61159d4` (batched on `feat/label-cost-source`). All 19 inline attributes (11 onclick, 4 oninput, 4 onmouseover/onmouseout on 15 lines) replaced by page-local `data-click`/`data-input` `rt_*` tokens dispatched by one delegated click and one input listener per page (fixed switch, allowlisted `data-tab`/`data-mode`); every element id unchanged; Close Portal hover moved to CSS. XSS audit 15 → 0 repo-wide. `.pf-*` decision: KEEP all 13 — they are live, applied by `profit-forensicz-module.js` via the `el()` helper, so the N6 findings are scanner false positives (N6 doesn't recognize `el(tag, className)`). Follow-ups (not fixed, behavior preserved): duplicate `id="mobileWrapper_audit"` in `remote-scanner.html`; `✕ Close` label on `#phoneDiscardBtn`; 45px steppers and non-focusable tab divs; dead `MOBILE_PLANNING_UPDATE` broadcast (`window.syncChannel` is never set); `window.close()` likely a no-op on QR-opened phones (record real behavior); teach N6 the `el()` pattern; flip `tools/` XSS findings to blocking. Execution plan: [docs/plans/chore-remote-tools-inline-handlers-3.md](../docs/plans/chore-remote-tools-inline-handlers-3.md).* (Plan: [docs/plans/chore-remote-tools-inline-handlers.md](../docs/plans/chore-remote-tools-inline-handlers.md)) [Files: tools/remote-capture.html, tools/remote-scanner.html, index.html]

### Target: `main`
**Epic: Latest Orders Missing from ORDERZ (branch `fix/orderz-missing-latest-orders`)**
*(Archived — 2026-12-23)*
*(Logged by `/idea_intake` from an owner report — 2026-12-23)*

#### 🔴 P0 — Critical (Blockers & Hotfixes)
- [🚀] `fix/orderz-missing-latest-orders` : **Latest Orders Missing from REVENUEZ → ORDERZ** - The newest orders show on FULFILLZ → PACKERZ but not on REVENUEZ → ORDERZ. Verified read-only: the rows ARE in `sales_ledger` (`#E-4291758953` Etsy and `#1082` draft/NEEDS ATTENTION from 2026-12-23, `#1081`, `#1080`, ...), so the webhook worked; 93 rows = one page, so the new keyset loader is ruled out. PACKERZ re-queries Supabase on open; ORDERZ renders the in-memory `salesDB` kept current by Realtime. Hypotheses: stale in-memory ledger / Realtime not repainting (H1), `renderSalesTable` throwing on a new row shape such as the Etsy `#E-` id or the price-0 NEEDS ATTENTION row (H2), a leftover filter (H3), grouping dropping the order (H4). *Phase 0 done (owner, 2026-12-23): a hard refresh made the orders appear, so H1 is CONFIRMED. Likely root cause: the global Realtime subscribe callback (`system-realtime-sync.js:569-573`) handles only `SUBSCRIBED`; dropped connections (sleep, network change) are never detected, resubscribed or followed by a catch-up refetch, and Realtime does not replay missed inserts. Fix: handle all channel statuses with a visible "live sync paused" state, resubscribe with backoff, and refetch on reconnect / tab visible / online. Affects every cached table on that channel, not just sales.* ORDERZ feeds STATZ and PROFIT FORENSICZ totals, so those may understate too. *Done — commit `210d6e1` (all owner questions answered "defaults"). S0 (supabase-js 2.110 source): the library already pushes the session token to a joined channel on SIGNED_IN/TOKEN_REFRESHED, so the anon-join cause is mostly mitigated; the fix still forces a fresh channel when the token actually changes. The global channel now handles SUBSCRIBED/CHANNEL_ERROR/TIMED_OUT/CLOSED, rebuilds with capped backoff (1-30 s, jitter, generation guard), and runs a debounced catch-up on reconnect, tab visible, pageshow, online, login and ORDERZ-open (sales ledger first via `refreshSalesLedger`, which refuses an empty-but-successful fetch; full `loadData` after gaps of 2+ min, never while typing). Focus-guard renders capped at 10 s. New non-interactive `#liveSyncStatus` label in the top bar. 40 new tests (510/510 total), ESLint 0, XSS 0. Follow-ups NOT done (need `/idea_intake`): dead refetch names in `getGlobal` (`teFetchTaskEngineData`, `fetchWorkOrders`, `fetchInventoryData`); `task_comments`/`task_activity` realtime branches are no-ops; `loadData` swallows errors and leaves the cache stale silently; `renderSalesTable` catch only logs. Owner manual check: console shows `join token role: authenticated`. Execution plan: [docs/plans/fix-orderz-missing-latest-orders-1.md](../docs/plans/fix-orderz-missing-latest-orders-1.md).* (Plan: [docs/plans/fix-orderz-missing-latest-orders.md](../docs/plans/fix-orderz-missing-latest-orders.md)) [Files: assets/js/sales-module.js, assets/js/system-realtime-sync.js, assets/js/neogleamz-engine.js, index.html, tests/orderz-ledger-visibility.test.js]

### Target: `main`
**Epic: PROFIT FORENSICZ Go-Live (operator steps left open at ship) (branch `chore/profit-forensicz-go-live`)**
*(Archived — 2026-12-23)*
*(Logged by `/idea_intake` following the PROFIT FORENSICZ ship — 2026-12-23)*

#### 🟠 P1 — High Priority
- [🚀] `chore/profit-forensicz-go-live` : **PROFIT FORENSICZ Go-Live** - Four owner-gated operator steps: (1) deploy `shopify-webhook` (`npx supabase functions deploy shopify-webhook --no-verify-jwt`) so new orders stop storing tax in net profit; (2) payout repair via `scripts/backfill-shopify-operational-data.js --preview`, then `--apply` only on explicit yes; (3) re-confirm production sign-ups are disabled (Q-E) and record it; (4) set `PF_EXPORT_ENABLED = true` only after step 3 passes. Each step needs a separate explicit yes; none runs without it. *Step 1 DONE 2026-12-23 (owner yes): `shopify-webhook` deployed as version 54 from `main` (pre-flight: only the tax-out-of-net change, `refunded_amount` on the capture row, and the summed `Label:`/`Cost:` parser since the previous deploy `b9ec924`; no new columns written; `verify_jwt` stays false, HMAC-verified). Live source confirmed via the Management API. Historical rows keep their old stored `net_profit` (tax included) until the webhook next updates them; STATZ is unaffected because the engine recomputes. Rollback: redeploy `supabase/functions/shopify-webhook/` from `b9ec924`. Step 2 DEFERRED (owner default): the payout cleanup script changes no displayed number, rewrites `refunded_amount` and 18 per-row fields with a 6-column rollback, reads only the first 250 Shopify orders and treats failed fee lookups as $0; moved into `feat/real-fees-and-exact-refunded-tax` (A6/A7). Step 3 PASSED 2026-12-23 (read-only): `/auth/v1/settings` disable_signup=true, anonymous_users=false, email-only; anon REST read of `sales_ledger` returns []; 8 auth users, 0 anonymous, none created since 2026-06-17, all confirmed by the owner. Step 4 DONE in commit `210d6e1`: `PF_EXPORT_ENABLED = true` (flip back if sign-ups or anonymous sign-ins are ever re-enabled); tests cover the 19-column allowlist, formula-injection variants, click flow and error state; ADR §4.4 records the go-live. Execution plan: [docs/plans/chore-profit-forensicz-go-live-2.md](../docs/plans/chore-profit-forensicz-go-live-2.md).* (Plan: [docs/plans/chore-profit-forensicz-go-live.md](../docs/plans/chore-profit-forensicz-go-live.md)) [Files: assets/js/profit-forensicz-module.js, docs/architecture/statz-profit-forensicz.md]

### Target: `main`
**Epic: PDF/Media Link URL-Scheme Guard (branch `fix/click-openpdf-scheme-check`)**
*(Archived — 2026-12-23)*
*Logged by `/idea_intake` following the PROFIT FORENSICZ ship + planning sweep — 2026-12-23. Executed as a single-task `/bucketlist` pass (commit `f52afd0`).*

#### 🔴 P0 — Critical (Blockers & Hotfixes)
- [🚀] `fix/click-openpdf-scheme-check` : **PDF/Media Link URL-Scheme Guard** - Security HIGH: `click_openPdf`/`openVideo`/`openImage` (delegator), the Packerz media/thumbnail opens and `openMediaModal` open a `data-url` value with no URL-scheme validation. Add a shared https-only guard in the engine (`parseSafeMediaUrl`/`openSafeUrl`), fail closed with a static in-app toast, null-check pop-ups. Verified link origins (Supabase `sop-media`, Google Drive, SharePoint) are all absolute https, so legitimate links keep working. 7 owner decisions with safe defaults. *Done — all owner decisions D1-D9 answered "defaults"; scope widened per the swarm to also reject non-https SOP attachment URLs on save, validate Realtime remote-capture photo URLs before any use, and DOM-build the rich-text image insert (no more `execCommand('insertHTML')`). Verified: 0 unguarded URL sinks, XSS unchanged at 15 advisory-only in `tools/*.html`, 294/294 tests (109 new), 0 ESLint errors/warnings, 0 new Nomenclature findings. Commit `f52afd0`. Behavior change: SOP saves are now refused while any attachment holds a non-https URL or plain text. Follow-ups for `chore/security-debt-b8`: raw `imageUrl` in the `REMOTE_PHOTO_DELETE` broadcast path, Ctrl+Z no longer undoes a rich-text image insert, rich-text insert branch has no UI trigger.* (Plan: [docs/plans/fix-click-openpdf-scheme-check.md](../docs/plans/fix-click-openpdf-scheme-check.md); batch plan: [docs/plans/fix-click-openpdf-scheme-check-1.md](../docs/plans/fix-click-openpdf-scheme-check-1.md)) [Files: assets/js/neogleamz-engine.js, assets/js/system-event-delegator.js, assets/js/packerz-module.js, assets/js/production-module.js, tests/url-scheme-guard.test.js]

### Target: `main`
**Epic: STATZ Profit Breakdown — PROFIT FORENSICZ (branch `feat/statz-profit-forensicz`)**
*(Archived — 2026-12-23)*
*Logged by `/idea_intake` following `/whiteboard_mode` session + triple validation sweep — 2026-12-23. Executed as a single-task `/bucketlist` pass (commits `2ad1d90`, `d0131a2`).*

#### 🟠 P1 — High Priority
- [🚀] `feat/statz-profit-forensicz` : **PROFIT FORENSICZ — Penny-Exact STATZ Profit Breakdown, Order Ledger & Order X-Ray** - Explain every number on the REVENUEZ → STATZ hub card ($1,058.05 gap between Gross, COGS and Net = sales tax $189.28 + estimated fees $545.21 + label postage $323.56). Phase 0 truth fixes: Gross excludes sales tax, COGS frozen at sale (snapshot-first, never re-multiplied by qty), Net per unit sold (not per ledger row), deterministic carrier row, webhook `net_profit` without tax, partial refunds recorded, paged `loadData` past the 1,000-row cap, payout-duplication repair (owner-approved), relabeled hub rows. Phase 1 MVP: a `<dialog>` with lens tiles + formula receipts, a Penny Bridge that closes to $0.00 for any scope, Red Flagz, a searchable Order Ledger whose totals row equals the bridge, an Order X-Ray drawer with source badges (Snapshot / Estimated / Missing), CSV export and Print P&L, built with DOM APIs only. *Done — all 20 plan questions answered "defaults". Verified: 0 new XSS violations (15 pre-existing advisory-only in `tools/*.html`), 185/185 tests pass, 0 ESLint errors/warnings, 0 new Nomenclature findings. Commits `2ad1d90` (Group 1) and `d0131a2` (Group 2). **Pending before merge/ship:** (1) re-confirm production sign-ups are disabled (Q-E) before setting `PF_EXPORT_ENABLED = true` (Export CSV button is built and tested but not rendered); (2) owner-approved `npx supabase functions deploy shopify-webhook --no-verify-jwt` (code changed, NOT deployed); (3) owner-approved payout repair (`node scripts/backfill-shopify-operational-data.js --preview` first, then `--apply`); (4) Master Reference edits are uncommitted by design (commit at `/wind-down`). Follow-up batches B1-ops…B10 are listed in the batch plan roadmap.* Derived from `/whiteboard_mode` ADR ([docs/architecture/statz-profit-forensicz.md](../docs/architecture/statz-profit-forensicz.md)). (Plan: [docs/plans/feat-statz-profit-forensicz.md](../docs/plans/feat-statz-profit-forensicz.md); batch plan: [docs/plans/feat-statz-profit-forensicz-1.md](../docs/plans/feat-statz-profit-forensicz-1.md)) [Files: assets/js/neogleamz-engine.js, assets/js/sales-module.js, assets/js/analytics-module.js, assets/js/kpi-reports-module.js, assets/js/profit-forensicz-module.js, assets/js/system-event-delegator.js, index.html, supabase/functions/shopify-webhook/index.ts, scripts/backfill-shopify-operational-data.js, tools/SK8Lytz_App_Master_Reference.md, tests/forensic-engine.test.js, tests/profit-journal.test.js, tests/ledger-paging.test.js]

### Target: `main`
**Epic: Webhooks Manager Live Realtime Console & Standardized Table Overhaul (branch `feat/webhooks-manager-live-console`)**
*(Archived — 2026-12-23)*
*Logged by `/idea_intake` following `/brainstorm` session + dual validation sweep — 2026-12-23. Executed as a single-task `/bucketlist` pass (commit `35b285d`).*

#### 🟡 P2 — Enhancements & Automation
- [🚀] `feat/webhooks-manager-live-console` : **Webhooks Manager Live Realtime Console & Standardized Table Overhaul** - Upgraded the **NEXUZ → SALEZ** Webhooks Manager card into an auto-loading live Realtime console (KPI summary pills + dark monospace mini-feed fed by the existing `neogleamz-global-sync` channel, projecting metadata-only without JSONB `payload` blobs), overhauled `#webhooksModal` to use `applyTableInteractivity('webhooksTableWrap')` (aligned sticky headers, `Sel` column seeded at `44px`, drag-resize/reorder/sort, `cloudTablePrefs` persistence, status filter pills, search bar, `↻ Refresh`, `↔️ Auto-Fit`, persistent `selectedWebhookEventId`, and `createElement`/`textContent` XSS-immune rows), and ran an age-guarded live SQL backfill clearing all 32 historical pre-`v1.6.0` `fulfillments/create` rows stuck at `'pending'` (all 606 logged webhooks now `processed`). *Done — Verified: 0 new XSS violations (0 critical, 15 pre-existing advisory-only in unrelated `tools/*.html`), 0 new Nomenclature Audit findings (N6_UNUSED_CSS reduced 29→27 by adopting `.sorted-asc`/`.sorted-desc`), 59/59 tests pass, 0 ESLint errors/warnings.* Derived from `/brainstorm` ADR ([docs/architecture/webhooks-manager-live-console.md](../docs/architecture/webhooks-manager-live-console.md)). (Plan: [docs/plans/feat-webhooks-manager-live-console.md](../docs/plans/feat-webhooks-manager-live-console.md)) [Files: index.html, assets/js/sales-module.js, assets/js/system-realtime-sync.js, assets/js/system-event-delegator.js]

### Target: `main`
**Epic: Sales Ledger Order Duplication Race & Fulfillment Sync Integrity (branch `fix/sales-ledger-order-duplication-race`)**
*(Archived — 2026-12-23)*
*Logged by `/idea_intake` following `/whiteboard_mode` session + dual validation sweep — 2026-12-23. Executed as a single-task `/bucketlist` pass (commit `caa531c`).*

#### 🔴 P0 — Critical (Blockers & Hotfixes)
- [🚀] `fix/sales-ledger-order-duplication-race` : **Sales Ledger Order Duplication Race, Fulfillment Merge Integrity & Defense-in-Depth** - Clean up existing duplicate `sales_ledger` rows and permanently eliminate order duplication caused by the missing replacement unique index after `sales_ledger_order_sku_unique` was dropped (2026-06-30) combined with `shopify-webhook`'s TOCTOU check-then-insert race and ignored `23505` webhook retries. Fixes: (1) transactional Supabase migration (`supabase/migrations/20261223071428_add_sales_ledger_line_item_unique_index.sql`, after live read-only PRE-CHECK) coalescing operational/manual fields onto canonical winners, hard-deleting duplicate clones, and adding partial unique index `idx_sales_ledger_order_line_item_unique` on `(order_id, line_item_id) WHERE line_item_id IS NOT NULL AND line_item_id <> ''`; (2) `shopify-webhook` + `shopify-force-sync` hardening (event-ID deduplication, bounded `23505` retry loop, monotonic fulfillment/tracking merge, `dbShippingCost` `Label:` tag vs Billing CSV preservation fix, `fulfillments/create` + `products/*` log completion, deterministic force-sync webhook ID, constant-time HMAC, and CRITICAL admin-JWT auth fix for unauthenticated `replay` bypass + `Object.assign` injection); (3) frontend Vanilla JS hardening (`packerz-module.js` / `sales-module.js` migration to `sales_ledger.id` to eliminate same-SKU QA lockouts and 2x inventory deductions, Packerz duplicate-line Hold Packing guardrail, CSV `.insert().select()` realtime double-push fix + `#` normalization, `executeWithButtonAction` locks on sync/replay/bulk triggers, and replacing dead `fetchSalesData`/`loadSalesLedger` calls with `loadData(true)`); (4) Master Reference schema doc sync. *Done — Verified: 0 new XSS violations (0 critical, 15 pre-existing advisory-only in unrelated `tools/*.html`), 0 new Nomenclature Audit findings, 59/59 tests pass, 0 ESLint errors/warnings. Pending live Supabase deployment: run PRE-CHECK SQL, then `npx supabase db push` and `npx supabase functions deploy shopify-webhook shopify-force-sync` before/during `/ship-it`.* Derived from `/whiteboard_mode` ADR ([docs/architecture/sales-ledger-order-duplication-race.md](../docs/architecture/sales-ledger-order-duplication-race.md)). (Plan: [docs/plans/fix-sales-ledger-order-duplication-race.md](../docs/plans/fix-sales-ledger-order-duplication-race.md)) [Files: supabase/migrations/20261223071428_add_sales_ledger_line_item_unique_index.sql, supabase/config.toml, supabase/functions/shopify-webhook/index.ts, supabase/functions/shopify-force-sync/index.ts, assets/js/packerz-module.js, assets/js/sales-module.js, assets/js/system-realtime-sync.js, assets/js/system-tools-module.js, assets/js/neogleamz-engine.js, index.html, tools/SK8Lytz_App_Master_Reference.md]

### Target: `main`
**Epic: Packerz Task Engine Section Duplication Race (branch `fix/cyclez-packerz-section-duplication-race`)**
*(Archived — 2026-07-24)*
*Logged by `/idea_intake` following a `/whiteboard_mode` session + live production DB investigation — 2026-07-24. Executed as a single-task `/bucketlist` pass (commits `cdf6bb4`, `50c8a6c`, `5a6d0e2`).*

#### 🟠 P1 — High Priority
- [🚀] `fix/cyclez-packerz-section-duplication-race` : **Packerz Task Engine Section Duplication Race** - Close a check-then-act (TOCTOU) race in `window.teGetOrCreateSectionId` that creates duplicate `cyclez` rows (section metadata) for "Packerz" when concurrent calls overlap in flight — the sibling race to `fix/taskz-packerz-duplication-race`, in the `cyclez` table instead of `taskz`. Live production DB investigation (2026-07-24) confirmed 47 total duplicate "Packerz" cyclez rows: 45 empty ghost rows with zero tasks, 2 rows holding real tasks (44 from a 2026-06-02 bulk-seed event, 12 currently active through 2026-07-19). `batchez`/`layerz` (identical function, different titles) sit at 1 row each — confirming it's Packerz's higher call-frequency exposure (the same 7 uncoordinated call sites from the taskz fix), not a function-level flaw. Fixed in three layers: (1) a Supabase migration (`supabase/migrations/20260724141750_add_cyclez_packerz_unique_index.sql`) that reassigns `taskz.cycle_id` off every duplicate Packerz row onto the single canonical, actively-used row (`296d4a20-fcc0-48f7-85dc-62cec6dae98a`), archives the 46 duplicates (`is_archived = true`, not hard-deleted), then creates a partial unique index (`idx_cyclez_system_sections`) scoped to `packerz`/`batchez`/`layerz` titles with no owner column set and not archived — leaving arbitrary user/project/personal sections untouched; (2) an `error.code === '23505'` branch added to `teGetOrCreateSectionId` (`assets/js/task-engine.js`) that re-fetches and returns the winning row's real id on a genuine collision, rather than the sibling fix's fire-and-forget no-op — this function's return value is consumed synchronously by every caller to attach a new task's `cycle_id`; (3) a Master Reference schema-doc sync correcting a pre-existing factual error in the `cyclez` bullet (`owner_id` → the real `assigned_to_id` column, plus the previously-omitted `project_id` column) alongside documenting the new constraint. Derived from a `/whiteboard_mode` session ([docs/architecture/cyclez-packerz-section-duplication-race.md](../docs/architecture/cyclez-packerz-section-duplication-race.md)) + live production DB investigation. *Done — the implementation-planner's independent re-verification against live code caught real corrections beyond the intake draft: (1) the insert already destructured `{data,error}` with `.select()` — only the new `23505` branch needed adding; (2) the function convention is bare `supabaseClient`, not `window.supabaseClient`; (3) the draft's "keep the row with the later `created_at`" heuristic for picking the canonical row was actually dangerous — after ~7 weeks of racing, ghost rows can easily have *later* timestamps than the true canonical row, so the plan switched to the explicit, verified canonical UUID instead of a fuzzy heuristic; (4) the 44-task merge was moved from a proposed manual post-migration step into the migration transaction itself, matching the sibling migration's own precedent of doing cleanup atomically; (5) the collision-handling branch could not be a verbatim copy of the sibling's fire-and-forget no-op, since this function's return value is actually consumed by its callers — it re-fetches the winning row and returns a real id. Two design decisions were escalated to the user rather than silently resolved: archive vs. hard-delete for the 46 duplicates (ADR had specified hard-delete; user confirmed **archive**, matching this app's dominant soft-delete convention and the sibling migration's own precedent), and whether to fix two pre-existing factual errors in the Master Reference's `cyclez` bullet in the same edit (user confirmed **yes, fix both now**). Verified: 0 new XSS violations (before=15/after=15, both pre-existing advisory-only findings in unrelated `tools/*.html` files, confirmed via stash/pop before/after comparison), 59/59 tests, 0 lint errors/warnings. **Applied to the live Supabase project via `npx supabase db push`, user-authorized 2026-07-24** — post-apply verification confirmed exactly one non-archived "Packerz" `cyclez` row remains (`296d4a20-fcc0-48f7-85dc-62cec6dae98a`), now holding all 56 tasks (the original 12 plus the reassigned 44, including orders #1041/#1042 that were previously stranded under the old bulk-seed duplicate); all 46 other duplicate rows are archived (`is_archived = true`) with zero tasks remaining; and `idx_cyclez_system_sections` exists live with the exact intended predicate (`lower(title) = ANY('packerz','batchez','layerz') AND assigned_to_id IS NULL AND assigned_team_id IS NULL AND project_id IS NULL AND is_archived IS NOT TRUE`). A live re-check immediately before applying also caught that the migration's PRE-CHECK comment referenced a nonexistent `cyclez.created_at` column (the table has no `created_at` field at all) — corrected in a follow-up commit; this was a documentation-only error in an unexecuted comment block, not a defect in the migration's actual `UPDATE`/`CREATE INDEX` statements.* (Plan: [docs/plans/fix-cyclez-packerz-section-duplication-race-1.md](../docs/plans/fix-cyclez-packerz-section-duplication-race-1.md)) [Files: supabase/migrations/20260724141750_add_cyclez_packerz_unique_index.sql, assets/js/task-engine.js, tools/SK8Lytz_App_Master_Reference.md]

### Target: `main`
**Epic: Packerz Task Engine Duplicate-Row Race Condition (branch `fix/taskz-packerz-duplication-race`)**
*(Archived — 2026-07-24)*
*Logged by `/idea_intake` following a `/whiteboard_mode` session + dual investigation sweep — 2026-07-23. Executed as a single-task `/bucketlist` pass (commits `5f4a5f2`, `55114c0`, `0ab211b`, `45187b3`).*

#### 🟠 P1 — High Priority
- [🚀] `fix/taskz-packerz-duplication-race` : **Packerz Task Engine Duplicate-Row Race Condition** - Close a check-then-act (TOCTOU) race in `window.teEnsureFulfillmentTasks` that creates duplicate `taskz` rows for PACKERZ orders when concurrent calls overlap in flight. Fix in three layers: (1) database unique constraint on `taskz(metadata->>'linked_order_id')` via Supabase migration, (2) client-side in-flight promise lock (reusing the existing `teGetOrCreateSectionId` pattern), (3) UI mutex hardening (`window.executeWithButtonAction` guards) on currently-unguarded Packerz buttons. Also clean up the existing duplicate rows for orders #1048, #1049, #1050 once the race is sealed. Operational risk: two independent task rows for the same order enable double-fulfillment or mask completion status. Derived from a `/whiteboard_mode` session ([docs/architecture/taskz-packerz-duplication-race.md](../docs/architecture/taskz-packerz-duplication-race.md)) + dual investigation sweep (creation-path + rendering-layer). *Done — the implementation-planner's independent re-verification against live code caught 4 real corrections beyond the ADR/draft (not just line-number drift): (1) `click_showFulfillzPane_packerz`'s target is a `<div>`, so `executeWithButtonAction`'s `.disabled` guard is a no-op there — added an explicit `pointerEvents:none` guard instead; (2) `executePackerzCompletion` was already partially guarded — the real gap was only its unguarded fetch+modal prefix, closed with a targeted `Set`-based re-entrancy guard rather than a redundant nested mutex; (3) this codebase's Supabase client resolves `{data, error}` and never rejects, so a literal `.catch()` on the insert (as the ADR described) would have silently never fired — fixed with an explicit `error.code === '23505'` check, avoiding a would-be regression where post-migration constraint hits pushed phantom ghost rows into the local UI cache; (4) the draft plan sequenced data cleanup *after* the migration, which is backwards (`CREATE UNIQUE INDEX` fails immediately if duplicates already exist) — corrected to a Step 0 inside the same migration transaction that archives (not hard-deletes, preserving `task_comments`/`task_activity` FK cascades) the losing row of every duplicate pair before the index is created. Migration file: `supabase/migrations/20260724125318_add_taskz_packerz_unique_index.sql` (actual implementation timestamp, superseding the ADR's placeholder filename). **Applied to the live Supabase project via `npx supabase db push`, user-authorized 2026-07-24** — post-apply verification query confirmed all 3 previously-duplicated orders (#1048, #1049, #1050) now each have exactly one active (`is_archived = false`) `taskz` row plus one soft-archived duplicate (`assigned_to_id`/`task_comments`/`task_activity` intact, not lost), and `idx_taskz_packerz_linked_order_id` exists on the live table with the exact intended predicate (`metadata->>'type' = 'packerz' AND is_archived IS NOT TRUE`). Verified: 0 XSS violations (before=15/after=15, both pre-existing advisory-only findings in unrelated `tools/*.html` files, confirmed via `git stash`/`pop` before/after comparison), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/fix-taskz-packerz-duplication-race-1.md](../docs/plans/fix-taskz-packerz-duplication-race-1.md)) [Files: supabase/migrations/20260724125318_add_taskz_packerz_unique_index.sql, assets/js/task-engine.js, assets/js/packerz-module.js, assets/js/system-event-delegator.js, tools/SK8Lytz_App_Master_Reference.md]

### Target: `main`
**Epic: Bucketlist Phase/Batch Roadmap Declaration (branch `chore/bucketlist-phase-roadmap-declaration`)**
*(Archived — 2026-07-23)*
*Logged by `/idea_intake` following a `/whiteboard_mode` session — 2026-07-23. Executed as a single-task `/bucketlist` pass (commit `994e134`).*

#### 🟡 P2 — Enhancements & Automation
- [🚀] `chore/bucketlist-phase-roadmap-declaration` : **Bucketlist Phase/Batch Roadmap Declaration** - Amend [.claude/commands/bucketlist.md](../.claude/commands/bucketlist.md)'s Pre-Task Intelligence Swarm (step 3) so that when the implementation-planner discovers a phase's true scope is far bigger than one batch can resolve, it must state a forward-looking roadmap (rough batch/phase grouping, not a precise count) at the HALT-for-approval gate — before executing anything — instead of only narrating "Batch N/N" reactively after each pass. Derived from a `/whiteboard_mode` session ([docs/architecture/bucketlist-phase-roadmap-declaration.md](../docs/architecture/bucketlist-phase-roadmap-declaration.md)) that found `/idea_intake` itself needs no changes: the one true multi-phase epic in this ledger (Nomenclature Audit Engine) was already correctly sized by `/whiteboard_mode` *before* `/idea_intake` ever logged it (7 minutes apart per git history) — the "phases upon phases" feeling came from inside an already-correctly-flagged-as-large phase's batch execution (`debt/nomenclature-remediation`'s 11 batches), not from intake mis-sizing. Two alternative front-door fixes to `/idea_intake` (grep-based footprint triage, linguistic self-check gate) were evaluated and rejected — neither has a validated historical failure case, and both would false-positive heavily against genuinely bounded tasks already in this ledger (`epic/red-team-audit`, `epic/legacy-code-janitor`, `debt/documentation-consolidation`, `debt/eslint-warnings-sweep`, etc.) that use the same "audit/sweep/across" language without ever becoming multi-phase. *Done — inserted the "Scope-explosion escape valve" bullet immediately after the "synthesize outputs into a combined batch plan" line (not wedged between Agent B_i and Agent C, a placement error caught and corrected by the implementation-planner during independent verification) and amended the HALT prompt to explicitly call out a Roadmap when present. This task's own execution served as its first regression test: a normal, bounded, single-file batch did not trigger a Roadmap section, confirming the new rule doesn't over-fire on ordinary tasks. A true end-to-end test of the escape valve actually triggering can only happen the next time a real task's scope balloons mid-swarm — flagged as a "confirm on next natural occurrence" follow-up, not a blocker. Verified: 0 XSS violations (before=15/after=15, both pre-existing advisory-only findings in unrelated `tools/*.html` files), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/chore-bucketlist-phase-roadmap-declaration.md](../docs/plans/chore-bucketlist-phase-roadmap-declaration.md)) [Files: .claude/commands/bucketlist.md]

### Target: `main`
**Epic: Master Reference Doc Sync (branch `debt/master-reference-doc-sync`)**
*(Archived — 2026-07-23)*
*Logged as a Technical Debt item during `debt/nomenclature-remediation` Batch 9 — 2026-07-19. Executed as a single-task `/bucketlist` pass on `debt/master-reference-doc-sync` (commit `708a2b0`).*

#### 🟢 Low — Documentation
- [🚀] `debt/master-reference-doc-sync` : **[tools/SK8Lytz_App_Master_Reference.md:561, 591](../tools/SK8Lytz_App_Master_Reference.md)** — stale documentation discovered during `debt/nomenclature-remediation` Batch 9: both lines described `cycleCountManagerModal` and its required `#barcode-reader` element as the live STOCKZ scanner UI, but neither DOM id exists anymore (superseded by `stockzAuditModal`/`stockzAuditLocalReader` in a past redesign). *Done — fixed all 4 Master Reference line references (316, 444 — confirmed verbatim-duplicated "WebRTC Scanner Layouts" section, both copies fixed independently — plus 561, 591) to cite the live `stockzAuditModal`/`stockzAuditLocalReader` ids while preserving the iOS Safari `aspect-ratio`/`{aspectRatio: 1.0}` hardware-constraint knowledge (confirmed still accurate/live at inventory-module.js:2369/2397) and noting the still-live `openCycleCountManager`/`closeCycleCountManager` compatibility aliases (inventory-module.js:2148-2154) so a future reader isn't confused. User-approved scope addition: also fixed the identical stale claim at `docs/ARCHITECTURE.md:404`. `tools/remote-scanner.html`'s own genuinely separate, real `#barcode-reader` id was confirmed out of scope (standalone phone-companion tool). Zero application code touched — pure documentation fix. Verified: 0 XSS violations (before=15/after=15, both pre-existing advisory-only findings in unrelated `tools/*.html` files), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/debt-master-reference-doc-sync-1.md](../docs/plans/debt-master-reference-doc-sync-1.md)) [Files: tools/SK8Lytz_App_Master_Reference.md, docs/ARCHITECTURE.md]

### Target: `main`
**Epic: Nomenclature Audit Engine (multi-phase: `fix/dead-ui-wiring` → `feat/nomenclature-registry` → `feat/nomenclature-audit-engine` → `debt/nomenclature-remediation` → `debt/brand-sweep`)**
*(Archived — 2026-07-23)*
*(Logged by `/idea_intake` — 2026-07-17)*
*Canonical naming authority & drift remediation engine. Fixes 3 live production dead-button bugs (Phase 0), establishes registry + scanner (Phases 1–2), shrinks baseline via triaged remediation (Phase 3), closes out with a scope decision on brand sweep + hook flip (Phase 4).*

#### 🔴 P1 — Dead Buttons & Unguarded Ghosts (Phase 0)
- [🚀] `fix/dead-ui-wiring` : **Production UI Wiring — Dead Buttons & Crashes** - Fix 3 live dead-button bugs (click_sortLtvModal ×6 headers, click_cancelRestore, click_actualNetSort_a) + guard/remove 7 unguarded ghost getElementById calls (inventory-module.js, packerz-module.js, print-module.js) that silently TypeError if the elements don't exist. These are production bugs found during nomenclature recon; ship immediately independent of the engine build. *Done — wired all 3 dead `data-click` tokens to their existing handler functions in `system-event-delegator.js` (emitters existed, delegator cases didn't); also removed a duplicate `ceo-module.js` click listener that would have double-fired `sortLtvModal()` once its delegator case was added (verified via direct testing: without the removal, same-column clicks appeared "stuck" instead of toggling). Guarded all 7 confirmed `getElementById` call sites in `inventory-module.js`/`packerz-module.js`; `print-module.js`'s unguarded accesses target elements that always exist in static markup and were left for Phase 3 (`debt/nomenclature-remediation`) to avoid scope creep. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/fix-dead-ui-wiring-1.md](../docs/plans/fix-dead-ui-wiring-1.md)) [Files: assets/js/system-event-delegator.js, assets/js/ceo-module.js, assets/js/inventory-module.js, assets/js/packerz-module.js, eslint.config.mjs]

#### 🟡 P2 — Registry & Scanner (Phases 1–2)
- [🚀] `feat/nomenclature-registry` : **Nomenclature Registry** - Extract the canonical naming inventory across 5 layers (L1 labels, L2 DOM/CSS, L3 functions, L4 DB/storage, L5 docs), user-ratify canonical names + rename-forbidden tags + dynamic-id allowlist patterns, generate tools/nomenclature-registry.json as the single machine authority, and auto-generate docs/nomenclature_dictionary.md. Sync Master Reference. *Done — built tools/nomenclature-registry.json (6 hubs, 9 legacy pane-id aliases, 3 function aliases, 1 token alias, 7 rename-forbidden families, 8 dynamic-id allowlist patterns) plus scripts/generate-nomenclature-dictionary.js to regenerate docs/nomenclature_dictionary.md deterministically, replacing a hand-maintained copy that had already drifted from the Master Reference. Recon also caught and fixed two pre-existing doc-only bugs: both the Master Reference and the old dictionary listed fictional "legacy" hub-tab DOM ids (`invhub-tab`, `prodhub-tab`, etc.) that never existed in code, and Master Reference §6B cited 3 non-existent NEXUZ pane ids (`paneNexuzBrainz/Importz/Salez` instead of the real `paneNexl*` ids) — both corrected against live grep evidence, ratified by user before write. User-ratified full 16-pane hub directory before implementation. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/feat-nomenclature-registry-1.md](../docs/plans/feat-nomenclature-registry-1.md)) [Files: tools/nomenclature-registry.json, tools/SK8Lytz_App_Master_Reference.md, docs/nomenclature_dictionary.md, scripts/generate-nomenclature-dictionary.js, package.json]
- [🚀] `feat/nomenclature-audit-engine` : **Nomenclature Audit Engine & Pre-Commit Integration** - Build scripts/nomenclature-audit.js (two-pass scanner with N1–N7 checks: ghost DOM lookups, orphan delegator tokens, L1 label drift, legacy-term occurrences, localStorage conformance, unused CSS, registry-docs sync). Implement three-way resolution (RESOLVED / PREFIX-MATCHED / UNRESOLVABLE) using regex + optional espree AST. Wire into .githooks/pre-commit in advisory (--warn) mode; capture baseline via scripts/nomenclature-baseline.json with monotonic-shrink enforcement. *Done — built the two-pass scanner (combined single-loop Pass 1 collector for perf, per-check Pass 2 resolvers) against the real shipped registry.json schema. N2 (orphan/dead delegator tokens) came back 0/0 — Phase 0's dead-button fix already resolved that category; N1 (ghost DOM lookups) is the dominant real category at 141+17. Caught and fixed a scanner defect during review: the N4 `Prod` legacy-term regex's negative lookbehind excluded camelCase segment starts (`paneProdBuilder` etc.), silently zeroing that category (78→85 findings after fix, re-baselined with `--force` since it was scanner-coverage growth, not new drift). Initial baseline: 358 findings (165 CRITICAL/103 MODERATE/90 ADVISORY) deduped to 216 line-independent fingerprints. Wired advisory-only into `.githooks/pre-commit` between the existing blocking XSS gate and version-bump — proven live: the batch's own commit ran the new hook and succeeded despite 250 changed-scope findings, confirming `--warn` truly never blocks. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/feat-nomenclature-audit-engine-1.md](../docs/plans/feat-nomenclature-audit-engine-1.md)) [Files: scripts/nomenclature-audit.js, scripts/nomenclature-baseline.json, .githooks/pre-commit, package.json, scripts/generate-nomenclature-dictionary.js]

#### 🟢 P3 — Triaged Remediation & Brand Sweep (Phases 3–4)
- [🚀] `debt/nomenclature-remediation` : **Nomenclature Remediation — Batched Tier 1 & Tier 2** - Shrink the baseline monotonically via risk-tiered batches. Tier 1: Replace legacy terms in comments/docstrings (Salez→STOCKPILEZ, Nexl→NEXUZ, neogleamz→sk8lytz, etc., ~30 refs). Tier 2: Delete 43 orphan delegator handlers, 87 unguarded ghost getElementById calls, ~100 unused CSS classes via triaged `/bucketlist` parallel batches (each batch verified via scanner baseline shrink). *In progress — Batch 1/N done: N6_UNUSED_CSS shrunk 90→29 findings. The N2 "43 orphan delegator handlers" estimate is stale (already 0 — resolved by Phase 0's `fix/dead-ui-wiring`). Live scanner counts as of this batch: N1_GHOST_ID 141 + N1_GHOST_ID_PREFIX 17 (Tier 2 remainder, not yet started), N4_LEGACY_TERM 85 (Tier 1 — discovered most of these are `documented-alias-do-not-rename` identifiers per tools/nomenclature-registry.json, e.g. `syncSalezStats`/`showSalezPane`/`showNexlPane`; the ledger's "~30 comment-only refs" framing undercounts and conflates protected aliases with genuine comment drift — needs its own scoped triage pass, not a blind rename), N5_NEW_NONCONFORMANT_KEY 24 (not yet started). Batch 1 also found the N6 scanner has real false positives (dynamic class construction via string concatenation/template literals and third-party library default classes it can't statically see) — 29 of the original 90 N6 findings are confirmed live and intentionally kept; see docs/plans/debt-nomenclature-remediation-1.md for full evidence. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.*
  - *Batch 2/N done — N5_NEW_NONCONFORMANT_KEY resolved 24→0 (and a bonus N7_DICT_STALE 1→0). This turned out to be a registry fix, not a code rename: `git log -S` on all 12 flagged localStorage keys (`theme`, `stockzLeftWidth`, `stockzTopHeight`, `NEOGLEAMZ_VER`, `neo_user_email`, `barcodzGroupState`, `recipeGroupState`, `fgiCategoryState`, `neoSnapshotLeftWidth`, `labelzGroupState`, `statImpzSyncs`, `lastBrainSync`) showed every one predates the sk8lytz_ prefix policy by 2-5 months — per the registry's own "existing_keys: Frozen — rename-forbidden wholesale" rule (`localstorage_policy`), all 12 are legacy and exempt. Renaming any of them in code would have silently reset persisted state (theme, saved panel widths, group-expand states, sync counters) for every returning user, since localStorage isn't migrated by a code-side rename. Added all 12 as `persistence`-coupled `rename_forbidden` entries in tools/nomenclature-registry.json instead, regenerated docs/nomenclature_dictionary.md. Zero application code changed. See docs/plans/debt-nomenclature-remediation-2.md for full evidence. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/debt-nomenclature-remediation-2.md](../docs/plans/debt-nomenclature-remediation-2.md))
  - *Batch 3/N done — N1_GHOST_ID_PREFIX shrunk 17→9. Traced every one of the 17 findings for a real DOM producer instead of trusting the scanner; this category turned out to be a genuinely mixed bag, not a uniform "add guards" task: 4 patterns (`stockzAuditBtn_*`, `stockzAuditTab_*`, `sect-P-*`, `sect-*` — 8 findings) had real static producers in index.html and were pure registry gaps, added to `dynamic_id_allowlist` (same shape as Batch 2 — zero app-code risk). `sect-P-*` and `sect-*` are two DIFFERENT status enums (print-job vs. work-order) and were kept as separate entries on purpose. The remaining 9 prefix findings are NOT simple registry gaps: 4 (`inlineContainer_*`/`inlineLeftPane_*`/`inlineRightPane_*`/`inlinePreviewContainer_*`) trace to `window.initInlineResize`, a function with zero callers anywhere in the repo — an orphaned dead feature, already safely guarded against crashing, so "add a guard" doesn't even apply; this needs a delete-vs-keep decision, not a mechanical fix. 2 (`inlineSopQA_*`/`inlineSopQAPreview_*`) are wired dynamically through a button's `data-textid` attribute and need deeper call-chain tracing before a verdict. 3 (`sim-shipexp-*`/`sim-ghost-*`/`sim-net-*`) have no producer found but aren't yet confirmed orphaned either. Given how expensive per-item tracing proved to be (had to walk call chains across 3-4 files per finding), a future batch on the remaining N1_GHOST_ID_PREFIX (9) and N1_GHOST_ID (141, entirely unexplored) should dispatch the full pre-task swarm to do this tracing at scale rather than continue hand-verifying one by one in-session. See docs/plans/debt-nomenclature-remediation-3.md for full evidence. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.*
  - *Batch 4/N done — N1_GHOST_ID_PREFIX closed out 9→0 (and cleared a stale N7_DICT_STALE 1→0 left by Batch 3, which edited the registry but never committed the regenerated dictionary). Dispatched the full pre-task swarm as Batch 3 recommended; three-way resolution: (1) DELETED the `initInlineResize` trio (system-tools-module.js:2844-2886) — the explore-mapper's cited span was wrong, the 4 ghost-id reads actually live in companion `doInlineResize`, and `stopInlineResize` completes the trio; all three only reference each other and the sole entry point has zero callers repo-wide, so all 43 lines went. (2) DELETED 6 dead `let` declarations in sales-module.js:1494-1499 (`elCapture`…`elNet` — assigned from `sim-shipexp-`/`sim-ghost-`/`sim-net-` lookups, never read; `sim-shipexp-` was also a naming-mismatch fossil of the live hyphenated `sim-ship-exp-` lookup 40 lines below). (3) ALLOWLISTED `inlineSopQA_*`/`inlineSopQAPreview_*` as a dormant half-shipped feature, NOT dead code — reader `inlineRenderTelemetryPreview` is live, guarded, and gated on a `data-textid` prefix set by a live delegator handler, but the producer markup only ever existed in scripts/archive/ patch scripts. ⚠️ Major planner catch: Agent A (explore-mapper) reported the whole `cc*` Cycle Count Mobile Bridge cluster in inventory-module.js as dead/superseded by stockzAuditModal and recommended bulk deletion (~lines 1400-1900) — the implementation-planner's line-level trace proved `initializeCcSyncChannel`/`updateCCRouteUI`/`stopCycleCount`/`openCycleCountManager`/`updateCcMngrStock` are LIVE (called from `selectStockzAuditItem` at inventory-module.js:2324/2489; visible "📦 Cycle Counts" button at index.html:1902) — the old Manager UI was ripped out but its JS was reused to drive stockzAuditModal's remote-camera bridge. Bulk delete would have broken production. A verified-safe "Option B-lite" subset (9 truly-orphaned functions, ~12 N1_GHOST_ID findings, 3 non-contiguous excisions + 1 eslint global cleanup at eslint.config.mjs:259) was deferred by user decision to a future batch — see the Option B section of docs/plans/debt-nomenclature-remediation-4.md for the full function-by-function dead/live table. Baseline file deliberately NOT refreshed (Batches 1-4 precedent; shrink never blocks, only growth needs --force) — flag a future consolidated `chore(audit): refresh nomenclature baseline` at the next phase boundary. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/debt-nomenclature-remediation-4.md](../docs/plans/debt-nomenclature-remediation-4.md))
  - *Batch 5/N done — executed the deferred Option B-lite: N1_GHOST_ID 141→109 (−32, nearly 3× the plan's −12 forecast — the scanner counts per-occurrence, not per-deduped-id, and the dead functions duplicated many DOM lookups that surviving live code also performs, so ids like `ccMngrItemSelect` 6→3 and `ccScannerStatusIndicator` 3→1 shed extra occurrences while remaining open) + bonus N4_LEGACY_TERM 85→84 (a deleted `ccMobileBridgeStatus` lookup carried the watchlisted "Bridge" term). Deleted the 9 verified-dead Cycle Count Mobile Bridge functions from inventory-module.js (3 non-contiguous spans + the `selectCcItem` dispatcher branch, 321 lines), 10 orphaned delegator cases from system-event-delegator.js (the plan enumerated 8; the implementer's post-deletion grep caught 2 more the Batch-4 analysis missed — `click_updateLocalIPQRCode_cc` and an UNGUARDED `keyup_window_filterCcMngrItems` — both zero-emitter-verified then removed as approved-scope completion), and the stale `selectCcMngrItem` eslint global. Live boundary functions `initializeCcSyncChannel`/`stopCycleCount`/`updateCCRouteUI` (the stockzAuditModal mobile-camera bridge) confirmed untouched — every span boundary re-read before cutting, pre-deletion re-verification found zero drift and zero new callers vs. Batch 4's analysis. Two scanner defects confirmed and deliberately NOT fixed mid-batch (document-and-defer precedent): (a) N7_DICT_STALE is a recurring CRLF false positive on Windows — `checkN7` does a raw byte compare while `core.autocrlf` rewrites docs/nomenclature_dictionary.md with CRLF on every checkout; verified content-identical after `\r\n` normalization (one-line fix: normalize both sides in checkN7); (b) N2_ORPHAN_HANDLER is structurally unable to fire on switch-case tokens — its indirect-match exemption scans the delegator file itself, so a `case 'token':` string literal self-satisfies the exemption. Both belong in a future scanner-hardening pass alongside the consolidated baseline refresh. See docs/plans/debt-nomenclature-remediation-5.md (incl. Execution Addendum) for full evidence. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/debt-nomenclature-remediation-5.md](../docs/plans/debt-nomenclature-remediation-5.md))
  - *Batch 6/N done — the entire `packerz*` cluster cleared: N1_GHOST_ID 109→77 (−32). Three-way contradiction resolved during planning: the mapper called `loadPackerzSopFromDB` dead while Batch 5's testing guide had cited it live — planner's end-to-end trace proved TWO separate PACKERZ SOP surfaces exist: the live fullscreen 📝 PACKERZ SOP EDITOR (`openSOPMasterModal('packerz')` → shared `buildUnifiedSopLayoutHTML`) vs. a dead legacy "Packerz Admin Dashboard" whose anchor `packerzAdminRecipeSelect` has zero producer (every function permanently early-returns on Phase-0's null-guards). Deleted that dead cluster (368 contiguous lines, 6 functions incl. `openPackerzAuditLog` — zero callers, found incidentally), 6 orphaned delegator case tokens across 5 spans (5 planned + `click_closePackerzAuditOverlay`, newly orphaned because its only emitter lived inside the deleted function's own template — the same scanner-math trap the plan predicted for `packerzSopEditorRowsWrapper`), 3 stale eslint globals, 1 dangling realtime getGlobal entry, and the guarded residual `initPackerzAdmin()` call in index.html. In-function surgery (all provably-equivalent no-ops): ghost fallback chains in live `addPackerzSOPRow`/`checkPackerzSopSignoffState`, dead `packerzLiveSop*` block in live `doNeoSidebarResize`, dead `paneFulfillzSopAdmin` refs (4 spots), and — highest-risk — 3 boolean-simplified `sopModalWrapper` conditions inside live `executeSopPrint` (mapper wrongly called it dead; script load order makes production-module.js's definition the live BATCHEZ/LAYERZ print path; DOMPurify print-window sanitization verified untouched by the XSS validator). Allowlisted 3 ids genuinely produced by live `buildUnifiedSopLayoutHTML` (`packerzSopEditorArea`/`productionAdminQA`/`productionAdminQAPreview`) under a new `js-variable-literal` resolution_type — the id is a bare-variable interpolation with no static prefix, architecturally invisible to the scanner's template regex. ⚠️ DISCOVERED FUNCTIONAL BUG (not fixed — needs its own fix/* task): `buildUnifiedSopLayoutHTML`'s upload button never sets `data-prodid`, so PACKERZ SOP media uploads always file under `sops/packerz/unknown/` instead of the recipe folder (`triggerSopDirectUpload`, production-module.js:~352; 1 residual N1 finding left open there on purpose — fixing the ghost-id read without fixing the missing attribute would just swap silent failure modes). See docs/plans/debt-nomenclature-remediation-6.md (incl. Execution Addendum) for full evidence. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/debt-nomenclature-remediation-6.md](../docs/plans/debt-nomenclature-remediation-6.md))
  - *Batch 7/N done — N1_GHOST_ID 77→24 (−53, biggest single-batch shrink of the epic). Discovered and resolved the largest previously-unexplored chunk: a "Regex/Parcel Preset Playground" admin feature (system-tools-module.js, order-parsing + parcel-parsing regex config with a live test playground) — the explore-mapper initially called ALL ~27 of its ids real producers, but the implementation-planner's independent re-trace found 23 genuinely real (allowlisted via 2 efficient family-pattern regex entries, not 23 individual ones — `dynamic_id_allowlist` stays lean) and 4 genuinely fake, the latter tied to **two currently-live bugs the mapper missed entirely**: `getCurrentUIRules()` reads nonexistent `regexPostage`/`regexMakeup` (real ids are `regexFeeStructure`/`regexSecondaryFee`) — **this crashes every Apply/Save/Overwrite click on the Orderz side of the Regex Playground today** (`TypeError` on `null.value`); `renderParcelPresetDropdown()` reads nonexistent `btnDeleteParcelPreset`/`btnOverwriteParcelPreset` (real shared ids are `btnDeletePreset`/`btnOverwritePreset`) — Parcelz Delete/Overwrite preset buttons silently never appear. Both left untouched (leave-as-finding, user-approved) — logged as a new fix/* task below. Also caught a **systematic mapper-hallucinated-function-name pattern**: the mapper named 5 different containing functions for its "misc singles" findings, and every single name was fabricated (e.g. claimed `renderSocialzTable()`, real function is `renderSkaters()`) — the identifiers/line numbers were accurate, the function names were not; flagged for future batches to never trust mapper-cited function names without independent grep. Deleted 4 fully-dead functions (`openBackupModal`/`closeBackupModal` — zero callers despite a stale CSS selector suggesting the modal once existed; `runProductionBatch` — superseded by the live Work Order system; `initVerticalResizer`, 62 lines — leftover from a pre-refactor vertical STOCKZ layout, live layout uses the horizontal `stockz-h-resizer` instead) plus 6 in-function surgeries removing guarded-always-false dead reads from live `renderSkaters()`/`updateLaborCosts()`/`renderWOList()`/`renderActiveWO()`/`teOpenTaskContext()` (the `renderWOList()` fix required also removing an orphaned `totalUnits` accumulator the plan itself missed — same class of risk it had explicitly caught in a sibling case, corrected by the implementer under the same fix category). Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings. See docs/plans/debt-nomenclature-remediation-7.md for full evidence.* (Plan: [docs/plans/debt-nomenclature-remediation-7.md](../docs/plans/debt-nomenclature-remediation-7.md))
  - *Batch 8/N done — N4_LEGACY_TERM fully triaged (84 findings, zero left unexplored) + tiny N1 bonus fix (22→20). **Critical scanner-mechanics discovery, load-bearing for Phase 4 below:** read `checkN4` in full — it consults exactly one registry field (`legacy_term_watchlist`'s term/match_scope) and NEVER reads `rename_forbidden`/`legacy_function_aliases`/`legacy_token_aliases`/`hubs.*.panes`/`dynamic_id_allowlist`. **N4 has zero per-identifier suppression mechanism, unlike N1's allowlist — documenting an identifier as a protected alias does not and cannot clear its N4 finding.** Confirmed empirically: registry edited, dictionary regenerated, N4 stayed byte-for-byte identical at 84 before/after. Of the 84: 61 are genuinely already registry-documented (independently re-verified against the literal JSON, not the explore-mapper's report — which claimed 74 and was wrong on 13, including a self-contradicting hedge on its own "Category A" label for the `statSalz*` cluster), 21 were real registry-documentation gaps now closed (`statSalz*` 5-id KPI cluster, `btnSalezImport*` 2-button pair the mapper incorrectly couldn't verify as live, `active*Pane` 6-key sessionStorage family under a new `session_persistence` coupling_type), 2 are the already-known deferred `cc*` cluster (untouched), 0 are safe rename candidates. Also corrected 6 stale `index.html` line citations that had drifted non-uniformly (149-213 lines) since the registry's 2026-07-17 ratification, and closed the `regexSecondaryFee`/`regexGroupWeight` N1 follow-up flagged by `fix/regex-playground-preset-bugs` (family-pattern extension, N1_GHOST_ID 22→20). Zero application code touched — pure registry + regenerated dictionary. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings. See docs/plans/debt-nomenclature-remediation-8.md for full evidence.* (Plan: [docs/plans/debt-nomenclature-remediation-8.md](../docs/plans/debt-nomenclature-remediation-8.md))
  - *Batch 9/N done — the highest-stakes batch of the epic to date, resolving the `cc*` Cycle Count Mobile Bridge cluster flagged since Batch 8 as needing its own dedicated plan: N1_GHOST_ID 20→13 (−7). Of the 19 findings, only 7 turned out to be genuinely dead code — deleted this batch: `ccMobileBridgeStatus` (MOBILE_CONNECT, no modern text-status equivalent was ever built), `ccRemotePreviewScreen` (REMOTE_FRAME_STREAM, confirmed redundant — its modern sibling `stockzAuditMobilePreviewScreen` is already updated 2 lines below in the same handler), `ccMngrItemSelect`/`ccMngrQtyInput` (MOBILE_SAVE_COUNT else-branch, doubly dead — the `saveManualCycleCount()` it called has zero definition anywhere in the repo), `barcode-reader`/`inlineCycleScannerCard` (stopCycleCount, real cleanup already happens via the immediately-following `closeCycleCountManager()`→`closeStockzAuditModal()` chain), and `scanner-success-flash` (onScanSuccess, no modern equivalent element was ever built). **The other 12 findings are symptoms of 5 real, live bugs in the shipped phone-QR-scan bridge feature** (stockzAuditModal → 📷 SCAN PORTAL → 📱 Smartphone Link), left untouched and logged as `fix/cc-mobile-bridge-sync-bugs` below: the connection-status dot never turns green, the QR code doesn't auto-hide on connect, the phone's manual item dropdown is always empty, phone-side item selection never syncs to the PC (compounding into a **silent data-loss path** — a mismatched save just no-ops with zero error on either device), and a confirmed-100%-dead 3-way preview-routing function (`updateCCRouteUI`) whose disposition (delete vs. restore) needs explicit product sign-off, not a nomenclature-cleanup judgment call. Also flagged a stale Master Reference doc-drift (`cycleCountManagerModal`/`#barcode-reader` references at Master Reference lines 561/591 no longer describe live DOM) for a small future doc-sync pass, logged under Technical Debt below. **Process note:** the implementation-planner agent producing this batch's plan hit the account's session usage limit mid-run and reported as failed — but had already fully written `docs/plans/debt-nomenclature-remediation-9.md` to disk before terminating. Rather than re-dispatch (risking an immediate repeat failure), the recovered plan's most load-bearing claims were independently re-verified directly against source before trusting and executing it (REMOTE_FRAME_STREAM's dual old/new DOM write, MOBILE_PREVIEW_MODE_CHANGED's manual-phone-tap-only send path, `ccLocalQrScanner`'s permanent-null state, `saveManualCycleCount`'s total absence of any definition, `stockzAuditScannerStatusIndicator`'s zero-JS-writer status, and its cited design-doc/Master-Reference line citations) — every checked claim held. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings. See docs/plans/debt-nomenclature-remediation-9.md for full evidence.* (Plan: [docs/plans/debt-nomenclature-remediation-9.md](../docs/plans/debt-nomenclature-remediation-9.md))
  - *Batch 10/N done — N2_ORPHAN_HANDLER fully resolved 35→0 (first batch with visibility into this category at all, since `chore/nomenclature-scanner-hardening`'s N2 self-match fix only just revealed it) + N1_GHOST_ID 2→1 (`pcRouteBar` closed). Triaged all 35 case-by-case rather than blind-deleting: **8 fully dead end-to-end** (case + handler function both deleted — `click_openTaskContext`, 3 pre-unification Packerz row-move handlers superseded by the unified `moveSOPUp`/`moveSOPDown`/`removeSOPRow`, `click_openSOPSnapshotCamera_packerz`, `openPrintSOP` (superseded by `openSopPrintModal`), `teUpdateTaskCycle` (its sole UI trigger was already deleted as dead scaffolding in Batch 7), `teChangeIdentity` (self-documented `console.warn("...is deprecated")`)); **16 case-only deletions** where the handler function stays live via a genuinely different real path (direct JS call or another live delegator case — e.g. `click_window_closeCycleCountManager`'s case is dead but `window.closeCycleCountManager()` itself is still called internally); **11 case-only deletions** where the called function never existed anywhere in the repo (doubly-dead: zero emitter AND zero definition — includes the 5 `blur_window_handleCcMngrTelemetryEd*` variants and `click_window_saveManualCycleCount`, independently re-confirming Batch 9's own "zero definition anywhere" finding for that same function). The implementation-planner caught and corrected **3 explore-mapper errors** during independent re-verification (full detail in the plan's §1) — most notably, `click_openSOPSnapshotCamera_smart` was wrongly called "fully dead" when it's actually live via a second delegator case (`mousedown_smartPhotoPaste`) with a real emitter; had this gone unverified, a live camera-snapshot button would have broken. **Zero new functional bugs discovered** — every one of the 35 was confirmed unreachable by any live UI path today, so none needed the "flag as separate fix/* task" treatment this epic has used before (Batches 7/9). `pcRouteBar` (inventory-module.js) was the one fragment the already-shipped, user-approved `updateCCRouteUI()` wholesale deletion (`fix/cc-mobile-bridge-sync-bugs`, Finding 5) missed, since it lives in a different function (`MOBILE_CONNECT`) — deleted now that the parent feature's deletion is confirmed fully shipped. `packerzAdminRecipeSelect` re-confirmed unguarded on purpose per Batch 6's reasoning, no action. User-approved bundle of 2 small Boy-Scout items caused directly by this batch's own deletions: 3 now-stale ESLint globals removed (`openMediaManager`/`openPrintSOP`/`printPackerzSOP`), 1 Master Reference doc-drift line corrected (was misattributing a function call to the now-deleted `openPrintSOP`). User also approved deleting `click_window_saveManualCycleCount` outright rather than preserving Batch 5's older "stays, documented" language, since this batch's evidence (zero emitter + zero definition, independently re-verified) is stronger than what justified the original "stays" posture. Verified: 0 XSS violations (before=15/after=15, both counts entirely pre-existing advisory-only findings in unrelated `tools/*.html` files — `system-event-delegator.js` has zero HTML-sink call sites at all, so this batch carried zero XSS risk by construction), 59/59 tests, 0 lint errors/warnings. See docs/plans/debt-nomenclature-remediation-10.md for full evidence.* (Plan: [docs/plans/debt-nomenclature-remediation-10.md](../docs/plans/debt-nomenclature-remediation-10.md))
  - *Batch 11/N done — final batch, N3_LABEL_DRIFT resolved 1→0 (the last untriaged nomenclature-audit category). `index.html:3208`'s SOCIALZ hub pane header read "SOCIALZ AUDIENCE" but the ratified canonical label in `tools/nomenclature-registry.json:68` and the Master Reference's own Mermaid diagram (both already said "ROSTER") had drifted from the live HTML — a one-line static text-node fix, zero blast radius confirmed via full-repo grep (no JS text-matching, no CSS selector, no other doc depended on the old string), no dynamic re-render path that could have reintroduced it. **This closes out the task.** Cross-referencing every nomenclature-audit category as of this batch: N1_GHOST_ID 1 (`packerzAdminRecipeSelect`, deliberately unguarded, tied to a separate bug — documented exception, not a scanner limitation), N2_ORPHAN_HANDLER 0, N3_LABEL_DRIFT 0, N4_LEGACY_TERM 84 (documented permanent floor, explicitly owned by `debt/brand-sweep` below), N5_NEW_NONCONFORMANT_KEY 0, N6_UNUSED_CSS 29 (confirmed real scanner false positives, not remediable code debt — Batch 1), N7_DICT_STALE 0. Every category is now either a genuine zero or an explicitly evidenced, owned permanent floor — none left unexamined. User-approved marking this task `[x]` on this basis; task's own scope was "triaged remediation," not "reach absolute zero." Verified: 0 XSS violations (before=15/after=15, both pre-existing advisory-only in unrelated `tools/*.html` files), 59/59 tests, 0 lint errors/warnings. See docs/plans/debt-nomenclature-remediation-11.md for full evidence.* (Plan: [docs/plans/debt-nomenclature-remediation-11.md](../docs/plans/debt-nomenclature-remediation-11.md))
  - *⚠️ Phase 4 (`debt/brand-sweep`) blocker flagged by Batch 8's discovery above: that task's stated goal is "scanner now enforces zero baseline findings on every commit" once the pre-commit hook flips to blocking — but N4_LEGACY_TERM cannot reach 0 without renaming all 61+ documented-alias identifiers this epic has consistently declined to rename (D2 precedent: document, don't touch live wired code), and the `cc*` in-function-surgery cluster (~19 N1 findings) is similarly resistant to full closure. Flipping the hook to blocking as currently scoped would fail every future commit. Needs a decision before Phase 4 starts: either (a) scope the blocking gate to a subset of rules (e.g. N1/N6/N7 only, exclude N4), (b) add an N4 suppression mechanism to `checkN4` mirroring N1's `dynamic_id_allowlist` (a scanner-hardening change, not content), or (c) accept a non-zero permanent floor and gate on "no *new* findings" (delta-based) instead of an absolute zero. Bundle with the standing scanner-hardening micro-task (N7 CRLF normalization, N2 self-match exemption bug) and the consolidated `chore(audit): refresh nomenclature baseline` — all three are pre-work for Phase 4, not Phase 4 itself.*
  - *Task complete as of Batch 11. Final state: N1_GHOST_ID 1 (`packerzAdminRecipeSelect`, deliberately unguarded, documented exception), N2_ORPHAN_HANDLER 0, N3_LABEL_DRIFT 0, N4_LEGACY_TERM 84 (documented permanent floor, owned by `debt/brand-sweep` below), N5_NEW_NONCONFORMANT_KEY 0, N6_UNUSED_CSS 29 (confirmed real scanner false positives, not code debt), N7_DICT_STALE 0. The `cc*` Cycle Count Mobile Bridge cluster's live-bug remainder is fully closed (`fix/cc-mobile-bridge-sync-bugs`, archived). This Epic (Nomenclature Audit Engine) remains active — not yet archived — pending `debt/brand-sweep` below, which now owns the N4 permanent-floor gate-scoping decision and the neogleamz→sk8lytz rename sweep.* (Plan: [docs/plans/debt-nomenclature-remediation-1.md](../docs/plans/debt-nomenclature-remediation-1.md), [docs/plans/debt-nomenclature-remediation-3.md](../docs/plans/debt-nomenclature-remediation-3.md), [docs/plans/debt-nomenclature-remediation-4.md](../docs/plans/debt-nomenclature-remediation-4.md), [docs/plans/debt-nomenclature-remediation-7.md](../docs/plans/debt-nomenclature-remediation-7.md), [docs/plans/debt-nomenclature-remediation-8.md](../docs/plans/debt-nomenclature-remediation-8.md), [docs/plans/debt-nomenclature-remediation-9.md](../docs/plans/debt-nomenclature-remediation-9.md), [docs/plans/debt-nomenclature-remediation-10.md](../docs/plans/debt-nomenclature-remediation-10.md), [docs/plans/debt-nomenclature-remediation-11.md](../docs/plans/debt-nomenclature-remediation-11.md), [docs/plans/nomenclature-audit-engine.md](../docs/plans/nomenclature-audit-engine.md)) [Files: assets/js/system-event-delegator.js, assets/js/inventory-module.js, assets/js/packerz-module.js, assets/js/production-module.js, assets/js/print-module.js, assets/js/system-tools-module.js, assets/js/sales-module.js, assets/js/socialz-module.js, assets/js/bom-module.js, assets/js/task-engine.js, index.html, qa-dashboard.html, docs/nomenclature_dictionary.md, tools/nomenclature-registry.json]
- [🚀] `chore/nomenclature-scanner-hardening` : **Nomenclature Scanner Hardening** - Bundle of 3 scanner-code fixes to `scripts/nomenclature-audit.js`, discovered and deferred across Batches 5 and 8: (1) **N4 has zero registry-suppression mechanism** — `checkN4` never reads `rename_forbidden`/`legacy_function_aliases`/etc., so documenting an alias can never clear its N4 finding; this is a load-bearing blocker for `debt/brand-sweep` below (its "zero baseline findings" blocking-gate goal is unreachable while N4's 61+ documented-alias findings form a permanent floor) — needs a design decision (add an N4 suppression path vs. scope the blocking gate to exclude N4 vs. switch to a delta-based "no new findings" gate) before implementation. (2) N7_DICT_STALE recurring Windows CRLF false positive — `checkN7` does a raw byte compare while `core.autocrlf` rewrites the dictionary with CRLF on every checkout. (3) N2_ORPHAN_HANDLER structurally cannot fire on switch-case tokens — its indirect-match exemption scans the delegator file itself, so a `case 'token':` label self-satisfies the check. *Done — Items 2 and 3 shipped as planned: `checkN7` now normalizes `\r\n`→`\n` on both sides before comparing (this machine's real `core.autocrlf=true` was live-reproducing the false positive, not a hypothetical — confirmed via a genuine CRLF round-trip, then confirmed real staleness still fires correctly post-fix); `checkN2` now excludes `system-event-delegator.js`'s own `case '...':` label strings from the `allStringLiterals` pool its indirect-match exemption checks. **Item 1: user chose Option B** (scope the gate instead of teaching `checkN4` the registry) — the planner found Option A would actually need two different suppression mechanisms glued together (line-citation parsing for 3 registry containers, identifier-matching for `hubs.*.panes` since those have no parseable line citations), not the one uniform mechanism originally assumed. `checkN4` is untouched; the actual N4-gate-scoping work now belongs to `debt/brand-sweep` below, not this task. **Significant side discovery:** fixing Item 3 surfaced 35 real, previously-invisible `N2_ORPHAN_HANDLER` findings (0→35) — logged in `debt/nomenclature-remediation`'s Remaining note above for future triage; also discovered N2 (unlike N4/N5) isn't gated by `--changed-only`, so all 35 will print on every future commit going forward (still non-blocking, `--warn` mode unaffected). Verified: 0 XSS violations (before=0/after=0, no DOM/browser surface in scope), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/chore-nomenclature-scanner-hardening-1.md](../docs/plans/chore-nomenclature-scanner-hardening-1.md)) [Files: scripts/nomenclature-audit.js]
- [🚀] `debt/brand-sweep` : **Brand Sweep & Hook Flip to Blocking** - ~~Complete neogleamz→sk8lytz rename across 88 refs (comments, docstrings, localStorage key prefixes, paths, file names with cache-buster coordination). Flip .githooks/pre-commit from advisory (--warn) to blocking (remove --warn flag); scanner now enforces zero baseline findings on every commit.~~ *Closed without implementation — 2026-07-23, by explicit user decision, before any code was touched. A `/bucketlist` pre-task swarm (explore-mapper + implementation-planner) fully scoped this task first: recon found the "88 refs" were almost entirely internal code plumbing (a physical file rename of `assets/js/neogleamz-engine.js`, 2 global-variable renames, Realtime channel-name strings, code comments) plus several items that were live infrastructure and correctly out of scope regardless of this task's disposition (the real `neogleamz.com` CDN domain, real team-member emails in `task-engine.js`, the live Supabase `neogleamz_name`/`neogleamz_product` columns feeding `full_landed_costs`). User then clarified the actual original intent behind logging this task was tab/page **label** accuracy, not an internal source-identifier rename — and confirmed that goal is already fully satisfied: no hub/tab/pane label anywhere reads "Neogleamz" today (all already SK8Lytz-styled — STOCKPILEZ/MAKERZ/FULFILLZ/REVENUEZ/NEXUZ/etc.), and the one real label-drift bug that existed (the SOCIALZ tab reading "AUDIENCE" instead of the ratified "ROSTER") was already fixed above in `debt/nomenclature-remediation` Batch 11. User explicitly declined the internal-identifier rename sweep and the hook-flip-to-blocking (the N4/N2 permanent-floor gating decision is therefore also left unresolved — not needed unless a future task revives the hook flip on its own merits). **No files were changed; `.githooks/pre-commit` remains in advisory (`--warn`) mode.** The throwaway plan (`docs/plans/debt-brand-sweep-1.md`) and its scratch branch were discarded, not committed — nothing to link here.* [Files: none — closed pre-implementation]

### Target: `main`
**Epic: Regex/Parcel Preset Playground — Crash + Hidden Buttons (branch `fix/regex-playground-preset-bugs`)**
*(Archived — 2026-07-19)*
*Logged by `/idea_intake` during `debt/nomenclature-remediation` Batch 7's discovery — 2026-07-19.*

#### 🔴 P0 — Crash + Hidden Buttons
- [🚀] `fix/regex-playground-preset-bugs` : **Regex/Parcel Preset Playground — Crash + Hidden Buttons** - Two naming-mismatch bugs discovered during `debt/nomenclature-remediation` Batch 7's nomenclature trace (not fixed there — out of that batch's scope). **Bug 1 (CRITICAL, crash):** `getCurrentUIRules()` (system-tools-module.js:114-115) reads nonexistent DOM ids `regexPostage`/`regexMakeup` (real ids are `regexFeeStructure`/`regexSecondaryFee`) — every click of "✅ Apply Active Rules," "💾 Save As New," or "🔄 Overwrite" on the **Orderz** side of the Regex Playground threw `TypeError: Cannot read properties of null (reading 'value')`. **Bug 2 (MEDIUM, silent):** `renderParcelPresetDropdown()` (system-tools-module.js:452-453) read nonexistent `btnDeleteParcelPreset`/`btnOverwriteParcelPreset` (real shared ids are `btnDeletePreset`/`btnOverwritePreset`) — Delete/Overwrite buttons never appeared on the **Parcelz** side. *Done — user opted to bundle the optional Bug 3 too (`getCurrentParcelUIRules()` was silently omitting `regexGroupWeight` from saved rules, masked by a load-time default-backfill). All 3 fixed via 4 corrected `getElementById` target strings + 1 new object-property line, single file. Independent re-verification (fresh explore-mapper + planner pass) confirmed every line number and call chain from the original discovery still held. Nomenclature side effect: N1_GHOST_ID 24→22 (not the predicted →20) — fixing the ghost reads correctly cleared 4 old findings, but pointing `getElementById` at `regexSecondaryFee`/`regexGroupWeight` for the first time surfaced 2 NEW findings, because `tools/nomenclature-registry.json`'s Batch-7 allowlist regex family includes `FeeStructure` as a recognized alternation but not `SecondaryFee`/`GroupWeight` — both have real confirmed producers, this is a registry-completeness gap, not a new bug. ⚠️ Follow-up flagged for a future `debt/nomenclature-remediation` batch: add `SecondaryFee`/`GroupWeight` to that allowlist pattern. Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/fix-regex-playground-preset-bugs.md](../docs/plans/fix-regex-playground-preset-bugs.md)) [Files: assets/js/system-tools-module.js]

### Target: `main`
**Epic: Hygiene Micro-Batch (branch `debt/hygiene`)**
*(Archived — 2026-07-03)*
*Logged by `/health_check` sweep — 2026-07-02. Executed as a 2-task parallel batch on `debt/hygiene` (commit `d4772cd`). Verified: 0 XSS violations (before=0/after=0, blocking mode exit 0), 59/59 tests, 0 lint errors/warnings.*

#### 🟡 Low — Hygiene
- [🚀] `debt/hygiene` : **[index.html:6353–6359](../index.html)** — seven orphaned section-header comments (`// --- 6. BULK MODAL ---` through `// --- 13. NEW BACKUP & RESTORE SYSTEM ---`) sit at the tail of the inline `<script>` with no code beneath them — fossils from when those sections were extracted into `assets/js/*` modules. Delete the seven comment lines. *Done — all 7 fossil lines removed; confirmed the same headers remain legitimately active in bom-module.js, inventory-module.js, sales-module.js, production-module.js, and system-tools-module.js (untouched).* (Plan: [docs/plans/debt/hygiene-1.md](../docs/plans/debt/hygiene-1.md)) [Files: index.html]
- [🚀] `debt/hygiene` : **[.claude/settings.json](../.claude/settings.json)** — committed permission allowlist contains one-shot session grants (awk commands pinned to now-stale line numbers of packerz-module.js, a one-off grep, an echo). Prune to the durable entries only (`git checkout *`, `git pull *`, xss-audit) so the shared settings file stays curated. *Done — pruned from 9 entries to 3 durable ones; the removed malformed `node -e ' *` fragment was flagged as the highest-value removal (effectively-unscoped arbitrary JS execution grant).* (Plan: [docs/plans/debt/hygiene-2.md](../docs/plans/debt/hygiene-2.md)) [Files: .claude/settings.json]

### Target: `main`
**Epic: Technical Debt Sweep — Tooling Hardening + Dead Code (branch `debt/tooling`)**
*(Archived — 2026-07-01)*
*Logged by `/health_check` sweep — 2026-07-01. Executed as a 3-task parallel batch on `debt/tooling` (commit `1ed0399`). Verified: 0 XSS violations (before=0/after=0, blocking mode exit 0), 59/59 tests, 0 lint errors/warnings.*

#### 🟠 Moderate — Tooling
- [🚀] `debt/tooling` : **[.githooks/pre-commit:33](../.githooks/pre-commit)** — XSS audit gate still runs in `--warn` (advisory) mode, but the codebase has reached **0 violations**. Per the hook's own comment, remove `--warn` to make the gate blocking so new violations can never be committed. *Done — `--warn` removed, comment updated to blocking mode; the batch commit itself exercised the blocking gate live and passed.* (Plan: [docs/plans/debt/tooling-1.md](../docs/plans/debt/tooling-1.md)) [Files: .githooks/pre-commit]

#### 🟡 Low — Dead Code
- [🚀] `debt/dead-code` : **[sales-module.js:51](../assets/js/sales-module.js)** — `addManualSale()` is a fully orphaned feature remnant: zero callers, no `data-click` token, and the `manualSale*` form inputs it reads no longer exist anywhere in the DOM. Companion no-op at **[index.html:6349](../index.html)** populates the nonexistent `#manualSaleRecipe` dropdown (silently skipped via `if(manualDrop)` guard). Decide: delete both remnants, or rebuild/re-wire the Manual Sale entry form in REVENUEZ. *Done — DELETE option chosen: removed the 66-line function (old lines 51–116) and the 3-line populator block (old index.html 6348–6350); live `populateDropdowns()` and SALEZ CSV import flow verified intact.* (Plan: [docs/plans/debt/tooling-2.md](../docs/plans/debt/tooling-2.md)) [Files: assets/js/sales-module.js, index.html]
- [🚀] `debt/dead-code` : **[packerz-module.js:213](../assets/js/packerz-module.js)** — `findDynamicShopifyVariant()` has zero callers repo-wide and carries an `eslint-disable-next-line no-unused-vars` suppression masking the fact. Delete the function and its suppression comment (or wire it into the alias-matching flow if it was meant to ship). *Done — DELETE option chosen: removed 41 lines (old 211–251) including the explanatory + eslint-disable comments; surviving barcode helpers `getDeterministic9DigitHash`/`getItemBarcodeValue` verified via 14/14 parity tests.* (Plan: [docs/plans/debt/tooling-3.md](../docs/plans/debt/tooling-3.md)) [Files: assets/js/packerz-module.js]

### Target: `main`
**Epic: RECIPEZ Quality-of-Life**
*(Archived — 2026-07-01)*
- [🚀] `feat/recipez-search-filter` : **RECIPEZ Search Filter** - Add a live-filter search box to the RECIPEZ sidebar so users can type to instantly narrow the recipe list by substring (e.g., typing "Haloz" shows only recipes containing "Haloz"). Real-time filtering, case-insensitive, works across all categories (RETAIL, SUB-ASSEMBLIES, 3D PRINTS, CUSTOM LABELS). Implemented via `#recipeSearchInput` + `window.filterRecipeList()` display-toggling (no innerHTML — zero new XSS surface), wired through the `data-input` delegator, with a zero-refresh hook inside `renderProductList()` so the filter survives every list re-render. Note: ledger originally declared `production-module.js`, but the recipe list renderer actually lives in `bom-module.js` (verified by grep during planning). Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings. (Plan: [docs/plans/feat/recipez-search-filter.md](../docs/plans/feat/recipez-search-filter.md)) [Files: index.html, assets/js/bom-module.js, assets/js/system-event-delegator.js, tools/SK8Lytz_App_Master_Reference.md]

### Target: `main`
**Epic: Agent Model & Effort Tiering**
*(Archived — 2026-07-01)*
- [🚀] `chore/agent-model-tiering` : **Agent Model & Effort Tiering** - Assign every command, skill, and recurring subagent role a deliberate model tier (Balanced strategy: Haiku for mechanical, Sonnet for structured workflows, Opus for deep/adversarial reasoning). Implemented via `model:` frontmatter pins on all 68 entry points (52 commands + 16 skills; haiku 23 / sonnet 29 / opus 16) plus 7 named `.claude/agents/*.md` definitions (explore-mapper, test-lint-runner, security-scout, implementation-planner, xss-validator, test-guide-generator, implementer) so `/bucketlist` swarm dispatches stop inheriting the parent tier. Reprosed bucketlist + teamwork_preview to dispatch named agents; documented taxonomy in CLAUDE.md. Verified: 0 XSS, 59/59 tests, 0 lint errors, 0 alias drift across 15 pairs. (Plan: [docs/plans/chore/agent-model-tiering.md](../docs/plans/chore/agent-model-tiering.md)) [Files: .claude/commands/*.md, .claude/skills/*/SKILL.md, .claude/agents/*.md, CLAUDE.md]

### Target: `debt/security` + `debt/hygiene`
**Epic: Technical Debt Sweep — Security Hardening + DOM Hygiene (Full)**
*(Archived — 2026-07-01)*

#### 🔴 Critical — Unguarded DOM Injection (no safeHTML at all)
- [🚀] `debt/security` : **[index.html:4408](../index.html)** — `sysLog()` debug logger calls `insertAdjacentHTML('beforeend', ...)` with raw `${msg}` and `${htmlPayload}`. `msg` is passed by `window.onerror`, unhandled promise rejections (`event.reason`), and all `catch(e)` blocks across the app — any of these can carry DB-sourced or externally-influenced strings. `htmlPayload` is `JSON.stringify(payload)` which does not HTML-escape. No `window.safeHTML()` anywhere in the call path. Wrap both variables before insertion.
- [🚀] `debt/security` : **[barcodz-module.js:485](../assets/js/barcodz-module.js)** — print confirmation modal: `modalEl.innerHTML = innerHtml` where `innerHtml` interpolates `${activeSizeSelect}` (DB-populated dropdown value, unsanitized). Attribute-escape attack vector. Wrap in `window.safeHTML(...)`.
- [🚀] `debt/security` : **[label-designer.js:708](../assets/js/label-designer.js)** — print confirmation modal: `modalEl.innerHTML = innerHtml` where `innerHtml` interpolates `${window.ldState.paperProfile}` (user-saved label profile name, unsanitized). Same attribute-escape vector. Wrap in `window.safeHTML(...)`.

#### 🔴 Critical — Systemic: Ternary safeHTML Fallback (38 DOM-write instances in index.html)
- [🚀] `debt/security` : **[index.html — 38 instances](../index.html)** — Pattern `window.safeHTML ? window.safeHTML(x) : x` throughout the inline script. If `neogleamz-engine.js` fails to load (network error, script error), `window.safeHTML` is `undefined` and every fallback branch injects raw HTML. High-risk fallback sites include: L5461 (recipe names from DB), L5861 (DB column keys in button HTML), L5918/6016 (full DB table rows), L6303–6319 (product name dropdowns from DB), L4855/7002/7068 (Supabase error messages). Replace all 38 with unconditional `window.safeHTML(x)` calls — the function itself already has an `innerText` escape fallback if DOMPurify is absent.

#### 🔴 Critical — Systemic: Ternary safeHTML Fallback (38 remaining instances across 6 modules)
- [🚀] `debt/security` : **[task-engine.js — 26 instances](../assets/js/task-engine.js)** — FORBIDDEN_TERNARY at lines 147, 187, 544, 833, 860, 923, 954, 972, 1006, 1043, 1425, 1468, 1512, 1580, 1655, 1661, 1932, 2108, 2111, 2120, 2322, 2348, 2627, 2729, 2760, 2774. These cover task name rendering, section labels, and status pill HTML — all DB-sourced. Replace all 26 with unconditional `window.safeHTML(x)`. [Files: assets/js/task-engine.js]
- [🚀] `debt/security` : **[scraper-module.js — 3 ternaries + 1 unguarded](../assets/js/scraper-module.js)** — FORBIDDEN_TERNARY at lines 46, 468, 506; UNGUARDED_INNERHTML at line 302 (raw DB product data injected directly). Replace ternaries with unconditional `window.safeHTML(x)`; wrap line 302 in `window.safeHTML()`. [Files: assets/js/scraper-module.js]
- [🚀] `debt/security` : **[ceo-module.js — 4 instances](../assets/js/ceo-module.js)** — FORBIDDEN_TERNARY at lines 241, 378, 577, 690. CEO dashboard renders DB product/revenue labels into DOM. Replace all 4 with unconditional `window.safeHTML(x)`. [Files: assets/js/ceo-module.js]
- [🚀] `debt/security` : **[labelz-module.js — 2 instances](../assets/js/labelz-module.js)** — FORBIDDEN_TERNARY at lines 299, 1032. Template name and label data from DB. Replace both with unconditional `window.safeHTML(x)`. [Files: assets/js/labelz-module.js]
- [🚀] `debt/security` : **[analytics-module.js — 1 instance](../assets/js/analytics-module.js)** — FORBIDDEN_TERNARY at line 297. Replace with unconditional `window.safeHTML(x)`. [Files: assets/js/analytics-module.js]
- [🚀] `debt/security` : **[kpi-reports-module.js — 1 instance](../assets/js/kpi-reports-module.js)** — FORBIDDEN_TERNARY at line 54. Replace with unconditional `window.safeHTML(x)`. [Files: assets/js/kpi-reports-module.js]

#### 🟠 Moderate — Unguarded Print Window document.write (DB data flows unescaped)
- [🚀] `debt/security` : **[production-module.js:2545–2626](../assets/js/production-module.js)** — SOP print window pipes `globalRichTextHTML` (raw rich-text HTML from DB) and `s.text` (SOP step text from DB) into `win.document.write(html)` with no sanitization. An admin-inserted `<script>` in an SOP step executes in the same-origin print popup.
- [🚀] `debt/security` : **[packerz-module.js:925–1008](../assets/js/packerz-module.js)** — SOP print window pipes `pName` (recipe name from DB), `s.text`, and `s.qaChecks` (SOP step/QA text from DB) into `win.document.write(html)` unguarded.
- [🚀] `debt/security` : **[print-module.js:880–956](../assets/js/print-module.js)** — SOP print window pipes `s.text` and header content from DB SOP steps into `win.document.write(html)` unguarded.
- [🚀] `debt/security` : **[inventory-module.js:1091–1097](../assets/js/inventory-module.js)** — Reorder report print window pipes `x.nn` (neogleamz name), `x.n` (item name), `x.sp` (spec) from DB into `win.document.write(html)` unguarded.
- [🚀] `debt/security` : **[production-module.js:2419–2425](../assets/js/production-module.js)** — Work order print window pipes `name` and product names from DB into `win.document.write(html)` unguarded. Fix pattern for all five: run `DOMPurify.sanitize(html)` on the assembled string before passing to `document.write`, or switch to `Blob` + `URL.createObjectURL`.

#### 🟠 Moderate — DOMPurify as Last Line of Defense (free-text DB fields reach safeHTML)
- [🚀] `debt/security` : **[inventory-module.js:3116–3162](../assets/js/inventory-module.js)** — `refreshStockzAuditHistory()` concatenates raw DB fields `row.reason_code`, `row.operator_email`, and `row.notes` (free-text form input) directly into the HTML string `h` before calling `window.safeHTML(h)`. DOMPurify is the only protection. Add a text-escape helper for free-text fields before concatenation so DOMPurify isn't a single point of failure for stored-XSS.
- [🚀] `debt/security` : **[socialz-module.js:788, 814](../assets/js/socialz-module.js)** — `log()` function embeds `s.name` (skater name from Supabase) into `msg` and then into `term.innerHTML` via the ternary fallback. If DOMPurify is absent, a malicious skater name in the DB executes as HTML in the socialz terminal.

#### 🟠 Hygiene — Inline Event Handlers (CLAUDE.md violation)
- [🚀] `debt/hygiene` : **[index.html:2653](../index.html)**, **[index.html:2712](../index.html)**, **[index.html:2822](../index.html)** — three `<select>` elements (`#barcodzTemplateSelect`, `#labelzTemplateSelect`, `#labelzDesignerTemplateSelect`) use `onchange=""` inline attribute handlers. Convert all three to `data-change` tokens registered in `system-event-delegator.js`.
- [🚀] `debt/hygiene` : **[bom-module.js:38](../assets/js/bom-module.js)** — inline `onclick="document.getElementById('bulkAddModal').style.display='none';"` baked into a dynamically built `<tr>`. Replace with a `data-click` delegator token.
- [🚀] `debt/hygiene` : **[packerz-module.js:163](../assets/js/packerz-module.js)** and **[packerz-module.js:2489](../assets/js/packerz-module.js)** — redundant `onclick="event.stopPropagation()"` alongside `data-app-click="stopProp"` (which already works). Remove the inline `onclick=` attributes.

#### 🟠 Infrastructure — No SRI on CDN Scripts + CSP Gaps
- [🚀] `debt/security` : **[index.html:11–17](../index.html)** — None of the 7 CDN `<script>` tags (including DOMPurify itself) carry an `integrity="sha384-..."` SRI hash. A compromised CDN could serve a malicious DOMPurify that bypasses all safeHTML calls. Add SRI hashes to all CDN scripts.
- [🚀] `debt/security` : **[index.html:6](../index.html)** — CSP `script-src` includes both `'unsafe-inline'` and `'unsafe-eval'`, which nullifies XSS injection protection entirely (required by the inline-script architecture). Long-term: extract the inline `<script>` block to an external file to allow `'unsafe-inline'` removal. Short-term: add a `report-uri` directive so violations are visible. *(Note: `report-uri` in a `<meta>` tag is silently ignored per W3C CSP spec §7.1 — documented in-code; requires HTTP header control to implement.)*
- [🚀] `debt/hygiene` : **[index.html:6](../index.html)** — Dev/sandbox `connect-src` URLs (`http://127.0.0.1:54321`, `ws://127.0.0.1:54321`) are present in the production CSP. Remove from production.

#### 🟡 Low — outerHTML with e.message (browser-controlled, low risk)
- [🚀] `debt/security` : **[packerz-module.js:1734, 1742](../assets/js/packerz-module.js)** and **[production-module.js:2763, 2769](../assets/js/production-module.js)** — `el.outerHTML = \`...\${e.message}\`` in barcode/QR error handlers. `e.message` is JS Error.message (browser-controlled, unlikely to carry injection), but should be escaped for correctness. Replace with `textContent` on a created element.

### Target: `main`
**Epic: Technical Debt Sweep**
*(Archived — 2026-07-01)*

#### 🔴 Security
- [🚀] `debt/security` : **[packerz-module.js:1581](../assets/js/packerz-module.js)** — `insertAdjacentHTML('beforeend', window.safeHTML ? window.safeHTML(h) : h)` — the ternary fallback `: h` injects raw unguarded HTML if `window.safeHTML` is undefined. Hardened to early-return with console error if safeHTML unavailable.

#### 🟡 Hygiene
- [🚀] `chore/hygiene` : Add `coverage/` to [.gitignore](../.gitignore) — test artifacts (`clover.xml`, `lcov.info`, HTML coverage reports) are currently tracked and deploy to the live GitHub Pages site on every push.

#### 🟢 Dependencies
- [🚀] `debt/dependencies` : `exceljs` removed entirely — runtime unused (all Excel I/O uses SheetJS). Removal eliminates the `uuid` moderate vulnerability at the root. `npm audit` now reports 0 vulnerabilities.

### Target: `main`
**Epic: Technical Debt Sweep**
*(Archived — 2026-06-30)*

#### 🔴 Security: Unguarded innerHTML
- [🚀] `debt/security` : **[inventory-module.js:3162](../assets/js/inventory-module.js)** — `historyContainer.innerHTML = h` — `h` is built from database rows including `row.notes` (user-supplied text). Wrap in `window.safeHTML()`.
- [🚀] `debt/security` : **[inventory-module.js:3172](../assets/js/inventory-module.js)** — `historyContainer.innerHTML = \`...$\{e.message}\`` — error message injected into DOM without sanitization. Wrap template in `window.safeHTML()`.
- [🚀] `debt/security` : **[label-designer.js:78](../assets/js/label-designer.js)** — `sel.innerHTML = html` — `html` is built from database template names/IDs. Wrap in `window.safeHTML()`.
- [🚀] `debt/security` : **[packerz-module.js:3479](../assets/js/packerz-module.js)** — `card.innerHTML` injects `imageUrl` into `src` AND an inline `onclick` handler — double violation (unguarded innerHTML + forbidden inline event handler). Refactor to use `data-click` token and `window.safeHTML()`.

#### 🔴 Vulnerabilities (npm audit — resolved)
- [🚀] `debt/dependencies` : **fabric@5.5.2 → 7.4.0** — HIGH severity stored XSS via SVG export (GHSA-hfvx-25r5-qc3w, GHSA-w22m-hvvm-xmwx). Run `npm audit fix --force` — **BREAKING CHANGE**, audit fabric 7.x API diff before upgrading.
- [🚀] `debt/dependencies` : **tar (via @mapbox/node-pre-gyp)** — HIGH severity path traversal (6 CVEs). Run `npm audit fix` — non-breaking, safe to run.
- [🚀] `debt/dependencies` : **uuid < 11.1.1 (via exceljs)** — MODERATE, missing buffer bounds check. Requires `npm audit fix --force` (downgrades exceljs to 3.4.0).

#### 🟡 Stale Packages (resolved)
- [🚀] `debt/dependencies` : `eslint` 10.4.1 → 10.6.0 (patch — safe)
- [🚀] `debt/dependencies` : `prettier` 3.8.3 → 3.9.4 (patch — safe)
- [🚀] `debt/dependencies` : `supabase` 2.104.0 → 2.109.0 (minor — safe)

### Target: `main`
**Epic: Technical Debt Sweep**
*(Archived — 2026-06-30)*
- [🚀] `debt/security` : **Unguarded innerHTML** - `modalEl.innerHTML = innerHtml;` is currently used in `assets/js/barcodz-module.js` (Line 476) without `window.safeHTML()` wrapper. This poses an XSS risk.
- [🚀] `debt/security` : **Unguarded insertAdjacentHTML** - `b.insertAdjacentHTML(...)` is currently used in `index.html` (Line 4268) without `window.safeHTML()` wrapper.
- [🚀] `debt/dependencies` : Update `@supabase/supabase-js` from `2.106.2` to `2.107.0` (Patch).
### Target: `main`
**Epic: Zero-Drift Sandbox Protocol**
*(Archived — 2026-06-06)*
- [🚀] `feat/zero-drift-sandbox` : **Zero-Drift Local Engine** - Build a standalone Node.js `local-engine.js` server to orchestrate local Docker containers, executing `pg_dump` data and schema pulls directly from the Live DB, hardening dumps against circular foreign keys with `session_replication_role = 'replica'`, and streaming chunked HTTP logs directly into the frontend BRAINZ Vault Trace UI. [🤖 Antigravity] [🧠 20k / 20k] [💸 $0.05 / $0.05]

### Target: `main`
**Epic: Webhooks Manager**
*(Archived — 2026-06-06)*
- [🚀] `feat/webhooks-manager` : **Webhooks Manager Pane** - Build a native UI pane in SALEZ to log, inspect, and manually replay incoming Shopify webhooks via Supabase Edge Functions. (Plan: [docs/plans/feat/webhooks-manager.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/feat/webhooks-manager.md))

### Target: `main`
**Epic: Standalone Technical Debt Sweep**
*(Archived — 2026-06-06)*
- [🚀] `debt/eslint-warnings-sweep` : **ESLint Zero Warnings** - Resolved 25 persistent `no-undef` and `no-unused-vars` warnings across `label-designer.js`, `labelz-module.js`, and `system-realtime-sync.js` to achieve a pristine 0-warning output state.

### Target: `main`
**Epic: Label Inventory & Template Sync**
*(Archived — 2026-06-05)*
- [🚀] `feat/label-inventory-sync` : **Label Inventory & Template Sync** - Track physical sticker and label stock as an actual raw material inventory item. Enable adding this label stock to a recipe (e.g., a "product box") so that when the recipe is manufactured, it correctly deducts the label inventory like all other standard components. (Plan: [docs/plans/feat/label-inventory-sync.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/feat/label-inventory-sync.md))

### Target: `main`
**Epic: Storefront Alias Explicit Resolution**
*(Archived — 2026-06-04)*
- [🚀] `fix/sku-alias-manager-barcode` : **SKU Alias Manager Barcode Overwrite** - Add product webhook routing to `shopify-webhook` to ingest barcodes via `products/update`. Remove destructive `null` barcode overwrites from the `orders/create` payload. Switch database conflict target from Product Title to `shopify_sku` across all functions and UI.

### Target: main
**Epic: Mobile Audit Console Sync & Fullscreen Modal**
*(Archived — 2026-06-04)*
- [🚀] `feat/mobile-audit-console` : **Mobile Audit Console Sync & Fullscreen Modal** - Expand PC cycle count modal to fullscreen overlay. Upgrade mobile scanner to 1:1 functional clone with Bottom-Sheet UI. Fix WebRTC Base64 sync via Supabase channels, auto-trigger PC Audit Modal on scan. (Plan: [docs/plans/feat-mobile-audit-console.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/feat-mobile-audit-console.md))

**Epic: UUID Inventory Architecture Migration**\r
*(Archived — 2026-06-03)*\r
- [🚀] `feat/uuid-inventory-migration` : **UUID Inventory Architecture Migration** - Migrate `full_landed_costs` and all 9 downstream relational tables from mutable string keys to permanent `item_uuid` foreign keys to ensure stable historical reporting. Implement UI data-binding refactors to handle `data-uuid` safely across modules. (Plan: [docs/plans/feat-uuid-inventory-migration.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/feat-uuid-inventory-migration.md))
\r
*(Archived — 2026-06-02)*
- [🚀] `feat/packerz-check-all` : **Check All QA Automation** - Introduce a "Check All" utility within the Packerz SOP Viewer Modal specifically for the Mandatory Quality Checklist section, allowing operators to bulk-clear standard textual QA checks. (Plan: [docs/plans/feat/packerz-check-all.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/feat/packerz-check-all.md))

### Target: `main`
**Epic: Dynamic Label Tracking & Designer**
*(Archived — 2026-06-02)*
- [🚀] `feat/label-print-tracking-and-designer` : **Label Print Tracking & Visual Designer** - Bridge Barcodz and the BOM by injecting dynamically tracked `BARCODE_LABEL:::` components to track produced SKU stickers, and introduce a Vanilla JS physical-unit visual template designer. (Plan: [docs/plans/feat-label-print-tracking-and-designer.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/feat-label-print-tracking-and-designer.md))

### Target: `main`
*(Epic: Legacy HTML Audits)*
- [🚀] `chore/dep-patch-updates` : Run npm update to safely bump `eslint` (10.4.0 -> 10.4.1) and `supabase` (2.101.0 -> 2.102.0) safe patch versions.
### Target: `feat/unified-sku-barcode-parity`
**Epic: Unified SKU & Barcode Parity Engine**
*(Archived — 2026-06-01)*
- [🚀] `feat/unified-sku-barcode-parity` : **Unified SKU & Barcode Parity Engine** - Establish a Unified Hybrid Identification Architecture (UHIA) that emulates the Shopify MS Barcodes settings (9-digit random numbers in Code 128 format and 'NG-XXXX-' SKUs) for all internal raw goods, sub-assemblies, and finished goods, backed by a self-healing conflict resolution protocol that always defers to Shopify records upon sync detection. [🤖 Antigravity] [🧠 5k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
**Epic: Technical Debt Sweep**
*(Archived — 2026-05-31)*
- [🚀] `debt/security-insertAdjacentHTML` : Wrap dynamic checklist text inside safeHTML at [packerz-module.js:L1069](file:///d:/GitHub/neogleamz.github.io/assets/js/packerz-module.js#L1069) to eliminate dynamic XSS injection vectors. [🤖 Antigravity] [🧠 3k / 3k] [💸 $0.01 / $0.01]
- [🚀] `debt/orphan-root-files` : Relocate [remote-capture.html](file:///d:/GitHub/neogleamz.github.io/remote-capture.html) and [remote-scanner.html](file:///d:/GitHub/neogleamz.github.io/remote-scanner.html) from root to /tools/ or /docs/ subfolders to resolve Whitelist Violations. [🤖 Antigravity] [🧠 1.5k / 1.5k] [💸 $0.01 / $0.01]

### Target: `feat/stockz-audit-planning-console`
**Epic: Stockz Bulletproof Audit & Planning Console**
*(Archived — 2026-05-31)*
- [🚀] `feat/stockz-audit-planning-console` : Implement a high-fidelity glassmorphism Audit Console modal supporting both Physical Count Reconciliation (auto-calculating delta offsets) and Quick delta adjustments with forensic transaction logging, average COGS financial impact calculations, an interactive ROP Planning Config simulator, and mobile QR-code handheld scanning sync. [🤖 Antigravity] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `feat/cycle-count-dual-preview`
**Epic: Cycle Count Dual-Preview Live Sync**
*(Archived — 2026-05-28)*
- [🚀] feat/cycle-count-dual-preview : **Cycle Count Dual-Preview Live Sync** - Add dynamic preview routing options (PC only, Phone only, or simultaneous Dual-Preview) to the Cycle Count Manager while preserving instantaneous barcode/QR scanning. [🤖 Antigravity] [🧠 5k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
**Epic: Live Mobile Camera Preview & Physical Capture Sync**
*(Archived — 2026-05-28)*
- [🚀] feat/mobile-camera-sync : **Live Mobile Camera Preview & Physical Capture Sync** - Enable mobile WebRTC camera views in the SOP Editor and Cycle Count manager to show a live stream preview on the phone itself, and support physical device capture triggers rather than relying solely on Command Center button clicks. [🤖 Antigravity] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: Login Theme Synchronization & Persistence**
*(Archived — 2026-05-28)*
- [🚀] bug/login-theme-sync-issue : **Login Theme Synchronization & Persistence** - Resolve the issue where the login container is locked in dark mode upon load/logout even if the operator previously saved a light theme preference. Check and apply the stored theme state immediately at the start of window loading. [🤖 Antigravity] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: Login Boot Progress Modal Integration**
*(Archived — 2026-05-28)*
- [🚀] feat/login-boot-progress-modal : **Login Boot Progress Modal** - Prevent users from interacting with the app during the initial boot sequence by showing a gorgeous loading/progress modal on the login page, redirecting to the Stockpilez page only after successful initialization. [🤖 Antigravity] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: Standalone Technical Debt Sweep**
*(Archived — 2026-05-24)*
- [🚀] debt/orphan-diagnostic-dumps : **Root Diagnostic Orphan Dumps** - Move root-level diagnostic files (all_buttons.txt, modals_trace.txt, pane_orders.txt) to a consolidated diagnostics/ folder to ensure perfect repository hygiene. [🤖 Antigravity] [🧠 1k / 1k] [💸 $0.01 / $0.01]
- [🚀] debt/documentation-consolidation : **Documentation Relocation & Master Reference Integration** - Relocate loose root markdown documents and SVG assets to the /docs/ folder, update root whitelists, and integrate under Section 8 of the Master Reference. [🤖 Antigravity] [🧠 1.5k / 1.5k] [💸 $0.01 / $0.01]

### Target: `main`
**Epic: Swarm HTML Utility Audits**
*(Archived — 2026-05-24)*
- [🚀] debt/legacy-audit-qa-dashboard : **qa-dashboard.html** - Execute /legacy_audit and refactor target to enforce Vanilla JS rules, removing any inline layout styles. [🤖 Antigravity] [🧠 1k / 1.5k] [💸 $0.01 / $0.01]
- [🚀] debt/legacy-audit-test-print : **test-print.html** - Execute /legacy_audit and refactor target to enforce Vanilla JS rules, removing any inline layout styles. [🤖 Antigravity] [🧠 0.5k / 1k] [💸 $0.01 / $0.01]

### Target: `main`
**Epic: Swarm Audit & Security Penetration Scans**
*(Archived — 2026-05-24)*
- [🚀] epic/red-team-audit : **Red Team Security Pentest** - Deploy Teamwork Swarm to run a deep penetration scan across the core Vanilla DOM modules, validating window.safeHTML and input isolation. [🤖 Teamwork Swarm] [🧠 5k / 5k] [💸 $0.02 / $0.02]
- [🚀] epic/legacy-code-janitor : **Legacy Code Audit & Refactor** - Deploy Teamwork Swarm to execute system-wide audit on any remaining legacy JS templates to enforce modern block-scoping and event delegator standards. [🤖 Teamwork Swarm] [🧠 5k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
**Epic: Technical Debt Sweep**
*(Archived — 2026-05-24)*
- [🚀] debt/eslint-warnings-sweep : Resolve the 11 ESLint warnings (no-undef on updateLabelCanvasOrientation, showNexlPane, Image, and no-unused-vars) to achieve 100% warning-free lint output. [🤖 Antigravity] [🧠 4.5k / 5k] [💸 $0.02 / $0.02]
- [🚀] debt/orphan-scripts-root : Relocate remaining 2 orphaned scripts (dump_buttons.py, trace3.py) from root to tools/ or scripts/ directories. [🤖 Antigravity] [🧠 1.5k / 1.5k] [💸 $0.01 / $0.01]

### Target: `main`
**Epic: Architecture and Task Engine Sweeps**
*(Archived — 2026-05-23)*
- [🚀] chore/hub-hierarchy-nomenclature-audit : **Hub Hierarchy & Nomenclature Audit** - Deploy Teamwork Swarm to map a comprehensive hierarchy chart of all Hubz, Pagez, and Modalz, establish official nomenclature, and refactor the entire repository to purge legacy references. [🤖 Teamwork Swarm] [🧠 TBD / 5k] [💸 TBD / .02]
- [🚀] research/task-engine-competitive-analysis : **Task Engine Competitive Analysis** - Deploy Teamwork Swarm to analyze the current Task Engine architecture against Asana/Jira and generate an improvement proposal artifact. [🤖 Teamwork Swarm] [🧠 TBD / 5k] [💸 TBD / .02]

### Target: main
**Epic: Standalone Cleanups**
*(Archived — 2026-05-22)*
- [🚀] debt/cleanup : **check_syntax.js orphan** - Relocate the orphan script check_syntax.js from root to the scripts/ directory. [🤖 Antigravity] [🧠 TBD / 1k] [💸 TBD / .01]


### Target: `main`
**Epic: Legacy Audit File-by-File Sequence**
*(Generated by User Request — 2026-05-21)*
- [🚀] `refactor/audit-index` : **index.html** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-task-engine` : **task-engine.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-analytics-module` : **analytics-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-barcodz-module` : **barcodz-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-bom-module` : **bom-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-ceo-module` : **ceo-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-inventory-module` : **inventory-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🧠 4k / 5k] [💸 $0.02 / $0.02]
- [🚀] `refactor/audit-labelz-module` : **labelz-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-neogleamz-engine` : **neogleamz-engine.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🧠 1.5k / 5k] [💸 $0.01 / $0.02]
- [🚀] `refactor/audit-orders-module` : **orders-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🧠 4k / 5k] [💸 $0.02 / $0.02]
- [🚀] `refactor/audit-packerz-module` : **packerz-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-print-module` : **print-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🧠 4.5k / 5k] [💸 $0.02 / $0.02]
- [🚀] `refactor/audit-production-module` : **production-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Model] [🧠 TBD] [💸 TBD]
- [🚀] `refactor/audit-sales-module` : **sales-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🧠 4k / 5k] [💸 $0.02 / $0.02]
- [🚀] `refactor/audit-scraper-module` : **scraper-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🧠 4k / 5k] [💸 $0.02 / $0.02]
- [🚀] `refactor/audit-socialz-module` : **socialz-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-system-event-delegator` : **system-event-delegator.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-system-realtime-sync` : **system-realtime-sync.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [✅ COMPLETE] [🟢 Passed]
- [🚀] `refactor/audit-system-tools-module` : **system-tools-module.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]
- [🚀] `refactor/audit-system-version` : **system-version.js** - Execute `/legacy_audit` and refactor target to enforce Vanilla JS rules. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `main`
**Epic: Global Error Telemetry**
*(Shipped v1.0.57 — 2026-05-22)*
- [🚀] `test/audit-jest-coverage` : **Jest Test Coverage Audit** - Ensure the npm test suite is updated and aligned with all the recent structural changes and that it is testing everything possible across the platform. [🤖 Gemini 3.1 Pro (High)] [🧠 5k / 25k] [💸 $0.02 / $0.08]
- [🚀] `feat/global-error-telemetry` : **Global Error Telemetry Wrapper** - Implement a global execution wrapper to catch, log, and surface 100% of UI events, interactions, and silent errors directly to the Diagnostics Console. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `main`
**Epic: Task Engine 'T' Shortcut Fix**
*(Shipped Silent — 2026-05-21)*
- [🚀] `bug/task-engine-shortcut-t-regression` : **Task Engine 'T' Shortcut Regression** - Fix the regression where pressing 'T' in the task engine no longer starts creating a new task under the "No Section" bucket for rapid-fire task entry. [🤖 Gemini 3.1 Pro (High)] [🧠 5k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
**Epic: Code Debt Hunt & Dependencies**
*(Archived — 2026-05-21)*
- [🚀] `debt/socialz-eslint-warnings` : Resolve the 3 ESLint warnings (IntersectionObserver no-undef, ig and data no-unused-vars) in socialz-module.js to achieve zero warnings. [🤖 Gemini 3.1 Pro (High)] [🧠 6.5k / 5k] [💸 $0.02 / $0.02]
- [🚀] `debt/task-engine-legacy-var` : Migrate the legacy `var r = ...` scope declaration in task-engine.js (Line 8) to block-scoped let/const to enforce modern ECMAScript standards. [🤖 Gemini 3.1 Pro (High)] [🧠 4.5k / 5k] [💸 $0.01 / $0.02]
- [🚀] `chore/dep-supabase-js-update` : Update `@supabase/supabase-js` from 2.105.4 to 2.106.1. [🤖 Gemini 3.1 Pro (High)] [🧠 4k / 1k] [💸 $0.01 / $0.01]
- [🚀] `chore/dep-dompurify-update` : Update `dompurify` from 3.4.4 to 3.4.5. [🤖 Gemini 3.1 Pro (High)] [🧠 4k / 1k] [💸 $0.01 / $0.01]
- [🚀] `chore/dep-supabase-cli-update` : Update `supabase` CLI from 2.98.2 to 2.101.0. [🤖 Gemini 3.1 Pro (High)] [🧠 4k / 1k] [💸 $0.01 / $0.01]

### Target: `main`
**Epic: Socialz "System Fault" on Save**
*(Shipped v.2026.05.21.0352 — 2026-05-21)*
- [🚀] `bug/socialz-system-fault-error` : **Socialz "System Fault" on Save** - Investigate the custom diagnostic console error "System Fault: Unknown Error" that triggers immediately after a successful "Saved to DB!" event when adding a new skater. [🤖 Gemini 3.1 Pro (High)] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: Hide 3D Printed SOPs in Stage 3**
*(Shipped v.2026.05.21.0350 — 2026-05-21)*
- [🚀] `feat/batchez-hide-3dprint-sops-stage3` : **Hide 3D Printed SOPs in Stage 3** - Batchez: Ensure 3D printed SOPs do not display in Stage 3 of the Batchez work order process. [🤖 Gemini 3.1 Pro (High)] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: Socialz Missing Avatars Migration**
*(Shipped v1.0.45 — 2026-05-21)*
- [🚀] `bug/socialz-missing-avatars` : **Socialz Missing Avatars** - Update the Socialz page logic to properly pull and display an avatar for each skater by iterating through their available social media links if the primary one is missing. [🤖 Gemini 3.1 Pro (High)] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: Always Render Empty "No Section" Bucket**
*(Shipped v1.0.44 — 2026-05-20)*
- [🚀] `feat/task-engine-always-show-no-section` : **Always Render Empty "No Section" Bucket** - Task Engine: Ensure that an empty "No Section" bucket (with the "+ Add Task..." dropzone) is always rendered natively in all views (Inbox, My Tasks, Projects, etc.), even if there are zero tasks currently without a section. This allows users to instantly create a task without having to create a section first. [🤖 Gemini 1.5 Pro] [🧠 85k / 5k] [💸 $0.20 / $0.02]

### Target: `main`
**Epic: Shopify Missing Order Sync (Hotfix)**
*(Shipped v1.0.43 — 2026-05-20)*
- [🚀] `bug/shopify-missing-order-sync` : **Shopify Missing Order Sync** - Investigate why order 1043 (completed in Shopify) failed to import into the application via webhook/sync. [🤖 Gemini 1.5 Pro] [🧠 85k / 10k] [💸 $0.20 / $0.05]

### Target: `main`
**Epic: Infinite Nested Subtasks & UI Auto-Fit Density**
*(Shipped v1.0.47 — 2026-05-21)*
- [🚀] `feat/infinite-nested-subtasks` : **Infinite Nested Subtasks** - Task Engine: Support infinite nested subtasks (n-level hierarchy) and drag-and-drop subtask repositioning. [🤖 Gemini 3.1 Pro (High)] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: ESLint Persistent Warnings Sweep**
*(Shipped v1.0.43 — 2026-05-18)*
- [🚀] `debt/eslint-warnings-sweep` : **ESLint Warnings Sweep** - Perform a comprehensive tech debt sweep to resolve the 158 persistent `no-unused-vars` and related ESLint warnings to harden the application and clean up CI output. [🤖 AI Model] [🧠 25k / 25k] [💸 $0.08 / $0.08]

### Target: `main`
**Epic: Legacy Codebase Security Hardening (Tier 1)**
*(Generated by `/legacy_audit` — 2026-05-17)*
- [🚀] `refactor/audit-bom-module` : **Purge Inline onclick Handlers (bom-module.js)** - Migrated all inline `onclick`, `onmouseover`, and `onmouseout` handlers in the Recipe Manager UI to `data-app-click` delegators registered in `system-event-delegator.js`. Replaced inline hover styles with standard Vanilla DOM classes (`btn-blue`). [🤖 Gemini 3.1 Pro] [🧠 4.5k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
**Epic: Sitewide Real-Time Sync**
*(Shipped v1.0.34 — 2026-05-16)*
- [🚀] `feat/sitewide-realtime-sync` : **Implement Sitewide Supabase Websockets** - Expand real-time synchronization globally across the entire application. Wired up `supabaseClient.channel` to listen to all core tables for `postgres_changes`. Updated local DB caches in real-time and injected UI redraws. Handled project-level section logic across personal task views. [🤖 AI Model] [🧠 22k / 25k] [💸 $0.07 / $0.08]

### Target: `main`
**Epic: Task Engine Flexibility**
*(Shipped v1.0.33 — 2026-05-16)*
- [🚀] `feat/task-engine-user-sections` : **Personalized Task Sections & Drag-and-Drop Re-parenting** - Make task sections unique per user in personal views (Inbox, My Tasks, In Progress, Completed) while keeping them uniform in organization-wide projects. Unassigned tasks (with proper section/project context) must remain visible in the Inbox. Assigned tasks and completed assigned tasks must be visible in My Tasks. Enable creating tasks under a "non assigned" section, and allow drag-and-drop to reorder tasks across sections or dynamically re-parent tasks as subtasks. [🤖 AI Model] [🧠 4k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
**Epic: Asana Task Engine Overhaul**
*(Shipped v1.0.32 — 2026-05-16)*
- [🚀] `feat/asana-inline-tasks` : **Asana-style Inline Task Creation** - Refactor the Task Engine UI to support creating tasks and sections directly inline via rapid-entry rows, similar to Asana, without requiring modals or top-level dropdowns. [🤖 AI Model] [🧠 4k / 5k] [💸 $0.01 / $0.02]

### Target: `fix/ui-state-refresh`
*(Epic: UI State Persistence & Form Submission Prevention)*
- [🚀] `fix/ui-state-refresh` : **UI State Refresh Prevention** - Fix the bug where creating a new item in EDITZ (and potentially other manual entry forms) causes a full page refresh and redirects to the Stockpilez hub. Prevent default form submission behaviors across the application to ensure the user stays on the current page during manual CRUD operations. [🤖 Gemini 3.1 Pro] [🧠 4.5k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
**Epic: Sandbox Engine Immersive Refactor**
*(Shipped v1.0.29 — 2026-05-04)*
- [🚀] `feat/sandbox-engine-immersive` : **Sandbox Engine Immersive Refactor** - Transformed the "Net Profit Sandbox Engine" into a full-screen immersive terminal with strict metric color-coding, overhauled the mathematical inheritance for Exchange logic, and patched the cash-basis net profit calculations. [🤖 Gemini 3.1 Pro] [🧠 15k / 10k] [💸 $0.05 / $0.05]

### Target: `main`
**Epic: Inventory History & Stability (Tier 1)**
*(Shipped v1.0.28 — 2026-05-04)*
- [🚀] `feat/cycle-count-snapshots` : **Cycle Count Snapshots & Restoration** - Implement a system to capture "point-in-time" snapshots of cycle counts, enabling history tracking and the ability to restore inventory state to a previous snapshot. [🤖 AI Model] [🧠 45k / 15k] [💸 $0.15 / $0.05]
- [🚀] `chore/dep-supabase-js` : **@supabase/supabase-js** `2.105.0` → `2.105.1` (patch). [🤖 AI Model] [🧠 1k / 1k] [💸 $0.01 / $0.01]
- [🚀] `chore/dep-eslint` : **eslint** `10.2.1` → `10.3.0` (minor). [🤖 AI Model] [🧠 1k / 1k] [💸 $0.01 / $0.01]
- [🚀] `chore/dep-supabase-cli` : **supabase** `2.95.5` → `2.98.0` (minor). [🤖 AI Model] [🧠 1k / 1k] [💸 $0.01 / $0.01]

### Target: `main`
**Epic: Vanilla JS Code Modernization (Tier 2)**
*(Generated by `/legacy_audit` — 2026-05-03)*
- [🚀] `refactor/var-to-const-let` : **Legacy var → let/const Upgrade** - Systematically upgrade all legacy `var` declarations to block-scoped `let`/`const` across all 16 production modules, verifying no hoisting-dependent logic breaks. [🤖 Gemini 3.1 Pro] [🧠 5k / 20k] [💸 $0.02 / $0.06]
- [🚀] `refactor/event-listener-cleanup` : **Event Listener Memory Leak Audit** - Add `removeEventListener` cleanup to the 10 modules missing it (task-engine, sales, scraper, orders, labelz, inventory, ceo, bom, barcodz, analytics) to prevent memory leaks on view re-renders. [🤖 Gemini 3.1 Pro] [🧠 15k / 15k] [💸 $0.05 / $0.05]

**Epic: Legacy Codebase Security Hardening (Tier 1)**
*(Generated by `/legacy_audit` — 2026-05-03)*
- [🚀] `refactor/inline-onclick-purge-production` : **Purge Inline onclick Handlers (production-module.js)** - Migrate all ~40 inline `onclick=` handlers to `data-click` delegators registered in `system-event-delegator.js`. [🤖 AI Model] [🧠 45k / 25k] [💸 $0.15 / $0.08]
- [🚀] `refactor/inline-onclick-purge-print` : **Purge Inline onclick Handlers (print-module.js)** - Migrate all ~15 inline `onclick=` handlers to `data-click` delegators. [🤖 AI Model] [🧠 25k / 15k] [💸 $0.08 / $0.05]
- [🚀] `refactor/inline-onclick-purge-packerz` : **Purge Inline onclick Handlers (packerz-module.js)** - Migrate all ~10 inline `onclick=` handlers to `data-click` delegators. [🤖 AI Model] [🧠 15k / 10k] [💸 $0.05 / $0.04]
- [🚀] `refactor/inline-onclick-purge-labelz` : **Purge Inline onclick Handlers (labelz-module.js)** - Migrate all ~10 inline `onclick=` handlers to `data-click` delegators. [🤖 AI Model] [🧠 15k / 10k] [💸 $0.05 / $0.04]
- [🚀] `refactor/inline-onclick-purge-system-tools` : **Purge Inline onclick Handlers (system-tools-module.js)** - Migrate all ~8 inline `onclick=` handlers to `data-click` delegators. [🤖 AI Model] [🧠 10k / 10k] [💸 $0.04 / $0.04]
- [🚀] `refactor/inline-onclick-purge-remaining` : **Purge Inline onclick Handlers (sales, ceo, barcodz, analytics, task-engine)** - Migrate remaining ~17 inline `onclick=` handlers across 5 smaller modules. [🤖 AI Model] [🧠 15k / 15k] [💸 $0.05 / $0.05]
- [🚀] `refactor/dompurify-coverage` : **DOMPurify Coverage Expansion** - Wrap all unguarded `.innerHTML =` assignments through `window.safeHTML()` in the 10 unprotected modules (socialz, scraper, print, packerz, orders, labelz, ceo, bom, barcodz, analytics). [🤖 Gemini 3.1 Pro] [🧠 20k / 15k] [💸 $0.06 / $0.05]

**Epic: The Task Engine (ERP Command Center)**
*(See: `@/tools/SK8Lytz_Task_Engine_Blueprint.md` for full architectural specs)*
- [🚀] `feat/task-engine-p3` : **Phase 3 (The UI Takeover)** - Build the fullscreen glassmorphism modal, the split-pane layout, and the slide-out Context Panel (Anti-Modal). *(Shipped in v.2026.05.02.2102)*
- [🚀] `feat/task-engine-p4` : **Phase 4 (Deep UX Synthesis & Command Palette)** - Implemented global Cmd+K palette and Asana/Monday-style grid architectures.
- [🚀] `feat/task-engine-p5` : **Phase 5 (Embedded UI Payloads)** - Wire up the cross-module hooks (embedding Cycle Counts and Low Stockz reports natively inside tasks).
- [🚀] `feat/task-engine-p6` : **Phase 6 (Automations & Templates)** - Build the logic that auto-spawns SOP tasks and dynamically generates children workflows. [🤖 Gemini 3.1 Pro] [🧠 15k / 20k] [💸 $0.05 / $0.06]
- [🚀] `feat/task-engine-p7` : **Phase 7 (Communication & Inbox)** - Implement the Universal Inbox triage system, nested progress rollups, and rich-text activity feeds.
- [🚀] `feat/task-engine-archive` : **Task Engine Archive** - Implement the ability to soft-delete/archive tasks, cycles, and teams, and build a dedicated Archive UI view. [🤖 AI Model] [🧠 40k / 10k] [💸 $0.15 / $0.04]
- [🚀] `feat/task-status-dropdown` : **Status Selector Refactor** - Replace the click-to-cycle logic on task status pills with a native dropdown/selector menu for precise status assignments. [🤖 AI Model] [🧠 10k / 5k] [💸 $0.05 / $0.02]
- [🚀] `feat/task-mass-status-update` : **Mass Update Task Status** - Decouple row checkboxes from individual status toggling to enable mass selection and status updating for multiple tasks simultaneously. [🤖 AI Model] [🧠 Bundled / 8k] [💸 Bundled / $0.03]
- [🚀] `feat/task-engine-sorting` : **Task Sorting & Prioritization** - Implement the ability to sort tasks globally and prioritize them (e.g., via drag-and-drop) within specific cycles. [🤖 AI Model] [🧠 15k / 10k] [💸 $0.06 / $0.04]
- [🚀] `feat/task-engine-column-sort` : **List View Column Sorting** - Enable dynamic sorting by clicking on any column header within the List/Row view (Owner, Status, Timeline, Priority). [🤖 AI Model] [🧠 5k / 5k] [💸 $0.02 / $0.02]
- [🚀] `feat/task-engine-timelines` : **Task Timelines & Calendar Sync** - Implement date picking/timelines for individual tasks and map them to render dynamically on the Calendar view. [🤖 AI Model] [🧠 8k / 8k] [💸 $0.03 / $0.03]
- [🚀] `feat/task-engine-ui-colors` : **Task Engine UI Colorization** - Inject more vibrant colors into the left sidebar pane and the top navigation of the right pane (List/Board/Calendar) to create clearer visual distinction for active states. [🤖 AI Model] [🧠 5k / 5k] [💸 $0.02 / $0.02]
- [🚀] `feat/task-engine-board-interactions` : **Task Engine Board View Interactions** - Enable full interaction, opening, and working of individual tasks directly from within the Kanban Board view. [🤖 AI Model] [🧠 5k / 10k] [💸 $0.02 / $0.04]
- [🚀] `feat/global-column-truncation` : **Global Column Truncation Standard** - Ensure all columns in data grids (like the Source column in Orderz) properly truncate with ellipsis (...) when resized too small, preventing text from overlapping adjacent columns. Document this as a global UI standard in the Master Reference and apply across all pages. [🤖 Gemini 3.1 Pro] [🧠 5.2k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
- [🚀] `feat/buildz-step-time-tracking` : Build capability to track time spent on individual Buildz steps, log durations to Supabase, and display metrics in the Work Orders archive.
*(Epic: Orderz Financial Visibility)*
*(Shipped v1.0.22 — 2026-04-29)*
- [🚀] `test/actual-net-matrix-verification` : Build a test modal or verification script to validate Actual Net math across complex order combinations (e.g., unshipped items keeping revenue vs. post-ship exchanges vs. replacement exchanges without returning the original, ref: Orders 1017, 1019). [🤖 Gemini 3.1 Pro] [🧠 60k / 10k] [💸 $0.20 / $0.05]

### Target: `epic/hub-card-math-validation`
*(Epic: Hub Card Math Validation)*
- [🚀] `fix/importz-total-goods-cost` : Validate all math on the cards for all hubs, starting with investigating why the IMPORTZ card shows a massively inflated Total Goods Cost. [🤖 AI Model] [🧠 TBD / 10k] [💸 TBD / $0.05]

### Target: `main`
*(Epic: Sitewide Mathematical Verification Audit)*
- [🚀] `test/cogs-bom-rollup` : Audit recursive Bill of Materials (BOM) cost roll-ups, raw goods quantity conversions, and 3D printing time/cost algorithms to verify exact unit COGS. [🤖 Gemini 3.1 Pro] [🧠 TBD / 20k] [💸 TBD / $0.05]
- [🚀] `test/item-net-profit` : Verify item-level net profit algorithms, ensuring individual product margins correctly deduct proportional shipping, packaging weights, and gateway fees. [🤖 Gemini 3.1 Pro] [🧠 TBD / 20k] [💸 TBD / $0.05]
- [🚀] `test/global-financial-waterfall` : Thoroughly investigate global CFO Waterfall, Gross Gross Sales, Total Net Profit, Gateway Fees, Shipping, and Social Ad spend calculations for exact cross-page match. [🤖 Gemini 3.1 Pro] [🧠 TBD / 20k] [💸 TBD / $0.05]
- [🚀] `test/inventory-velocity-engine` : Audit all inventory formulas including Reorder Points (ROP), Trailing Velocity, Lead Times, and Safety Stock calculations for strict mathematical fidelity. [🤖 Gemini 3.1 Pro] [🧠 TBD / 15k] [💸 TBD / $0.04]
- [🚀] `test/sales-adjustments-audit` : Deep-dive into Sales Engine metrics: verify Pre-Ship Exchange, Post-Ship returns, and Warranty offset adjustments against the true profit ledgers. [🤖 Gemini 3.1 Pro] [🧠 TBD / 15k] [💸 TBD / $0.04]
- [🚀] `test/ltv-cac-cohort-math` : Audit Lifetime Value (LTV), Customer Acquisition Cost (CAC), repeat purchase rates, and Cohort Simulator predictive math for absolute correctness. [🤖 Gemini 3.1 Pro] [🧠 TBD / 15k] [💸 TBD / $0.04]

### Target: `main`
*(Epic: Inventory Enhancements)*
- [🚀] `feat/inventory-column-filters` : Add ability to filter columns in DATAZ and EDITZ ledgers. [🤖 AI Model] [🧠 25k / 5k] [💸 $0.08 / $0.02]

### Target: `main`
*(Epic: Socialz UI Hotfixes)*
- [🚀] `fix/socialz-blank-tab-render` : Investigate and fix the issue where the Socialz tab renders a completely blank screen instead of the expected UI. [🤖 AI Model] [🧠 40k / 5k] [💸 $0.15 / $0.02]

### Target: `main`
*(Epic: Batchez UI Fixes)*
- [🚀] `fix/batchez-sop-row-interactions` : Fix the bug in Batchez where SOP rows cannot be expanded or collapsed, and row-level print/edit buttons are unresponsive. [🤖 AI Model] [🧠 TBD / 5k] [💸 TBD / $0.02]
- [🚀] `fix/orderz-sorting-and-duplicates` : Fix the bug in Revenuez where ORDERZ columns cannot be sorted, and investigate/resolve duplicated Shopify order (#1039) from webhook payloads. [🤖 AI Model] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `epic/disaster-recovery`
*(Epic: Safe Database Defibrillation)*
*(Shipped v1.0.16 — 2026-04-14)*
- [🚀] `feat/schema-diff-defibrillator` : Develop the `[/schema_diff]` workflow. To eliminate database mutation anxiety, the workflow must be rigidly scoped to *Strict Read-Only Mode* to diff local `/supabase/migrations` against remote instances. Any state-mutating execution (e.g. `supabase migration repair`) must be completely isolated behind a secondary, mandatory user-authorization gate. [🤖 AI Model] [🧠 4k / 5k] [💸 $0.01 / $0.02]

### Target: `epic/workflow-architecture`
*(Epic: Agentic Orchestration Overhaul)*
*(Shipped v1.0.16 — 2026-04-14)*
- [🚀] `feat/orchestration-overhaul` : Architect and implement the unifying `[/finalize_epic]` deploy script to mitigate 3-step merge collision loops. Restructure `[/bucketlist]` branch mapping logic to prevent Phantom Ledger Divergences, and enact the global `active_context_lock.md` algorithm enforcing single-threaded AI cognitive bounds with hotfix overrides. [🤖 AI Model] [🧠 6k / 8k] [💸 $0.02 / $0.03]

### Target: `epic/agentic-evolution-ui`
*(Epic: UI & Security Hardening Automation)*
*(Shipped v1.0.16 — 2026-04-14)*
- [🚀] `feat/ui-xray-debugger` : Build the `[/ui_xray]` workflow allowing the AI to autonomously inject neon CSS borders over all flex containers to visually scan, report, and verify structural DOM overlaps without requiring human visual intervention. [🤖 AI Model] [🧠 4k / 5k] [💸 $0.01 / $0.02]
- [🚀] `feat/red-team-protocol` : Build the `[/red_team]` workflow to enforce a strict persona shift where the AI acts as a malicious Penetration Tester to proactively scan Vanilla JS modules for DOM clobbering, injection vectors, and XSS exploits prior to release. [🤖 AI Model] [🧠 TBD] [💸 TBD]
### Target: `epic/security-hardening`
*(Epic: Security Architecture Audit & Hardening)*
*(Shipped v1.0.16 — 2026-04-14)*
- [🚀] `security/infrastructure` : Executed a comprehensive repository-wide security audit utilizing `xss-risk-map.js`. Discovered and systematically remediated 230 injection vectors by wrapping them dynamically with a strict `window.safeHTML()` protocol that preserves vanilla JS UI functionality. Deployed a system-wide Content-Security-Policy (CSP) across the infrastructure locking down DOM mutations directly natively. [🤖 Gemini 3.1 Pro] [🧠 42k / 50k] [💸 $0.12 / $0.15]


### Target: `main`
*(Epic: Agentic Framework Telemetry)*
*(Shipped v1.0.14 — 2026-04-14)*
- [🚀] `feat/bucket-list-token-tracking` : Establish a visible tracking convention for LLM API token spend vs. expected spend budget directly on the Bucket List tasks and epics to monitor AI operational costs. [🤖 Gemini 3.1 Pro] [🧠 25k / 50k] [💸 $0.08 / $0.15]

### Target: `main`
*(Epic: Code Debt Hunt)*
*(Shipped v1.0.15 — 2026-04-14)*
- [🚀] `debt/css-flex-hack` : `index.html` (L327) - Review explicit CSS layout note tracked as `HACK` utilizing auto-margins for flexbox container squish centering. [🤖 Gemini 3.1 Pro] [🧠 5k / 5k] [💸 $0.02 / $0.02]

### Target: `main`
*(Epic: UI Enhancements & Fixes)*
*(Shipped v1.0.13 — 2026-04-14)*
- [🚀] `fix/cohort-intel-modal-ui` : Rebuild the Cohort Intel modal to standard ledge behavior (drag sorting), update columns (Order ID, Date, Item, Total, Net), and replace the top-right 'X' with a standard solid 'Close' rectangle button.

### Target: `main`
*(Epic: Cohort Simulator Formatting)*
*(Shipped v1.0.11 — 2026-04-13)*
- [🚀] `feat/cohort-sim-formatting` : Condensed top 6 KPIs to a single row to save vertical space. Relocated "View Cohort Intelligence" button to top right header. Fixed order-count logic to use unique Order IDs instead of line items. Expanded LTV modal to include 'Total Buyers' stat, enlarged it, and applied drag-to-sort logic to the table. Documented the new modal standards in the Master Reference.
- [🚀] `fix/header-responsive-wrap` : Fixed header `.top-controls` overlapping with `.tabs` on resize, enforcing mathematically perfect flex symmetry and min-content boundaries.

### Target: `main`
*(Epic: Automated Testing Suite)*
*(Shipped v1.0.13 — 2026-04-14)*
- [🚀] `feat/automated-test-suite` : Implemented robust Jest and JSDOM integration for zero-build vanilla JS compliance.
- [🚀] `test/math-engine` : Validated recursive BOM extraction via `calculateProductBreakdown`, Stripe fee mappings, 3D print durations, and `getHistoricalNetProfit`.
- [🚀] `test/inventory-engine` : Tested `calculateTrailingVelocity` forecasting, reconstructed the missing `getRawMaterials` function to fix a live crash, and added bounds logic for `calculateDynamicROP`.
- [🚀] `test/sales-engine` : Migrated legacy Math_Validator routines to test `Pre-Ship Exchange`, `Post-Ship returns`, and `Warranty` offset adjustments to enforce ledger fidelity.

### Target: `main`
*(Epic: Widescreen Header Consolidation)*
*(Shipped v1.0.10 — 2026-04-13)*
- [🚀] `feat/widescreen-top-bar-scroll` : Restructure the top header into a single horizontal row on widescreen displays (>1200px), with the Logo on the left, Utility Panel on the right, and the Hub Tabs (`.tabs`) freely scrolling in between using the new swiper arrows. Collapse back to the 3-row stacked view only on smaller screens (<1200px) when the hubs start to shrink too much.
- [🚀] `feat/pure-flexbox-gui-migration` : Completely rebuilt the global layout engine to utilize 100% fluid flexbox arrays safely mitigating element overlap bugs without absolute CSS overrides.

### Target: `main`
*(Epic: Tailwind Modal Migration)*
*(Shipped v1.0.6 — 2026-04-12)*
- [🚀] `chore/socialz-tailwind-purge` : Migrate the SOCIALZ Add/Edit Skater modal, LTV Metrics Modal, and Analytics Dashboard Modal from Tailwind utility classes to native Vanilla CSS / var(--*) tokens to enforce consistency with the rest of the terminal.

### Target: `main`
*(Epic: Sitewide Button State Feedback)*
*(Shipped v1.0.4 — 2026-04-12)*
- [🚀] `feat/button-progress-states` : Ensure that all save, sync, and upload buttons across the app visually reflect a progress or loading status (e.g. changing text to "Saving...", "Synced!", showing spinners) so users know an operation is processing/completed.
  - [dYs?] **Specific Hit Target**: Ensure the "EXPORT BACKUP" button in Brainz shows progress again.

### Target: `main`
*(Epic: Inventory Data Grid & ROP Management)*
*(Shipped v1.0.3 — 2026-04-12)*
- [🚀] `feat/inventory-grid-search` : Add a live search/filtering feature and column filters in the DATAZ/EDITZ ledgers (similar to the bulk edit search in Recipez).
- [🚀] `feat/raw-goods-rop-lead-times` : Create the ability to define and add ROP (Reorder Point) lead times for all individually tracked Raw Goods.

### Target: `epic/webrtc-cycle-scanner`
*(Shipped v1.0.2 — 2026-04-11)*
- [🚀] `feat/webrtc-cycle-counts` : A scanner using your iPhone camera connected natively to STOCKZ to do warehouse cycle counts rapidly.
- [🚀] `chore/cycle-count-scanner-refactor` : Migrate the Cycle Count camera scanner to use the same implementation pattern as the SOP editor scanner (which reliably launches phone camera). Ensure the WebRTC constraint logic fully supports cross-platform execution specifically for iPhone iOS Safari, native Android, and PC webcams. Ensure consistent behavior across all scanning entry points.

### Target: `epic/tech-debt-clearance`
*(Shipped Pre-v1.0.21)*
- [🚀] `debt/security` : **[HIGH] RESOLVED ✅** `xlsx` (SheetJS) CVEs Prototype Pollution + ReDoS. Audited the repo to verify it wasn't required for compilation, and effectively eradicated the NPM ghost package via `npm uninstall xlsx`. `npm audit` returned 0 vulnerabilities.
- [🚀] `debt/deps` : **RESOLVED ✅** `@supabase/supabase-js` bumped to `2.103.0`.
- [🚀] `debt/deps` : **RESOLVED ✅** `supabase` CLI bumped to `2.89.1`.
- [🚀] `debt/hmac-verification` : **RESOLVED ✅** `supabase/functions/shopify-webhook/index.ts:22` - Implemented native Deno `crypto.subtle` HMAC validation with dynamic 401 blocking. Also structurally patched the synchronous PII variables bug.
- [🚀] `debt/deps` : **RESOLVED ✅** `supabase` CLI bumped from `2.89.1` to `2.90.0`.
- [🚀] `debt/deps` : **RESOLVED ✅** Bump outdated dependencies: @supabase/supabase-js to 2.105.0, supabase CLI to 2.95.5, eslint to 10.2.1, prettier to 3.8.3. [🤖 Gemini 3.1 Pro] [🧠 5k / 5k] [💸 $0.02 / $0.02]

### Target: `epic/ltv-cac-metrics`
*(Shipped Pre-v1.0.21)*
- [🚀] `feat/historical-ltv-analysis` : Pull historical Shopify orders to find out how many people buy twice.
- [🚀] `feat/repeat-customer-engine` : Implement backend logic to digest the historical Shopify dataset and track repeat customers using anonymized metrics.
- [🚀] `feat/ltv-metrics-modal` : Design and build a new UI modal (or integrate into the CEO Terminal) to visualize Repeat Customer Rates and Lifetime Value insights.

### Target: `epic/shopify-sync-v2`
*(Shipped Pre-v1.0.21)*
- [🚀] `feat/auth-app-security` : Auth & App Security
- [🚀] `feat/orders-create-hook` : `orders/create` Inbound Edge Function
- [🚀] `feat/payload-normalization` : Payload Normalization
- [🚀] `feat/idempotent-db-insert` : Idempotent Database Insert

### Target: `epic/stockz-rop-alerts`
*(Shipped Pre-v1.0.21)*
- [🚀] `feat/inventory-velocity` : In `inventory-module.js`, calculate daily velocity of filament usage.
- [🚀] `feat/supplier-lead-time` : Hardcode a "Supplier Lead Time" (e.g., 5 days for Amazon Prime).
- [🚀] `feat/rop-warning-banner` : Build a red warning banner that flashes when stock hits `(Velocity * Lead Time) + 10% Safety`.

### Target: `epic/stockz-velocity-dashboard`
*(Shipped Pre-v1.0.21)*
- [🚀] `feat/velocityz-button` : Create a "Velocityz" button next to the Low Stockz Report.
- [🚀] `feat/velocity-forecasting-modal` : Build a forecasting modal that visualizes mathematical reorder constraints based on current raw sales velocity.
- [🚀] `feat/velocity-filters` : Add filters to slice and analyze velocity by day, week, and month.
- [🚀] `feat/sandbox-manipulation` : Enable "sandbox" manipulation where users can overwrite sold amounts to forecast hypothetical demand spikes, while strictly retaining the raw real sold velocity data unharmed.

### Target: `epic/cfo-waterfall`
*(Shipped Pre-v1.0.21)*
- [🚀] `feat/cfo-waterfall-chart` : In `ceo-module.js` (Chart.js block), build a Waterfall Chart.
- [🚀] `feat/cfo-waterfall-mapping` : Map Gross Sales → minus COGS → minus Gateway Fees (Shopify takes 2.9% + 30c) → minus Shipping Costs → minus Social Ads.

### Target: `epic/agentic-skills-evaluation`
*(Shipped Pre-v1.0.21)*
- [🚀] `chore/audit-to-skills` : Go back through all .md files and decide if any need to be migrated to `.agents/skills/`.
- [🚀] `feat/frontend-skills` : Investigate and create new .md skill files specifically tailored to a desktop-first browser-based HTML/JS application environment.

### Target: `epic/system-dependency-audit`
- [🚀] `chore/parse-dependencies` : Scan all 41 rule/workflow/skill `.md` files for references to uncreated files or folders (e.g., Cross-Reference TXTs, Master References).
- [🚀] `feat/bootstrap-missing-files` : Create the missing dependencies with as much actual payload data as expected (DB schemas, button UI tokens, etc.) to securely strap the agent to the current app state.

### Target: `epic/legacy-data-migration`
- [🚀] `chore/git-history-scan` : Search git history to recover contents of `ui_dev_stds.md` and `roadmap.md`.
- [🚀] `feat/legacy-data-integration` : Integrate recovered UI tokens into `tools/SK8Lytz_App_Master_Reference.md` and migrate roadmap ideas into `tools/SK8Lytz_Bucket_List.md`.

### Target: `epic/redundant-tools-cleanup`
- [🚀] `chore/audit-agents-tools` : Inspect `.agents/tools/` for outdated duplicates.
- [🚀] `feat/consolidate-tools` : Compare files with root `tools/` directory to resolve data divergence, delete the redundant folder, and update pointers.

### Target: `main`
*(Epic: Master Reference Compliance Audit)*
- [🚀] `chore/master-reference-compliance` : Do a complete pass of the entire running application (all modules, modals, and pages) and audit them against every rule defined in `tools/SK8Lytz_App_Master_Reference.md` — flag every divergence, document them, and produce a prioritized fix list.

### Target: `main`
*(Epic: Competitive Feature Benchmarking)*
- [🚀] `research/competitive-analysis` : Research industry-leading inventory, manufacturing, and DTC ops platforms (e.g. Cin7, Shopify, Fishbowl, inFlow, Katana MRP) — map their key features against our current STOCKPILEZ/MAKERZ/REVENUEZ capabilities and produce a prioritized list of ideas we could implement to meaningfully improve the platform.

### Target: `main`
*(Epic: Sitewide Security Audit)*
- [🚀] `chore/security-audit` : Full sitewide security audit — review Supabase RLS policies on all active tables, verify no secrets or keys are exposed client-side, audit all user-input paths for injection risks, confirm auth gate integrity, and check the public GitHub repo for any accidentally committed sensitive data.

### Target: `main`
*(Epic: Supabase CLI Repair)*
- [🚀] `chore/supabase-cli-repair` : Repair the local Supabase migration history tracking to re-sync `npx supabase db push` functionality with the remote database without destroying data, resolving the "Remote migration versions not found" tracked mismatches.

### Target: `main`
*(Epic: Sitewide Performance Optimization)*
- [🚀] `perf/global-performance-audit` : Perform a core-level performance audit and implement optimizations (e.g. DOM update batching, lazy-loading heavy modules, optimizing Supabase query counts) to ensure the webapp stays running as fast as possible.

### Target: `main`
*(Epic: Sitewide Button UI & Mobile Responsiveness)*
- [🚀] `style/global-button-spacing-mobile` : Review and refactor global button spacing on all pages and modals to ensure visual balance, utilizing flexible and dynamic CSS styling so buttons adapt perfectly for mobile environments.

### Target: `epic/agentic-workflow-tooling`
*(Epic: Agentic Workflow Tooling & QA Automation)*
- [🚀] `chore/prettier-eslint-initialization` : Setup a strict `.prettierrc` and `.eslintrc.json` in the root optimized for Vanilla ES6+ Javascript. Add NPM scrips `lint` and `format` so the AI can algorithmically sanitize the codebase and catch syntax errors pre-execution.
- [🚀] `feat/strict-jsdoc-typing` : Do a systematic pass over the core database sync modules (`sales-module.js`, `inventory-module.js`) and inject strict JSDoc typing (`/** @type {...} */`) for core data structures to mathematically prevent AI hallucination of payload shapes.
- [🚀] `feat/automated-test-suite` : Initialize a lightweight, native JavaScript automated testing suite (e.g. Jest or Playwright) that runs against the local `.js` algorithms. Provide the AI with an `npm test` script to autonomously verify complex math (like CFO waterfall algorithms) without bothering the user for manual QA.

### Target: `main`
*(Epic: Agentic Hygiene & Workflow Refactoring)*
- [🚀] `chore/agentic-rule-refactor` : Identified and repaired 5 core logical paradoxes across the agent environment. Granted `main` branch exemptions for `/release` and `/wind_down` tagging; normalized the 8-point pixel grid system to `clamp()` scaling via `modern-ui-ux.md`; fully exempted Bucket Lists and Master References from the 24/7 continuous micro-commit stream to enable graceful batch syncing; restricted the Boy Scout rule to explicit `feat/` cycles to isolate bug deployments; and officially excised the redundant `/idea_intake` workflow.

### Target: `epic/revenuez-fulfillment-expansion`
*(Epic: Revenuez Fulfillment & Cost Tracking)*
- [🚀] `feat/revenuez-fulfillment-expansion` : Intercept Shopify webhooks (orders/updated and fulfillments/create) and execute GraphQL fetches to extract tracking numbers, carriers, and exact label costs. Update the Supabase `sales_ledger` schema and modify the Revenuez UI data grid to surface this operational data directly with clickable tracking links and high-cost warnings. [🤖 AI Model] [🧠 40k / 25k] [💸 $0.15 / $0.08]

### Target: `epic/historical-data-sync`
*(Epic: Shopify Historical Backfill Engine)*
*(Shipped v1.0.30 — 2026-05-07)*
- [🚀] `feat/historical-shopify-backfill` : Architect a historical data sync engine using Shopify Custom Dev App (Admin API) to securely extract past operational data (tracking numbers, exact label costs, and carrier details) without fragile screen scraping, integrating it idempotently into the Supabase `sales_ledger`. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]
- [🚀] `feat/billing-csv-importer` : Build a frontend CSV importer on the CEO dashboard to ingest manual Shopify Billing exports (Billing -> Charges -> Shipping fees) and automatically match label costs to historical orders in the `sales_ledger`. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]
- [🚀] `feat/shopify-tag-parser` : Develop a forward-looking Webhook/Sync module to automatically extract "order type" and "shipping label cost" directly from Shopify Order Tags as they are generated, eliminating the need for future manual CSV imports. [🤖 Gemini 3.1 Pro] [🧠 15k / 25k] [💸 $0.05 / $0.08]
- [🚀] `fix/shopify-webhook-missing-data` : The active Shopify App/Webhook pipeline is missing critical data columns compared to the legacy CSV importer. Missing data includes PII hashes (`customer_email_hash`, `shipping_name_hash`), `fulfillment_status`, and `financial_status`. Must audit the Edge Function deployment versus local code, deploy the fix, and establish a backfill mechanism for missing historical data. [🤖 AI Model] [🧠 30k / 15k] [💸 $0.10 / $0.05]

### Target: `main`
*(Epic: UI Enhancements)*
*(Shipped v1.0.21 — 2026-04-29)*
- [🚀] `feat/salez-card-30d-metrics` : Change the SALEZ hub card to remove 'Unmapped Etsy' and 'Unmapped Shopify', replacing them with 'Orders (30D)' and 'Actual Net (30D)'. [🤖 AI Model] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
*(Epic: Orderz Financial Visibility)*
- [🚀] `feat/actual-net-modal` : Build an "Actual Net" button in Orderz that launches a new modal displaying the full mathematical breakdown per order (COGS, Shipping, Taxes, Fees, Net). The modal must support expanding/collapsing line items, sorting, and live searching. [🤖 AI Model] [🧠 TBD / 10k] [💸 TBD / $0.05]

### Target: `main`
*(Epic: Shopify Flow Automation)*
*(Shipped v1.0.22 — 2026-04-29)*
- [🚀] `research/shopify-flow-auto-tag` : Investigate building a Shopify Flow that automatically tags orders with the `Label: <price>` format when a shipping label is purchased or printed, feeding natively into the webhook parser. (Finding: Impossible, relying on CSV) [🤖 Gemini 3.1 Pro] [🧠 10k / 5k] [💸 $0.03 / $0.02]

### Target: `main`
*(Epic: The Task Engine)*
*(Shipped v1.0.24 — 2026-05-02)*
- [🚀] `feat/task-engine-p1` : **Phase 1 (Multi-User Identity)** - Integrated Supabase Auth for Chris, Andy, and Tyson, and natively built the identity capture logic and UI header rendering. *(Shipped in v.2026.05.02.2013)*
- [🚀] `feat/task-engine-p2` : **Phase 2 (Database Schema)** - Execute SQL migrations for `taskz`, `cyclez`, `task_templates`, and `task_activity` tables. [🤖 Gemini 3.1 Pro] [🧠 20k / 10k] [💸 $0.05 / $0.02]

**Epic: Architecture Polish (Tier 3)**
*(Generated by `/legacy_audit` — 2026-05-03)*
- [🚀] `refactor/absolute-position-purge` : **Purge position:absolute from JS Templates** - Replace inline `position: absolute` styles in 7 modules (task-engine, system-tools, socialz, scraper, production, packerz, inventory) with flex-based CSS class alternatives. [🤖 AI Model] [🧠 45k / 15k] [💸 $0.15 / $0.05]
- [🚀] `chore/orphan-script-cleanup` : **Relocate Orphan Root Scripts** - Move 6 loose utility scripts (check_openapi.js, check_schema.js, check_ids.js, test-fetchall.js, test-supabase.js, test.js) from the project root into `tools/` or `scripts/` directories. [🤖 AI Model] [🧠 8k / 3k] [💸 $0.03 / $0.01]

### Target: `main`
*(Epic: Orderz Sandbox & Financial Logic Verification)*
*(Shipped v1.0.30 - 1.0.31 — 2026-05-07)*
- [🚀] `fix/orderz-math-parity-audit` : **Orderz Mathematical Parity Audit** - Centralized authoritative math into `neogleamz-engine.js` and verified parity across modules via `Math_Validator.js`.
- [🚀] `chore/unify-math-engine` : **Strict Mathematical Unification Mandate** - Eradicated local math engines in `sales-module.js` and `analytics-module.js`.
- [🚀] `feat/sandbox-nomenclature-audit` : **Sandbox UI Transformation Audit** - Refactored the Sandbox UI into a strict 4-Tier matrix mapping literal DB schema columns to their CSV origin headers. Eliminated "ghost value" data stripping bugs to accurately map raw shipping metrics, successfully restoring exact conditional pass logic for complex exchanges.
- [🚀] `style/sandbox-typography-spacing` : **Sandbox UI Typography & Layout Refactor** - Applied a uniform sizing structure to the numbers in the raw database snapshot and CSV row to improve readability, and shrank the vertical height of the main header to reclaim screen space.
- [🚀] `feat/live-staging-diff-highlighting` : **Live Staging DB Diff Highlighting** - Implement visual highlighting in the CSV Live Staging Sandbox for fields/totals that differ from existing database records.

### Target: `feat/editz-bulk-edit-modal`
*(Epic: EDITZ Bulk Edit System)*
*(Shipped v1.0.32 — 2026-05-16)*
- [🚀] `feat/editz-bulk-edit-modal` : **EDITZ Bulk Edit Modal** - Create a "Bulk Edit" button in the EDITZ tab that opens a fullscreen modal, letting the user search and mass edit all items. It should function like the sandbox staging environments for imports in NEXUZ, allowing the user to view and verify all changes before committing and approving the final upload. [🤖 AI Model] [🧠 4k / 20k] [💸 $0.02 / $0.05]

### Target: `main`
**Epic: Maintenance & Debt Sweep (May 17)**
*(Shipped v1.0.39 — 2026-05-17)*
- [🚀] `debt/orphan-scripts` : Clean up orphaned utility scripts and tests (Python scripts in `tools/`, `test-dompurify.js` in root, `test_supabase.js` and `Whydidthishappen.md` in `tools/`). Relocate or purge them to maintain project hygiene. [🤖 Gemini 3.1 Pro] [🧠 4k / 5k] [💸 $0.01 / $0.02]
- [🚀] `debt/npm-update` : Execute `npm update` to safely bump `dompurify`, `eslint`, `jest`, and `supabase` to their latest patch/minor versions. [🤖 Gemini 3.1 Pro] [🧠 3k / 3k] [💸 $0.01 / $0.01]



**Epic: SOP Media & Print Enhancements**
*(Shipped v1.0.36 - 1.0.38 — 2026-05-17)*
- [🚀] `chore/root-structure-cleanup` : **Project Structure Cleanup & Organization** - Clean up and organize the whole project structure. Ensure that leftover/test files in the root are either deleted or moved to proper directories, and establish a clear folder structure for everything to prevent random files accumulating in the root. [🤖 AI Model] [🧠 5k / 5k] [💸 $0.02 / $0.02]
- [🚀] `feat/sop-camera-integration` : **WebRTC Camera Integration for SOPs** - Integrate the WebRTC camera functionality (currently used for cycle counts) into the SOP editor and active SOP worker views. Allow users to natively take physical photos of their work in progress, automatically upload the image assets to Supabase Storage, and inject the direct image link into the active SOP document/step. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]
- [🚀] `fix/sop-legacy-media-regression` : **SOP Legacy Media Regression** - Only the new photo functionality works; old documents, images, and videos in SOPs are broken. [🤖 AI Model] [🧠 10k / 10k] [💸 $0.05 / $0.05]
- [🚀] `feat/sop-direct-file-upload` : **SOP Direct File Upload** - Implement direct file uploading to Supabase Storage for both checklist items and rich text attachments. Also repair/replace the non-functional "MEDIA" button in the checklist to utilize this new upload flow. [🤖 AI Model] [🧠 15k / 15k] [💸 $0.06 / $0.06]
- [🚀] `feat/sop-print-formatting-options` : **SOP Print Formatting Options** - Replaced the static "Print SOP" button with a 3-mode print modal (Checklist / Rich Text / Full SOP). Applied proper print styling to checklists (`#Headers` → section headings, `> Subtexts` → styled callouts). Standardized all 4 SOP button bars (Master Production, Master Packerz, Inline Packerz, Inline Batchez) into compact responsive pill rows. Fixed Rich Text toolbar flex overflow — `rt-toolbar` now wraps gracefully, font-size select is clamped, PHOTO/UPLOAD/NEW URL row uses `flex-wrap:wrap`. Eliminated 2 duplicate `no-duplicate-case` ESLint errors in `system-event-delegator.js` via Boy Scout protocol. [🤖 Gemini 2.5 Pro] [🧠 ~180k / 15k] [💸 ~$0.54 / $0.05]

### Target: `main`
**Epic: Theme Engine Polish (May 17)**
*(Shipped v1.0.41 — 2026-05-17)*
- [🚀] `fix/light-dark-mode-button` : **Fix Light/Dark Mode Button & Tasks UI** - Removed duplicate toggleTheme function that broke the dark mode button, and restyled the Tasks button/badge to purple to distinguish from Logout red. [🤖 Gemini 3.1 Pro (High)] [🧠 6k / 5k] [💸 0.02 / $0.02]
### Target: `main`
**Epic: XSS Security Audit (May 17)**
*(Shipped v1.0.42 — 2026-05-17)*
- [🚀] `debt/xss-vulnerabilities` : **Unguarded innerHTML Assignments** - Wrapped all dynamic `error.message` injections in `index.html` with `window.safeHTML()` protocol to prevent XSS payloads. [🤖 Gemini 3.1 Pro] [🧠 8k / 5k] [💸 $0.03 / $0.02]

### Target: `main`
**Epic: Global ESLint Hardening**
*(Shipped v1.0.42 — 2026-05-17)*
- [🚀] `debt/eslint-sweep` : **Resolve Legacy no-undef Warnings** - Systematically audited and resolved the ~2,131 `no-undef` ESLint warnings globally across the Vanilla JS codebase to harden module architectures and enforce strict browser-sandbox scoping. [🤖 Gemini 3.1 Pro] [🧠 25k / 25k] [💸 $0.05 / $0.05]

### Target: `main`
**Epic: Webhook Idempotency & Race Condition Fix**
*(Shipped v1.0.40 — 2026-05-17)*
- [🚀] `fix/webhook-idempotency` : **Webhook Idempotency Race Condition Fix** - Refactored the Shopify orders/create Edge Function to aggregate identical line items organically, and implemented a strict UNIQUE(order_id, storefront_sku) constraint to the PostgreSQL sales_ledger to guarantee mathematical parity during simultaneous webhook triggers. [🤖 Gemini 3.1 Pro] [🧠 20k / 20k] [💸 .05 / .05]

### Target: `main`
**Epic: Task Engine Routing Bugs**
*(Shipped v.2026.05.17.2248 — 2026-05-17)*
- [🚀] `fix/task-modal-routing` : **Fix Task Modal Inbox Routing** - When using CTRL+K to open the global task modal, clicking the "go to inbox and create new task" button fails to route the user, while the "manage tags" button routes correctly. Needs DOM routing repair. [🤖 Gemini] [🧠 4.5k / 5k] [💸 $0.01 / $0.02]

### Target: `main`
**Epic: Task Engine Project Section Colors**
*(Shipped v1.0.43 — 2026-05-18)*
- [🚀] `feat/task-engine-project-section-colors` : **Task Engine Project Section Colors** - Update the task engine UI so that when viewing a project, the sections are the same color as the color picked for that project. [🤖 Gemini 3.1 Pro (High)] [🧠 4k / 5k] [💸 $0.01 / $0.02]

### Target: `main`
**Epic: Recommission Avatar Engine**
*(Completed — 2026-05-22)*
- [🚀] `feat/unavatar-supabase-sync` : **Recommission Avatar Engine** - Re-enable the Avatar Migration Engine to fetch missing skater avatars from unavatar.io, permanently upload the image blob to Supabase Storage, and update the DB URL to completely remove external API reliance. [🤖 Antigravity] [🧠 4k / 5k] [💸 $0.01 / $0.02]

### Target: `main`
**Epic: Socialz Cards Flex & Scaling Fix**
*(Shipped v1.1.2 — 2026-05-24)*
- [🚀] style/socialz-cards-flex-scaling : **Socialz Cards Flex & Scaling Fix** - Fix the issue where the Socialz tab cards do not flex or scale correctly (the right side gets chopped off) when scaled down before snapping to 2 cards. [🤖 Antigravity] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: SOP Editor Checklist Photo Bug**
*(Archived — 2026-05-28)*
- [🚀] bug/sop-editor-photo-checklist : **SOP Editor Checklist Photo & Add Step Fixes** - Fix the photo button on the checklist side of all SOP editors, resolve the broken bottom "+ ADD PROCEDURE STEP" button ReferenceError/TypeError regressions, and ensure step rows save successfully even with empty rich text instructions if media attachments exist. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `bug/labelz-dropdown-categorization`
**Epic: Custom Label Dropdown Categorization**
*(Archived — 2026-05-28)*
- [🚀] `bug/labelz-dropdown-categorization` : **Custom Label Dropdown Categorization** - Refactor populateDropdowns() in index.html to group custom labels (is_label: true) under a dedicated 'Custom Labels' optgroup rather than falling through to Retail Products, and add them to secondary dropdowns like batch builds and aliases. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `feat/stockz-raw-inventory-upgrades`
**Epic: STOCKZ Raw Inventory Grid Upgrades**
*(Shipped v1.3.3 — 2026-05-31)*
- [🚀] `feat/stockz-raw-inventory-upgrades` : **STOCKZ Raw Inventory Grid Upgrades** - Implement global search, inline column-level filtering, focus-range preservation, and a Neogleamz Product column mapping for the Raw Inventory grid. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `main`
**Epic: Escape Double Quotes in DOM Interpolation**
*(Archived — 2026-06-02)*
- [🚀] `fix/recipe-quotes` : **Escape Double Quotes in DOM Interpolation** - Fix the UI breaking bug when rendering product names with double quotes in the Recipez pane.
- [🚀] `debt/eslint-warnings-sweep-2` : Resolve the 13 ESLint warnings across packerz, production-module, and system-realtime-sync to achieve a completely silent terminal.

### Target: `main`
**Epic: Barcode Engine Hardening**
*(Archived — 2026-06-02)*
- [🚀] `fix/cycle-count-camera` : **Dynamic WebRTC Scan Bounds** - Refactor the HTML5-QRCode instantiation parameters inside Inventory and Packerz modules to dynamically calculate the `qrbox` targeting matrix based on active viewport scale, preventing catastrophic scanner dropouts on mobile screens. (Plan: [docs/plans/fix/cycle-count-camera.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/fix/cycle-count-camera.md))

### Target: `main`
**Epic: Packerz Assembly Verification Modal**
*(Archived — 2026-06-02)*
- [🚀] feat/packerz-assembly-modal : **Packerz Assembly Modal** - Replace native confirm dialog with rich Vanilla JS verification modal. (Plan: [docs/plans/packerz_assembly_modal.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/packerz_assembly_modal.md))
- [🚀] `feat/velocity-filters` : Add filters to slice and analyze velocity by day, week, and month.
- [🚀] `feat/sandbox-manipulation` : Enable "sandbox" manipulation where users can overwrite sold amounts to forecast hypothetical demand spikes, while strictly retaining the raw real sold velocity data unharmed.

### Target: `epic/cfo-waterfall`
*(Shipped Pre-v1.0.21)*
- [🚀] `feat/cfo-waterfall-chart` : In `ceo-module.js` (Chart.js block), build a Waterfall Chart.
- [🚀] `feat/cfo-waterfall-mapping` : Map Gross Sales → minus COGS → minus Gateway Fees (Shopify takes 2.9% + 30c) → minus Shipping Costs → minus Social Ads.

### Target: `epic/agentic-skills-evaluation`
*(Shipped Pre-v1.0.21)*
- [🚀] `chore/audit-to-skills` : Go back through all .md files and decide if any need to be migrated to `.agents/skills/`.
- [🚀] `feat/frontend-skills` : Investigate and create new .md skill files specifically tailored to a desktop-first browser-based HTML/JS application environment.

### Target: `epic/system-dependency-audit`
- [🚀] `chore/parse-dependencies` : Scan all 41 rule/workflow/skill `.md` files for references to uncreated files or folders (e.g., Cross-Reference TXTs, Master References).
- [🚀] `feat/bootstrap-missing-files` : Create the missing dependencies with as much actual payload data as expected (DB schemas, button UI tokens, etc.) to securely strap the agent to the current app state.

### Target: `epic/legacy-data-migration`
- [🚀] `chore/git-history-scan` : Search git history to recover contents of `ui_dev_stds.md` and `roadmap.md`.
- [🚀] `feat/legacy-data-integration` : Integrate recovered UI tokens into `tools/SK8Lytz_App_Master_Reference.md` and migrate roadmap ideas into `tools/SK8Lytz_Bucket_List.md`.

### Target: `epic/redundant-tools-cleanup`
- [🚀] `chore/audit-agents-tools` : Inspect `.agents/tools/` for outdated duplicates.
- [🚀] `feat/consolidate-tools` : Compare files with root `tools/` directory to resolve data divergence, delete the redundant folder, and update pointers.

### Target: `main`
*(Epic: Master Reference Compliance Audit)*
- [🚀] `chore/master-reference-compliance` : Do a complete pass of the entire running application (all modules, modals, and pages) and audit them against every rule defined in `tools/SK8Lytz_App_Master_Reference.md` — flag every divergence, document them, and produce a prioritized fix list.

### Target: `main`
*(Epic: Competitive Feature Benchmarking)*
- [🚀] `research/competitive-analysis` : Research industry-leading inventory, manufacturing, and DTC ops platforms (e.g. Cin7, Shopify, Fishbowl, inFlow, Katana MRP) — map their key features against our current STOCKPILEZ/MAKERZ/REVENUEZ capabilities and produce a prioritized list of ideas we could implement to meaningfully improve the platform.

### Target: `main`
*(Epic: Sitewide Security Audit)*
- [🚀] `chore/security-audit` : Full sitewide security audit — review Supabase RLS policies on all active tables, verify no secrets or keys are exposed client-side, audit all user-input paths for injection risks, confirm auth gate integrity, and check the public GitHub repo for any accidentally committed sensitive data.

### Target: `main`
*(Epic: Supabase CLI Repair)*
- [🚀] `chore/supabase-cli-repair` : Repair the local Supabase migration history tracking to re-sync `npx supabase db push` functionality with the remote database without destroying data, resolving the "Remote migration versions not found" tracked mismatches.

### Target: `main`
*(Epic: Sitewide Performance Optimization)*
- [🚀] `perf/global-performance-audit` : Perform a core-level performance audit and implement optimizations (e.g. DOM update batching, lazy-loading heavy modules, optimizing Supabase query counts) to ensure the webapp stays running as fast as possible.

### Target: `main`
*(Epic: Sitewide Button UI & Mobile Responsiveness)*
- [🚀] `style/global-button-spacing-mobile` : Review and refactor global button spacing on all pages and modals to ensure visual balance, utilizing flexible and dynamic CSS styling so buttons adapt perfectly for mobile environments.

### Target: `epic/agentic-workflow-tooling`
*(Epic: Agentic Workflow Tooling & QA Automation)*
- [🚀] `chore/prettier-eslint-initialization` : Setup a strict `.prettierrc` and `.eslintrc.json` in the root optimized for Vanilla ES6+ Javascript. Add NPM scrips `lint` and `format` so the AI can algorithmically sanitize the codebase and catch syntax errors pre-execution.
- [🚀] `feat/strict-jsdoc-typing` : Do a systematic pass over the core database sync modules (`sales-module.js`, `inventory-module.js`) and inject strict JSDoc typing (`/** @type {...} */`) for core data structures to mathematically prevent AI hallucination of payload shapes.
- [🚀] `feat/automated-test-suite` : Initialize a lightweight, native JavaScript automated testing suite (e.g. Jest or Playwright) that runs against the local `.js` algorithms. Provide the AI with an `npm test` script to autonomously verify complex math (like CFO waterfall algorithms) without bothering the user for manual QA.

### Target: `main`
*(Epic: Agentic Hygiene & Workflow Refactoring)*
- [🚀] `chore/agentic-rule-refactor` : Identified and repaired 5 core logical paradoxes across the agent environment. Granted `main` branch exemptions for `/release` and `/wind_down` tagging; normalized the 8-point pixel grid system to `clamp()` scaling via `modern-ui-ux.md`; fully exempted Bucket Lists and Master References from the 24/7 continuous micro-commit stream to enable graceful batch syncing; restricted the Boy Scout rule to explicit `feat/` cycles to isolate bug deployments; and officially excised the redundant `/idea_intake` workflow.

### Target: `epic/revenuez-fulfillment-expansion`
*(Epic: Revenuez Fulfillment & Cost Tracking)*
- [🚀] `feat/revenuez-fulfillment-expansion` : Intercept Shopify webhooks (orders/updated and fulfillments/create) and execute GraphQL fetches to extract tracking numbers, carriers, and exact label costs. Update the Supabase `sales_ledger` schema and modify the Revenuez UI data grid to surface this operational data directly with clickable tracking links and high-cost warnings. [🤖 AI Model] [🧠 40k / 25k] [💸 $0.15 / $0.08]

### Target: `epic/historical-data-sync`
*(Epic: Shopify Historical Backfill Engine)*
*(Shipped v1.0.30 — 2026-05-07)*
- [🚀] `feat/historical-shopify-backfill` : Architect a historical data sync engine using Shopify Custom Dev App (Admin API) to securely extract past operational data (tracking numbers, exact label costs, and carrier details) without fragile screen scraping, integrating it idempotently into the Supabase `sales_ledger`. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]
- [🚀] `feat/billing-csv-importer` : Build a frontend CSV importer on the CEO dashboard to ingest manual Shopify Billing exports (Billing -> Charges -> Shipping fees) and automatically match label costs to historical orders in the `sales_ledger`. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]
- [🚀] `feat/shopify-tag-parser` : Develop a forward-looking Webhook/Sync module to automatically extract "order type" and "shipping label cost" directly from Shopify Order Tags as they are generated, eliminating the need for future manual CSV imports. [🤖 Gemini 3.1 Pro] [🧠 15k / 25k] [💸 $0.05 / $0.08]
- [🚀] `fix/shopify-webhook-missing-data` : The active Shopify App/Webhook pipeline is missing critical data columns compared to the legacy CSV importer. Missing data includes PII hashes (`customer_email_hash`, `shipping_name_hash`), `fulfillment_status`, and `financial_status`. Must audit the Edge Function deployment versus local code, deploy the fix, and establish a backfill mechanism for missing historical data. [🤖 AI Model] [🧠 30k / 15k] [💸 $0.10 / $0.05]

### Target: `main`
*(Epic: UI Enhancements)*
*(Shipped v1.0.21 — 2026-04-29)*
- [🚀] `feat/salez-card-30d-metrics` : Change the SALEZ hub card to remove 'Unmapped Etsy' and 'Unmapped Shopify', replacing them with 'Orders (30D)' and 'Actual Net (30D)'. [🤖 AI Model] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
*(Epic: Orderz Financial Visibility)*
- [🚀] `feat/actual-net-modal` : Build an "Actual Net" button in Orderz that launches a new modal displaying the full mathematical breakdown per order (COGS, Shipping, Taxes, Fees, Net). The modal must support expanding/collapsing line items, sorting, and live searching. [🤖 AI Model] [🧠 TBD / 10k] [💸 TBD / $0.05]

### Target: `main`
*(Epic: Shopify Flow Automation)*
*(Shipped v1.0.22 — 2026-04-29)*
- [🚀] `research/shopify-flow-auto-tag` : Investigate building a Shopify Flow that automatically tags orders with the `Label: <price>` format when a shipping label is purchased or printed, feeding natively into the webhook parser. (Finding: Impossible, relying on CSV) [🤖 Gemini 3.1 Pro] [🧠 10k / 5k] [💸 $0.03 / $0.02]

### Target: `main`
*(Epic: The Task Engine)*
*(Shipped v1.0.24 — 2026-05-02)*
- [🚀] `feat/task-engine-p1` : **Phase 1 (Multi-User Identity)** - Integrated Supabase Auth for Chris, Andy, and Tyson, and natively built the identity capture logic and UI header rendering. *(Shipped in v.2026.05.02.2013)*
- [🚀] `feat/task-engine-p2` : **Phase 2 (Database Schema)** - Execute SQL migrations for `taskz`, `cyclez`, `task_templates`, and `task_activity` tables. [🤖 Gemini 3.1 Pro] [🧠 20k / 10k] [💸 $0.05 / $0.02]

**Epic: Architecture Polish (Tier 3)**
*(Generated by `/legacy_audit` — 2026-05-03)*
- [🚀] `refactor/absolute-position-purge` : **Purge position:absolute from JS Templates** - Replace inline `position: absolute` styles in 7 modules (task-engine, system-tools, socialz, scraper, production, packerz, inventory) with flex-based CSS class alternatives. [🤖 AI Model] [🧠 45k / 15k] [💸 $0.15 / $0.05]
- [🚀] `chore/orphan-script-cleanup` : **Relocate Orphan Root Scripts** - Move 6 loose utility scripts (check_openapi.js, check_schema.js, check_ids.js, test-fetchall.js, test-supabase.js, test.js) from the project root into `tools/` or `scripts/` directories. [🤖 AI Model] [🧠 8k / 3k] [💸 $0.03 / $0.01]

### Target: `main`
*(Epic: Orderz Sandbox & Financial Logic Verification)*
*(Shipped v1.0.30 - 1.0.31 — 2026-05-07)*
- [🚀] `fix/orderz-math-parity-audit` : **Orderz Mathematical Parity Audit** - Centralized authoritative math into `neogleamz-engine.js` and verified parity across modules via `Math_Validator.js`.
- [🚀] `chore/unify-math-engine` : **Strict Mathematical Unification Mandate** - Eradicated local math engines in `sales-module.js` and `analytics-module.js`.
- [🚀] `feat/sandbox-nomenclature-audit` : **Sandbox UI Transformation Audit** - Refactored the Sandbox UI into a strict 4-Tier matrix mapping literal DB schema columns to their CSV origin headers. Eliminated "ghost value" data stripping bugs to accurately map raw shipping metrics, successfully restoring exact conditional pass logic for complex exchanges.
- [🚀] `style/sandbox-typography-spacing` : **Sandbox UI Typography & Layout Refactor** - Applied a uniform sizing structure to the numbers in the raw database snapshot and CSV row to improve readability, and shrank the vertical height of the main header to reclaim screen space.
- [🚀] `feat/live-staging-diff-highlighting` : **Live Staging DB Diff Highlighting** - Implement visual highlighting in the CSV Live Staging Sandbox for fields/totals that differ from existing database records.

### Target: `feat/editz-bulk-edit-modal`
*(Epic: EDITZ Bulk Edit System)*
*(Shipped v1.0.32 — 2026-05-16)*
- [🚀] `feat/editz-bulk-edit-modal` : **EDITZ Bulk Edit Modal** - Create a "Bulk Edit" button in the EDITZ tab that opens a fullscreen modal, letting the user search and mass edit all items. It should function like the sandbox staging environments for imports in NEXUZ, allowing the user to view and verify all changes before committing and approving the final upload. [🤖 AI Model] [🧠 4k / 20k] [💸 $0.02 / $0.05]

### Target: `main`
**Epic: Maintenance & Debt Sweep (May 17)**
*(Shipped v1.0.39 — 2026-05-17)*
- [🚀] `debt/orphan-scripts` : Clean up orphaned utility scripts and tests (Python scripts in `tools/`, `test-dompurify.js` in root, `test_supabase.js` and `Whydidthishappen.md` in `tools/`). Relocate or purge them to maintain project hygiene. [🤖 Gemini 3.1 Pro] [🧠 4k / 5k] [💸 $0.01 / $0.02]
- [🚀] `debt/npm-update` : Execute `npm update` to safely bump `dompurify`, `eslint`, `jest`, and `supabase` to their latest patch/minor versions. [🤖 Gemini 3.1 Pro] [🧠 3k / 3k] [💸 $0.01 / $0.01]



**Epic: SOP Media & Print Enhancements**
*(Shipped v1.0.36 - 1.0.38 — 2026-05-17)*
- [🚀] `chore/root-structure-cleanup` : **Project Structure Cleanup & Organization** - Clean up and organize the whole project structure. Ensure that leftover/test files in the root are either deleted or moved to proper directories, and establish a clear folder structure for everything to prevent random files accumulating in the root. [🤖 AI Model] [🧠 5k / 5k] [💸 $0.02 / $0.02]
- [🚀] `feat/sop-camera-integration` : **WebRTC Camera Integration for SOPs** - Integrate the WebRTC camera functionality (currently used for cycle counts) into the SOP editor and active SOP worker views. Allow users to natively take physical photos of their work in progress, automatically upload the image assets to Supabase Storage, and inject the direct image link into the active SOP document/step. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]
- [🚀] `fix/sop-legacy-media-regression` : **SOP Legacy Media Regression** - Only the new photo functionality works; old documents, images, and videos in SOPs are broken. [🤖 AI Model] [🧠 10k / 10k] [💸 $0.05 / $0.05]
- [🚀] `feat/sop-direct-file-upload` : **SOP Direct File Upload** - Implement direct file uploading to Supabase Storage for both checklist items and rich text attachments. Also repair/replace the non-functional "MEDIA" button in the checklist to utilize this new upload flow. [🤖 AI Model] [🧠 15k / 15k] [💸 $0.06 / $0.06]
- [🚀] `feat/sop-print-formatting-options` : **SOP Print Formatting Options** - Replaced the static "Print SOP" button with a 3-mode print modal (Checklist / Rich Text / Full SOP). Applied proper print styling to checklists (`#Headers` → section headings, `> Subtexts` → styled callouts). Standardized all 4 SOP button bars (Master Production, Master Packerz, Inline Packerz, Inline Batchez) into compact responsive pill rows. Fixed Rich Text toolbar flex overflow — `rt-toolbar` now wraps gracefully, font-size select is clamped, PHOTO/UPLOAD/NEW URL row uses `flex-wrap:wrap`. Eliminated 2 duplicate `no-duplicate-case` ESLint errors in `system-event-delegator.js` via Boy Scout protocol. [🤖 Gemini 2.5 Pro] [🧠 ~180k / 15k] [💸 ~$0.54 / $0.05]

### Target: `main`
**Epic: Theme Engine Polish (May 17)**
*(Shipped v1.0.41 — 2026-05-17)*
- [🚀] `fix/light-dark-mode-button` : **Fix Light/Dark Mode Button & Tasks UI** - Removed duplicate toggleTheme function that broke the dark mode button, and restyled the Tasks button/badge to purple to distinguish from Logout red. [🤖 Gemini 3.1 Pro (High)] [🧠 6k / 5k] [💸 0.02 / $0.02]
### Target: `main`
**Epic: XSS Security Audit (May 17)**
*(Shipped v1.0.42 — 2026-05-17)*
- [🚀] `debt/xss-vulnerabilities` : **Unguarded innerHTML Assignments** - Wrapped all dynamic `error.message` injections in `index.html` with `window.safeHTML()` protocol to prevent XSS payloads. [🤖 Gemini 3.1 Pro] [🧠 8k / 5k] [💸 $0.03 / $0.02]

### Target: `main`
**Epic: Global ESLint Hardening**
*(Shipped v1.0.42 — 2026-05-17)*
- [🚀] `debt/eslint-sweep` : **Resolve Legacy no-undef Warnings** - Systematically audited and resolved the ~2,131 `no-undef` ESLint warnings globally across the Vanilla JS codebase to harden module architectures and enforce strict browser-sandbox scoping. [🤖 Gemini 3.1 Pro] [🧠 25k / 25k] [💸 $0.05 / $0.05]

### Target: `main`
**Epic: Webhook Idempotency & Race Condition Fix**
*(Shipped v1.0.40 — 2026-05-17)*
- [🚀] `fix/webhook-idempotency` : **Webhook Idempotency Race Condition Fix** - Refactored the Shopify orders/create Edge Function to aggregate identical line items organically, and implemented a strict UNIQUE(order_id, storefront_sku) constraint to the PostgreSQL sales_ledger to guarantee mathematical parity during simultaneous webhook triggers. [🤖 Gemini 3.1 Pro] [🧠 20k / 20k] [💸 .05 / .05]

### Target: `main`
**Epic: Task Engine Routing Bugs**
*(Shipped v.2026.05.17.2248 — 2026-05-17)*
- [🚀] `fix/task-modal-routing` : **Fix Task Modal Inbox Routing** - When using CTRL+K to open the global task modal, clicking the "go to inbox and create new task" button fails to route the user, while the "manage tags" button routes correctly. Needs DOM routing repair. [🤖 Gemini] [🧠 4.5k / 5k] [💸 $0.01 / $0.02]

### Target: `main`
**Epic: Task Engine Project Section Colors**
*(Shipped v1.0.43 — 2026-05-18)*
- [🚀] `feat/task-engine-project-section-colors` : **Task Engine Project Section Colors** - Update the task engine UI so that when viewing a project, the sections are the same color as the color picked for that project. [🤖 Gemini 3.1 Pro (High)] [🧠 4k / 5k] [💸 $0.01 / $0.02]

### Target: `main`
**Epic: Recommission Avatar Engine**
*(Completed — 2026-05-22)*
- [🚀] `feat/unavatar-supabase-sync` : **Recommission Avatar Engine** - Re-enable the Avatar Migration Engine to fetch missing skater avatars from unavatar.io, permanently upload the image blob to Supabase Storage, and update the DB URL to completely remove external API reliance. [🤖 Antigravity] [🧠 4k / 5k] [💸 $0.01 / $0.02]

### Target: `main`
**Epic: Socialz Cards Flex & Scaling Fix**
*(Shipped v1.1.2 — 2026-05-24)*
- [🚀] style/socialz-cards-flex-scaling : **Socialz Cards Flex & Scaling Fix** - Fix the issue where the Socialz tab cards do not flex or scale correctly (the right side gets chopped off) when scaled down before snapping to 2 cards. [🤖 Antigravity] [🧠 TBD / 5k] [💸 TBD / $0.02]

### Target: `main`
**Epic: SOP Editor Checklist Photo Bug**
*(Archived — 2026-05-28)*
- [🚀] bug/sop-editor-photo-checklist : **SOP Editor Checklist Photo & Add Step Fixes** - Fix the photo button on the checklist side of all SOP editors, resolve the broken bottom "+ ADD PROCEDURE STEP" button ReferenceError/TypeError regressions, and ensure step rows save successfully even with empty rich text instructions if media attachments exist. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `bug/labelz-dropdown-categorization`
**Epic: Custom Label Dropdown Categorization**
*(Archived — 2026-05-28)*
- [🚀] `bug/labelz-dropdown-categorization` : **Custom Label Dropdown Categorization** - Refactor populateDropdowns() in index.html to group custom labels (is_label: true) under a dedicated 'Custom Labels' optgroup rather than falling through to Retail Products, and add them to secondary dropdowns like batch builds and aliases. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `feat/stockz-raw-inventory-upgrades`
**Epic: STOCKZ Raw Inventory Grid Upgrades**
*(Shipped v1.3.3 — 2026-05-31)*
- [🚀] `feat/stockz-raw-inventory-upgrades` : **STOCKZ Raw Inventory Grid Upgrades** - Implement global search, inline column-level filtering, focus-range preservation, and a Neogleamz Product column mapping for the Raw Inventory grid. [🤖 Antigravity] [🟢 COMPLETE] [✅ Passed]

### Target: `main`
**Epic: Escape Double Quotes in DOM Interpolation**
*(Archived — 2026-06-02)*
- [🚀] `fix/recipe-quotes` : **Escape Double Quotes in DOM Interpolation** - Fix the UI breaking bug when rendering product names with double quotes in the Recipez pane.
- [🚀] `debt/eslint-warnings-sweep-2` : Resolve the 13 ESLint warnings across packerz, production-module, and system-realtime-sync to achieve a completely silent terminal.

### Target: `main`
**Epic: Barcode Engine Hardening**
*(Archived — 2026-06-02)*
- [🚀] `fix/cycle-count-camera` : **Dynamic WebRTC Scan Bounds** - Refactor the HTML5-QRCode instantiation parameters inside Inventory and Packerz modules to dynamically calculate the `qrbox` targeting matrix based on active viewport scale, preventing catastrophic scanner dropouts on mobile screens. (Plan: [docs/plans/fix/cycle-count-camera.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/fix/cycle-count-camera.md))

### Target: `main`
**Epic: Packerz Assembly Verification Modal**
*(Archived — 2026-06-02)*
- [🚀] feat/packerz-assembly-modal : **Packerz Assembly Modal** - Replace native confirm dialog with rich Vanilla JS verification modal. (Plan: [docs/plans/packerz_assembly_modal.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/packerz_assembly_modal.md))

### Target: `main`
**Epic: Shopify Exchange & Return Reconciliation**
*(Archived — 2026-06-30)*
- [🚀] `fix/shopify-exchange-reconciliation` : **Shopify Exchange & Return Reconciliation** - Resolve the double-counting of quantities and revenue on Shopify exchanges and returns. Ensure returned line items subtract their refunded quantities at the database webhook level and CSV import level. (Plan: [shopify_exchange_reconciliation.md](file:///d:/GitHub/neogleamz.github.io/docs/plans/shopify_exchange_reconciliation.md))

### Target: `main`
**Epic: Mobile Bridge & Print Report Stored-XSS Remediation (branches `fix/remote-scanner-history-xss`, `fix/print-reorder-report-document-write-xss`)**
*(Archived — 2026-07-21)*
*Two sibling Critical stored-XSS fixes surfaced in sequence during `fix/cc-mobile-bridge-sync-bugs`'s pre-task security scout and `fix/remote-scanner-history-xss`'s own post-implementation validation sweep — 2026-07-20.*

#### 🔴 P0 — Critical (Blockers & Hotfixes)
- [🚀] `fix/remote-scanner-history-xss` : **Stored XSS — Mobile Bridge History Broadcast** - Critical stored-XSS vulnerability discovered 2026-07-20 during `fix/cc-mobile-bridge-sync-bugs`'s pre-task security scout. `tools/remote-scanner.html:1123`'s `PC_HISTORY_UPDATE` broadcast handler does `histContainer.innerHTML = payload.html;` with zero sanitization, and this file loads no `window.safeHTML`/DOMPurify at all. The raw, unsanitized `payload.html` is sent from `assets/js/inventory-module.js:2778` (`window.refreshStockzAuditHistory`) — which broadcasts the *un-sanitized* version of a string (`h`) that embeds unescaped operator-typed `notes`, `reason_code`, `operator_email`, and item display name, even though the PC's own local render of that same string (line 2773) IS correctly wrapped in `window.safeHTML(...)`; the safe version simply never leaves the PC. **Reachable today:** any operator who enters a malicious `<script>`/`<img onerror>` payload into a stock-audit note field, then anyone who opens the phone bridge's History tab while connected, executes it in their mobile session. Fix needs both sides: (a) send the already-sanitized string instead of the raw `h` at inventory-module.js:2778, and (b) get a sanitizer into `tools/remote-scanner.html` (currently has none) before assigning to `innerHTML` at line 1123, as defense-in-depth — don't rely on the sender alone. **Bonus tooling gap, worth fixing in the same task:** `scripts/xss-audit.js`'s `collectFiles()` only scans `index.html` + `assets/js/*.js` — it never scans `tools/*.html` at all, so this whole file family (including `tools/remote-capture.html`) has been invisible to every prior XSS audit; extend the scanner's file glob as part of this task so this class of bug can't hide again. Two lower-priority, currently-dormant sibling findings in the same file also surfaced during the same scout pass (not wired live today, don't fix unless convenient while already in this file): `populateItemsFromCache()` (remote-scanner.html:1064, unguarded, gated behind a `catalogCache` field the PC never sends) and `PC_STOCK_UPDATE`'s `gridHtml`/`alertBadgeHtml` handlers (remote-scanner.html:1081/1105, unguarded but currently fed only static/numeric content). *Done — fixed on both sides: send-side (`inventory-module.js`) now sanitizes once and reuses the result for both the local render and the broadcast payload, so they can never drift apart again; receive-side (`tools/remote-scanner.html`, which had zero sanitizer infra) got a new DOMPurify CDN tag (byte-identical to `index.html`'s existing tag/SRI hash) plus a local `window.safeHTML` shim, and sanitizes on receipt too as defense-in-depth — Realtime broadcast channels aren't RLS-scoped, so trusting the sender alone isn't sufficient. Also closed the 2 dormant siblings plus a 3rd, previously-undocumented sink found during planning (`tools/remote-capture.html:722`, a thumbnail-card builder) — all 3 rebuilt via native DOM construction rather than just wrapped, fully eliminating those sinks. Extended `scripts/xss-audit.js` to scan `tools/*.html` for the first time (previously invisible to every prior audit — exactly how this bug hid); a pre-existing, non-exploitable 15-finding inline-handler backlog in those files is demoted to advisory-only via a new `ADVISORY_ONLY_PREFIXES` tier so it doesn't retroactively break the blocking gate, while `index.html`/`assets/js/*.js`'s existing zero-violations blocking guarantee stays fully intact (confirmed: blocking-mode run exits 0). Live exploit reproduced on `main` first (real `<img onerror>` payload firing on the phone's screen) and confirmed blocked post-fix, per the manual testing guide. Post-implementation XSS validator's full-sink sweep surfaced one more pre-existing, unrelated Critical finding (`printReorderReport`'s unguarded `document.write`) — logged separately below as `fix/print-reorder-report-document-write-xss`, not fixed in this task's diff. Verified: 0 CRITICAL XSS violations (1 CRITICAL + the unscanned CVE itself before this fix → 0 after), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/fix-remote-scanner-history-xss-1.md](../docs/plans/fix-remote-scanner-history-xss-1.md)) [Files: assets/js/inventory-module.js, tools/remote-scanner.html, tools/remote-capture.html, scripts/xss-audit.js]
- [🚀] `fix/print-reorder-report-document-write-xss` : **Unsanitized document.write — Supply Chain Deficits Print Report** - Critical stored-XSS discovered 2026-07-20 by the `fix/remote-scanner-history-xss` post-implementation XSS validator during its full-sink sweep (re-confirming a finding first spotted, but never given its own ledger line, during `fix/cc-mobile-bridge-sync-bugs`'s pre-task security scout). `assets/js/inventory-module.js:1059`, inside `window.printReorderReport` (the unrelated "Supply Chain Deficits" print report — starts ~line 887), does `win.document.write(html)` where `html` is assembled via unescaped `${...}` interpolation of `catalogCache`/`productsDB`-sourced item names and specs (e.g. `${d.n}`, `${c.itemName}`, `${x.sp}`) with **zero `DOMPurify.sanitize()` call anywhere in the path** — matches CLAUDE.md's explicitly banned `document.write` pattern verbatim. Present on `main` today, unrelated to and untouched by either of the two `fix/*-xss` branches that discovered it. **Also invisible to `scripts/xss-audit.js`** for the same bare-variable blind-spot reason documented in `fix/remote-scanner-history-xss`'s plan (`hasDynamic()` only recognizes same-line `${...}` template interpolation, and this call site's `html` variable is built up over many prior lines, not inline at the `document.write(html)` call itself) — a second, independent confirmation of that scanner limitation. Fix: `DOMPurify.sanitize(html)` on the assembled string before `win.document.write(...)`, matching the pattern already used correctly elsewhere in the app's print-window code paths (per the archived `debt/security` epic's "Moderate — Unguarded Print Window document.write" precedent). *Done — one-line fix (`const safe = DOMPurify.sanitize(html); win.document.write(safe);`), directly mirroring 3 already-correct sibling call sites in `production-module.js`/`packerz-module.js`/`print-module.js`. **Confirmed regression, not virgin code:** the archived `debt/security` epic (2026-07-01) named this exact function by line range as one of 5 sibling fixes and tagged it `[🚀]`/released — live-code cross-check of all 5 today shows 4 are still genuinely correct, only this one lost its `DOMPurify.sanitize()` call at some point after being marked done. **Process lesson:** an archived `[🚀]` completion tag does not guarantee the fix is still present in the file weeks/months later — worth a live re-grep spot-check of archived security fixes during periodic `/health_check` runs, not just trusting the tag at merge time. **Bundled a second instance discovered during planning (user-approved mid-review):** `assets/js/kpi-reports-module.js`'s `window.printKPIReport` had the identical unguarded pattern in a completely different file/button, never previously documented anywhere — fixed with the same pattern. That second sink is currently mitigated by an upstream `window.safeHTML` gate in `openKPIReport` before content ever reaches it (confirmed during manual verification: the natural DB-field exploit route is a false negative for this specific sink), so this fix is defense-in-depth against any future code path that populates `#kpiReportContent` without going through that gate, not a currently-reachable exploit via normal use — still correctly fixed regardless, per the same "trust the sender alone is not sufficient" reasoning used in the sibling `fix/remote-scanner-history-xss` task. Verified: 0 new XSS violations (scanner structurally blind to this bug class in both files — confirmed via manual exploit reproduction, not scanner exit code alone), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/fix-print-reorder-report-document-write-xss-1.md](../docs/plans/fix-print-reorder-report-document-write-xss-1.md)) [Files: assets/js/inventory-module.js, assets/js/kpi-reports-module.js]

### Target: `main`
**Epic: cc* Mobile Bridge — Silent Sync & Status Bugs**
*(Archived — 2026-07-21)*
*Discovered during `debt/nomenclature-remediation` Batch 9's nomenclature trace, elevated to P1 per explicit user direction on 2026-07-20 — Findings 3/4 represented a silent data-loss path in an actively-used inventory-counting workflow.*

#### 🟠 P1 — Active Epics
- [🚀] `fix/cc-mobile-bridge-sync-bugs` : **cc* Mobile Bridge — Silent Sync & Status Bugs** - 5 real, live bugs in the shipped phone-QR-scan bridge feature (STOCKPILEZ → STOCKZ → open any item's audit → `stockzAuditModal` → 📷 SCAN PORTAL → 📱 Smartphone Link), discovered during `debt/nomenclature-remediation` Batch 9's nomenclature trace and deliberately not fixed there (out of that batch's scope, matching the `fix/regex-playground-preset-bugs` precedent of logging live bugs found mid-sweep as their own task). **Finding 1 (MEDIUM):** the scanner connection-status dot (`stockzAuditScannerStatusIndicator`, index.html:6598) never turns green after a real phone connects — the only code that ever attempted this targets ghost id `ccScannerStatusIndicator` (inventory-module.js MOBILE_CONNECT handler), which has zero producer. **Finding 2 (LOW-MEDIUM):** the QR code doesn't auto-hide and the live preview doesn't auto-show the instant the phone connects — same ghost-id pattern (`ccScannerQRContainer`/`ccRemotePreviewScreenContainer`); the real modern siblings (`stockzAuditMobileQRContainer`/`stockzAuditMobilePreviewContainer`) are only ever toggled by the `MOBILE_PREVIEW_MODE_CHANGED` handler, which fires solely on a manual phone-side route-button tap, never automatically on connect. **Finding 3 (HIGH):** the phone's manual "Choose Item Natively" dropdown is always empty — the PC's `ITEM_DIRECTORY` broadcast reads ghost id `ccMngrItemSelect` so it always sends an empty list, AND the phone's own cache-based fallback (`populateItemsFromCache()`) is separately broken because the PC's `SESSION_TRANSFER` payload never includes the `catalogCache` field it's gated on. **Finding 4 (HIGH, silent data-loss risk):** phone-side manual item selection never syncs to the PC (`MOBILE_ITEM_SELECTED` handler reads the same ghost `ccMngrItemSelect` id) — if the operator picks a different item on the phone than what's active on the PC and submits a count, `MOBILE_SAVE_COUNT`'s `payload.value === window.currentAuditItemKey` save-guard silently fails with zero toast/error on either device; the count is just lost. **Finding 5 (MEDIUM, product decision needed, do not resolve unilaterally):** the PC-side 3-way preview-routing selector (`pcRoutePhone`/`pcRoutePC`/`pcRouteBoth`/`pcRouteBar`) and its handler `updateCCRouteUI()` are a confirmed 100%-dead function body (guard always trips, zero surviving markup) called from 2 live sites — ambiguous whether intentionally retired (superseded by the simpler 2-way `stockzAuditCameraRoute_pc`/`_phone` toggle that exists today) or a lost-but-still-desired feature per the original `docs/plans/feat-cycle-count-dual-preview.md` design doc; needs explicit product sign-off before deleting or restoring. Full evidence, exact reproduction steps, and minimal-fix pointers for all 5 in `docs/plans/debt-nomenclature-remediation-9.md` §4. ⚠️ Elevated to P1 (above P3/backlog) per explicit user direction on 2026-07-20 — Findings 3/4 represent a silent data-loss path in an actively-used inventory-counting workflow. *Done — fixed Findings 1-4 as one-line `getElementById` target corrections plus one call-site routing fix (`MOBILE_ITEM_SELECTED` now calls `window.selectStockzAuditItem(payload.value)` instead of a bare `.value=` assignment, correctly updating `window.currentAuditItemKey` and closing the silent save-loss bug). Finding 5: user chose "delete wholesale" over "restore" — removed `updateCCRouteUI()` and its 2 call sites entirely, keeping `let currentPreviewMode` since Finding 2's fix and the still-live `MOBILE_PREVIEW_MODE_CHANGED` handler both independently need it. Pre-task security scout surfaced a separate Critical stored-XSS (unrelated to these 5 findings) in the same bridge feature — logged as `fix/remote-scanner-history-xss` above per user decision, not fixed in this task's diff. Bonus nomenclature side effect: N1_GHOST_ID 13→2 codebase-wide (Finding 5's wholesale deletion swept up 6 more ghost reads beyond the 5 directly targeted; not this task's objective, reported for the sibling `debt/nomenclature-remediation` epic's bookkeeping). Verified: 0 XSS violations (before=0/after=0), 59/59 tests, 0 lint errors/warnings.* (Plan: [docs/plans/fix-cc-mobile-bridge-sync-bugs-1.md](../docs/plans/fix-cc-mobile-bridge-sync-bugs-1.md)) [Files: assets/js/inventory-module.js]

