# Execution Plan: feat/label-cost-source, Batch 3 ("B4e only; B4h and B4i declined")

- **Branch:** `feat/label-cost-source` (re-cut from current `main` if the branch was already deleted after the Batch 2 merge; run `git merge main` first) | **Priority:** P1 | **Target:** `main`
- **Builds on:** [feat-label-cost-source-1.md](feat-label-cost-source-1.md), [feat-label-cost-source-2.md](feat-label-cost-source-2.md), [feat-label-cost-source.md](feat-label-cost-source.md). None is modified. Overlaps (read, not edited): [feat-real-fees-and-exact-refunded-tax.md](feat-real-fees-and-exact-refunded-tax.md).
- **Status:** PLANNED. **HALT for owner approval before any code.** Written read-only (Read/Grep/Glob). Nothing was run, queried, applied or deployed. No `.env` read.
- **State at planning time (2026-12-23):** v1.6.3 live; webhook v55 live (order-level postage precedence, `postage_source` written only as `'label_tag'` or `null`); `sales_ledger.postage_source` live, all 93 rows NULL; STATZ hub "LABEL COSTS" line and Red Flagz recurrence text live. B4c (backfill from Billing CSVs) parked by the owner; B4d (Etsy/eBay/TikTok statements) waits for a sample file. Sign-ups verified disabled today (`disable_signup=true`, owner).
- **Owner rules reflected:** (1) hybrid deploy/DDL timing: this plan needs **no SQL and no function deploy** (section 9 says so in plain words; the optional read-only checks run under the owner's single "proceed"); (2) plain-English wording everywhere the owner reads (UI labels, checklist, questions); (3) sign-ups disabled is recorded as the basis for the "any logged-in user can edit cost" residual risk.
- **Discovery Mode:** not needed. Every fact below is in the repo or the Master Reference; the one thing I could not verify (the legacy population of `isFirstRow`) is called out in section 3.3 and made irrelevant by the target-row rule.

---

## 1. Recommended composition and why

**Recommendation: ship B4e only, as one small client-only pass. Decline B4h and B4i for now. Do not skip the pass entirely, but doing nothing is a safe second choice (section 1.3).**

### 1.1 Item-by-item

| Item | Value now | Risk | Size | Needs DDL / deploy | Verdict |
|---|---|---|---|---|---|
| **B4e** per-order "Save label cost / No label was needed" | **High.** With the CSV backfill parked, it is the only way the owner can fix the roughly 40 flagged orders (about $364, an ADR estimate, not re-measured) or clear false flags (pickup, hand delivery). It is also the only writer of `manual` and `not_required`; both already have live readers (webhook v55 treats `manual` as protected; importer skips a `manual` order; engine and PF already understand `not_required`). | Medium-low. A new client-side write to a financial column, contained by: strict cents parsing, fresh read, order-level plan, compare-and-set per row, refusal of invoice-sourced values, confirmation before replacing anything. No webhook change, no schema change. Failure mode of the worst bug is a wrong postage number on one order, visible in the journal and reversible by re-entry. | Medium (about 120-180 lines of engine helpers, about 150 lines of PF UI, markup, 2 delegator cases, tests, docs). | **None.** | **Do it.** |
| **B4h** true "recorded on" date | Low. The shipped guard answers "which shipped orders have no cost" by comparing **order dates**, which is the more useful question: if the owner enters costs in monthly batches, an "entered on" date would say "recorded 2026-12-01" while orders from November still have none. The proxy only misleads if costs are entered long after the order, and the wording already says "order date". All 93 existing rows would be NULL until backfilled, so the proxy would stay in use for all of them anyway. | Medium. New column on the hottest financial table; the timestamp must be written by the webhook (a deploy), the importer, B4e and survive backup restore; PF reads only `engineParts` (`neogleamz-engine.js:686-703`), so the engine contract would also change; `types/types.ts` is UTF-16LE and needs three edits (`:1453/:1507/:1561` pattern); the real-fees plan's migration `20261224000000` is **not** in `supabase/migrations/`, so ordering is undefined. | Large across 6 files plus a function deploy. | Yes: DDL and a v56 webhook deploy (or a DB trigger, section 8). | **Decline.** Revisit only if the owner wants an audit date for its own sake (Q-B3-8). |
| **B4i** compare-and-set in the webhook | Low. Window is one function invocation (hundreds of ms). Its worst outcome is the order showing a **visible** "missing label" flag (stale cost 0 with source `manual`), which the owner re-enters. Never observed (no logs checked; nobody has looked). | **Highest of the three.** Changes the live Shopify intake path. A conditional update that matches 0 rows returns no error, so it must be turned into a retry and, after the retry budget, a 5xx; sustained 5xx can cause Shopify to stop delivering webhooks (general Shopify behaviour, not verified for this shop). Also edits the same block the real-fees batch will edit (`index.ts:779-815`, ghost `:839-858`). | Medium plus a deploy. | Function deploy (v56). | **Decline** until the race is actually observed. Spec kept in section 8 so the decision is reversible. |

### 1.2 Why B4e alone is the right size
- It is the only remaining roadmap item that changes what the owner can do today, and it touches **no** live-intake code and **no** schema.
- It makes B4h less valuable (hand entries are dated by the owner's own order-date workflow) and does not depend on B4i (the client write has its own compare-and-set).
- A single client-only batch ships through `/ship-it` with no deploy step, so it cannot affect the Shopify order flow.

### 1.3 The "skip this pass" option, considered honestly
Nothing is broken: v55 protects data, the recurrence guard is live, and the backfill path (CSV) works when the owner is ready. Skipping costs the owner only the ability to fix orders by hand before the CSVs arrive. **Best for the owner: do B4e**, because the owner asked for postage to stop being overstated and has no other route today besides SQL run by Claude; but if the owner expects to send the CSVs within a few days, skipping is equally safe and loses nothing. There is **no** minimal hardening worth doing instead (the only candidate, B4i, adds risk to a live path for a never-observed race).

One interaction the owner must know about, stated again in the checklist: **orders the owner types by hand are skipped by a later Billing CSV import** (the importer protects `manual`, `:1998-2003` of `neogleamz-engine.js`). That is the intended precedence, but it means hand entries should be correct, or the owner should hold B4e orders for the CSV.

---

## 2. Findings that shape the design (verified 2026-12-23; re-locate by quoted text if a line moved)

**Webhook (read for context, NOT edited):** existing-row select `index.ts:735-738` (loop `:733-734`); decision `:744`; per-row `pp` `:758`; update payload `:779-815` (source branch `:809-813`); ghost cancel `:839-858`; `Promise.all` checks `.error` only `:878-889`; insert literal `:676-723` (`isFirstRow` last, `:722`); first-active rule `:565-567`, `rowActualShippingCost` `:611`. Precedence helpers `:112-197`. Decision table in Batch 2 plan section 3.3.

**Importer and engine helpers (reused):** `window.parseBillingAmountCents` `neogleamz-engine.js:1858-1876` (strict cents, cap `window.BILLING_LABEL_MAX_CENTS = 50000`, `:1848`); `buildBillingImportPlan` `:1955-2042` (protects `manual`/`etsy_statement`/unrecognised with cost > 0, whole-order skip); `fetchBillingLedgerRows` `:2055-2072`; `buildBillingRollbackCsv` `:2082-2097`. New code goes **after `:2097`** (I did not read beyond it; confirm what follows). Importer commit `system-tools-module.js:2565-2588` (update loop `:2572-2587`, rollback `:2567`, stop on first error `:2580-2585`).

**Engine consumption:** postage is a **per-row** sum (`neogleamz-engine.js:569-573`), so it does not matter which row holds the number as long as only one does; `not_required` on **any** row sets `orderLabelNotRequired` (`:637`) and turns a $0 row's basis from Missing to None (`:684`); `engineParts.postageSource` `:700`; voided types (`Cancelled`, `IGNORE`, `Partial Refund`) have net forced to 0 (`:580`) and donor types do not subtract postage from net (`:647-659`), so a cost must **not** be placed on those rows.

**PF module (host):** `collectRefs` `:717-726` (refs keyed on `data-pf-ref`); `setStatus` `:741-754` (only dialog-level feedback channel, top-layer safe); `renderDrawer` `:1188-1271` (called from `renderAll` `:1273-1289` and `click_pfOpenXray` `:1627`); `onKeydown` `:1421-1448`; `click_pfRetry` `:1699-1705`; the sole existing `executeWithButtonAction` use is Export CSV `:1735-1745` (pattern: validate first, wrap the DB/IO part, swallow the rethrow because feedback is already in the status region); `window.ProfitForensicz` export object `:1847+`; processed-sales listener `:1822-1831`. `getJournal` memo is a `WeakMap` keyed on the `window.processedSalesDB` **array** (`:531`, `:538-551`): `renderSalesTable()` builds a **new** array every run (`sales-module.js:833-837`, assigned `:895`), so after a write the journal rebuilds by itself; in-place mutation of cached rows alone would not (so the plan never relies on it).

**Markup (index.html):** `aside.pf-xray` `:4088`; nav buttons `:4094-4096` (Close X-Ray is `btn-red`); `xr-mini` `:4098` ("Label postage" row is built in JS at PF `:1204`); `xr-check role="status"` `:4099`; sections `:4100-4111`; actions `:4112-4115` (Open in Sandbox `btn-blue`, Copy summary `pf-ghost`); dialog status region `.pf-status role="status"` `:3958`. CSS anchors: `.pf-xnav/.pf-xactions` buttons `:3914-3915`, `.pf-xsec h4` `:3922`, `.pf-check` `:3920-3921` (good/warn tones), `.pf-xactions` `:3934`. Drawer buttons currently have no ids.

**Tests host the real markup:** `tests/profit-journal.test.js` slices the dialog out of `index.html` between `<!-- PF:BEGIN -->` and `<!-- PF:END -->` (`:17`), so new drawer markup is automatically under test. Other pins that must stay green: `CSV_HEADER` is 19 columns (`:364`); a test at `:350` asserts `id="pfExportBtn"` is absent from the PF block (my ids are different); hub-row ordering asserts around `:1386-1393`. Before editing, grep this file for `pf-xactions`, `data-click` counts and `xr-` refs.

**Dispatch:** delegator PF cases `system-event-delegator.js:1618-1644` (pattern: `case 'click_x': if (typeof window.click_x === 'function') window.click_x(el); break;`). Each new token needs a case **and** a `window.*` function.

**ORDERZ alternative rejected:** the Label Cost cell (`sales-module.js:942`) is not editable, and the generic `updateSaleCell` (`:1038-1115`) writes `payload[col]` with `alert()` and no source or net handling. Making that column editable would write cost without `postage_source` (a "legacy NULL, protected from tags" row). Hazard noted; the drawer is the host.

**Zero-refresh plumbing:** `window.renderSalesTable()` dispatches `neogleamz:processed-sales` (`sales-module.js:895-903`), repainting STATZ/ORDERZ hub cards, the hub LABEL COSTS line, and the open PF dialog. Realtime also echoes the row update into `salesDB` and queues the repaint list (`system-realtime-sync.js:541-559`, `SALES_REPAINT_FNS` `:36-47`); that is a safety net, never the primary path. `window.refreshSalesLedger` (`neogleamz-engine.js:1773`) re-reads the whole ledger and replaces `salesDB` in place without repainting.

**Three "first row" rules exist today** (all verified by the mapper): webhook `isFirstRow` (persisted boolean; its population on legacy rows is **UNVERIFIED**), engine carrier tiers (`neogleamz-engine.js:416-427`), importer (lowest `id`, extras pooled). Because the engine sums per row, the manual write picks **one deterministic rule** (3.3) and clears every other row's cost so the order total equals the entered value.

---

## 3. B4e design

### 3.1 Scope
In: a **Label cost** section in the PROFIT FORENSICZ ORDER X-RAY drawer with two actions (set a cost; mark "no label was needed"); pure helpers and a client-injected commit in the engine file; two delegator tokens; markup, CSS, Mermaid, docs, tests.
Out: bulk entry, undo button, audit table, webhook/importer changes, stored `net_profit` rewrite (3.8), any schema change, the Etsy statement importer.

### 3.2 Host and user flow
Host = ORDER X-RAY drawer (justified in section 2: it is where the owner already sees the postage line, source text and the "Shipped with no label cost" flag; the opposite choice, ORDERZ, has an unsafe generic cell editor). Workflow the owner gets: RED FLAGZ "Shipped with no label cost" (scopes the ledger to those orders) then click an order, X-Ray opens, type the cost from the Shopify order page, Save. Known caveat to verify at implement time: after a save the order leaves the flagged scope, so Prev/Next may disable (`renderDrawer` `:1197-1199`, `pos === -1`); acceptable, the owner closes and picks the next order. No crash is required of the test.

### 3.3 Write-target rule (single, deterministic)
Given the order's **fresh** rows:
1. **Allowed rows** = rows whose `transaction_type` (default `Standard`) is **not** in `Cancelled`, `IGNORE`, `Partial Refund`, `Pre-Ship Exchange`, `Post-Ship Exchange`, `Scrapped Exchange` (voided and donor rows never carry cost in Net).
2. **Target** = the allowed row with `isFirstRow === true` (webhook rule; lowest `line_item_id` then `id` if several); if none has the flag (legacy population unverified), the first allowed row by (`line_item_id`, `id`) using the engine's own comparator semantics (NULL/empty last, digit strings by length then text; the same as `cmpCarrierKey`, `neogleamz-engine.js:403-411`).
3. No allowed row: **refuse** (`no_active_line`).
4. Every **other** row with cost > 0 is set to cost 0 and `postage_source = NULL`, so the order total equals the entered value exactly. Other rows with cost 0 are not touched (including a sibling `not_required` marker, harmless because the target now has cost > 0).

### 3.4 Plan builder (pure, `neogleamz-engine.js`, after `:2097`, inside sentinel comments `// --- ORDER POSTAGE ENTRY (BEGIN/END) ---`)
All money in integer cents; dollars appear only at the boundary through `window.quantizeEngineMoney`. No DOM, no strings for display (codes only; the UI maps codes to fixed text). No `var`.

- `window.parseLabelCostInput(raw)` returns `{ ok, cents, code }`. Delegates to `parseBillingAmountCents` (single money parser) and maps its reason prefixes to codes `empty | not_number | negative | decimals | zero | too_big`. Contract: strict cents, > 0, **at most $500.00** (the existing cap). Accepts `4.55`, `$4.55`, `4.55 USD`, `1,234.56`; never echoes the input.
- `window.buildOrderPostagePlan(rows, action)`; `action` is `{ kind: 'set', cents }` or `{ kind: 'none' }`; returns
  `{ ok, refuse (null | { code }), noop, needsConfirm, confirm: { oldTotalCents, oldSourceKeys[], newTotalCents }, targetId, updates: [{ id, cost, source, oldCost, oldSource }] (siblings first, target LAST), fingerprint }`.
  Rules:
  - no rows: `refuse no_rows`; no allowed target: `refuse no_active_line`.
  - **Refuse `protected_invoice`** if **any** row has cost > 0 and source `billing_csv`, `etsy_statement` or any unrecognised non-null string. Invoice and statement values are the highest authority and are never replaced from this screen (owner Q-B3-2; to change one: import a corrected file or ask Claude for a reviewed SQL fix).
  - **Source written by this UI is only `'manual'` (set) or `'not_required'` (none)** on the target; `null` only as the explicit clear of siblings. Nothing else is ever written.
  - `set`: target `cost = cents/100`, source `manual`. `none`: target `cost = 0`, source `not_required`, every other cost > 0 row cleared (a "no label needed" order must have a total of 0).
  - `needsConfirm` is true when **any** row has cost > 0 (source NULL legacy, `label_tag` or `manual`), i.e. something recorded would be replaced or removed. A `not_required` marker to a cost needs no confirm (nothing recorded is lost).
  - `noop` is true when the result equals the stored state (same total, target already `manual` with no other cost; or `none` on an order already `not_required` with total 0).
  - `fingerprint` = stable string of `(id, cost cents, source)` of all rows, so the fresh re-plan can prove the screen was not stale.
- `window.fetchOrderPostageRows(client, orderId)`: one query, `select('id, order_id, actual_shipping_cost, postage_source, isFirstRow, transaction_type, line_item_id')`, `.eq('order_id', orderId)` (parameterised, so an odd order id cannot inject), ordered by `id`. Error returns `{ data: null, error }`; never a partial result.
- `window.commitOrderPostagePlan(client, plan)`: sequential writes in plan order (siblings first, target last: if a failure strikes midway the order shows a missing cost, which is **flagged**, rather than a double count, which would be silent). Each write is a compare-and-set:
  `.update({ actual_shipping_cost, postage_source }).eq('id', id)` plus `.eq('actual_shipping_cost', old)` (or `.is(..., null)` for a NULL old cost) plus `.eq('postage_source', old)` / `.is('postage_source', null)`, then `.select('id')`. **Zero rows returned = conflict** (not an error in PostgREST), so it is converted into a typed result. Stop on first failure; return `{ ok, written, total, conflict, error }`. Only the two columns are in the payload. After each successful write the matching in-memory row in the live `salesDB` (via the existing `getLiveSalesDB()`, `neogleamz-engine.js:1760`) is patched in place with the same two fields so the UI is right before the realtime echo arrives.
- The cost payload is `q2(cents / 100)`; the source is one of the three allowed values; both validated again at the top of `commitOrderPostagePlan` (defence in depth: a source outside `manual | not_required | null` throws before any write).

### 3.5 UI (exact)

**Markup**, a new `<section class="pf-xsec" data-pf-ref="xr-label-wrap">` inside `aside.pf-xray`, **between** "Where each dollar came from" (`:4104-4107`) and "Red flags on this order" (`:4108-4111`):
- `<h4>Label cost</h4>`
- `<p class="pf-xlabel-now" data-pf-ref="xr-label-now"></p>` current state (text from JS).
- `<label>` wrapping the text "Label cost in dollars" and `<input type="text" id="pfLabelAmount" data-pf-ref="xr-label-amount" inputmode="decimal" autocomplete="off" maxlength="12" placeholder="for example 4.55">` (implicit label, plus the id for tests).
- `<div class="pf-xactions">` with `<button type="button" id="pfLabelSaveBtn" class="btn-blue" data-pf-ref="xr-label-save" data-click="click_pfSaveLabelCost">Save label cost</button>` and `<button type="button" id="pfLabelNoneBtn" class="pf-ghost" data-pf-ref="xr-label-none" data-click="click_pfMarkNoLabel">No label was needed</button>`.
- `<p class="pf-check" role="status" data-pf-ref="xr-label-msg" hidden></p>` (feedback; reuses the existing `.pf-check` styling and its `data-pf-tone="warn"` variant).
- Section hidden (`hidden`) until a journal order is open; no inline handlers, no inline styles beyond what already exists.

**CSS** (index.html near `:3914-3934`, scoped under `#profitForensiczModal`, flexbox only, no `position:absolute`, no negative margins): the input `min-height: 48px; width: 100%; box-sizing: border-box` styled like the existing inputs (`var(--border-input)`, `var(--bg-input)`, `var(--text-heading)`); buttons already inherit 48px from the `.pf-xactions button` rule (`:3914`). **No new utility class names** beyond `pf-xlabel-now` (a text paragraph; reuse `pf-xmeta` instead if its style fits, to avoid a new class).

**Words on screen (plain English, all fixed strings, all via `textContent`):**
- Current state (`xr-label-now`): "On file: $4.55. Source: entered by hand." / "On file: $4.55. Source: Shopify Billing CSV (locked here)." / "Marked: no label was needed." / "No label cost on file. This order shipped, so it is flagged." / "No label cost on file." Source phrases come from the existing fixed table (`POSTAGE_SOURCE_LABEL`, PF `:78-81`); the order-level key `mixed` (journal `:310`) gets its own fixed phrase "Source: more than one" (the existing `postageSourceText` would wrongly say "not recognised").
- Hint under the input (static): "Type what the shipping label cost, in dollars. Saving replaces any label cost already on this order."
- Messages: see 3.7.
- **Close rule:** no new close control. The existing red "Close X-Ray" stays; no "X" glyph anywhere.

**Delegator tokens (2):** `click_pfSaveLabelCost`, `click_pfMarkNoLabel`, added next to the other PF cases (after `click_pfCloseXray`, `system-event-delegator.js:1627-1629`), each with its `window.*` function. No `data-input`/`data-change` tokens: the amount is read at click time. **Enter key** in the amount field: add a branch in `onKeydown` (`profit-forensicz-module.js:1421-1448`, before the `typing` early return at `:1435`) that, for `Enter` on `refs['xr-label-amount']`, calls `refs['xr-label-save'].click()` so the click goes through the same delegator and mutex path.

**New DOM ids (all referenced by JS or tests, so they satisfy the nomenclature dead-emitter rules):** `pfLabelAmount`, `pfLabelSaveBtn`, `pfLabelNoneBtn`. **New `data-pf-ref` keys:** `xr-label-wrap`, `xr-label-now`, `xr-label-amount`, `xr-label-save`, `xr-label-none`, `xr-label-msg`. **New tokens:** the two above. **New window functions:** `click_pfSaveLabelCost`, `click_pfMarkNoLabel`, plus the engine helpers `parseLabelCostInput`, `buildOrderPostagePlan`, `fetchOrderPostageRows`, `commitOrderPostagePlan`.

### 3.6 Handler flow (`click_pfSaveLabelCost`, and `click_pfMarkNoLabel` which differs only in the action)
1. `if (!ready()) return;` then `const o = selectedOrder(); if (!o) return;` and an in-module `labelBusy` flag: return if already busy (a second guard, because `executeWithButtonAction` only locks the one button clicked; the other button and the input are disabled for the duration).
2. **Validate before the mutex** (so a bad amount never flashes "Saved!"): `parseLabelCostInput(input.value)`; on failure set the message (tone warn, `aria-invalid="true"` on the input), focus the input, return.
3. **Pre-check against the cache:** rows for this order from `getLiveSalesDB()` (fallback `window.processedSalesDB`), `buildOrderPostagePlan`. On `refuse`: message, return. On `noop`: "Nothing to change." message, return. On `needsConfirm`: one `window.confirm(...)` with a fixed template built from cents and fixed source phrases, for example `This order already has a label cost of $4.55 (entered by hand). Replace it with $5.10?` or `This order has a label cost of $4.55. Mark it as "no label was needed" and remove that cost?`. Cancel = return with the message "Nothing was changed." (A native confirm blocks the thread and works above a top-layer dialog; the repo already uses it in 10 modules. Inline two-step confirm is the alternative if the owner dislikes pop-ups: Q-B3-6.)
4. **Inside `window.executeWithButtonAction('pfLabelSaveBtn' | 'pfLabelNoneBtn', 'Saving...', 'Saved!', cb)`** (the button labels are plain words: `Save label cost` then `Saving...` then `Saved!`; for "No label was needed" the same `Saving...`/`Saved!`): fresh `fetchOrderPostageRows`; re-plan; if the fresh plan is `refuse`/`noop`, or its `fingerprint` differs from the pre-check, or it newly needs a confirm, throw a typed stale error (message 3.7) after calling `window.refreshSalesLedger()` and `renderSalesTable()`; otherwise `commitOrderPostagePlan`. Failure throws a typed error after the message is set (rethrow is swallowed by the caller exactly as Export CSV does, `:1740-1741`).
5. **After success:** clear the input; remember a per-order note `{ orderId, tone, text }` (so the post-save re-render keeps it); log one line with `window.sysLog` (order id, old total and source key, new total and source key; **never raw input**); then the zero-refresh calls (3.9); then re-render the Label section.
6. Re-enable controls in `finally` (the module flag; `executeWithButtonAction` restores its own button after 1 second).

### 3.7 Four states and messages (all `role="status"` in the drawer; never `showToast`, because a top-layer `<dialog>` hides toasts; the dialog-level `setStatus` is used only for hard failures that need the Retry affordance, otherwise the local message)
| State | What the owner sees |
|---|---|
| **Loading** | Both buttons, the input and the section disabled (`aria-busy="true"` on the section); the clicked button reads `Saving...`; message "Saving..." |
| **Error (with fallback)** | Validation: `empty` "Type the label cost in dollars, for example 4.55."; `not_number` "That is not a dollar amount. Use numbers only, for example 4.55."; `zero` "The cost must be more than $0.00. If no label was needed, use the other button."; `negative` "The cost cannot be negative."; `decimals` "Use at most two decimal places, for example 4.55."; `too_big` "That is above the $500.00 limit. Check for a typo." Refusals: `protected_invoice` "This order's label cost came from an invoice or statement, so it is locked here. To change it, import a corrected file or ask for help."; `no_active_line` "Every line on this order is cancelled, returned or exchanged, so there is nothing to attach a label cost to."; `no_rows` "This order was not found in the ledger. Reload and try again." Save problems: "Could not save. Nothing was changed. The label cost on file is still $X." (first write failed) or "Part of the change was saved (N of M lines). The numbers on screen were refreshed. Check the order, then save again." (mid-way failure/conflict) or "This order changed while you were working (probably a new update from Shopify). The numbers were refreshed. Check them and try again." (stale). Offline: "You appear to be offline." **Fallback = the previous value stays displayed** (`xr-label-now` is rebuilt from fresh data and the input keeps what was typed). Technical detail goes to `console.error` and `sysLog`, never into the message. |
| **Empty** | "No label cost on file." (plus "This order shipped, so it is flagged." when the journal basis is `Missing`); the input shows its placeholder. |
| **Success** | "Saved. Label cost is now $5.10 (entered by hand). Before: $4.55." or "Saved. Marked: no label was needed. Before: $4.55." (adds "N other lines were cleared so the order is counted once." when siblings changed). Tone ok. The Net line, the "Label postage" mini row and the Red Flagz count update with no reload (3.9). |

### 3.8 Stored `net_profit` (decision)
The write touches **only** `actual_shipping_cost` and `postage_source` (as asked). The engine recomputes Net at runtime from the ledger, so every screen is correct immediately; the **stored** `net_profit` column drifts until the next webhook update on that order (which recomputes it from the kept cost, `index.ts:769-771`) or the ledger BACKFILL button (`analytics-module.js:379-381`). The importer has the identical property. Default: **do not** write `net_profit` from the client (keeps the write surface minimal and avoids a second formula in the browser); Q-B3-7 offers the alternative.

### 3.9 Zero-refresh (after the DB write resolves, in this order)
1. Patch the in-memory `salesDB` rows (done inside `commitOrderPostagePlan`).
2. `window.renderSalesTable()`: rebuilds `processedSalesDB` (new array, so the journal memo misses and rebuilds), dispatches `neogleamz:processed-sales`, which repaints the STATZ and ORDERZ hub cards, the hub **LABEL COSTS** line (via the idle build) and the open PF dialog.
3. Typeof-guarded calls to `window.renderActualNetList` and `window.updateHubStats` (two members of `NeoRealtimeSync.SALES_REPAINT_FNS`); `fetchUnfulfilledOrders` is deliberately skipped (it re-queries and flashes a loading row). The realtime echo covers the remaining list members.
4. Explicit `renderLabelSection(selectedOrder())` so the success message shows immediately even though the rebuild above is event-driven. The section keeps the per-order note across the re-render and clears it when the open order changes (Prev/Next/new order), and the amount input is only cleared on success or on an order change.
5. If the build errors, the existing `setStatus('error', ..., retry)` path and fallback tiles take over; the label message stays.
If `renderSalesTable` is missing (unit-test pages), the section still shows its message; nothing throws.

### 3.10 Security
- **XSS:** zero new `innerHTML`/`insertAdjacentHTML` sinks. Every dynamic string (order id, cents, source phrase) is set with `textContent` from a fixed template; the amount is reflected only after being parsed to integer cents and re-formatted; DB error text never reaches the DOM. The raw `postage_source` is never rendered (fixed table only). No inline `onclick`, no `window.safeHTML` ternary, no `document.write`. Run `node scripts/xss-audit.js` before and after and read every new line in `git diff` (the scanner only sees `${` on a sink's own line). No print path.
- **RLS and privileges:** unchanged. The client writes under the existing `authenticated_full_access` policy (`schema.sql:3468`); the CHECK allows the two values. **Residual (unchanged, now accepted explicitly):** any signed-in account can edit cost; sign-ups are disabled (owner-verified 2026-12-23); the new UI makes the edit easier for that account, which is the owner. Optional read-only check (under the owner's "proceed"): confirm the CHECK still lists `manual` and `not_required` and that `sales_ledger` still has only the single authenticated policy.
- **Data integrity:** never replace an invoice or statement value; never write any source except `manual`/`not_required`/`null`; integer cents; compare-and-set per row; siblings cleared first; at most one row ends with cost > 0 (invariant asserted in tests).
- **Webhook interaction (already live, no change):** after a hand entry, a later `Label:` tag on that order is **ignored with a warning** (`manual` is protected, rule row 11); a `not_required` marker **yields** to a later tag or CSV charge (rule row 5; importer overrides it, counted). A later Shopify event rewrites the same kept cost; the only gap is the millisecond race (section 1, B4i), whose worst result is a visible missing-cost flag.
- **Secrets:** none; no `.env`; the Supabase client is the existing one.

### 3.11 Audit trail and rollback record (decision)
No new table (that is DDL and a deploy-class change for a single-operator tool). Instead: (1) the success message states the **previous** total; (2) one `sysLog` line per save; (3) the compare-and-set makes silent overwrites impossible; (4) a hand entry is reversible by saving again, and "No label was needed" can be undone by saving a cost. Resetting a row to "source not recorded" requires reviewed SQL, run by Claude with the owner's yes. If the owner wants a durable who/when/before-after history, that is a separate small table plus trigger (Q-B3-8).

---

## 4. Ordered micro-commit steps

Branch work on `feat/label-cost-source`; `git merge main` first. Stage only listed files per commit; Reference and Bucket List stay out of per-task commits (ledger exemption). Scratch scripts only in `scratch/`.

| # | Commit | Files and anchors | Gate |
|---|---|---|---|
| 0 | Baseline: run `node scripts/xss-audit.js`, `npm test`, `npx eslint .`; record counts. Re-read `neogleamz-engine.js` from `:2082` to end and `git status`. | none | |
| 1 | `test(postage): label cost entry planner, commit and drawer fixtures (failing)` | new `tests/order-postage-entry.test.js`; extend `tests/profit-journal.test.js` | |
| 2 | `feat(engine): order postage entry helpers` | `assets/js/neogleamz-engine.js` after `:2097`, sentinel-wrapped | engine tests green |
| 3 | `feat(forensicz): label cost entry in the ORDER X-RAY` | `index.html` (section after `:4107`, CSS near `:3914-3934`); `assets/js/profit-forensicz-module.js` (`collectRefs` `:717-726` needs no change since refs come from `data-pf-ref`; add `renderLabelSection` called at the end of `renderDrawer` `:1188-1271`; handlers after `click_pfCloseXray` `:1654`; Enter branch in `onKeydown` `:1421-1448`; per-order note module variables near `:690-708`; optional export on `window.ProfitForensicz` `:1847+` for tests); `assets/js/system-event-delegator.js` (two cases after `:1627-1629`); `tests/profit-journal.test.js` | all green |
| 4 | Validation swarm (xss-validator, test-lint-runner, test-guide-generator) then `/ship-it` | none | all clean or accepted |
| 5 | `/wind-down`: Master Reference (Mermaid node, PF section, `sales_ledger` writer text, Label Cost Limitation line) and ledger | `tools/SK8Lytz_App_Master_Reference.md`, `tools/SK8Lytz_Bucket_List.md` (pull `main`, re-read first) | after ship |

No migration, no deploy, no `types/types.ts` edit (the column types already exist), no webhook edit. Receipts to show after commits 2-3: test counts, `xss-audit` before/after, `git grep` proof that the only `postage_source` literals in the new engine block are `'manual'`, `'not_required'` and `null`, and that `supabase/functions/` is untouched.

---

## 5. Tests (Jest; `npm test`, `npx eslint .`, `node scripts/xss-audit.js`)

**`tests/order-postage-entry.test.js` (new)**, loads the real engine like `tests/billing-import.test.js` / `tests/ledger-paging.test.js`; mock client records calls and supports `.select/.eq/.is/.update`; no copy of production logic in the test file.
- `parseLabelCostInput`: `4.55`, `$4.55`, `4.55 USD`, `1,234.56` accepted with exact cents; `1.005`-style and `0.1+0.2`-style inputs never float-drift; `''`, `abc`, `0`, `0.00`, `-1`, `(4.55)`, `4.555`, `500.01` rejected with the right code; `500.00` accepted.
- `buildOrderPostagePlan`: single row set; multi-row set puts cost on the `isFirstRow` allowed row; no flag falls back to the comparator order independent of input permutation; voided and donor rows never chosen; all-voided order refuses `no_active_line`; sibling cost cleared with null source and target last in `updates`; invariant "exactly one row ends with cost > 0 and the total equals the entered cents" over a generated set of mixed orders; `billing_csv` / `etsy_statement` / unrecognised source with cost > 0 on **any** row refuses `protected_invoice`; legacy NULL, `label_tag`, `manual` need confirm; `not_required` to cost needs none; `none` over a cost needs confirm and ends total 0 with the marker on the target; `noop` cases; fingerprint changes when any row changes; every written source is in `{manual, not_required, null}`.
- `commitOrderPostagePlan`: writes only the two columns; CAS filters present (`id`, old cost or `is null`, old source or `is null`); zero-row result is a conflict, stops, reports `written`/`total`; a DB error on the first write reports "nothing changed"; in-memory `salesDB` patched only for written ids; a source outside the allowed set throws **before** any write.
- Static guard (reads the engine file text between the sentinels): no `var`, no `innerHTML`, the only `postage_source` literals are the allowed three. Static guard that `supabase/functions/shopify-webhook/index.ts` is unmodified in this branch is **not** added (git diff covers it); the existing K1 test (`tests/webhook-label-tags.test.js:115-130`) and the exact insert-key test (`:138-152`) stay green untouched.

**`tests/profit-journal.test.js` (extend, jsdom, markup from the real `index.html` PF block):**
- Section hidden with no open order; shown with the right state text for each of: recorded manual, recorded Billing CSV, `not_required`, missing and flagged, no cost, `mixed`; raw source strings (including a hostile `postage_source`) never appear in the DOM (`innerHTML` has no `<img`).
- Save flow with `window.executeWithButtonAction` mocked like `:897`, `window.confirm` stubbed, the engine helpers mocked: bad amount shows the exact message, sets `aria-invalid`, never enters the mutex; invoice-sourced order refuses without a write; confirm cancelled writes nothing; success shows the success text, clears the input, calls `renderSalesTable`, and the message survives the processed-sales re-render but is cleared when Next/Prev changes the order; error path keeps the old value and the typed input; stale path; both buttons disabled while busy and a second click is ignored; Enter in the amount field triggers save; `executeWithButtonAction` is invoked with the ids `pfLabelSaveBtn` / `pfLabelNoneBtn` and the strings `Saving...` / `Saved!`; no `showToast` call; no throw when `saveOrderPostage` helpers are absent (section shows "Saving is not available on this page.").
- Markup assertions: the three ids exist once; buttons have `data-click` tokens `click_pfSaveLabelCost` / `click_pfMarkNoLabel`; no inline handlers; no "X" or "✕" close text; every new `data-click` token has a delegator `case` and a `window` function (mirror the existing wiring tests).
- Regression: every existing assertion unmodified, including the 19-column CSV header (`:364`), Net values to the cent, the hub LABEL COSTS tests, and the PF source self-check (no `innerHTML`, no `var`).
- Other suites that must stay green untouched: `billing-import`, `webhook-label-tags`, `ledger-paging`, `orderz-ledger-visibility`, `ui-button-states`, `backup-schema`, `forensic-engine`, `sales-engine`, `math-engine`.

---

## 6. Master Reference, Mermaid, nomenclature (same task; synced at `/wind-down`, not in micro-commits)

- **Mermaid** (`tools/SK8Lytz_App_Master_Reference.md`, H4 subgraph, next to `PF_OrderXray` `:141`): add a node and edge, for example `PF_OrderXray --> PF_LabelCost["Label cost entry (ORDER X-RAY section)<br>DOM: pfLabelAmount, pfLabelSaveBtn, pfLabelNoneBtn<br>Btns: Save label cost, No label was needed<br>Writes sales_ledger.actual_shipping_cost + postage_source (manual / not_required)"]`. Required by CLAUDE.md in the same task as the new buttons.
- **PF section** (`:653-654` area): document the section, the target-row rule, refusal of invoice values, confirm text, the compare-and-set, the zero-refresh chain, and "stored `net_profit` is not rewritten".
- **`sales_ledger` entry** (`:535`, the `postage_source` sub-bullet): `manual` and `not_required` now have a writer (the ORDER X-RAY entry); no schema change, so **no `## Database Schemas` DDL edit**, only the writer list (the "fifth writer" wording about backup restore at `:571` becomes "sixth"). **Tag Parsing / Idempotency** (`:684-696`): add that a hand entry is protected from later tags and a `not_required` marker yields to a tag or CSV charge. **Label Cost Limitation** (`:703`): the owner can now type a cost per order; the importer will skip those orders. **Race note** (`:688`): record that B4h and B4i were evaluated and declined on 2026-12-23 with the reasons in section 1.
- **Nomenclature:** the three new ids are referenced by JS, so they satisfy the dead-emitter rules. Run `node scripts/nomenclature-audit.js --warn`; avoid `Bridge`, camelCase `Prod`, `Salez`, `Nexl` in new identifiers. Do not hand-edit `scripts/nomenclature-baseline.json` (shrink-only). Regenerate `docs/nomenclature_dictionary.md` only if the audit reports it stale.
- UI standards check: "Close" rule satisfied (no new close control); 48px tap zones; buttons have bounding boxes; Save to Saving... to Saved!; flexbox only.

---

## 7. Rollback

- **Code:** `git revert` the two feature commits (the client is served from `main`). No function or schema to undo.
- **Data written by the feature:** each save is reversible by saving again; "no label needed" by saving a cost. A bulk undo or a reset to "source not recorded" is a reviewed SQL statement run by Claude with the owner's yes. The sysLog line and the on-screen "Before: $X" are the record (3.11).
- **Interaction cleanup:** if the owner later wants the CSV backfill to override hand entries, clear their source (SQL, owner yes) to make the orders importable again.

---

## 8. If the owner overrides: B4h and B4i specs (not part of this plan's scope)

**B4h (`postage_recorded_at`):** migration `supabase/migrations/20261224020000_add_sales_ledger_postage_recorded_at.sql`, idempotent (`ADD COLUMN IF NOT EXISTS postage_recorded_at timestamptz`, no default, no index, column COMMENT, rollback block in comments), applied by Claude with `npx supabase db query --linked` after validation and verified with a read-only `information_schema` query. Preferred writer: a **BEFORE INSERT OR UPDATE OF actual_shipping_cost, postage_source trigger** that stamps `now()` only when the cost or source actually changes (`IS DISTINCT FROM`) and the new cost > 0 or source = `not_required`; it covers the webhook, importer, B4e and backup restore with **no function deploy**, at the price of a trigger on a hot table (function `SECURITY INVOKER`, pinned `search_path`; a restore of unchanged values does not restamp). Alternative: code writers (webhook insert/update/ghost, importer, B4e) which forces a v56 deploy. Also required: `types/types.ts` three edits in the UTF-16LE file (`:1453/:1507/:1561`), `engineParts` (or the journal) must carry the date because PF reads only `engineParts`, pre-column rows keep the order-date proxy, an extension of `tests/webhook-label-tags.test.js` insert-key pin only if the webhook writes it, and the Master Reference schema entry. Do **not** assume the real-fees migration `20261224000000` exists (it is not in the migrations directory).

**B4i (webhook compare-and-set):** in the update branch at `index.ts:815` add `.eq('actual_shipping_cost', existing.actual_shipping_cost)` (or `.is(..., null)`) and the matching `postage_source` filter, with `.select('id')`; treat a 0-row result as a conflict: `continue` the existing 3-attempt loop (`:733-734`) to re-read; the `Promise.all` check at `:878-889` must also inspect `data.length`; ghost updates `:852-856` get the same filters; **never return 5xx on exhaustion for a conflict that a re-read can fix**: log and accept the last write (else Shopify retry storms). Ships as v56 from `main` at the end of `/ship-it` with pre-flight checks, after the real-fees batch is reconciled (same lines). Recommended only if a webhook log ever shows the race.

---

## 9. OWNER CHECKLIST (plain English)

You do not run anything. Claude does the work; you say yes at the points below.

**What this pass changes, in one breath:** when you open an order's detail panel (ORDER X-RAY) inside PROFIT FORENSICZ, you get a small "Label cost" box. Type what the shipping label cost and press **Save label cost**, or press **No label was needed** for pickups and hand deliveries. The numbers and red flags update immediately, with no reload.

**Database changes (SQL) needed: none.** Nothing is added or altered in Supabase.
**Server function deploys needed: none.** Your live Shopify order intake is not touched.

**You will be asked to say "yes" to:**
1. **The plan itself** (or tell Claude which questions in section 10 to answer differently). Your one "proceed" also covers the optional step below.
2. **Optional, read-only check of the live setup (Claude looks, never changes):** that the database still accepts the two new labels ("entered by hand" and "no label needed") and still has only one access rule on the sales table. Run during the build, before shipping.
3. **Shipping the website change.** The usual ship step merges it to `main`; GitHub Pages publishes it. Nothing else.

**Things to know before you use it:**
- If you type a cost by hand, a later `Label:` tag on that order in Shopify is ignored, and a later Billing CSV import will skip that order (so type only numbers you trust, or keep those orders for the CSV).
- If an order's cost came from an invoice or an Etsy statement, this box will not change it. That is on purpose.
- "No label was needed" gives way if a real `Label:` tag or a CSV charge later shows up for that order.
- Saving replaces any label cost already on the order, after a "Replace it?" question.

**What to look at afterwards (a few minutes):** REVENUEZ, STATZ pane, open PROFIT FORENSICZ from a STATZ hub row, click **Shipped with no label cost** under RED FLAGZ, click an order (its ORDER X-RAY opens on the right), find the **Label cost** box. Enter a real cost for an order you know, press **Save label cost**: the button says Saving... then Saved!, the green message says what changed and what it was before, the "Label postage" line and the flag count change, and the STATZ hub "LABEL COSTS" line updates. Then try **No label was needed** on a real pickup order. Mistake? Enter the right number again.

---

## 10. Owner questions (each with a proposed default; defaults are reversible assumptions, not decisions)

| # | Question | Default |
|---|---|---|
| Q-B3-1 | Scope of this pass | **B4e only.** Skip B4h and B4i. (Or do nothing until the CSVs arrive: equally safe.) |
| Q-B3-2 | If an order's cost came from an invoice (Billing CSV) or an Etsy statement, may this box replace it? | **No, locked** (change it by importing a corrected file or asking Claude). |
| Q-B3-3 | Replacing a number that came from a Shopify tag, a hand entry, or an old unlabelled value | **Allowed after a "Replace it?" question.** |
| Q-B3-4 | Hand-entered orders are skipped by the later CSV backfill. Accept? | **Accept** (protects your typed values; the import report lists skipped orders). |
| Q-B3-5 | Highest label cost this box accepts | **$500.00** (same as the CSV importer and tags). |
| Q-B3-6 | "Replace it?" as a browser pop-up, or an inline two-step inside the panel? | **Browser pop-up** (simplest; fewest new buttons). |
| Q-B3-7 | Should saving also rewrite the stored `net_profit` column? | **No.** Every screen recalculates it live; the stored figure refreshes on the next Shopify update for that order or the BACKFILL button. |
| Q-B3-8 | Do you want a permanent history of who changed which label cost and when (needs a new table), or a true "entered on" date (B4h)? | **No** for both; the on-screen "Before: $X" and the session log are enough for one operator. |
| Q-B3-9 | Confirm sign-ups on the production project are still off (recorded as verified 2026-12-23) | **Yes, recorded.** Please say if that changes. |

---

## 11. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | A bug lets the box overwrite an invoice value | Pure planner refuses `billing_csv`/`etsy_statement`/unrecognised; per-row compare-and-set; exhaustive fixture suite and the "one row holds the cost" invariant |
| R2 | Double count if a sibling row keeps a cost | Siblings are cleared **first** and the target last; invariant tested; a midway failure shows a flagged missing cost rather than a silent double |
| R3 | Stale screen (Shopify update arrives while typing) | Fresh read and fingerprint check inside the mutex; compare-and-set; stale message and refresh |
| R4 | Webhook race between its read and its write | Accepted (section 1); visible, reversible outcome; B4i spec kept |
| R5 | Stored `net_profit` drifts | Decision 3.8; same as the importer today; auto-corrects on the next webhook event or BACKFILL |
| R6 | New DOM or tokens break wiring tests or nomenclature | Delegator cases added in the same commit; run the nomenclature audit; no baseline edit |
| R7 | Drawer Prev/Next disable after the order leaves the flag scope | Documented UX caveat; tested for no crash |
| R8 | Real-fees batch later edits `profit-forensicz-module.js` basis labels (`~:279-333`) and `sales-module.js` write-backs | B4e touches `:1188-1271` and `:1654-1741` and adds engine code after `:2097`; no shared lines; real-fees must `git merge main` |
| R9 | Hand entries make the CSV backfill skip orders | Told to the owner in the checklist and Q-B3-4; skip list is reported by the importer |

---

## 12. Forward roadmap

| Batch | Scope | Depends on |
|---|---|---|
| **B4c** | Owner-run backfill from Billing CSVs (sandbox, review, commit, rollback CSV, BACKFILL click, legacy source stamping with parse-and-compare SQL) | owner CSVs; B4e entries are skipped by design |
| **B4d** | Etsy/eBay/TikTok statement importer, fail-closed, writes `etsy_statement` | sample statement; Q-2 |
| **B4e** | **This plan** | none |
| **B4g** | Optional Shopify label-cost API spike | owner decision |
| **B4h** | `postage_recorded_at` (spec in section 8) | only if Q-B3-8 changes |
| **B4i** | Webhook compare-and-set (spec in section 8) | only if the race is observed in logs |
| **Next candidates** | Bulk "enter many costs" worklist (only if the owner finds one-by-one too slow); durable change history table; a real importable webhook module so intake logic can be tested directly | owner usage of B4e |
| **Cross** | `sales_orders` header table (removes the three "first row" rules); real-fees batch rebases on `main` | parent roadmap B9 |

---

## 13. Files Touched

- assets/js/neogleamz-engine.js (new sentinel-wrapped block after `:2097`: `parseLabelCostInput`, `buildOrderPostagePlan`, `fetchOrderPostageRows`, `commitOrderPostagePlan`)
- assets/js/profit-forensicz-module.js (`renderLabelSection` at the end of `renderDrawer` `:1188-1271`, two click handlers after `:1654`, Enter branch in `onKeydown` `:1421-1448`, per-order note state, optional test export)
- assets/js/system-event-delegator.js (two cases after `:1627-1629`)
- index.html (new section inside `aside.pf-xray` after `:4107`; scoped CSS near `:3914-3934`)
- tests/order-postage-entry.test.js (new)
- tests/profit-journal.test.js (extend)
- tools/SK8Lytz_App_Master_Reference.md (Mermaid node, PF section, writer text; synced at `/wind-down`, not in micro-commits)
- tools/SK8Lytz_Bucket_List.md (ledger sync at `/wind-down`; pull `main` first, re-read before editing)

**Verified, not edited:** supabase/functions/shopify-webhook/index.ts (no deploy), supabase/migrations (no new file), types/types.ts (UTF-16LE; `postage_source` already typed), assets/js/system-tools-module.js, assets/js/sales-module.js (generic cell editor hazard noted, not touched), assets/js/analytics-module.js, assets/js/system-realtime-sync.js, scripts/nomenclature-baseline.json (shrink-only), `.env*`, `.git/hooks`.
