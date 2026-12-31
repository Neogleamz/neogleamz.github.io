# SK8Lytz Application Changelog

## [1.7.8] - 2026-12-31

### ✨ Features & Bug Fixes
- `feat/profit-forensicz-phase-3` (pass 5 in `b387b42`, task complete) : **PROFIT FORENSICZ Phase 3** — New SAVED VIEWS panel in the PROFIT FORENSICZ dialog (REVENUEZ → STATZ → any KPI row; "Saved views" button next to "Compare periods"): name the current date range, search, Red Flag, sort, group-by and lens, press Save view, and bring the same screen back later with Apply (Delete removes a view). Views stay in this browser only (up to 20, names up to 40 characters, the same name replaces), the drill-in row is not saved, presets such as 30 days stay relative to the day you apply them, and nothing is applied automatically when the dialog opens; applying a view never changes the lens and sort the dialog opens with. Red Close, Escape and clear Empty / Error states. Profit numbers are unchanged (live replay: 0 orders moved). No database change. This completes Phase 3 (header table, header-based profit math, tax by state, period comparison and saved views); the remaining per-line shipping item is its own task.

## [1.7.7] - 2026-12-31

### ✨ Features & Bug Fixes
- `feat/profit-forensicz-phase-3` (progress — pass 4 in `b53c179`) : **PROFIT FORENSICZ Phase 3** — New COMPARE PERIODS panel in the PROFIT FORENSICZ dialog (REVENUEZ → STATZ → any KPI row; "Compare periods" button next to the date-range buttons): compares the current period with the previous period or the same period last year, keeping the search, flags and group drill and moving only the dates. Nine rows (orders, units kept, gross revenue, fees, postage, COGS, net profit, net per unit, return on COGS) show this period, the compared period, the change and the change %, with both date windows printed in words, a red Close, Escape, and clear messages for All time, for searches that already pick dates (month:, date:, quarter: or a Month drill, including opening from a STATZ month bar) and for an empty compared window. The headline tiles and the comparison now share one formula; profit numbers are unchanged (live replay: 0 orders moved). No database change. The task stays open for Batch 5 (saved views).

## [1.7.6] - 2026-12-28

### ✨ Features & Bug Fixes
- `feat/profit-forensicz-phase-3` (progress — pass 3 in `dacb1bc`) : **PROFIT FORENSICZ Phase 3** — New TAX BY STATE panel in the PROFIT FORENSICZ dialog (REVENUEZ → STATZ → any KPI row; "Tax by state" button in the GROUP BY header): tax charged, tax refunded and net tax per ship-to state for the current range, search, flags and drill, with a footer that matches the Sales tax (pass-through) figure to the cent, a red Close, Escape, and Loading / Error (Try again) / Empty states. The database now works out each order's 2-letter ship-to state once (a stored, self-filling column), so the screen no longer guesses states from address text; orders without a US state show as "Unknown" (typed `state:unknown`, with `state:other` still accepted). The spreadsheet backup restore skips the new computed column. Profit numbers are unchanged (live replay: 0 orders moved).

## [1.7.5] - 2026-12-28

### ✨ Features & Bug Fixes
- `feat/profit-forensicz-phase-3` (progress — pass 2 in `c55f23e`) : **PROFIT FORENSICZ Phase 3** — The profit engine now takes each order's shipping, tax, refund and refunded tax from the per-order header table added in v1.7.4 (REVENUEZ → ORDERZ, STATZ and PROFIT FORENSICZ), instead of guessing from the largest value across the order's lines; the lines stay the fallback whenever a header is missing or out of date, and fully ignored orders still count zero. Proven before release: a replay of every order with the old and new engine moved 0 orders, and the STATZ and PROFIT FORENSICZ numbers are identical (Net Profit ,008.00). A background check compares every header with its lines and logs one count line. No database change and no webhook change. The task stays open for Batches 3 to 5 (tax by state, period comparison, saved views).

## [1.7.4] - 2026-12-28

### ✨ Features & Bug Fixes
- `feat/profit-forensicz-phase-3` (progress — pass 1 in `d12189e`) : **PROFIT FORENSICZ Phase 3** — New admin-only database table that keeps one row per order for shipping, tax, refunds and totals (filled for all 84 existing orders, checked to the cent against the sales ledger). The Shopify order webhook (now v60) and the CSV sales import keep it up to date. Nothing reads it yet, so no profit number changes; the next batch switches the profit math to it. Fix: NEXUZ → BRAINZ → **EXPORT BACKUP (XLSX)** works again — it had been stopping since 2026-12-26 on the short-lived phone link table, which is now skipped, and the backup now includes a Sales_Orders sheet. The task stays open for Batches 2 to 5 (header-based profit math, tax by state, period comparison, saved views).

## [1.7.3] - 2026-12-28

### ✨ Features & Bug Fixes
- `feat/profit-forensicz-phase-2` : **PROFIT FORENSICZ Phase 2** — Done (5 batches; pass 1 merged earlier in `48a0e5c`). In the PROFIT FORENSICZ dialog: search filters (`net:`, `fees:`, `type:`, `ch:`, `state:`, `month:` and more; bad pieces are shown and skipped), This/Last quarter and custom date ranges, GROUP BY Month/Product/Channel/Type/State with drill-in, and 4 more Red Flagz. REVENUEZ → ORDERZ **ACTUAL NET** now opens PROFIT FORENSICZ on Net Profit; the old Actual Net popup and the legacy Gross/Net KPI reports were retired. REVENUEZ → STATZ now shows a **Profit Bridge** card (the same 8 lines as the dialog, each clickable) and **monthly Gross vs Net bars** (click a month to open it), in a three-card row that fits one screen at 1080p and up; the pane card reads "Net Profit". The GROUP BY footer says "All groups (before drill-in)" while drilled in, a drilled group pushed into "All other" is cleared with a note, and the search warning says Copy summary still works. No profit numbers changed. Merged in `c851ded`.

## [1.7.2] - 2026-12-27

### ✨ Features & Bug Fixes
- `chore/pending-db-item` : **Pending Database Item** — Done. In MAKERZ → RECIPEZ, deleting a recipe that has sales history is now refused with "This recipe has sales history and can't be deleted." The window stays open and the recipe and its sales records are kept (before, the delete also removed the linked sales ledger rows). Recipes with no sales still delete as before. Create Recipe and the part-list saves after a delete now report a failure instead of looking successful. Merged in `bfa91d5`.

## [1.7.1] - 2026-12-27

### ✨ Features & Bug Fixes
- `fix/refund-amount-sync` : **Refund Amount Sync** — Done. Order #1063's $11.97 shipping refund was missing from the sales ledger (an old webhook rule, fixed on 2026-12-23, only recorded refunds on fully returned items); the row was repaired and its stored profit refreshed ($118.98 → $107.01; hub net $4,008.00). The webhook's refund rule is now covered by tests so it cannot silently regress (webhook v59, same behaviour). Merged in `06e3e15`.

## [1.7.0] - 2026-12-27

### ✨ Features & Bug Fixes
- `feat/profit-numbers-fix` : **Profit Numbers Fix** — Done (4 batches). Profit figures now use real Shopify processing fees: after the owner's backup, the real fee was copied onto 41 website orders and the exact refunded sales tax onto 6 refund rows, and stored profit was refreshed (hub net $4,019.97, gross ex-tax $6,355.21; five orders moved by a few cents to a few dollars). PROFIT FORENSICZ and ORDERZ now show "Actual" for those fees; 12 website orders with no fee to read and all marketplace orders stay "Estimated" from the dated rate table in the CHANNEL FEES card. The backfill script was rewritten to be safe to preview and re-run (preview by default, apply only the reviewed plan, undo files first). Merged in `aca8f36`.

## [1.6.14] - 2026-12-27

### ✨ Features & Bug Fixes
- `feat/profit-numbers-fix` (progress — pass 3 in `4bcfcd5`) : **Profit Numbers Fix** — The Shopify order webhook (now v58) no longer overwrites a real processing fee or any stored payout when an order is updated, stamps new orders as estimated, and stores the exact refunded sales tax Shopify reports. PROFIT FORENSICZ shows where each fee and refunded-tax figure came from (Actual, Channel report or Estimated; Exact or Estimated), and its "Actual inputs" count now includes orders with a real fee. In REVENUEZ → ORDERZ the always-empty "Actual Payout" column is now a "Fee basis" badge column, and order text with symbols displays exactly as stored. New CHANNEL FEES card in NEXUZ → SALEZ lists the dated fee rates per channel and adds new ones (rates are added, never edited). No profit number changes in this release. The task stays open for Batch 4 (real fee backfill).

## [1.6.13] - 2026-12-26

### ✨ Features & Bug Fixes
- `fix/hub-followups-2` : **Hub Follow-ups 2** — A 3D print job open in MAKERZ → LAYERZ now takes in changes from another signed-in session without losing your own clicks in progress (the same protection as work orders), a job deleted or archived elsewhere moves the selection to the next active job, and the Complete Bed Run and Finalize Print Job windows refuse to save ("This print job was changed in another window. Nothing was saved.") if their job is no longer selected. The cycle-count phone page now builds its stock tiles, adjustment history and reorder badge from plain values with its own labels and colours, and shows "No recent adjustments logged for this item." or an error line when there is no history. After updating, reload open Hub tabs and phone pages once. Merged in `6826a7b`.

## [1.6.12] - 2026-12-26

### ✨ Features & Bug Fixes
- `fix/hub-followups` : **Hub Follow-ups** — Done (2 batches). The cycle-count and SOP camera phone links are now checked by the server: the Hub registers each link before showing its QR code, links expire and are removed when the window closes, and a refused link shows "Could not start a secure link. Reload the Hub and try again." with no unchecked fallback. The camera phone page only follows Hub messages addressed to it, cycle counts sent from the phone are range-checked and must match a listed item, and the phone scanner now names the real reason when its camera cannot start (and tries again on a tab tap). After updating, reload open Hub tabs and scan a fresh QR code. Pass 2 in `637e184`.

## [1.6.11] - 2026-12-26

### ✨ Features & Bug Fixes
- `feat/profit-numbers-fix` (progress — pass 2 in `5ca4bd6`) : **Profit Numbers Fix** — Groundwork for real processing fees and exact refunded tax: the sales ledger can now store where a fee came from and the exact tax refunded, and a new admin-only dated fee-rate table (seeded with today's rates) lets the profit engine price fees by channel and sale date. Edits, alias fixes, Sandbox commits and the ledger BACKFILL never replace a real fee with an estimate; BACKFILL now refreshes older Refunded rows too; the XLSX backup includes the rate table and skips a listed table that does not exist yet. No profit number changes in this release. The task stays open for its remaining batches.

## [1.6.10] - 2026-12-26

### ✨ Features & Bug Fixes
- `feat/profit-numbers-fix` (progress — pass 1 in `b2e8483`) : **Profit Numbers Fix** — The profit calculator was corrected for five order shapes (owner answers 2026-12-26): refund-loss lines keep the money the customer paid and only money actually refunded is deducted; exchange replacements are valued at most at the original item's value plus anything charged on the replacement; a donor shipping label is dropped only when another row has the same cost and tracking number; Gift, Warranty and NEEDS ATTENTION lines carry costs only. Hub gross +$149.01 and net +$146.92 (orders #1014, #1017, #1019, #1037, #1041); every other order is unchanged. Stored profit values are refreshed in a later batch. The task stays open for its remaining batches.

## [1.6.9] - 2026-12-26

### ✨ Features & Bug Fixes
- `fix/hub-followups` (progress — pass 1 in `d962773`) : **Hub Follow-ups** — A MAKERZ work order open on screen now takes in changes from another signed-in session without losing your own quick step clicks, and the quick saves (step checkbox, check all in group, pause/resume, scrap draft) read the latest saved steps and change only their own. Rich text loaded from the database (TIPZ tips, SOP steps, QA and checklist lines, SOP archive rows) now goes through a stricter cleaner that keeps formatting, https images with click-to-zoom and pasted pictures, and checklist markers can no longer add controls. The task stays open for its remaining batch.

## [1.6.8] - 2026-12-26

### ✨ Features & Bug Fixes
- `fix/hub-bug-fixes` : **Hub Bug Fixes** — The NEXUZ → BRAINZ spreadsheet export runs again, with a reason line under the button and very long text handled. SOP uploads go to the item's folder and need an item chosen. Alias Enter-to-save and TIPZ click-away save work, and SKUs with quotes work. Label print shows names literally and caps quantities at 500. The work-order QA sign-off is fixed. On the cycle-count phone link, the planning sliders now move the PC sliders (kept inside their range) and the phone's reorder number refreshes, the valuation preview shows the real cost, and Close Portal is 48px with a "You can close this tab now" fallback. A new 📎 Library button in the PACKERZ, Batchez and Layerz SOP editors opens the SOP Media Library to upload, organise and delete files (names shown as text, recursive folder delete, one action at a time, red Close). Clicking the dark background now closes four windows that ignored it. SOP editor and viewer text and links are fully escaped.

## [1.6.7] - 2026-12-25

### ✨ Features & Bug Fixes
- `fix/security-must-fix` : **Security Must-Fix** — Done (3 batches). The Hub's business tables, the SOP media storage area and the phone pairing tools now require an admin account or a one-time pairing code; the phone never receives a sign-in, and the local backup service accepts only the Hub and checks requests strictly. The SOP Media Library lists its files again. Pass 3 in `ed1d100`.
- `fix/security-must-fix` (progress — pass 1 in `745de5f`) : **Security Must-Fix** — Hub business tables restricted to admin accounts. Access to the Hub's business data now requires an admin account, with the same operations as before. The task stays open for its remaining batch.
- `fix/security-must-fix` (progress — pass 2 in `7baaef9`) : **Security Must-Fix** — Phone pairing tools now use one-time codes and never receive a sign-in. The local backup service accepts only requests from the Hub and checks requests strictly. The task stays open for its remaining batch.

### 🧹 Chores & Cleanup
- `chore/workflow-polish` (progress — hand-off routing pass in `589d074`) : **Workflow Polish** — Closing next-step offers are now clickable questions in CLAUDE.md, /bucketlist, /ship-it and /release (the options are the commands, for example Run /ship-it). Strict-policy walkthrough and close-gate lessons recorded alongside. The task stays open for its remaining items.
- `chore/backend-security-followups` (progress — pass 1 in `e1a6f4b`) : **Backend Security Follow-ups** — Stricter request checks on the Shopify webhook and force-sync functions: signed deliveries are verified before parsing, admin requests are authenticated before the body is read, and request metadata is format-checked. Every reply is JSON; server faults return a generic message with a reference code. Both functions redeployed (shopify-webhook v57, shopify-force-sync v17). The task stays open for its remaining batches.
- `chore/workflow-polish` (progress — wording-lessons pass in `d0d8ebf`) : **Workflow Polish** — Rule text only: the public-wording check now covers the follow-up text Claude writes itself, finished follow-up tokens are resolved in the same batch, the built-in security review points at uncommitted work, and a second reword pass runs during a commit rebuild. The task stays open for its remaining items.
- `chore/backend-security-followups` (progress — pass 2 in `ed5568a`) : **Backend Security Follow-ups** — Table rights the data API never uses were removed from the logged-out and logged-in roles and from the defaults for new tables; logged-out writes now follow the row-security rules; a read-only rights audit script was added. No deploys.
- `chore/workflow-polish` (progress — planner wording pass in `4b4b184`) : **Workflow Polish** — Rule text only: the implementation planner applies the public-wording rule to every line of its plans, and returns any specifics in its reply for the gitignored scratch folder instead of writing them to files. The task stays open for its remaining items.
- `chore/backend-security-followups` (progress — pass 3 in `3a1a36c`) : **Backend Security Follow-ups** — Read access to the inbound webhook event log, the Hub suggestion board and the shared Hub settings is now limited to admin accounts; telemetry rows record the real signed-in account (or none); a duplicate public-read rule was removed; an intended-public register was documented; the read-only rights audit gained two sections. No deploys. The task stays open for its remaining batches.
- `chore/backend-security-followups` (progress — pass 5 in `db5fede`) : **Backend Security Follow-ups** — Owner ledger triage, website-only scope rules for follow-up logging, and removal of the telemetry account trigger on a phone-app table. The migration was applied and verified before the merge; no function deploys. The task stays open for its remaining items.
- `chore/workflow-polish` (progress — early wording review merge in `4aaa9a3`) : **Workflow Polish** — Rule text only: /bucketlist runs a wording-only reviewer pass with an explicit prompt before the code commit, and a re-check before the ledger commit. The task stays open for its remaining items.

## [1.6.6] - 2026-12-24

### ✨ Features & Bug Fixes
- `chore/backend-security-hardening` (Batch 5 fix) : **Label Print Document Escaping** — The label designer's print routine now escapes product names, SKUs, barcodes and template text and coerces layout numbers and style keywords before writing the print document, so stored text always prints as plain text. A golden-master test proves normal labels print byte for byte as before; only unusual stored data differs (a `&` is written as an entity, a missing font size prints at 10pt). Shipped in `b6fb551`; merged in `357226b`.

### 🧹 Chores & Cleanup
- `chore/backend-security-hardening` (complete — Batches 3–5 in this release, passes in `a33e44a` and `357226b`) : **Backend Security Hardening** — Content-Security-Policy finished. Pass 3: the policy blocks plug-in content, base-address changes and off-site form posts; the script-eval allowance was removed after a browser sweep of every pinned library; unused connection hosts dropped. Pass 4: `index.html` has no inline `<script>` blocks — the theme boot, core app, TIPZ board, tab scroll arrows and EDITZ helpers moved byte-for-byte into `assets/js` files at the same load slots, the policy tag now covers every script, and the Force Sync Enter key runs through the event delegator. Pass 5: `script-src` no longer allows inline code at all; inline hover handlers became scoped CSS `:hover` classes with identical colours and the snapshot dashboard divider uses a delegator token. Policy tests pin zero inline scripts, zero inline handlers, no hashes or nonces and the script load order. Verified: 1365/1365 tests, ESLint 0, XSS unchanged, browser sweep with 0 violations on the live site. No SQL, no deploys. Local Live Server auto-reload no longer works on port 5500 (refresh by hand). Remaining follow-ups moved to `chore/backend-security-followups` and `chore/csp-tightening`.

## [1.6.5] - 2026-12-24

### ✨ Features & Bug Fixes
- `fix/orderz-live-sync-followups` : **ORDERZ Live-Sync Follow-ups** — Closed the gaps left in the live-update path after `fix/orderz-missing-latest-orders`: task and work-order DELETE misses now refetch (dead refetch names removed); task comment and activity realtime events land in the right caches; a failed ORDERZ load shows a fixed-text "couldn't load" state on the `#liveSyncStatus` label and keeps the last table with one notice; queued renders and timers are discarded on sign-out. Shipped in `bdcf850`; merged to main in `1e60ed0`. Verified: 745/745 tests.
- `feat/label-cost-source` (Batches 1–3 of 5 — partial, not complete) : **Label-Cost Source Fix (missing postage since 2026-06-05)** — Postage now records where each figure came from (Billing CSV, manual box, webhook label tag) and protects owner-entered costs from being overwritten by tags; the Billing CSV importer reports every rejected or unmatched order; the ORDER X-Ray "Label cost" box can save or mark "No label was needed"; a recurrence warning shows on the STATZ card when shipped orders go without label cost. Batches 4–5 (owner CSV backfill, statement importers) are tokened in the ledger. Closed at regroom 2026-12-24. Verified: 673/673 tests at Batch 3, webhook v55 deployed.

### 🧹 Chores & Cleanup
- `chore/label-cost-review-followups` : **Label-Cost Box Review Follow-ups** — Review fixes to the label-cost box: a partly failed save now logs the before-values to the session System Log; "were refreshed" wording appears only when the refresh succeeded; protection is source-based (Billing CSV and Etsy statement rows stay locked even at $0); zero-cost sibling markers are cleared on save; six design-doc and xss-audit comment lines renamed to the hyphenated command names. Shipped in `b585e22`; merged to main in `1e60ed0`. Verified: 745/745 tests.
- `chore/workflow-overhaul` : **Workflow & Rules Overhaul** — Fixed the invalid headers on 36 workflow files so trigger phrases and model hints load; rewrote CLAUDE.md with the owner's pipeline, the HYBRID database/deploy rule, the no-orphaned-findings rule and plugin precedence; rebuilt /ship-it, /bucketlist, /release, /wind-down, /idea-intake and /whiteboard; added the follow-up audit, workflow config test, commit guards and the repo-root/nul guard hook; project settings pre-approve routine pipeline commands and block db push, force push and .env reads. Shipped in `2fe3d85` (9 commits); verified 1114/1114 tests, ESLint 0, XSS 0 blocking.
- `chore/backend-security-hardening` (progress: Batches 1–2 of 5 — passes in `fe4053a` and `8fb31b5`) : **Backend Security Hardening** — Pass 1 server-side lockdown: exact-match origin allowlist on both edge functions (no wildcard), fail-closed replay audit row, and anonymous read/insert policies on telemetry tables closed. Deployed `shopify-webhook` v56 and `shopify-force-sync` v16; manual tests passed (Force Sync both origins, webhook replay, catalog sync, mobile telemetry). Pass 2 database hardening: the database functions that run with full rights lost logged-out access or gained caller, leader and ownership checks, the scene counters change only public scenes, logged-out telemetry over 16 KB is refused, and every such function now has a fixed search path; the Hub backup export is now admin-only. No edge-function deploy. Batches 3–5 remain open.

## [1.6.4] - 2026-12-23

### ✨ Features & Bug Fixes
- `feat/label-cost-source` (Batch 3 of 5 — partial, not complete) : **Set Label Cost by Hand in ORDER X-RAY** — New **Label cost** box in the PROFIT FORENSICZ order detail drawer: **Save label cost** (whole cents, more than $0, up to $500) or **No label was needed**. It writes only `actual_shipping_cost` and `postage_source` (`manual` / `not_required`) on one row of the order and clears other rows holding a cost so postage is counted once; every write is a compare-and-set that stops on a conflict; it refuses to replace postage that came from a Billing CSV or Etsy statement and asks before replacing a tag, hand-entered or older value. Button shows Saving... → Saved!; feedback appears inside the drawer with the previous value; ORDERZ, the STATZ hub and the journal refresh without a reload. Stored `net_profit` is not rewritten (screens recompute it). This is the manual route for the ~40 flagged orders while the Billing CSV backfill (B4c) is parked. Verified: 673/673 tests (72 new), 0 ESLint, 0 XSS. Shipped in `7cfb55e`, merged in `3585635`. Remaining: B4c backfill (parked), B4d statement importer, B4h, B4i.

### 🧹 Chores & Cleanup
- `chore/slash-command-dedup` : **One Slash Command per Workflow** — Removed the 18 duplicate alias command files and renamed six commands and four skills to hyphen names: `/release` (was `/release-manager`), `/release-silent` (`/silent-release`), `/whiteboard` (`/brainstorm`, `/whiteboard_mode`), `/health-check` (`/tech-debt-janitor`, `/health_check`), `/idea-intake` (`/idea_intake`), `/teamwork-preview`. Updated live references, fixed dead trigger text and aligned `CLAUDE.md`, the CheatSheet, README and ARCHITECTURE. 34 commands and 16 skills; model tiers unchanged. Reload the editor window to refresh the `/` picker. Shipped in `1cc5bea`.

## [1.6.3] - 2026-12-23

### ✨ Features & Bug Fixes
- `feat/label-cost-source` (Batch 2 of 5 — partial, not complete) : **Postage Source Protection & Label-Cost Warning** — The Shopify Billing CSV importer now records where each postage figure came from (`postage_source` = `billing_csv` on rows that receive a cost; zeroed sibling rows cleared), skips and reports orders whose postage came from a hand entry or an Etsy statement, and its rollback CSV saves the old and new source. New recurrence warning on the REVENUEZ → STATZ hub card (**Label Costs**: "N missing since <date>") and in PROFIT FORENSICZ Red Flagz ("Newest order with a label cost: <date> · N shipped orders since have none"), with a "Check unavailable" error state. Webhook order-level postage precedence (a `Label:`/`Cost:` tag never overwrites a Billing CSV, manual, Etsy or legacy cost; no double counting; removed lines keep protected costs) is merged as code but **NOT deployed** — it takes effect with the owner-approved webhook v55 deploy. Verified: 601/601 tests (91 new), 0 ESLint, 0 XSS. Shipped in `69fdca8`, merged in `4078699`. Remaining: B4c owner CSV backfill (parked), B4d statement importer, B4e per-order UI, B4h, B4i.

## [1.6.2] - 2026-12-23

### ✨ Features & Bug Fixes
- `fix/orderz-missing-latest-orders` : **ORDERZ Live-Sync Recovery** — Newest orders could be missing from REVENUEZ → ORDERZ (and the STATZ / PROFIT FORENSICZ totals built from it) until a page refresh, because the global Realtime channel never recovered after sleep or a network drop and Realtime does not replay missed inserts. The channel now handles every connection state, reconnects with capped backoff, pushes a changed login token, and catches up on reconnect, tab visible, back online, login and opening ORDERZ (the sales ledger first; a full reload after gaps of 2+ minutes, never while typing). A refresh never blanks ORDERZ on an empty result. Live updates wait at most 10 s behind a focused field. New top-bar **Live / Reconnecting…** status label. Verified: 510/510 tests (40 new), 0 ESLint, 0 XSS. Shipped in `210d6e1`, merged in `7d05369`.
- `chore/profit-forensicz-go-live` : **PROFIT FORENSICZ Go-Live** — Shopify webhook v54 deployed (tax excluded from stored net profit, refunds on the capture row, summed label-cost tags). Production sign-ups and anonymous sign-ins re-confirmed disabled (2026-12-23), then **Export CSV** turned on in the PROFIT FORENSICZ dialog (19 allowlisted columns, no personal data, spreadsheet-formula protection, Exporting... → Exported!). The payout repair script was deferred into `feat/real-fees-and-exact-refunded-tax`. Shipped in `210d6e1`.
- `feat/statz-profit-forensicz` : **PROFIT FORENSICZ — Penny-Exact STATZ Profit Breakdown, Order Ledger & Order X-Ray** — Relabeled and corrected the REVENUEZ → STATZ hub card: Gross now excludes sales tax (Gross ex-tax), Net Profit and Return on COGS are shown, Net per Unit Sold is computed on kept units, and COGS is frozen at sale (snapshot-first; edits and backfills no longer overwrite COGS snapshots). New PROFIT FORENSICZ dialog with a Penny Bridge that closes to $0.00 for any scope, Red Flagz, a searchable Order Ledger, an Order X-Ray drawer with source badges (Snapshot / Estimated / Missing), and Print P&L. Sales ledger now loads past the 1,000-row cap. The Shopify webhook `net_profit` fix shipped to production as webhook v54 (2026-12-23); the payout repair script was deferred into `feat/real-fees-and-exact-refunded-tax`. Export CSV went live 2026-12-23 after the production sign-up re-check (see `chore/profit-forensicz-go-live`). Verified: 185/185 tests, 0 ESLint errors/warnings, 0 new XSS violations.
- `feat/label-cost-source` (Batch 1 of 5 — partial, not complete) : **Label-Cost Source Fix — Batch 1, Shopify Billing CSV Importer Hardening** — Hardened the Shopify Billing CSV importer: strict cents parsing with reported rejects, a rollback CSV written before any writes, and paged order lookup. The webhook `Label:`/`Cost:` tag parser shipped with webhook v54, and the `sales_ledger.postage_source` column was applied to production 2026-12-23 (verified: CHECK constraint present, 0 violators). Batches 2–5 remain open; the ledger entry stays `[ ]`.

### 🔒 Security
- `fix/click-openpdf-scheme-check` : **PDF/Media Link URL-Scheme Guard** — Added a shared https-only guard in the engine (`parseSafeMediaUrl` / `openSafeUrl`) covering `click_openPdf`, `openVideo`, `openImage`, the Packerz media and thumbnail opens, and `openMediaModal`. Non-https links now fail closed with a static in-app toast and pop-ups are null-checked. SOP saves now reject non-https attachment URLs, Realtime remote-capture photo URLs are validated before any use, and the rich-text image insert is DOM-built instead of `execCommand('insertHTML')`. Verified: 0 unguarded URL sinks, 294/294 tests (109 new), 0 ESLint errors or warnings, 0 new Nomenclature findings. Commit `f52afd0`, merged in `0456615`. Behavior change: SOP saves are refused while any attachment holds a non-https URL or plain text.

### 🧹 Chores & Cleanup
- `chore/precommit-version-bump-scope` : **Scope the Pre-Commit Version Bump** — `.githooks/pre-commit` now bumps `system-version.js` and re-stages `index.html` only when a browser-served path is staged (`index.html`, `qa-dashboard.html`, `assets/**`, top-level `tools/*.html`). The XSS and nomenclature gates still run on every commit. New pure helper `scripts/precommit-version-scope.js` with 63 tests. Shipped in `61159d4`.
- `chore/remote-tools-inline-handlers` : **Remove Inline Handlers from Remote Tools** — All 19 inline `onclick` / `oninput` / `onmouseover` / `onmouseout` attributes in `tools/remote-capture.html` and `tools/remote-scanner.html` replaced by delegated `data-click` / `data-input` listeners; element IDs unchanged. XSS audit 15 → 0 repo-wide. Shipped in `61159d4`.

## [1.6.1] - 2026-12-23

### ✨ Features & Bug Fixes
- `feat/webhooks-manager-live-console` : **Webhooks Manager Live Realtime Console & Standardized Fullscreen Table Overhaul** — Upgraded the **NEXUZ → SALEZ** Webhooks Manager card from a static placeholder into an auto-loading live Realtime console (triggered in `showNexlPane('salez')`) powered by the existing `neogleamz-global-sync` channel with immediate metadata projection (drops heavy JSONB `payload` blobs). Displays color-coded KPI pills (`TOTAL`, `PROCESSED`, `PENDING`, `FAILED`) backed by exact DB-wide `head: true` counts, chronological diff badges (`🆕 NEW ORDER`, `🆕 FIRST SEEN`, `📦 FULFILLED`, `🚚 TRACKING ADDED`, `⚡ MANUAL SYNC`, `↻ NO CHANGE`), channel pills (`ETSY`, `EBAY`), and short dates (`MM/DD HH:MM`). Overhauled `#webhooksModal` into a responsive edge-to-edge fullscreen view (`100vw × 100dvh`) using `applyTableInteractivity('webhooksTableWrap')` with sticky aligned headers, drag-to-resize/reorder/sort, data-aware `↔️ AUTO-FIT`, status filter pills, full-text search, `PER PAGE` selector (`10`/`25`/`50`/`100`/`ALL`) with server-side pagination, persistent `selectedWebhookEventId`, and XSS-immune `createElement`/`textContent` DOM rendering. Backfilled 32 historical pre-`v1.6.0` `fulfillments/create` rows stuck at `'pending'` (all 606 logged webhooks now `processed`). Verified: 59/59 tests, 0 ESLint errors/warnings, 0 new XSS violations, `N6_UNUSED_CSS` reduced 29→27.

### 🧹 Chores & Cleanup
- `chore(agents)` : **Migrate Legacy Workflows to Skills** — Migrated all 34 legacy `.agents/workflows/*.md` files to `.agents/skills/<name>/SKILL.md` with `.md.bak` backups preserved, and committed `docs/architecture/command-center-expansion-vision.md`.

## [1.6.0] - 2026-12-23

### ✨ Features & Bug Fixes
- `fix/sales-ledger-order-duplication-race` : **Sales Ledger Order Duplication Race, Fulfillment Merge Integrity & Defense-in-Depth** — Eliminated duplicate `sales_ledger` rows caused by the missing replacement unique index after `sales_ledger_order_sku_unique` was dropped (2026-06-30) combined with `shopify-webhook`'s check-then-insert TOCTOU race and ignored `23505` webhook retries. Shipped in four layers: (1) transactional Supabase migration (`20261223071428_add_sales_ledger_line_item_unique_index.sql`) coalescing operational/manual fields onto canonical winners, hard-deleting duplicate clones across all 8 affected live orders (`#1055`, `#1059`, `#1060`, `#1066`, `#1071`, `#1074`, `#1080`, `#E-4281833940`), and enforcing partial unique index `idx_sales_ledger_order_line_item_unique` on `(order_id, line_item_id) WHERE line_item_id IS NOT NULL AND line_item_id <> ''`; (2) `shopify-webhook` + `shopify-force-sync` concurrency & fulfillment hardening (event-ID deduplication, bounded `23505` retry loop, monotonic fulfillment/tracking merge, `dbShippingCost` `Label:` tag vs Billing CSV preservation fix, `fulfillments/create` + `products/*` log completion, deterministic force-sync webhook ID); (3) frontend Vanilla JS hardening (`packerz-module.js` / `sales-module.js` migration to `sales_ledger.id`, Packerz `⚠️ DUPLICATE LINE DETECTED — HOLD PACKING` guardrail, CSV `.insert().select()` realtime double-push fix + `#` normalization, `executeWithButtonAction` locks on sync/replay/bulk triggers, replacing dead `fetchSalesData`/`loadSalesLedger` calls with `loadData(true)`); (4) Master Reference schema doc sync. Verified live on production: 0 remaining duplicates, 59/59 tests, 0 ESLint errors/warnings, 0 new XSS violations.
- `fix/cyclez-packerz-section-duplication-race` : **Packerz Task Engine Section Duplication Race** — Fixed a TOCTOU (check-then-act) race in `window.teGetOrCreateSectionId` that created duplicate `cyclez` rows (section metadata) for Packerz when concurrent calls overlapped in flight. Fixed via three-layer approach: (1) Supabase migration reassigning tasks off 46 duplicate cyclez rows onto the single canonical row (`296d4a20-fcc0-48f7-85dc-62cec6dae98a`), archiving the duplicates with a partial unique index (`idx_cyclez_system_sections` scoped to packerz/batchez/layerz titles with no owner/team/project and not archived); (2) added `error.code === '23505'` collision-handling branch to `teGetOrCreateSectionId` that re-fetches and returns the winning row's id instead of a silent no-op — this function's return value is consumed synchronously by every caller; (3) Master Reference schema doc sync correcting pre-existing factual errors in the cyclez bullet (`owner_id` → real `assigned_to_id` column, previously-omitted `project_id` column, new constraint documentation). Post-apply verification confirmed exactly one non-archived Packerz cyclez row remains, holding all 56 tasks; all 46 other duplicates archived; partial unique index live on production. Verified: 0 XSS violations (before=15/after=15, both pre-existing advisory-only in unrelated `tools/*.html` files), 59/59 tests, 0 lint errors/warnings.

### 🔒 Security
- `fix/sales-ledger-order-duplication-race` : **Edge Function Admin Auth & Replay Hardening** — Closed an unauthenticated `action: 'replay'` HMAC bypass and `Object.assign` payload injection vector in `shopify-webhook`, enforced `Authorization: Bearer <jwt>` + `user_profiles.role = 'admin'` (keyed by `user_id`) on both `shopify-webhook` replays and `shopify-force-sync`, replaced raw order-ID URL interpolation with `encodeURIComponent`, and upgraded Shopify webhook verification to constant-time `crypto.subtle.verify`.

### 🧹 Chores & Cleanup
- `chore/bucketlist-phase-roadmap-declaration` : **Bucketlist Phase/Batch Roadmap Declaration** — Amended `.claude/commands/bucketlist.md`'s Pre-Task Intelligence Swarm (step 3) to state a forward-looking roadmap when the implementation-planner discovers a phase's true scope is far bigger than one batch can resolve, before executing anything, instead of only narrating "Batch N/N" reactively after each pass. Prevents surprise multi-phase cascades by surfacing scope balloons at the HALT-for-approval gate. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.

## [1.5.4] - 2026-07-23

### 🔒 Security
- `fix/print-reorder-report-document-write-xss` : **Unsanitized document.write — Print Reports** — Closed a stored-XSS regression in the Low Stockz Report print window (a previously-archived fix for this exact function had silently regressed since 2026-07-01), plus an identical, previously-undocumented instance in the KPI Report print window discovered during planning. Malicious catalog/product names or specs could execute arbitrary JavaScript in the print popup. Both now sanitize the assembled HTML via `DOMPurify.sanitize()` immediately before `document.write`, matching the established pattern already correct in 3 sibling print-window functions elsewhere in the app. Verified: 0 new XSS violations (confirmed via manual exploit reproduction — this bug class is a documented scanner blind spot), 59/59 tests, 0 lint errors/warnings.
- `fix/remote-scanner-history-xss` : **Stored XSS — Mobile Bridge History Broadcast** — Closed a Critical stored-XSS in the phone-QR-scan bridge's audit-history panel: a malicious value in a stock-audit note field could execute arbitrary JavaScript in anyone's phone browser session when they viewed the history panel while bridged. Fixed on both sides — the sender now sanitizes once and reuses the result for both its own render and the broadcast payload; the receiver (`tools/remote-scanner.html`, which had zero sanitizer infrastructure) now loads DOMPurify and sanitizes on receipt too as defense-in-depth. Also closed 3 adjacent unguarded `innerHTML` sinks in the same file family via native DOM construction, and extended the XSS scanner to cover `tools/*.html` for the first time (previously invisible to every prior audit — exactly how this bug hid). Verified: 0 CRITICAL XSS violations, 59/59 tests, 0 lint errors/warnings.

### ✨ Features & Bug Fixes
- `fix/cc-mobile-bridge-sync-bugs` : **cc* Mobile Bridge — Silent Sync & Status Bugs** — Fixed 4 real, live bugs in the shipped phone-QR-scan cycle-count bridge (STOCKPILEZ → STOCKZ → 📷 SCAN PORTAL → 📱 Smartphone Link): the connection-status dot now turns green on connect, the QR code now auto-hides / live preview auto-shows instead of requiring a manual phone-side tap, the phone's manual item dropdown now populates instead of staying empty, and phone-side item selection now correctly syncs to the PC — closing a silent save-loss bug where a mismatched item selection caused a count submit to vanish with zero error on either device. Also deleted a confirmed-dead 3-way preview-routing function (`updateCCRouteUI()`) superseded by the live 2-way camera-route toggle. Discovered during `debt/nomenclature-remediation` Batch 9. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.

### 🧹 Chores & Cleanup
- `debt/nomenclature-remediation` : **Nomenclature Remediation — Batched Tier 1 & Tier 2** — Triaged all 7 nomenclature-audit categories across 11 batches. Closed N2_ORPHAN_HANDLER (35→0), N3_LABEL_DRIFT (1→0), N5_NEW_NONCONFORMANT_KEY (24→0), N6_UNUSED_CSS (90→29 confirmed live + intentional), N7_DICT_STALE (0). Documented permanent floors: N1_GHOST_ID (1 deliberately unguarded, tied to separate bug), N4_LEGACY_TERM (84 protected aliases, gated to Phase 4). Discovered and deferred 5 real live bugs for fix-specific tasks; caught and corrected multiple explore-mapper hallucinations; established precedents for blast-radius verification and topological-integrity audits. Epic scope was full triage with evidence, not absolute-zero pursuit. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.
- `chore/nomenclature-scanner-hardening` : **Nomenclature Scanner Hardening** — Fixed a Windows CRLF false-positive in the dictionary-staleness check (`checkN7`) and a self-match blind spot that had silently prevented the orphaned-delegator-handler check (`checkN2`) from ever detecting a real finding since Phase 0 — now correctly surfaces 35 genuinely orphaned switch-case handlers for future triage. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.
- `debt/brand-sweep` : **Brand Sweep & Hook Flip to Blocking — Closed Without Implementation** — Scoped via a full `/bucketlist` pre-task swarm before any code was touched; user declined both the internal neogleamz→sk8lytz identifier rename sweep and the `.githooks/pre-commit` flip to blocking, since the task's real original intent (tab/page label accuracy) was already fully satisfied by `debt/nomenclature-remediation` Batch 11. No files changed — `.githooks/pre-commit` remains advisory (`--warn`).
- `debt/master-reference-doc-sync` : **Master Reference Doc Sync** — Corrected 5 stale documentation references (`tools/SK8Lytz_App_Master_Reference.md` ×4, `docs/ARCHITECTURE.md` ×1) that described a retired DOM id (`cycleCountManagerModal`/`#barcode-reader`) as the live STOCKZ scanner UI. Updated to cite the live `stockzAuditModal`/`stockzAuditLocalReader` ids while preserving the iOS Safari aspect-ratio hardware-constraint knowledge and noting the still-live `openCycleCountManager`/`closeCycleCountManager` compatibility aliases. Docs-only, zero application code changed. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.

## [1.5.3] - 2026-07-17

### ✨ Features & Bug Fixes
- `fix/dead-ui-wiring` : **Production UI Wiring — Dead Buttons & Crashes** — Wired 3 dead `data-click` tokens to their existing handler functions in `system-event-delegator.js` (`click_sortLtvModal` ×6 headers, `click_actualNetSort_a`, `click_cancelRestore`) whose DOM emitters existed but had no dispatch case. Removed a duplicate `ceo-module.js` click listener that would have double-fired `sortLtvModal()` once the delegator case was added, fixing a "stuck" sort-toggle regression. Null-guarded 7 `getElementById` calls in `inventory-module.js`/`packerz-module.js` that previously threw `TypeError` if their target elements were absent. Phase 0 of the Nomenclature Audit Engine epic, shipped standalone. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.
- `feat/nomenclature-registry` : **Nomenclature Registry** — Added `tools/nomenclature-registry.json` as the single machine-readable naming authority (6 hubs, 9 legacy pane-id aliases, 3 function aliases, 1 delegator-token alias, 7 rename-forbidden identifier families, 8 dynamic-id allowlist patterns) plus `scripts/generate-nomenclature-dictionary.js` to deterministically regenerate `docs/nomenclature_dictionary.md` from it, replacing a hand-maintained copy that had already drifted from the Master Reference. Recon also caught and fixed two pre-existing doc-only bugs: both the Master Reference and the old dictionary listed fictional "legacy" hub-tab DOM ids (`invhub-tab`, `prodhub-tab`, etc.) that never existed in code, and Master Reference §6B cited 3 non-existent NEXUZ pane ids. Phase 1 of the Nomenclature Audit Engine epic. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.
- `feat/nomenclature-audit-engine` : **Nomenclature Audit Engine & Pre-Commit Integration** — Added `scripts/nomenclature-audit.js`, a two-pass scanner implementing all 7 ADR checks (N1 ghost DOM lookups, N2 orphan/dead delegator tokens, N3 label drift, N4 legacy-term occurrences, N5 localStorage key conformance, N6 unused CSS, N7 registry↔dictionary sync) against the Phase 1 registry, wired into `.githooks/pre-commit` in advisory-only mode alongside the existing blocking XSS gate. Initial baseline: 358 findings (216 deduped fingerprints) — N2 came back 0/0 (Phase 0 already resolved delegator orphans), N1 ghost lookups is the dominant real category. Phase 2 of the Nomenclature Audit Engine epic. Verified: 0 XSS violations, 59/59 tests, 0 lint errors/warnings.

### 🧹 Chores & Cleanup
- `debt/hygiene` : **Fossil Comment Cleanup** — Deleted 7 orphaned section-header comments (`// --- 6. BULK MODAL ---` through `// --- 13. NEW BACKUP & RESTORE SYSTEM ---`) from the tail of index.html's inline `<script>` block, left over from when those sections were extracted into `assets/js/*` modules. Confirmed the same headers remain legitimately active in their respective module files.
- `debt/hygiene` : **Claude Code Permission Allowlist Prune** — Pruned `.claude/settings.json` from 9 to 3 durable Bash grants (`git checkout *`, `git pull *`, `xss-audit --warn`), removing 6 one-shot session grants tied to already-shipped/deleted code — including a malformed `node -e ' *` fragment that had left an effectively-unscoped arbitrary-JS-execution permission in place.

## [1.5.2] - 2026-07-02

### ✨ Features & Enhancements
- **RECIPEZ Search Filter** (`feat/recipez-search-filter`) — Added a live-filter search box to the RECIPEZ sidebar (`#recipeSearchInput`, MAKERZ hub). Case-insensitive substring filtering on every keystroke across all 4 recipe categories (RETAIL, SUB-ASSEMBLIES, 3D PRINTS, CUSTOM LABELZ) via pure `style.display` toggling (`window.filterRecipeList()` in bom-module.js — no innerHTML, zero new XSS surface). Wired through the `data-input` delegator token; zero-refresh hook in `renderProductList()` re-applies the filter after every list re-render; category collapse state restored on clear; "No recipes found matching search." empty state. Verified: 0 XSS, 59/59 tests, 0 lint.

### 🔒 Security & Tooling Hardening
- **Pre-commit XSS gate promoted to blocking mode** (`debt/tooling`) — `.githooks/pre-commit` now runs `node scripts/xss-audit.js` without `--warn`: any new forbidden DOM-injection pattern aborts the commit before it can reach the public Pages deploy. Enabled by the codebase reaching 0 violations; the gate was verified live on the shipping commits themselves.

### 🧹 Chores & Cleanup
- **Agent Model & Effort Tiering** (`chore/agent-model-tiering`) — Assigned every command, skill, and subagent a deliberate model tier (Balanced strategy). Added `model:` frontmatter to all 68 entry points (52 commands + 16 skills; haiku 23 / sonnet 29 / opus 16) and created 7 named `.claude/agents/` subagents (explore-mapper, test-lint-runner, security-scout, implementation-planner, xss-validator, test-guide-generator, implementer) with pinned tiers so `/bucketlist` swarm dispatches stop inheriting the parent model. Reprosed bucketlist + teamwork_preview to dispatch named agents; documented the taxonomy in CLAUDE.md. Config-only — 0 XSS, 59/59 tests, 0 lint errors, 0 alias drift across 15 twin pairs.
- **Dead code removal — `addManualSale()`** (`debt/dead-code`) — Deleted the 66-line orphaned manual-sale entry function from sales-module.js (zero callers; its `manualSale*` form inputs no longer existed anywhere in the DOM) plus the dead `#manualSaleRecipe` dropdown populator inside index.html's `populateDropdowns()`. Live SALEZ CSV import flow and all sibling dropdowns verified intact.
- **Dead code removal — `findDynamicShopifyVariant()`** (`debt/dead-code`) — Deleted the 41-line orphaned Shopify variant matcher from packerz-module.js (zero callers, masked by an `eslint-disable no-unused-vars` suppression). Surviving barcode helpers `getDeterministic9DigitHash`/`getItemBarcodeValue` verified via 14/14 parity tests.

## [1.5.1] - 2026-07-01

### 🔒 Security Hardening
- **XSS — FORBIDDEN_TERNARY sweep — task-engine.js (26 instances)** — Eliminated all 26 `window.safeHTML ? window.safeHTML(x) : x` ternary fallbacks across task name rendering, section labels, and status pill HTML (all DB-sourced). Replaced with unconditional `window.safeHTML(x)` via paren-depth-counting script.
- **XSS — FORBIDDEN_TERNARY sweep — scraper-module.js (4 violations)** — Removed 3 ternary fallbacks (incl. a ~180-line false-branch duplicate at line 46) and wrapped 1 UNGUARDED `badge.innerHTML` (product data) in `window.safeHTML()`.
- **XSS — FORBIDDEN_TERNARY sweep — ceo-module.js (4 instances)** — CEO dashboard product/revenue label rendering hardened.
- **XSS — FORBIDDEN_TERNARY sweep — labelz-module.js (2 instances)** — Template name and label data from DB now routed through unconditional `window.safeHTML()`.
- **XSS — FORBIDDEN_TERNARY sweep — analytics-module.js (1 instance)** — Analytics table wrap hardened; `applyTableInteractivity()` call preserved.
- **XSS — FORBIDDEN_TERNARY sweep — kpi-reports-module.js (1 instance)** — KPI report modal content hardened.
- **XSS — FORBIDDEN_TERNARY sweep — index.html (38 instances)** — All 38 fallback ternaries in the inline script (covering recipe names, DB column keys, full table rows, product name dropdowns, Supabase error messages) replaced with unconditional `window.safeHTML(x)`.
- **XSS — sysLog() unguarded insertAdjacentHTML — index.html:4408** — Debug logger `insertAdjacentHTML('beforeend', ...)` raw `${msg}` and `${htmlPayload}` (window.onerror, unhandled rejections, JSON.stringify) wrapped in `window.safeHTML()`.
- **XSS — print window document.write — 5 modules** — `production-module.js` (SOP + work order print), `packerz-module.js` (SOP print), `print-module.js` (SOP print), `inventory-module.js` (reorder report) all migrated to `DOMPurify.sanitize(html)` before `document.write`.
- **XSS — unguarded innerHTML — barcodz-module.js:485** — Print confirmation modal `modalEl.innerHTML` interpolating DB dropdown value wrapped in `window.safeHTML()`.
- **XSS — unguarded innerHTML — label-designer.js:708** — Print confirmation modal `modalEl.innerHTML` interpolating user-saved label profile name wrapped in `window.safeHTML()`.
- **XSS — unguarded innerHTML — inventory-module.js:3162/3172** — Audit history `historyContainer.innerHTML` (DB row data incl. user-supplied `row.notes` and `e.message`) wrapped in `window.safeHTML()`.
- **XSS — unguarded innerHTML — label-designer.js:78** — Template selector `sel.innerHTML` (DB template names/IDs) wrapped in `window.safeHTML()`.
- **XSS — unguarded innerHTML + inline handler — packerz-module.js:3479** — `card.innerHTML` double violation (unguarded src injection + inline `onclick`) replaced with `createElement` + `addEventListener`.
- **XSS — DOMPurify last line of defense — inventory-module.js:3116–3162 + socialz-module.js:788,814** — Free-text DB fields (`row.notes`, `row.reason_code`, `row.operator_email`, skater names) now text-escaped before safeHTML wrapping; socialz terminal ternary removed.
- **XSS — unsafe insertAdjacentHTML fallback — packerz-module.js:1581** — `openPackerzAuditLog` hardened to early-return with console error if `window.safeHTML` unavailable.
- **SRI hashes on all 13 CDN scripts** — `integrity="sha384-..."` + `crossorigin="anonymous"` added to every CDN `<script>` tag in `index.html`. Floating versions pinned: supabase-js→@2.110.0, chart.js→@4.5.1/dist/chart.umd.min.js, html5-qrcode→@2.3.8, sortablejs→@1.15.7, jspdf→@4.2.1. CDN `?v=` cache-busters stripped (incompatible with SRI). `scripts/generate-sri-hashes.js` utility created.
- **CSP dev URLs removed — index.html** — `connect-src` dev/sandbox URLs (`http://127.0.0.1:54321`, `ws://127.0.0.1:54321`) stripped from production CSP meta tag. `report-uri` limitation documented in-code (W3C CSP §7.1: ignored in `<meta>` tags; requires HTTP headers).
- **qrcode CDN fix — lib/browser.js → @1.4.4 UMD** — Replaced `qrcode@1.5.3/lib/browser.js` (CommonJS, throws `require is not defined` in browser) with `qrcode@1.4.4/build/qrcode.min.js` (proper UMD bundle).

### 🧹 Chores & Cleanup
- **Inline event handler removal — index.html (3 `<select>` elements)** — `#barcodzTemplateSelect`, `#labelzTemplateSelect`, `#labelzDesignerTemplateSelect` migrated from `onchange=""` to `data-change` delegator tokens in `system-event-delegator.js`.
- **Inline event handler removal — bom-module.js:38** — Dynamic `<tr>` inline `onclick` replaced with `data-click` delegator token.
- **Inline event handler removal — packerz-module.js:163,2489** — Redundant `onclick="event.stopPropagation()"` alongside existing `data-app-click="stopProp"` removed.
- **outerHTML e.message hardening — packerz-module.js:1734,1742 + production-module.js:2763,2769** — `el.outerHTML = \`...\${e.message}\`` in barcode/QR error handlers replaced with `textContent` on created elements.
- **bump-system-version.js CDN skip guard** — Version bump script patched to skip CDN lines (`cdn.jsdelivr.net`, `cdnjs.cloudflare.com`, `unpkg.com`, `cdn.sheetjs.com`) so future version bumps never invalidate SRI hashes.
- **coverage/ added to .gitignore** — 31 test artifact files (clover.xml, lcov.info, HTML coverage reports) removed from repo; `npm test` output stays local-only.
- **Audit History blank space fix** — Replaced fixed `max-height:480px` on `#stockzAuditHistoryContent` with `flex-grow:1; min-height:0`.

### 📦 Dependencies
- **exceljs removed** — Package was unused at runtime (all Excel I/O uses SheetJS). Removal eliminated the `uuid` moderate vulnerability; `npm audit` now reports 0 vulnerabilities and 95 fewer packages.
- **fabric@5.5.2 → 7.4.0** — Resolved HIGH severity stored XSS (GHSA-hfvx-25r5-qc3w, GHSA-w22m-hvvm-xmwx). Migrated all 10 callback-style API calls to Promise-based v7 API; updated CDN path to `dist/index.min.js`.
- **tar (via @mapbox/node-pre-gyp)** — Resolved HIGH severity path traversal (6 CVEs) via `npm audit fix`.
- **uuid < 11.1.1 (via exceljs)** — Resolved MODERATE missing buffer bounds check (exceljs removed entirely).
- **@supabase/supabase-js** 2.106.2 → 2.110.0 (pinned in CDN SRI).
- **eslint** 10.4.1 → 10.6.0 (patch).
- **prettier** 3.8.3 → 3.9.4 (patch).
- **supabase CLI** 2.104.0 → 2.109.0 (minor).

## [1.5.0] - 2026-06-30

### ✨ Features & Bug Fixes
- **Forensic Engine Revenue Consolidation**: Modified the forensic engine logic to calculate total shipping and taxes for the entire order, and consolidate them directly onto the primary active row (the replacement row) during complex exchanges. Upgraded the UI table rendering to prevent splitting captured revenues across surrendered donor rows.

## [1.4.2] - 2026-06-29

### ✨ Features & Bug Fixes
- **Sub-Assembly Scrap Propagation to Raw Materials**: Automatically calculate raw materials consumed by scrapped sub-assemblies (nested or top-level) using a recursive Bill of Materials (BOM) traversal. Shift the raw material deductions from the `consumed_qty` (CONS) column to the `scrap_qty` (SCRAP) column in `inventory_consumption`, providing accurate raw material wastage reporting on the stockpile dashboard while preventing double-deduction.
- **Archived Work Order Active View Guard**: Hardened the active work order view rendering to check for archived status. The main panel now automatically hides if the active work order is completed, archived, or deleted, preventing concurrent browser tabs from forcing open old completed work orders upon receiving Supabase Realtime sync updates.
- **Cycle Count Reason Code Standardization & Validation**: Standardized mobile scanner dropdown options with desktop reason codes. Added strict version validation on the sync receiver; if an outdated mobile browser session broadcasts an invalid reason code, the desktop rejects the update and sends a broadcast reload request to the phone, which prompts the operator and reloads the mobile app automatically.

### 🧹 Chores & Cleanup
- **ESLint Warning Cleanup**: Renamed the unused parameter `q` to `_q` in `assets/js/production-module.js` to ensure the eslint report has zero warnings and zero errors.

## [1.4.1] - 2026-06-17

### ✨ Features & Bug Fixes
- **Paper Profile Initialization & SQL Backup Daemon Silence**: Hardened the parsing of paper profiles configuration from the database, fixing a critical `forEach is not a function` error during system boot when configuration is corrupted. Suppressed expected offline fetch errors from the local SQL backup daemon to keep the console clean.
- **Print Queue Concurrency & Race Condition Hotfixes**: Fixed a critical UI crash by actively mapping raw database records injected via the Supabase real-time sync. Hardened the global `currentPrintJob` state tracker in `deletePrintJob` and `archiveCurrentPrint` by locking state locally before `await` yields, completely eliminating `Cannot read properties of null` crashes caused by rapid spam-clicking. Eliminated the confusing 3-second ghost "DELETED" button delay upon switching active jobs.

## [1.4.0] - 2026-06-05

### ✨ Features & Bug Fixes
- **Label Inventory & Template Sync** (`feat/label-inventory-sync`): Track physical sticker and label stock as an actual raw material inventory item. Enable adding this label stock to a recipe (e.g., a "product box") so that when the recipe is manufactured, it correctly deducts the label inventory like all other standard components.

## [1.3.15] - 2026-06-04

### ✨ Features & Bug Fixes
- **Storefront Alias Explicit Resolution** (`fix/sku-alias-manager-barcode`): Eradicated sloppy heuristic frontend visual bandages in `index.html` by explicitly adding a non-unique `matched_shopify_sku` reference column to the `storefront_aliases` PostgreSQL schema. Restored the fundamental `UNIQUE` database constraint on `shopify_sku` to safely repair and un-break the `shopify-force-sync` Edge Function `ON CONFLICT` pipeline.

### 🧹 Chores & Cleanup
- **Unified SKU Parity Unit Tests**: Fixed the Jest `upsertMock` logic within `unified-parity.test.js` to natively support chained `.eq()` and `.is()` query selectors. Updated payload assertions to correctly expect the new `matched_shopify_sku` parameter.
- **Database Engineering Meta-Evolution**: Established a strict new `/meta_evolution` rule prioritizing foundational database schemas over frontend string-matching workarounds.

## [1.3.14] - 2026-06-04

### ✨ Features & Bug Fixes
- **Mobile Audit Console Sync & Fullscreen Modal** (`feat/mobile-audit-console`): Expand PC cycle count modal to fullscreen overlay. Upgrade mobile scanner to 1:1 functional clone with Bottom-Sheet UI. Fix WebRTC Base64 sync via Supabase channels, auto-trigger PC Audit Modal on scan.

## [1.3.13] - 2026-06-04

### ✨ Features & Bug Fixes
- **Fail-Safe Backup Pipeline Guardrail**: Created a strict schema integrity guardrail for `executeExport`. It dynamically queries all base tables in the `public` schema via a new `SECURITY DEFINER` RPC (`get_active_schema_tables`), comparing them against `APP_TABLES` and `IGNORED_TABLES`. Any unmapped base tables trigger an immediate UI alert and abort the export, ensuring developers never accidentally forget to map new tables.
- **Automated Export Extraction Fix**: Hardened the `executeExport` and `commitLiveRestore` pipeline to utilize dynamic iteration from `APP_TABLES`, preserving complex JSON-parsing extraction logic (like `product_recipes` and `work_orders`) without breaking older features or triggering manual maintenance pain points.
- **Testing Regression Fixes**: Replaced outdated `internal_recipe_name` assertions with `recipe_item_uuid` inside `unified-parity.test.js`, restoring 100% parity CI checks. Also fixed the missing `layerzRunCompleteModal` DOM element in `comment-sync.test.js` which previously caused mock test timeouts.

## [1.3.12] - 2026-06-03

### ✨ Features & Bug Fixes
- **Inventory State Sync Fix**: Fixed a bug where live renaming of catalog items would occasionally display a temporary `0` stock count in the `STOCKZ` module due to global cache pollution in the UUID name-mapping arrays. Aggressively cleared cache mappings on sync and forced immediate foreground UI repaints.

## [1.3.11] - 2026-06-03

### ✨ Features & Bug Fixes
- **UUID Inventory Architecture Migration** (`feat/uuid-inventory-migration`): Migrate `full_landed_costs` and all 9 downstream relational tables from mutable string keys to permanent `item_uuid` foreign keys to ensure stable historical reporting. Implement UI data-binding refactors to handle `data-uuid` safely across modules.
- **Packerz Assembly Modal** (`feat/packerz-assembly-modal`): Replace native confirm dialog with rich Vanilla JS verification modal.

## [1.3.10] - 2026-06-03

### ✨ Features & Bug Fixes
- **Forensic Engine Scrapped Exchange Tracking**: Restructured the mathematical revenue core of the sandbox and sales engine. `runForensicAccounting` now explicitly separates donor exchanges (`Pre-Ship`, `Post-Ship`, `Scrapped Exchange`) into a dynamic `donorCreditPool` to avoid Shopify CSV inflation, and rigidly tracks actual concession refunds vs. balance credits. Added `Scrapped Exchange` to the UI dropdowns across Packerz and Sales ledgers to enforce true COGS retention on abandoned items.

## [1.3.9] - 2026-06-02

### ✨ Features & Bug Fixes
- **Global Concurrency Button Locking**: Upgraded the universal `executeWithButtonAction` locking mechanism to natively accept DOM elements, and deployed it across Stockz, Packerz, Print-Queue, and Batchez data-mutating buttons to physically block spam-clicking and duplicate database entries. 
- **Packerz UI Harmonization**: Increased the padding and typography sizing of the Packerz `CHECK ALL`, `UNCHECK`, and `ADMIN FULFILL` buttons to perfectly match the heft of the standard `batchez` production layouts. Upgraded the Archive `UNARCHIVE` button to a glowing neon green solid state.
- **Realtime Snapshot Rendering Lockup Fix**: Patched a massive UI thread lockup bug triggered during full database Snapshot Restorations. Injected a 50ms Javascript `setTimeout` debounce buffer into the Supabase Realtime synchronization loop in `system-realtime-sync.js`, forcing the application to batch the thousands of database updates before re-drawing the DOM once.

### 🧹 Chores & Cleanup
- **Realtime Linter Warnings**: Fixed the remaining 6 `no-undef` ESLint warnings in `system-event-delegator.js` and `system-realtime-sync.js` by explicitly prepending global `window.` namespaces.

## [1.3.8] - 2026-06-02

### ✨ Features & Bug Fixes
- **Hardware-Accelerated Scanner Stability** (ix/cycle-count-camera): Resolved a critical edge case where tall (portrait) camera feeds caused the HTML5Qrcode hardware-accelerated scanning engine to drop frames. Dynamically calculated the qrbox boundaries to guarantee the target reticles never protrude into the HTML letterbox padding. Re-enabled 30fps hardware acceleration with zero CPU lag and sub-3ms scan times.

## [1.3.7] - 2026-06-02

### ✨ Features & Bug Fixes
- **Check All QA Automation** (`feat/packerz-check-all`): Introduce a "Check All" utility within the Packerz SOP Viewer Modal specifically for the Mandatory Quality Checklist section, allowing operators to bulk-clear standard textual QA checks.
- **Packerz Post-Ship Exchange Fix**: Bypassed physical inventory deduction for `Post-Ship Exchange` items to harmonize packerz execution logic with strict forensic accounting ledger calculations.
- **Label Print Tracking & Visual Designer** (`feat/label-print-tracking-and-designer`): Bridge Barcodz and the BOM by injecting dynamically tracked `BARCODE_LABEL:::` components to track produced SKU stickers, and introduce a Vanilla JS physical-unit visual template designer.

### 🧹 Chores & Cleanup
- **Label Designer Global Scoping** (`chore/lint`): Fixed `no-undef` warnings by explicitly scoping designer functions to the `window.` global scope inside event handlers.
- **Token Tracking Metadata Purge** (`chore/rules`): Removed all legacy AI token tracking requirements globally from the Bucket List and all automated intake workflows.
- **NPM Package Security Updates** (`chore/dep-patch-updates`): Executed `npm update` to safely bump development dependencies: `eslint` (10.4.0 -> 10.4.1) and `supabase` (2.101.0 -> 2.102.0) safe patch versions.
- **Escape Double Quotes in DOM Interpolation** (`fix/recipe-quotes`): Fix the UI breaking bug when rendering product names with double quotes in the Recipez pane.
- **ESLint Warnings Sweep 2** (`debt/eslint-warnings-sweep-2`): Resolve the 13 ESLint warnings across packerz, production-module, and system-realtime-sync to achieve a completely silent terminal.
## [1.3.6] - 2026-06-02

### ✨ Features & Bug Fixes
- **BOM Manager Sub-Recipe Navigation** (`feat/ui-bom-manager-sub-recipes`): Enhanced the main BOM Manager table and the Bulk Add Modal to natively support clickable sub-assembly, 3D print, and custom label nested recipes. Clicking a sub-recipe instantly loads it into the active viewer, eliminating manual catalog searches.
## [1.3.5] - 2026-06-01

### ✨ Features & Bug Fixes
- **Unified SKU & Barcode Parity Engine** (`feat/unified-sku-barcode-parity`):
  - **Storefront Alias Deduplication:** Merged mapping metadata from redundant Shopify SKU rows to their corresponding product variant title rows, deleting all 146 redundant database records.
  - **Edge Functions Hardening:** Updated `shopify-force-sync` and `shopify-webhook` Edge Functions to only upsert a single variant title row, storing the variant SKU code in `shopify_sku`.
  - **Memory Cache Optimization:** Modified `index.html` loading logic to register both title and SKU in-memory keys in `aliasDB` (flagging the SKU key as `is_memory_only`), and updated `renderAliasManager` to skip rendering duplicate memory-only SKU rows.
  - **Barcode Collision Resolution:** Patched `getItemBarcodeValue` in [packerz-module.js](file:///d:/GitHub/neogleamz.github.io/assets/js/packerz-module.js) to resolve storefront SKUs without custom barcodes to their own unique emulated deterministic barcodes, rather than the recipe's fallback barcode.
  - **Dynamic SKU Emulation:** Upgraded `getItemSKUValue` in [packerz-module.js](file:///d:/GitHub/neogleamz.github.io/assets/js/packerz-module.js) to dynamically format storefront names into emulated SKU codes (e.g. `NG-1337-RAILZ-PROTOTY`).
  - **Deduplicated Database Cleanup:** Cleared colliding fallback barcodes from database records for 4 storefront aliases (including `RAILZ Prototypes`).
  - **Safe Mapping Fallback:** Updated `click_saveAliasMapping` and `resolveOrphanSKUMapping` in [sales-module.js](file:///d:/GitHub/neogleamz.github.io/assets/js/sales-module.js) to prevent saving duplicate recipe barcodes into the database on new map actions.
- **Sync Catalog UI & Progress Feedback Terminal**:
  - **Button Sizing & Styling Parity:** Transformed `🔄 SYNC CATALOG` in [index.html](file:///d:/GitHub/neogleamz.github.io/index.html) to use the neon blue class `.btn-blue-neon` with matching padding, font-size, and font-weight to align perfectly with the green `+ ADD NEW` button.
  - **Non-Squishing Header Layout:** Restructured the card header's flex columns to ensure the buttons container has `flex: 0 0 auto` and won't shrink or wrap to a double-line on smaller viewports.
  - **Real-time Logging Terminal:** Built a collapsible dark terminal box `#catalogSyncTerminalContainer` and a real-time streaming output helper `catalogSyncTrace()` in [sales-module.js](file:///d:/GitHub/neogleamz.github.io/assets/js/sales-module.js) to print step-by-step sync feedback (session validation, Edge Function fetch status, count results) directly in the UI instead of using browser alert popups.
- **Tab Loading Performance Fix (Stock Yield Simulation)**:
  - **Transactional Rollback Optimization:** Refactored the recursive `simCanBuild` function in [neogleamz-engine.js](file:///d:/GitHub/neogleamz.github.io/assets/js/neogleamz-engine.js) to utilize a lightweight `undoLog` array transactional rollback approach instead of cloning the entire inventory dictionary at every recursive depth.
  - **21x Speedup:** Benchmarks confirm execution time dropped from **65ms to 3ms**, resolving the 2-second UI freeze when navigation tabs are clicked.
- **Paper Stock Manager Alignment & Drag Reordering**:
  - **Column Alignment Fix:** Fixed a column alignment bug in the Paper Stock Manager table by wrapping raw table row strings in `<table><tbody>` prior to DOMPurify sanitization.
  - **HTML5 Drag-and-Drop Reordering:** Implemented native drag-and-drop reordering for paper profiles, saving the new order to Supabase and instantly updating print selection dropdowns.
- **UI Contrast & Readability Enhancements**:
  - **High Contrast Typography:** Increased font size and contrast of SKU (bold sky blue `#38bdf8`) and Barcode (bold orange `#f97316`) values on Barcodz catalog cards and spooled print queue sidebar items.

## [1.3.4] - 2026-05-31

### ✨ Features & Bug Fixes
- **Physical Audit Console Aesthetics & Unified Layout**:
  - **Color Synchronization**: Synchronized the text and badge colors of the physical audit blocks to utilize matching hex codes from the main STOCKZ raw inventory page (e.g. purple `#8b5cf6` for prototypes, blue `#3b82f6` for production).
  - **Unified 6-Column Balances**: Refactored the raw goods audit card grid to render in a complete 6-column metrics grid (Purchased, Proto Consumed, Prod Consumed, Total Consumed, Scrapped, Expected Stock) for total accounting parity across raw materials and recipes.
- **Layerz Print-Queue Prototype Accounting Fix**:
  - **Spawning & Math Sync**: Patched `addPrintJob` and `executePrintInventoryMath` in [print-module.js](file:///d:/GitHub/neogleamz.github.io/assets/js/print-module.js) to propagate and capture Prototype batch types. This ensures raw material consumption and completed printed yield are routed cleanly to prototype metrics instead of production metrics.
- **STOCKZ Left FGI Pane Enhancements**:
  - **3D Prints Column Alignment**: Appended the missing **`CONS`** (consumed) column to the **3D Prints** category table inside FGI in STOCKZ, aligning its layout perfectly with the other finished goods panels.
- **Stockz Audit Planning Console & Calibration Adjustments** (`feat/stockz-audit-planning-console`):
  - **Audit & Reconcile UI:** Deployed a glassmorphism Audit Console supporting both Physical Count Reconciliation (auto-calculating delta offsets) and Quick delta adjustments with Average COGS financial impact calculations.
  - **Count & Offset Calibration:** Built interactive `+` and `-` calibration buttons to increment/decrement shelf counts and delta offsets for rapid, error-free physical stock updates.
  - **Stock Adjustment Logs:** Integrated an interactive, monospaced stock adjustments history panel displaying recent write-offs with live valuation impacts, reason codes, operator signatures, and note blocks.
  - **Velocityz Forecaster Grid Wrapping & Sanitization:** Resolved a grid wrapping bug inside the Velocityz Forecaster where finished goods rendered horizontally in a single wrapped row. Wrapped raw rows inside a parent `<table>` during DOMPurify sanitization to block HTML parser tag-stripping and nested flexbox elements to guarantee standard tabular column alignment.
- **SOP Viewer Header Horizontal Button Layout & State Restoration** (`debt/security-insertAdjacentHTML`):
  - **SOP Viewer Checklist State Restoration:** Fixed checkbox and input "amnesia" on re-opening cleared SOP Checklists by implementing a robust database-backed state synchronization restorer using `sop_archives`.
  - **Horizontal Modal Header Button Layout:** Overrode global `button { width: 100% }` constraints by establishing a native CSS inline-flex rule for `#sopViewerHeaderButtons` and child button elements, forcing `PRINT SOP`, `EDIT`, and `CLOSE` to render horizontally on a single line with perfect desktop and mobile touch-target scaling.
  - **Pre-Flight Continuous QA Cleared:** Verified 100% clean builds with zero regressions across all 30 Jest test suites and full warning-free linter runs.
- **Orphan Root Files Relocation & Whitelist Hardening** (`debt/orphan-root-files`):
  - **Directory Relocation:** Relocated interactive remote utilities `remote-capture.html` and `remote-scanner.html` from the repository root to the `/tools/` subdirectory to resolve loose-file whitelist violations.
  - **Dynamic Pathway Sync:** Standardized URL generators inside both `packerz-module.js` and `inventory-module.js` to point to `/tools/remote-capture.html` and `/tools/remote-scanner.html` dynamically over local Wi-Fi.
  - **Pre-Commit Whitelist Hardening:** Tightened the git pre-commit hook to remove historical, obsolete root entries (`test_print.html`, `diagram-1.svg`), strictly keeping the root isolated for key configuration files.

## [1.3.3] - 2026-05-31

### ✨ Features & Bug Fixes
- **STOCKZ Raw Inventory Grid Upgrades** (`feat/stockz-raw-inventory-upgrades`):
  - **Global Search Input:** Wrapped the right split pane with a vertical flex container and added a styled search bar (`rawInvSearch`) above the table.
  - **Inline Column-Level Filters:** Added a sticky inputs row in the `<thead>` of the Raw Inventory grid to enable real-time filtering per column.
  - **Neogleamz Product Column Integration:** Projected the Neogleamz Product (`c.neoProd`) column from the catalog cache projection into the grid as the leftmost column for enhanced categorizations.
  - **Focus & Selection Preservation:** Built a Vanilla JS cursor focus-range restoration handler to ensure frictionless typing when using column filters.
  - **Defensive Resizer Adaptability:** Upgraded horizontal draggable resizer logic to target the wrapper container, protecting vertical split scale ratios on viewport resize.

## [1.3.2] - 2026-05-28

### ✨ Features & Bug Fixes
- **Unified Branding & Dynamic Loading Status**:
  - **Refined Command Center Header Subtitle**: Simplified the application header subtitle to `"COMMAND CENTER"` with a premium, high-tracking uppercase aesthetic. Used `8px` letter-spacing, a matching `-8px` horizontal margin offset to ensure mathematical centering, and a fluid font-size range: `clamp(11px, 0.8vw, 13px)`. Added robust overflow overrides to completely block layout truncation and ellipsis issues.
  - **Login & Loading Screen Alignment**: Replaced the white subtitle on the login and loading screen with the identical neon orange (`#f97316`) spaced header branding, utilizing a `-12px` negative margin to pull the elements tight and eliminate vertical transparent space.
  - **Dynamic Green/Red Initialization states**: Upgraded the loading screen's progress bar and title (`INITIALIZING SYSTEM`) to default to glowing emerald green (`#10b981`) for a healthy status signal. Rewrote `setBootProgress()` to dynamically shift the entire overlay to caution red (`#ef4444`) and display `SYSTEM BOOT FAIL` on failed authentication or database sync blocks.
  - **Operator Debug Delay**: Injected an asynchronous `2000ms` visual pause in the boot error catch handlers, allowing system diagnostics to be fully read before gracefully reverting back to input fields.

## [1.3.1] - 2026-05-28

### ✨ Features & Bug Fixes
- **Custom Label Dropdown Categorization** (`bug/labelz-dropdown-categorization`):
  - **Dedicated Optgroup**: Refactored the `populateDropdowns()` function in `index.html` to intercept recipes flagged with `is_label: true` and cleanly group them under a dedicated `🏷️ CUSTOM LABELS` optgroup.
  - **Dynamic Emojis**: Mapped the custom emoji defined for the label (or a default `🏷️` tag) into the dropdown option, preventing them from using the standard box emoji `📦` and their fallback mapping to Retail Products.
  - **Exposing in Secondary Selectors**: Segmented custom labels into their own category and successfully integrated them into secondary dropdowns (`batchProductSelect` for Batch builds and `aliasRecipeSelect` for SKU aliases) to allow custom batch runs and aliasing.


### ✨ Features & Bug Fixes
- **Cycle Count Dual-Preview Live Sync & Mobile Cockpit** (`feat/cycle-count-dual-preview`):
  - **Dynamic Preview Routing Options**: Added support for PC only, Phone only, and simultaneous Dual-Preview configurations to sync views between devices in real-time.
  - **High-Fidelity Mobile Cockpit**: Deployed a fully functional in-browser mobile dashboard inside [remote-scanner.html](file:///d:/GitHub/neogleamz.github.io/remote-scanner.html), allowing operators to select items natively, check stock balances (PROD, PROTO, CONS, SCRAP, ADJ), enter physical counts, and sync instantly to the PC.
  - **Auto-Zoom Prevention standard**: Configured the `<select>` dropdown and numeric inputs to exactly `16px` and `22px` font-sizes to physically prevent standard iOS Safari viewport auto-zooming.
  - **Single-Viewport Mobile Framing**: Streamlined the vertical layout parameters to exactly fit standard mobile viewport heights without forcing vertical scrolling—moderating the camera canvas to `220px` and active button heights to `44px`.
  - **Bidirectional "Close" Portal Integration**: Replaced the "Discard" button with a robust `✕ Close` workflow, closing the camera stream, broadcasting channel teardowns to close the PC Cycle Count manager modal, and rendering a stylized full-screen `🚪 Session Closed` overlay.
  - **Flicker-Free Real-Time Handshakes**: Implemented asynchronous session token guards on both the PC broadcaster and mobile listener to eliminate temporary red authorization warning flashes on initial websocket connections.
  - **Supabase Realtime Telemetry**: Refactored the launch broadcast in [inventory-module.js](file:///d:/GitHub/neogleamz.github.io/assets/js/inventory-module.js) to explicitly call `.httpSend()` for stateless wakes, completely resolving future Realtime warning fallbacks.

## [1.2.0] - 2026-05-28

### ✨ Features & Bug Fixes
- **High-Fidelity Remote Mobile Camera Sync & Preview** (`feat/mobile-camera-sync`): Overhauled the remote camera framework to deliver direct camera and gallery fallback support for the SOP Editors and Cycle Count managers, resolving device-side capture timing bugs.
  - **Dynamic Shutter & Selector Controls**: Segmented switchers between direct CAMERA (`capture="environment"`) and GALLERY fallback modes.
  - **Phone Staging Queue**: Scrollable haptic thumbnail cards on the phone portal with preview popups and delete clicks.
  - **Supabase Storage Deletes**: Initiator-driven garbage collection pipelines that purge discarded files from `sop-media` storage buckets.
  - **Double-Lock Security & Reconnections**: Zero-rescan automatic reconnect wake-ups and clean PC socket tear-downs on modal close or dashboard initiator changes.
  - **Startup Sound Suppression**: Robust DOM element inspection checks to completely silence start-up capture dings and beep notifications on dashboard loading.
  - **Aesthetic Polishing**: Dynamic local IP override card hiding, redundant pulsing phone emoji removal, and load screen version telemetry.
- **Login Theme Synchronization & Persistence** (`bug/login-theme-sync-issue`): Resolved the issue where the login card and progress overlay were locked in dark mode even if a light theme preference was saved. Transformed styles to consume dynamic CSS variables (`var(--bg-body)`, `var(--bg-glass)`, `var(--text-main)`) and updated the Neogleamz logo to dynamically swap orange/white vectors on theme change.
- **Login Boot Progress Modal** (`feat/login-boot-progress-modal`): Prevented operators from interacting with the main dashboard during system boot sequences by introducing a gorgeous glassmorphism loading overlay inside the login card. Added dynamic linear track animations, monospaced micro-diagnostic logs reporting parallel ledger synces in real-time, and blocked raw view entry until assets are 100% computed.
- **SOP Editor Checklist Photo & Add Step Fixes** (`bug/sop-editor-photo-checklist`): Resolved the non-functional photo buttons on the checklist side of all SOP editors (Batchez, Layerz, Packerz) by dynamically routing event delegators, fixed the broken bottom "+ ADD PROCEDURE STEP" button `TypeError` and `ReferenceError` crashes, and overhauled the step data extractor to cleanly save empty rich-text rows when valid media attachments are present.

## [1.1.2] - 2026-05-24

### ✨ Features & Bug Fixes
- **Socialz Cards Flex & Scaling Fix** (`style/socialz-cards-flex-scaling`): Refactored the SOCIALZ audience grid and cards to scale fluidly, snap perfectly to columns, and never chop off on the right across all viewport widths by using clean `minmax(0, 1fr)` and card-level flex bounds.

### 🛡️ Security & Audits
- **Red Team Security Pentest** (`epic/red-team-audit`): Dispatched Teamwork Swarm background workers to perform static analysis and dynamic input audits. Verified that 100% of DOM injection points are properly secured using window.safeHTML or DOMPurify, resulting in 0 vulnerable pathways.
- **Legacy Code Audit & Refactor** (`epic/legacy-code-janitor`): System-wide review of core active template files to ensure compliance with modern block-scoping variables, event delegators, and the absolute elimination of inline event handlers.

### 🧹 Chores & Cleanup
- **Orphan Scripts Relocation** (`debt/orphan-scripts-root`): Relocated `dump_buttons.py` and `trace3.py` from the root directory to the scripts/ directory using standard git mv to maintain perfect rename tracking and history.
- **Documentation & Visual Asset Relocation** (`debt/documentation-consolidation`): Consolidated loose root documentation (`nomenclature_dictionary.md`, `task_engine_evolution.md`, `test_shared.md`) and compiled vector SVGs (`diagram-1.svg`) into the `/docs/` subdirectory. Safely deleted legacy rotated barcode test snippet `test_print.html` and updated all system whitelists in the pre-commit hooks, core safety rules, and the App Master Reference to enforce absolute root isolation (Core Safety Protocol 6).

## [1.1.1] - 2026-05-24

### ✨ Features & Bug Fixes
- **Recommission Avatar Engine** (`feat/unavatar-supabase-sync`): Re-enabled the Avatar Migration Engine to fetch skater avatars from unavatar.io, upload them to Supabase, and resolve external reliance.
- **Avatar Upload Storage Fix** (`fix/socialz-avatar-upload`): Restored `avatars` storage bucket constraints and manual upload form inputs to prevent profile save failures.
- **ESLint Warnings Sweep & Bidirectional Rotation Sync** (`debt/eslint-warnings-sweep`): Resolved all static linter warnings, deployed a Canvas prototype baseline hotfix for Fabric.js CDN compatibility, and built inline slider-number input widgets with bidirectional binding for the FULFILLZ -> LABELZ Pane designer.

### 🧹 Chores & Cleanup
- **Hub Hierarchy & Nomenclature Audit** (`chore/hub-hierarchy-nomenclature-audit`): Mapped canonical schema boundaries and nomenclature across Hubz, Panes, and Modals, auditing the repository to align with SK8Lytz App standards.
- **Task Engine Competitive Analysis** (`research/task-engine-competitive-analysis`): Conducted detailed competitive architectural studies against Monday/Asana to plan next-generation features.
- **Orphan Scripts Relocation** (`debt/cleanup`): Pruned and organized loose root scripts, moving `check_syntax.js` to the `scripts/` directory.
- **HTML DOM Hardening** (`debt/security`): Secured inline scripts and iframe parsing configurations inside `qa-dashboard.html` with safeHTML wrappers.
- **Safety and Persona Protocols Evolved** (`chore/core-safety-evolution`, `chore/coding-preferences-evolution`): Codified strict bug-branching requirements, clickable hyperlinks, and standard alertPersonas.

## [1.1.0] - 2026-05-22
### ✨ Features & Bug Fixes
- **Responsive Flex QA Framework** (`feat/responsive-flex-qa-framework`): Develop a standardized testing protocol and/or automated toolset to test every page and full-screen modal at varying desktop and mobile resolutions, ensuring 100% adherence to pure Flex standards without clipping headers, buttons, or elements.
## [1.0.57] - 2026-05-22
### ✨ Features & Bug Fixes
- **Global Error Telemetry Wrapper** (`feat/global-error-telemetry`): Implemented a global execution wrapper in the system event delegator to catch, log, and surface 100% of UI events, interactions, and silent errors directly to the Diagnostics Console with full stack traces and subtle styling.

## [1.0.56] - 2026-05-22
### 🧪 Automated Testing
- **Jest Test Coverage Audit** (`test/audit-jest-coverage`): Refactored the testing framework to use standard `require()` instead of `eval()`, unlocking accurate Istanbul coverage matrices for math, sales, inventory, production, and CEO engines. Mocked `DOMPurify` to ensure clean terminal output.

## [1.0.55] - 2026-05-22
### 🧹 Chores & Cleanup
- **Legacy Audit File-by-File Sequence**: Executed `/legacy_audit` and systematically eradicated technical debt, absolute positioning, inline onclick handlers, and enforced modern ES6 Vanilla JS standards across the following modules:
  - `scraper-module.js` (`refactor/audit-scraper-module`)
  - `socialz-module.js` (`refactor/audit-socialz-module`)
  - `system-event-delegator.js` (`refactor/audit-system-event-delegator`)
  - `system-realtime-sync.js` (`refactor/audit-system-realtime-sync`)
  - `system-tools-module.js` (`refactor/audit-system-tools-module`)
  - `system-version.js` (`refactor/audit-system-version`)

## [1.0.54] - 2026-05-21
### 🧹 Chores & Cleanup
- **Legacy Audit File-by-File Sequence**: Executed `/legacy_audit` and systematically eradicated technical debt, absolute positioning, inline onclick handlers, and enforced modern ES6 Vanilla JS standards across the following modules:
  - `sales-module.js` (`refactor/audit-sales-module`)
- **ESLint Config Fixes**: Migrated legacy `.eslintignore` logic directly into `eslint.config.mjs` to resolve the persistent `ignores` deprecation warning.

## [1.0.53] - 2026-05-21
### 🧹 Chores & Cleanup
- **Legacy Audit File-by-File Sequence**: Executed `/legacy_audit` and systematically eradicated technical debt, absolute positioning, inline onclick handlers, and enforced modern ES6 Vanilla JS standards across the following modules:
  - `production-module.js` (`refactor/audit-production-module`)

## [1.0.52] - 2026-05-21
### 🧹 Chores & Cleanup
- **Legacy Audit File-by-File Sequence**: Executed `/legacy_audit` and systematically eradicated technical debt, absolute positioning, inline onclick handlers, and enforced modern ES6 Vanilla JS standards across the following modules:
  - `print-module.js` (`refactor/audit-print-module`)

## [1.0.51] - 2026-05-21
### ✨ Features & Bug Fixes
- **SOP Live Telemetry & Nested Sync Fixes** (Ad-Hoc): Mapped the missing `input_renderDashboardTelemetryPreview` event listener natively to the telemetry render engine to enable live real-time UI previews in all SOP checklist editors. Refactored the `saveMasterSOP` Batchez refresh logic to recursively search `currentWO.routing` objects, guaranteeing that modifying nested sub-assembly recipes natively forces an immediate DOM redraw of the parent Work Order UI.

## [1.0.50] - 2026-05-21
### ✨ Features & Bug Fixes
- **Task Engine 'T' Shortcut Fix** (`bug/task-engine-shortcut-t-regression`): Fix the regression where pressing 'T' in the task engine no longer starts creating a new task under the "No Section" bucket for rapid-fire task entry, and correctly route users from other hubs natively without triggering DOM node exceptions on Escape.

### 🧹 Chores & Cleanup
- **Legacy Audit File-by-File Sequence**: Executed `/legacy_audit` and systematically eradicated technical debt, absolute positioning, inline onclick handlers, and enforced modern ES6 Vanilla JS standards across the following modules:
  - `index.html` (`refactor/audit-index`)
  - `task-engine.js` (`refactor/audit-task-engine`)
  - `analytics-module.js` (`refactor/audit-analytics-module`)
  - `barcodz-module.js` (`refactor/audit-barcodz-module`)
  - `bom-module.js` (`refactor/audit-bom-module`)
  - `ceo-module.js` (`refactor/audit-ceo-module`)
  - `inventory-module.js` (`refactor/audit-inventory-module`)
  - `labelz-module.js` (`refactor/audit-labelz-module`)
  - `neogleamz-engine.js` (`refactor/audit-neogleamz-engine`)
  - `orders-module.js` (`refactor/audit-orders-module`)
  - `packerz-module.js` (`refactor/audit-packerz-module`)

## [1.0.49] - 2026-05-21
### ✨ Features & Bug Fixes
- **Hide 3D Printed SOPs in Stage 3** (`feat/batchez-hide-3dprint-sops-stage3`): Ensure 3D printed SOPs do not display in Stage 3 of the Batchez work order process.
- **Socialz "System Fault" on Save** (`bug/socialz-system-fault-error`): Suppressed cross-origin and Chrome Extension noise (e.g. LastPass DOM scanning crashes) from triggering the global "System Fault: Unknown Error" UI popups.

### 🧹 Chores & Cleanup
- **Socialz ESLint Cleanup** (`debt/socialz-eslint-warnings`): Resolved 3 ESLint warnings in `socialz-module.js` to achieve zero warnings in the module.
- **Task Engine Legacy Variable Refactor** (`debt/task-engine-legacy-var`): Migrated legacy `var` declarations in `task-engine.js` to block-scoped `const` to enforce modern ECMAScript standards.
- **Supabase JS Update** (`chore/dep-supabase-js-update`): Updated `@supabase/supabase-js` from 2.105.4 to 2.106.1.
- **DOMPurify Update** (`chore/dep-dompurify-update`): Updated `dompurify` from 3.4.4 to 3.4.5.
- **Supabase CLI Update** (`chore/dep-supabase-cli-update`): Updated `supabase` CLI from 2.98.2 to 2.101.0.

## [1.0.48] - 2026-05-21
### Features & Bug Fixes
- **System Version Telemetry Restoration**: Fixed a critical telemetry disconnect where the "System Ready Unknown" message was being rendered in the Command Center logs. Refactored the `NEOGLEAMZ_VERSION` parsing logic in the global sandbox to strictly utilize `window.NEOGLEAMZ_VERSION` payload mapping, bypassing aggressive ESLint namespace destruction and properly displaying live versions.
- **Pre-Commit Hook Engine Patched**: Updated the `bump-system-version.js` regex parser to flawlessly mutate the new `window.*` syntax on commits, re-establishing continuous integration parity.
## [1.0.47] - 2026-05-21
### Features & Bug Fixes
- **Recursive Subtask Rendering**: Implemented a recursive `renderTaskTree()` function in the Task Engine to elegantly render infinite N-depth nested subtasks, directly fixing a bug where dragging a task into another subtask's wrapper caused its descendants to become invisible.
- **Master Checkbox Glassmorphism Sync**: Systematically upgraded the master "Select All" table headers and the unified Archive view rows to match the modern `border-radius: 4px` glassmorphism aesthetic utilized by inline tasks, ensuring 100% UI checkbox parity.
## [1.0.46] - 2026-05-21
### Features & Bug Fixes
- **Socialz Missing Avatars** (`bug/socialz-missing-avatars`): Updated the Socialz page logic to properly pull and display an avatar for each skater by iterating through their available social media links if the primary one is missing. Implemented a native manual upload UI for edge-case skaters blocked by Unavatar rate limits, storing images directly to Supabase Storage.

## [1.0.45] - 2026-05-21
### Features & Bug Fixes
- **Layerz Stage 3 Cleaning Timers & Independent Yield Tracking**: Overhauled the Cleaned/Post-Processing Stage (Stage 3) to accurately track its own independent yield and time, separating it from the Bed Run Manager. Added Live Timer Control (start, pause, resume) and Context-Aware Part Count calculations. Integrated automatic Recovery Print generation without double-charging raw material inventory.
- **Inventory Reset Stock Levels Button Fix**: Fixed the orphaned "⚠️ Reset Stock Levels" button by re-implementing the missing `window.resetInventoryConsumption()` logic to properly wipe the `inventory_consumption` table and correctly refresh the local UI caches.

## [1.0.44] - 2026-05-20
### Features & Bug Fixes
- **Always Render Empty "No Section" Bucket** (`feat/task-engine-always-show-no-section`): Task Engine: Ensure that an empty "No Section" bucket (with the "+ Add Task..." dropzone) is always rendered natively in all views (Inbox, My Tasks, Projects, etc.), even if there are zero tasks currently without a section. This allows users to instantly create a task without having to create a section first. Also tightened UI rendering logic to fix phantom padding gaps on empty section lists.

## [1.0.43] - 2026-05-20
### Features & Bug Fixes
- **Shopify Missing Order Sync** (`bug/shopify-missing-order-sync`): Restored Shopify webhook integration by removing strict JWT verification on edge functions. Built a secure native Edge Function and a visual UI modal (`shopify-force-sync`) to manually ingest dropped Shopify JSON payloads cleanly into the database.
- **Purge Inline onclick Handlers (bom-module.js)** (`refactor/audit-bom-module`): Migrated all inline `onclick`, `onmouseover`, and `onmouseout` handlers in the Recipe Manager UI to `data-app-click` delegators registered in `system-event-delegator.js`. Replaced inline hover styles with standard Vanilla DOM classes to enforce Vanilla DOM Mastery standards and resolve XSS risk vectors.
- **Fix Task Modal Inbox Routing** (`fix/task-modal-routing`): When using CTRL+K to open the global task modal, clicking the "go to inbox" and "create new task" buttons failed to route the user. Refactored `system-event-delegator.js` logic to chain visibility states, hiding the Command Palette and explicitly forcing the Task Planner to open and switch views correctly.
- **Task Engine Project Section Colors** (`feat/task-engine-project-section-colors`): Updated the task engine UI so that when viewing a project, the sections dynamically inherit the color assigned to that project.
- **Infinite Nested Subtasks & UI Auto-Fit Density** (`feat/infinite-nested-subtasks`): Supported infinite nested subtasks (n-level hierarchy) and drag-and-drop subtask repositioning in the Task Engine. Implemented an extreme Auto-Fit UI rendering trap (`width: 0px` table layout override) to globally force tight data density and elegant ellipsis truncation across all modular data grids.

### Chores & Maintenance
- **Resolve Legacy no-undef Warnings**: Systematically audited and resolved the ~2,131 `no-undef` ESLint warnings globally across the Vanilla JS codebase to harden module architectures and enforce strict browser-sandbox scoping.
- **Resolve Persistent no-unused-vars Warnings**: Systematically audited and resolved the 158 persistent `no-unused-vars` ESLint warnings across multiple modules to harden the application and achieve a strict 0 Errors, 0 Warnings ESLint status.

## [1.0.42] - 2026-05-17
### Security & Hotfixes
- **Unguarded innerHTML Assignments**: Wrapped all dynamic `error.message` injections in `index.html` with the `window.safeHTML()` protocol to strictly prevent Cross-Site Scripting (XSS) payloads.

### Chores & Maintenance
- **Workflow Orchestration Refinement**: Updated the `bucketlist` workflow rules to explicitly differentiate between Single-Task Epics and Multi-Part Epics, correctly suggesting `[/ship_it]` and `[/release]` for single-tasks rather than trapping the user in a `[/finalize_epic]` conflict loop.

## [1.0.41] - 2026-05-17
### Features & Bug Fixes
- **Fix Light/Dark Mode Button & Tasks UI**: Removed duplicate toggleTheme function that broke the dark mode button, and restyled the Tasks button/badge to purple to distinguish from Logout red.

## [1.0.40] - 2026-05-17
### Features & Bug Fixes
- **Webhook Idempotency Race Condition Fix**: Refactored the Shopify `orders/create` Edge Function to aggregate identical line items organically, and implemented a strict `UNIQUE(order_id, storefront_sku)` constraint to the PostgreSQL `sales_ledger`. This guarantees mathematical parity during millisecond-simultaneous webhook triggers and totally eliminates duplicate record generation inside the financial trace pipeline.

## [1.0.39] - 2026-05-17
### Chores & Maintenance
- **Orphan Script Cleanup**: Cleaned up orphaned utility scripts and tests (Python scripts in `tools/`, `test-dompurify.js` in root, `test_supabase.js` and `Whydidthishappen.md` in `tools/`). Relocated or purged them to maintain project hygiene.
- **Dependency Hardening**: Executed `npm update` to safely bump `dompurify`, `eslint`, `jest`, and `supabase` to their latest patch/minor versions.
## [1.0.38] - 2026-05-17
### Features & Bug Fixes
- **SOP Print Formatting Options**: Replaced the static "Print SOP" button with a 3-mode print modal allowing users to choose between Checklist, Rich Text, or Full SOP output. Applied proper print styling to checklists (`#Headers` → formatted section headings, `> Subtexts` → styled callout blocks). Standardized all 4 SOP button bars (Master Production, Master Packerz, Inline Packerz, Inline Batchez) into compact, responsive single-row pill layouts. Fixed Rich Text toolbar flex overflow — `rt-toolbar` now wraps gracefully at narrow widths, the font-size select is clamped to `max-width:100px`, and the PHOTO/UPLOAD/NEW URL action row uses `flex-wrap:wrap` with `white-space:nowrap` per button.

### Chores & Cleanup (Boy Scout)
- **Duplicate Case Label Elimination**: Removed 2 dead duplicate `no-duplicate-case` ESLint errors in `system-event-delegator.js`. Renamed `click_window_openPrintSOP_currentPri` → `click_window_openLayerzPrintSOP_currentPri` (3D Layerz-specific SOP handler) and `click_printPackerzSOP` → `click_printPackerzSOP_legacy` (legacy pre-modal handler) to restore correct event routing and eliminate unreachable dead code.

## [1.0.37] - 2026-05-17
### Features & Bug Fixes
- **SOP Direct File Upload**: Implemented direct file uploading to Supabase Storage for both checklist items and rich text attachments. Replaced the non-functional "MEDIA" button in the checklist to utilize this new upload flow.

## [1.0.36] - 2026-05-17
### Features & Bug Fixes
- **WebRTC Camera Integration for SOPs**: Integrate the WebRTC camera functionality (currently used for cycle counts) into the SOP editor and active SOP worker views. Allow users to natively take physical photos of their work in progress, automatically upload the image assets to Supabase Storage, and inject the direct image link into the active SOP document/step.

### Chores
- **Project Structure Cleanup & Organization**: Cleaned up and organized the whole project structure. Ensured that leftover/test files in the root were either deleted or moved to proper directories, and established a clear folder structure for everything to prevent random files accumulating in the root.

## [1.0.35] - 2026-05-17
### Features & Bug Fixes
- **Intelligent Recipe Repair Suite**: Finalized the "Auto-Repair" workbench for the Recipe Integrity Manager. Implemented a seamless global "Fix All" bulk-repair command to easily reconcile orphaned component keys. Optimized the UI for improved responsiveness with precise Red-to-Green visual feedback during recipe association corrections, and stabilized all staging and commitment workflows.

## [1.0.34] - 2026-05-16
### Features & Refactors
- **Implement Sitewide Supabase Websockets**: Expanded real-time synchronization globally across the entire application. Wired up `supabaseClient.channel` to listen to all core tables for `postgres_changes`. Updated local DB caches in real-time and injected UI redraws. Handled project-level section logic across personal task views.

## [1.0.33] - 2026-05-16
### Features & Refactors
- **Personalized Task Sections & Drag-and-Drop Re-parenting**: Make task sections unique per user in personal views (Inbox, My Tasks, In Progress, Completed) while keeping them uniform in organization-wide projects. Unassigned tasks (with proper section/project context) must remain visible in the Inbox. Assigned tasks and completed assigned tasks must be visible in My Tasks. Enable creating tasks under a "non assigned" section, and allow drag-and-drop to reorder tasks across sections or dynamically re-parent tasks as subtasks.

## [1.0.32] - 2026-05-16
### Bug Fixes
- **UI State Refresh Prevention**: Fixed the bug where creating a new item in EDITZ caused a full page refresh and redirected to the Stockpilez hub. Prevented default form submission behaviors across the application to ensure the user stays on the current page during manual CRUD operations.

### Features & Refactors
- **EDITZ Bulk Edit Modal**: Created a "Bulk Edit" button in the EDITZ tab that opens a fullscreen modal, letting the user search and mass edit all items. It functions like the sandbox staging environments for imports in NEXUZ, allowing the user to view and verify all changes before committing and approving the final upload.
- **Global Column Truncation Standard**: Ensured all columns in data grids properly truncate with ellipsis (...) when resized too small, preventing text from overlapping adjacent columns. Documented this as a global UI standard in the Master Reference and applied across all pages.
- **Asana-style Inline Task Creation**: Refactored the Task Engine UI to support creating tasks and sections directly inline via rapid-entry rows, similar to Asana, without requiring modals or top-level dropdowns. Also removed auto-assignment logic and added a horizontal resizer to the right side task details flyout.


## [1.0.31] - 2026-05-07
### Features & Refactors
- **Live Staging DB Diff Highlighting**: Implement visual highlighting in the CSV Live Staging Sandbox for fields/totals that differ from existing database records.

## [1.0.30] - 2026-05-07
### Features & Refactors
- **Orderz Mathematical Parity Audit**: Centralized authoritative math into `neogleamz-engine.js` and verified parity across modules via `Math_Validator.js`.
- **Strict Mathematical Unification Mandate**: Eradicated local math engines in `sales-module.js` and `analytics-module.js`.
- **Sandbox UI Transformation Audit**: Refactored the Sandbox UI into a strict 4-Tier matrix mapping literal DB schema columns to their CSV origin headers. Eliminated "ghost value" data stripping bugs to accurately map raw shipping metrics, successfully restoring exact conditional pass logic for complex exchanges.
- **Sandbox UI Typography & Layout Refactor**: Applied a uniform sizing structure to the numbers in the raw database snapshot and CSV row to improve readability, shrank the vertical height of the main header, and applied inline flex formatting with explicit dataset headers.
- **Shopify Webhook Missing Data Integration**: Audited the Edge Function deployment versus local code, deployed the fix to the active Shopify App/Webhook pipeline to capture missing PII hashes and `fulfillment_status`, and established a full backfill mechanism for missing historical data.

## [1.0.29] - 2026-05-04
### Features & Refactors
- **Sandbox Engine Immersive Refactor**: Transformed the "Net Profit Sandbox Engine" into a full-screen immersive terminal with strict metric color-coding, overhauled the mathematical inheritance for Exchange logic, and patched the cash-basis net profit calculations.

## [1.0.28] - 2026-05-04
### Features & Refactors
- **Cycle Count Snapshots & Restoration**: Implement a system to capture "point-in-time" snapshots of cycle counts, enabling history tracking and the ability to restore inventory state to a previous snapshot.
- **Work Order Pipeline Stabilization**: Resolved a persistent 400 Bad Request error by migrating the ghost 'materials_pulled' column into the `wip_state` JSONB object and standardizing native JSON transmission for `routing` and `wip_state`.
- **Telemetry Parameter Correction**: Fixed a UI bug where passing color hex strings to `sysLog` caused the status bar to turn red (due to truthy boolean coercion); corrected the function signature to properly handle success/error states.


## [1.0.27] - 2026-05-03
### Features & Refactors
- **Legacy var → let/const Upgrade**: Systematically upgrade all legacy `var` declarations to block-scoped `let`/`const` across all 16 production modules, verifying no hoisting-dependent logic breaks.
- **Event Listener Memory Leak Audit**: Add `removeEventListener` cleanup to the 10 modules missing it (task-engine, sales, scraper, orders, labelz, inventory, ceo, bom, barcodz, analytics) to prevent memory leaks on view re-renders.
- **Absolute Position Purge**: Systematically purged legacy `position: absolute` styling across 7 core modules (Socialz, Production, Packerz, Scraper, Inventory, Task-Engine, System-Tools), migrating to standardized `grid-stack` and flex-based layout patterns.
- **Orphan Script Relocation**: Relocated 6 loose utility scripts (`check_ids.js`, `check_openapi.js`, `check_schema.js`, `test-fetchall.js`, `test-supabase.js`, `test.js`) from the project root to the `scripts/` directory and refactored `test-supabase.js` to remove hardcoded API keys.

## [1.0.26] - 2026-05-03
### Features & Refactors
- **Purge Inline onclick Handlers (production-module.js)**: Migrate all ~40 inline `onclick=` handlers to `data-click` delegators registered in `system-event-delegator.js`.
- **Purge Inline onclick Handlers (print-module.js)**: Migrate all ~15 inline `onclick=` handlers to `data-click` delegators.
- **Purge Inline onclick Handlers (packerz-module.js)**: Migrate all ~10 inline `onclick=` handlers to `data-click` delegators.
- **Purge Inline onclick Handlers (labelz-module.js)**: Migrate all ~10 inline `onclick=` handlers to `data-click` delegators.
- **Purge Inline onclick Handlers (system-tools-module.js)**: Migrate all ~8 inline `onclick=` handlers to `data-click` delegators.
- **Purge Inline onclick Handlers (sales, ceo, barcodz, analytics, task-engine)**: Migrate remaining ~17 inline `onclick=` handlers across 5 smaller modules.
- **DOMPurify Coverage Expansion**: Wrap all unguarded `.innerHTML =` assignments through `window.safeHTML()` in the 10 unprotected modules (socialz, scraper, print, packerz, orders, labelz, ceo, bom, barcodz, analytics).

## [1.0.25] - 2026-05-03
### Features & Refactors
- **Task Engine Board View Interactions**: Enable full interaction, opening, and working of individual tasks directly from within the Kanban Board view.
- **Status Selector Refactor**: Replace the click-to-cycle logic on task status pills with a native dropdown/selector menu for precise status assignments, and replaced the obsolete Blocked view with an active In-Progress view.
- **Task Engine Archive**: Implement the ability to soft-delete/archive tasks, cycles, and teams, and build a dedicated Archive UI view.
- **Task Sorting & Prioritization**: Implement the ability to sort tasks globally and prioritize them (e.g., via drag-and-drop) within specific cycles.
- **List View Column Sorting**: Enable dynamic sorting by clicking on any column header within the List/Row view (Owner, Status, Timeline, Priority).
- **Task Timelines & Calendar Sync**: Implement date picking/timelines for individual tasks and map them to render dynamically on the Calendar view.
- **Task Engine UI Colorization**: Inject more vibrant colors into the left sidebar pane and the top navigation of the right pane (List/Board/Calendar) to create clearer visual distinction for active states.
## [1.0.24] - 2026-05-02
### Features & Refactors
- **Phase 7 (Communication & Inbox)**: Implement the Universal Inbox triage system, nested progress rollups, and rich-text activity feeds.
- **Phase 6 (Automations & Kanban Ecosystem)**: Built a dynamic CSS Grid Calendar matrix, integrated `SortableJS` for buttery smooth Kanban drag-and-drop operations, and deployed the Deep Context Flyout Automations dropdown to instantly spawn cross-module work orders (Batchez, Layerz).
- **Phase 5 (Embedded UI Payloads)**: Wired up the cross-module hooks and implemented the Supabase data pipeline for the Task Engine (dynamic sidebar, caching, `task_activity` logging, and status mutation logic).
- **Phase 4 (Deep UX Synthesis & Command Palette)**: Implemented global Cmd+K palette and Asana/Monday-style grid architectures for the Task Engine Command Center.
- **Phase 3 (The UI Takeover)**: Built the fullscreen glassmorphism modal, the split-pane layout, and the slide-out Context Panel (Anti-Modal) for the Task Engine Command Center.
- **Phase 1 (Multi-User Identity)**: Integrated Supabase Auth for Chris, Andy, and Tyson, natively building the identity capture logic and dynamic UI header rendering to track active sessions across the Command Center.
- **Phase 2 (Database Schema)**: Executed SQL migrations for `taskz`, `cyclez`, `task_templates`, and `task_activity` tables with full `authenticated_full_access` RLS policies, establishing the multi-user relational backend framework.
## [1.0.23] - 2026-05-02
### Features & Refactors
- **Buildz Step Time Tracking**: Built capability to track time spent on individual Buildz steps, log durations to Supabase, and display metrics natively in the Work Orders archive. Addressed global UI instability by removing aggressive CSS hover jumps from modal close buttons.

## [1.0.22] - 2026-04-29
### Features & Refactors
- **Stripe Fee Decoupling Logic**: Resolved Gateway fee inflation anomalies and ghost revenue by actively decoupling voided and replacement transactions during Sandbox processing. Added an `orderRefund` reduction check to `trueOrderFee` baseline extraction to prevent negative revenue projections.
- **Export Backup Fix**: Ensured the 'EXPORT BACKUP' button in the NEXUZ command center correctly displays progress tracking strings during execution.
- **Actual Net Matrix Verification**: Built an interactive Math Simulator modal inside the Orderz UI to validate Net Profit algorithms natively across complex order combinations (Pre-Ship exchanges, Post-Ship replacements, etc.). [🤖 AI Model] [🧠 TBD / 10k] [💸 TBD / $0.05]
- **UI Enhancements**: Changed the SALEZ hub card to remove 'Unmapped Etsy' and 'Unmapped Shopify', replacing them with 'Orders (30D)' and 'Actual Net (30D)' for accurate 30-day performance tracking. [🤖 AI Model] [🧠 TBD / 5k] [💸 TBD / $0.02]
- **Hub Card Math Validation**: Validated all mathematical algorithms for all hubs, fixing a geometric inflation bug in the IMPORTZ card's Total Goods Cost computation by implementing robust Set-based deduplication logic for global Parcel/Order tracking. [🤖 AI Model] [🧠 TBD / 10k] [💸 TBD / $0.05]
- **Shopify Tag Parser**: Developed a forward-looking Webhook/Sync module to automatically extract "order type" and "shipping label cost" directly from Shopify Order Tags as they are generated, eliminating the need for future manual CSV imports. [🤖 Gemini 3.1 Pro] [🧠 15k / 25k] [💸 $0.05 / $0.08]
- **Shopify Flow Automation**: Investigated building a Shopify Flow that automatically tags orders with the `Label: <price>` format when a shipping label is purchased or printed, feeding natively into the webhook parser. (Finding: Impossible, relying on CSV) [🤖 Gemini 3.1 Pro] [🧠 10k / 5k] [💸 $0.03 / $0.02]
## [1.0.21] - 2026-04-28
### Features & Refactors
- **Shopify Historical Backfill Engine**: Built a frontend CSV importer on the CEO dashboard to ingest manual Shopify Billing exports (Billing -> Charges -> Shipping fees) and automatically match label costs to historical orders in the `sales_ledger`. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]
## [1.0.20] - 2026-04-28
### Features & Refactors
- **Shopify Historical Backfill Engine**: Architected a historical data sync engine using Shopify Custom Dev App (Admin API) to securely extract past operational data (tracking numbers, exact label costs, and carrier details) via Client Credentials OAuth flow without fragile screen scraping, integrating it idempotently into the Supabase `sales_ledger`. [🤖 AI Model] [🧠 TBD / 25k] [💸 TBD / $0.08]

## [1.0.19] - 2026-04-28
### Features & Refactors
- **Revenuez Fulfillment Expansion**: Intercepted Shopify webhooks (orders/updated and fulfillments/create) and executed GraphQL fetches to extract tracking numbers, carriers, and exact label costs. Updated the Supabase `sales_ledger` schema and modified the Revenuez UI data grid to surface operational data with clickable tracking links and warnings. [🤖 AI Model] [🧠 40k / 25k] [💸 $0.15 / $0.08]
- **Sitewide Mathematical Verification Audit**: Audited recursive BOM cost roll-ups, item-level net profit algorithms, global CFO waterfall mathematics, and Reorder Point (ROP) inventory velocity calculations for strict mathematical fidelity. Validated LTV/CAC predictive cohort simulator math and integrated robust Jest unit test suites for continuous autonomous verification. [🤖 Gemini 3.1 Pro] [🧠 105k / 100k] [💸 $0.23 / $0.27]
- **Dependency Bumps**: Updated `@supabase/supabase-js` to `2.105.0`, `supabase` CLI to `2.95.5`, `eslint` to `10.2.1`, and `prettier` to `3.8.3`. [🤖 Gemini 3.1 Pro] [🧠 5k / 5k] [💸 $0.02 / $0.02]
- **Inventory Column Filters**: Added ability to filter columns in DATAZ and EDITZ ledgers. [🤖 AI Model] [🧠 25k / 5k] [💸 $0.08 / $0.02]

## [1.0.18] - 2026-04-21

### Features & Refactors
- **Orderz Sorting & Duplicates**: Fixed the bug in Revenuez where ORDERZ columns cannot be sorted, and resolved duplicated Shopify order (#1039) via webhook upsert logic. [🤖 AI Model] [🧠 TBD / 5k] [💸 TBD / $0.02]
- **Socialz UI Hotfixes**: Investigated and fixed the issue where the Socialz tab rendered a completely blank screen instead of the expected UI. Re-engineered event delegation targeting, natively injected brand SVGs to bypass missing FontAwesome libraries, expanded inputs to fit viral URLs, and built a global error capture listener to prevent DOMPurify from purging avatar error-fallback states. [🤖 AI Model] [🧠 40k / 5k] [💸 $0.15 / $0.02]

## [1.0.17] - 2026-04-20

### Features & Refactors
- **Batchez UI Fixes**: Fix the bug in Batchez where SOP rows cannot be expanded or collapsed, and row-level print/edit buttons are unresponsive. Restored Stage 2 Pick List interactions and fixed empty print lists. [🤖 AI Model] [🧠 TBD / 5k] [💸 TBD / $0.02]

## [1.0.16] - 2026-04-14

### Features & Refactors
- **Safe Database Defibrillation**: Developed the `[/schema_diff]` workflow. To eliminate database mutation anxiety, the workflow is rigidly scoped to Strict Read-Only Mode to natively diff local `/supabase/migrations` against remote instances. All state-mutating execution (e.g. `supabase migration repair`) is now completely isolated behind a secondary, mandatory *"Defibrillate"* user-authorization gate.
- **Agentic Orchestration Overhaul**: Architected and permanently deployed the unifying `[/finalize_epic]` deploy script to mitigate manual 3-step DevOps merge collision loops. Restructured the `[/bucketlist]` branch mapping engine to aggressively prevent Phantom Ledger Divergences, and enacted the global `active_context_lock.md` structural algorithm. The AI now actively rejects cross-branch context contamination (Option A: Ticket & Toss) while supporting a native show-stopper backdoor (Option C: Commit & Detour).
- **Agentic Evolutionary Tooling**: Built and deployed the `[/red_team]` workflow to enforce a strict persona shift where the AI acts as a malicious Penetration Tester to proactively scan Vanilla JS modules for DOM clobbering, injection vectors, and construct string exploits before code triggers deployments to production.
- **Agentic Evolutionary Tooling**: Built and deployed the `[/ui_xray]` native diagnostic workflow, granting the AI the capability to autonomously inject layout-bounding CSS macros and physically view DOM structural collisions to resolve flexbox overlap bugs.
- **Security Architecture Audit & Hardening**: Executed a comprehensive repository-wide security audit utilizing `xss-risk-map.js`. Discovered and systematically remediated 230 injection vectors by wrapping them dynamically with a strict `window.safeHTML()` protocol that preserves vanilla JS UI functionality. Deployed a system-wide Content-Security-Policy (CSP) across the infrastructure locking down DOM mutations directly natively.

## [1.0.15] - 2026-04-14

### Features & Refactors
- **Framework Immutability Upgrades**: Rewrote the core Release Manager AI workflow rule to successfully tag and archive past records with `[🚀]` flags rather than routinely pruning them, establishing a mathematically impenetrable Immutable Ledger. Synthesized global metadata tracking hooks throughout the core operational workflows (Intake, Code Debt Hunts, and Product Alignment protocols), automatically enforcing metadata injections to explicitly track lifecycle AI token operations.
- **CSS Layout Physics**: Declassified the legacy `index.html` margin hacks into `PATTERN:` flags, validating safe margin-auto flexbox architecture without triggering tech-debt anomaly alerts.

## [1.0.14] - 2026-04-14

### Features & Refactors
- **Agentic Framework Telemetry**: Established a visible tracking convention for LLM API token spend vs. expected spend budget directly on the Bucket List tasks and epics to precisely monitor AI operational costs. Deployed a Global Odometer header macro to permanently track cumulative project token burn natively within the Markdown tracker. (`[🤖 Gemini 3.1 Pro] [🧠 25k/50k] [💸 $0.08/$0.15]`).

## [1.0.13] - 2026-04-14

### Features & Refactors
- **Cohort Intelligence Ledger Matrix**: Rebuilt the LTV modal into a forensic transaction ledger supporting bidirectional alphanumeric drag-to-sort functionality. Deployed custom logic blocking pseudo-returns and zero-intent orders (Warranty, Gifts, Post-Ship Exchanges) from improperly flagging accounts as Repeat Buyers. Injected the encrypted PII hashes directly into the data matrix, enabling physical grouping of multi-order accounts upon column sort. Mathematically verified line-item true capture rates to prevent Total / Net revenue inflation metrics caused by Shopify's raw exports. 
- **Automated Testing Engine Integration**: Successfully integrated a robust, zero-build Jest/JSDOM automated matrix to natively evaluate algorithm parity. Validated mathematical fidelity mathematically testing recursive BOM extraction arrays (`calculateProductBreakdown`), core Stripe fee thresholds, baseline 3D printing durations, and multi-variable sales computations via the `getHistoricalNetProfit` method. Tested predictive parameters mapping dynamically to `calculateTrailingVelocity` forecasting limits and `calculateDynamicROP`.

## [1.0.12] - 2026-04-14

### Features & Refactors
- **Vertical Layout Media Query Fix**: Addressed a critical bug where the main header's `.tabs` wrapper collapsed to `0px` height when the viewport scaled below `1024px`. Extracted inline JS flex logic into a unified `.nav-tabs-wrapper` CSS class to allow strict media query overrides (`flex: 0 0 auto !important`), seamlessly preserving natural row block heights upon single-column flex-wrap inversions.
- **Dependency Audit**: Verified 0 native system vulnerabilities and bumped `supabase` CLI to version `2.90.0`.

## [1.0.11] - 2026-04-13

### Features & Refactors
- **Cohort Simulator Formatting**: Condensed the top 6 KPIs to a single row to save vertical space. Relocated the "View Cohort Intelligence" button to the top right header. Refactored order-count logic to accurately use unique Order IDs instead of raw line items. Expanded the LTV modal to include a 'Total Buyers' stat, enlarged its viewing area, and applied drag-to-sort logic to the data table.
- **Header Responsive Architecture Patch**: Enforced mathematically perfect flex symmetry while strictly protecting fixed UI elements from leftward-spillage. Replaced manual `min-width` parameters with `min-content` on side containers to guarantee controls are never squeezed beyond physical boundaries. Applied `flex: 1 1 0` symmetrically on the JS wrapper to ensure correct allocation of center horizontal squeeze factor, completely eliminating the tab-overlapping bug on browser resize.

## [1.0.10] - 2026-04-13

### Features & Refactors
- **Widescreen Navbar Scroll Integration**: Restructured the top header into a single horizontal row on widescreen displays (>1200px) with dedicated hub tabs (`.tabs`) mapped to freely scroll horizontally via intuitive swiper arrows. System collapses automatically back to a stacked 3-row GUI configuration on smaller viewports.
- **Pure Flexbox Layout Architecture**: Completely rebuilt the structural GUI engine for global `.pane-header-bar` and `.modal-close-btn` components. Eradicated all structural absolute positioning overrides in favor of a 100% fluid flexbox system. This perfectly mitigates overlapping text layouts and UI element collisions dynamically across the entire web application and internal sandbox modals.

## [1.0.9] - 2026-04-12

### Features & Refactors
- **Nexuz Importer UI Compact Refactor**: Standardized all NEXUZ importer cards (Orderz, Parcelz, Salez, Backup & Restore, Force Recalculation, SKU Alias Manager) into a high-density 2-column flexbox architecture. This structure drastically reduces vertical scroll clearance while retaining 80% Engine Trace visibility horizontally. Formatted text headers for strict visual alignment and updated nomenclature titles for explicit workflow designations (e.g. SUPERBUY ORDERZ, SHOPIFY ORDERZ).
- **Backup & Restore Sandbox Protocol**: Upgraded the authoritative Database Vault with a 3-stage sandbox protection pipeline. Implemented "Test Mode" UI constraints forcing users to preview raw `.xlsx` inbound payload strings structurally before manually targeting specific operational tables and initiating live destruct/restore sequences. Included functional "Cancel" fallback routing.

## [1.0.8] - 2026-04-12

### Features & Refactors
- **Full-Repo Legacy Audit (Final Phase)**: Successfully completed the legacy HTML/DOM audit by eradicating inline event handlers and technical debt from `index.html`, `neogleamz-engine.js`, `system-tools-module.js`, `system-version.js`, `inventory-module.js`, `bom-module.js`, and `packerz-module.js`. These core modules now reliably utilize centralized Vanilla JS event delegator matrices.
- **Comprehensive UI & System Layout Documentation**: Conducted a granular, sitewide architectural documentation audit. Mapped the entire DOM structural layout, modular grid boundaries, and critical hub definitions (STOCKPILEZ, MAKERZ, FULFILLZ, REVENUEZ, SOCIALZ, NEXUZ) into the core `SK8Lytz_App_Master_Reference` knowledgebase to ensure perfectly synchronized AI agent context logic in future developments.

## [1.0.7] - 2026-04-12

### Features & Refactors
- **Sitewide Code Quality Audit**: Performed a full sitewide audit of current coding practices across JS modules, aligning them against industry standard best practices.
- **Full-Repo Legacy Audit**: Successfully executed the legacy audit protocol against `analytics-module.js`, `production-module.js`, `sales-module.js`, `orders-module.js`, `barcodz-module.js`, `labelz-module.js`, `print-module.js`, `socialz-module.js`, and `ceo-module.js`, eradicating technical debt, verifying DOM structures, and enforcing strict error boundaries.

## [1.0.6] - 2026-04-12

### Features & Refactors
- **Tailwind Modal Migration**: Migrated the SOCIALZ Add/Edit Skater modal, LTV Metrics Modal, and Analytics Dashboard Modal from Tailwind utility classes to native Vanilla CSS / `var(--*)` tokens to enforce consistency with the rest of the terminal UI.

## [1.0.5] - 2026-04-12

### Features & Refactors
- **Inventory UI State Management**: Decoupled the inventory column sorting configurations. Separated the `DATAZ` and `EDITZ` ledgers into independent isolated tracking objects so dynamically mutating UI sorting on one grid does not unintentionally bleed over to the other.

## [1.0.4] - 2026-04-12

### Features & Refactors
- **Sitewide Button State Feedback**: Standardized the overarching A.I. Application's core button functionality to visually reflect progress and loading states globally across the webapp. Integrated the new Async state handler `executeWithButtonAction` to guarantee precise visual feedback (Saving..., Synced!) for everything from `EXPORT BACKUP` commands in the Nexuz system to complex SOP modification states.

## [1.0.3] - 2026-04-12

### Features & Refactors
- **Inventory Data Grid & ROP Management**: Added a robust live search/filtering feature to the DATAZ/EDITZ ledgers. Architected a dynamic Reorder Point (ROP) tracking system, allowing global supplier lead thresholds to be overridden on a per-item basis for highly granular component procurement alerts.

## [1.0.2] - 2026-04-11

### Features & Refactors
- **WebRTC Cycle Scanner Integration**: Built an iPhone camera-compatible WebRTC cycle count scanner directly into the STOCKZ module to allow rapid warehouse cycle counts using natively accessible camera hardware.
- **Scanner Standardization & Dual-Card Layout**: Standardized the Cycle Count camera scanner engine with the SOP editor scanner. Completely eliminated the full-screen blackout modal layout in favor of a sleek side-by-side Dual-Card flex matrix. Implemented robust cross-platform stability checks for iOS Safari, native Android, and PC Webcams (`aspectRatio: 1.0` handling for 280x280 constraints) including dynamic auto-selection of the form upon successful QR barcode locking. 

## [1.0.1] - 2026-04-11

### Features & Refactors
- **Diagnostic Telemetry Upgrade**: Eliminated silent failures across the app. Implemented robust UI traces for database syncing, parser evaluation, and error catching directly to the local application UI nodes rather than hidden debug consoles.
- **Salez Order Sync Enhancements**: Modified the CSV Parser to bypass raw local deduplication until Post-Sanitation review allows users to securely examine all raw file rows inside the Sandbox Modal visually without overwriting existing data.
- **UI Architecture Unification**: Formatted the Salez Order Sync UI flex layout and terminal structures to strictly match the visual architecture of the Orderz and Parcelz Engine traces.

### Cleanups & Bug Fixes
- Restored missing specific progress feedback to all generic operation buttons using `executeWithButtonAction` API routing.
