# Execution Plan: PROFIT FORENSICZ Go-Live, remaining steps 2, 3, 4

**Branch:** `chore/profit-forensicz-go-live`
**Planned:** 2026-12-23 (implementation-planner). **Status: PLAN ONLY. HALT for owner approval. No code, data, deploy or setting was changed by this plan.**
**Supersedes the step descriptions in:** [chore-profit-forensicz-go-live.md](chore-profit-forensicz-go-live.md) (intake plan, left untouched). Where the two disagree, this file wins (see section 2.1: the intake plan misdescribes what `--apply` writes).
**Parents:** ADR [statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md) (DR-4, section 4.2 Q5) and [feat-real-fees-and-exact-refunded-tax.md](feat-real-fees-and-exact-refunded-tax.md).

## 0. State and method

| Step | Status |
|---|---|
| 1. Deploy `shopify-webhook` | DONE, v54, 2026-12-23, owner said yes |
| 2. Payout repair (`--preview`, then `--apply`) | OPEN. **Recommendation: do NOT run `--apply` now. Defer into the real-fees task** (section 2) |
| 3. Re-confirm sign-ups disabled (Q-E) | **PASSED 2026-12-23** (result recorded in section 3) |
| 4. `PF_EXPORT_ENABLED = true` | OPEN, unblocked by step 3. Ready to execute on owner yes (section 4) |

Every `file:line` below was read in the working tree on 2026-12-23. Production facts (row counts, current column values) are **UNVERIFIED** unless stated; I could not query anything. I did not open `.env` or `.env.local`.

---

## 1. Security summary (read this first)

- **The real risk of step 4 is bulk extraction by an authenticated account.** Every account with a login can already read all of `sales_ledger` (RLS policy `authenticated_full_access ... USING (true)`, `schema.sql:3468`). The CSV makes that one click. Sign-ups being off (step 3) shrinks who can have an account to invite-only/admin-created users; it does not remove the risk for existing users.
- **Anonymous sign-ins are a separate switch** that `disable_signup` may not cover. An anonymous user is issued an `authenticated`-role token and would pass the policy above. The public settings call does not prove this is off. The owner must look at one dashboard toggle (section 3, check 3C). Reasoning is from general Supabase knowledge, tagged UNVERIFIED.
- **No secrets in any file this plan touches.** Step 2 preview/apply needs the Supabase service-role key and (apply only) Shopify client credentials. Those live only in the owner's local `.env.local`, which Claude never reads. Names only are listed in section 2.5.
- **XSS:** step 4 adds no HTML sinks. The button is created by `createElement` with `textContent` (`ensureExportButton`, `profit-forensicz-module.js:1442-1451`); the CSV is a Blob download (no `innerHTML`, no `document.write`). The FORBIDDEN ternary must not appear in the diff; `tests/profit-journal.test.js:385-415` (static self-check) already enforces this and must stay green. Print-window DOMPurify path (`click_pfPrintPnl`) is untouched.
- **Vanilla JS:** `const` only, no framework, no new dependency. Web Bluetooth untouched.

---

## 2. Step 2: payout repair

### 2.1 What `--apply` writes, determined from code

Source: `scripts/backfill-shopify-operational-data.js` (read in full). The script header, the intake plan and `feat-real-fees...` E4 disagree on this, so the code is the authority.

**Reads:** `sales_ledger` rows where `Source <> 'manual'` (`:196-214`), keyset-paged. Columns read: `id, order_id, Source, total, actual_payout, refunded_amount, transaction_type`.

**Shopify calls (apply only):** one OAuth client-credentials token request; one REST orders list (`:172-194`, first 250 orders only, no pagination, enough for 83 orders); then per order one GraphQL call and one REST call, Admin API `2024-01` (UNVERIFIED that this version is still served; if retired the calls return errors, the script maps nothing, and writes nothing except duplicate-payout clearing, see below).

**Writes (all via `supabase.from('sales_ledger').update(payload).eq('id', row.id)`, `:385-388`), grouped per order, only for orders whose Shopify id resolves:**

| Written to | Columns | Source value |
|---|---|---|
| **Every row** of the order (when Shopify returns data) | `tracking_number`, `carrier_name` (only if present); `financial_status`, `fulfillment_status`, `cancelled_at`, `cancel_reason`, `tags`, `currency`, `shipping_method`, `shipping_city`, `shipping_province`, `shipping_zip`, `shipping_country`, `payment_method`, `customer_email_hash`, `customer_phone_hash`, `shipping_name_hash`, `shipping_address_hash` | Shopify REST order and first fulfillment; the four `*_hash` are unsalted SHA-256 of lowercased email, phone, ship-to name, address line 1 |
| **One capture row per order** (largest `total > 0`, else lowest id) | `actual_payout` = first SALE/CAPTURE success transaction amount minus its fees (only when the GraphQL transaction is found); `refunded_amount` = Shopify `total_refunded` (else summed refund transactions), written **even when 0** | Shopify |
| **Non-capture rows that have a non-zero `actual_payout`** | `actual_payout = 0` | de-duplication |

**It does NOT write:** `transaction_fees`, `fee_source`, `net_profit`, `total`, `actual_shipping_cost`, `postage_source`, `cogs_at_sale`, or any engine-estimate column. The fee is computed (`:142`) but never persisted (confirmed by `feat-real-fees...` E4). **The intake plan's statement "writes `transaction_fees`, `actual_payout` and `fee_source`" is wrong**: there is no `fee_source` column in production, and the script never touches `transaction_fees`.

**Existing columns only?** Yes. Every written column is in the repo schema (`supabase/migrations/00000000000000_schema.sql:1807-1836`, checked for `financial_status, fulfillment_status, shipping_method, shipping_city/province/country, *_hash, tracking_number, carrier_name, cancel_reason`; the webhook already writes `cancelled_at, tags, currency, shipping_zip, payment_method, customer_email_hash, refunded_amount`, `index.ts:611-628`). Production drift is UNVERIFIED; a missing column would show as a counted failed UPDATE (the script continues), not data damage.

**Preview mode is much narrower than apply.** `--preview` (default) makes no Shopify call and writes nothing. It only lists orders where more than one row carries a non-zero `actual_payout`, prints those rows, writes a rollback CSV to gitignored `scratch/`, and prints how many non-capture rows `--apply` would zero. It does **not** show what apply would write for `refunded_amount`, tags, statuses or hashes. So "preview counts match apply counts" (intake plan verification) is not achievable: apply will issue an UPDATE for most or all of the ~93 rows, preview lists only the duplicate-payout orders.

### 2.2 Does it change any displayed number?

| Written field | Read by the client? | Effect on screen |
|---|---|---|
| `actual_payout` | **No.** `grep actual_payout assets/js` returns zero matches. The engine reads `dbActualPayout` (`neogleamz-engine.js:450`), a property nothing ever assigns (`grep dbActualPayout` finds only that read and three display cells in `sales-module.js:910,943,944`, which show `--` or the estimate). | **None.** Zeroing duplicates or rewriting payouts is invisible in every hub, ledger and the journal. |
| `refunded_amount` | **Yes.** Engine takes the max across rows of the order (`neogleamz-engine.js:460-461`); feeds Refunds, Gross, Net. | **Could change** Net/Gross/Refunds for an order whose stored value differs from Shopify's current `total_refunded`. Expected equal for most orders (webhook v54 already writes it from the same field), but UNVERIFIED and **not shown by preview**. |
| `tags`, statuses, `currency`, shipping fields, `payment_method`, hashes, tracking | Not by the engine or the PF journal (no `.tags`, `cancelled_at`, `financial_status` read in the engine). Some feed ORDERZ detail/search surfaces. | No profit number. Fills nulls on older rows and refreshes the rest. |

Net answer: **the only number-moving write is `refunded_amount`, and it is the one write preview cannot show.** The headline purpose of step 2 (payout hygiene) changes nothing the owner can see.

### 2.3 Overlap with `feat/real-fees-and-exact-refunded-tax` (and why running now is wasted or harmful)

1. **The webhook re-creates the problem.** `feat-real-fees...` E7: on every `orders/updated`, the deployed webhook (v54 still has this) recomputes `actual_payout = total - transaction_fees` for every active row of the order (`index.ts:625-633`). So after `--apply` zeros the duplicates, the next order update re-writes an estimated payout onto each row again. The cleanup only sticks after that plan's Step A7 (webhook stops writing estimated payouts, Q-F2). Running now is redone.
2. **The script is rewritten there.** That plan's Step A6 changes the same function: today it treats an empty Shopify `fees` list as a zero fee, so for any order not paid through Shopify Payments (PayPal, draft, eBay-style) `payout = amount` (E3). **Running today's `--apply` can therefore write false "payout = total" values.** A6 makes unknown fees `null` and also writes `transaction_fees`, `fee_source`, `refunded_tax`, and extends the rollback CSV. Two partial runs of two script versions on the same rows is avoidable churn.
3. **Re-runnable but not free.** Every run rewrites tags/statuses/hashes on all rows and the capture-row `refunded_amount`; a later real-fees run repeats it.
4. **The engine ignores the column either way (E10),** so the 6 duplicated rows are cosmetic technical debt, not a profit error.
5. **No conflict in columns:** both write only `sales_ledger`; real-fees adds `fee_source`/`refunded_tax` columns that today's script never touches, so there is no schema collision, only redundancy and the E3 hazard.

### 2.4 RECOMMENDATION

**DEFER `--apply` into `feat/real-fees-and-exact-refunded-tax` (its Step A6, owner-run after the migration). Do not run `--apply` as part of go-live.** Optionally run the **read-only** `--preview` (or the equivalent SQL below) now, for the record only.

Reasoning in one paragraph: apply changes no visible number except possibly `refunded_amount` (which preview cannot show); the payout values it fixes are unused by the app and will be overwritten by the next webhook update until real-fees Step A7 ships; today's script can write false `payout = total` rows (E3) and is scheduled to be replaced by the A6 version that fixes that and also captures fees; and it needs the highest-privilege Supabase key plus Shopify credentials. Cost of deferring: six duplicated payout values stay in a column nothing reads. Cost of running: a write to production for no visible benefit and some risk. Why not "drop": the duplicate-payout and refunded-amount hygiene is still worth doing once, in A6, with the E3 fix and the wider rollback CSV.

**Go-live does not depend on step 2.** Steps 3 and 4 are independent of payouts. Record the deferral in the ADR (D10 row: "payout de-dup deferred to real-fees A6/A7, decided 2026-12-23") and in the ledger at `/wind-down`.

### 2.5 Credentials (names only; the lead cannot supply these)

Loaded by the script from `.env.local` in the repo root (read by the script on the owner's machine; Claude never opens it):

| Name | Needed for | Notes |
|---|---|---|
| `SUPABASE_URL` (or `VITE_SUPABASE_URL`) | preview, apply | Project `qefmeivpjyaukbwadgaz` |
| `SUPABASE_SERVICE_ROLE_KEY` | preview, apply | **Bypasses RLS.** Owner machine only. Never paste into chat, a file in the repo, or CI |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | apply only | Client-credentials grant; preview needs neither |
| `SHOPIFY_DOMAIN` | apply only | Optional, defaults to `neogleamz.myshopify.com` |

Only the owner can run these commands. If the owner wants the read-only picture without handling the service-role key, use Option B below.

### 2.6 Read-only preview procedure and expected evidence (for the record, optional)

**Option A: the script's own preview (owner runs, needs `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, no Shopify, no writes):**

```
node scripts/backfill-shopify-operational-data.js --preview
```

Output to paste back (contains order ids and dollar amounts only; no names, emails or addresses):

| Line | Expected (UNVERIFIED; sanity bands) |
|---|---|
| `N rows across M orders` | N and M are the **non-manual** rows/orders: at most 93 / 83 (manual invoices are excluded), so roughly 85-93 / 75-83 |
| `K order(s) carry actual_payout on more than one row` | About 6 (the ADR counted 6 on 2026-12-23 earlier; new webhook orders since may add or not). More than ~12 would be a surprise to investigate |
| per duplicated order: one `CAPTURE` line plus other lines | Capture row = highest `total > 0`. Sanity check: the capture row should be the line that carries the order's money, not a $0 line item |
| `--apply would clear actual_payout on X non-capture row(s)` | X = (rows with non-zero payout) minus K, so X >= K |
| `Rollback CSV (current values): scratch\payout-rollback-preview-<stamp>.csv` | File exists, columns `id,order_id,is_capture_row,total,actual_payout,refunded_amount`, no PII, gitignored |

**Sample before/after (preview shows "before" only).** Pick two duplicated orders from the output and write the expected "after" by hand: capture row keeps its payout (to be replaced by Shopify's value only on apply), every other row becomes `0.00`. The Shopify-derived "after" values cannot be previewed with this script version; that gap is the reason to defer to A6, which adds a would-write column to preview.

**Option B: pure SQL, no service key (lead or owner, SQL Editor or an authenticated read-only session):**

```sql
-- READ ONLY. Orders where more than one non-manual row carries a non-zero actual_payout.
SELECT order_id, count(*) FILTER (WHERE actual_payout <> 0) AS payout_rows, count(*) AS rows_in_order,
       sum(actual_payout) AS payout_sum, max(total) AS max_total
FROM sales_ledger
WHERE "Source" <> 'manual'
GROUP BY order_id
HAVING count(*) FILTER (WHERE actual_payout <> 0) > 1
ORDER BY order_id;
```

Expected: about 6 rows; `payout_sum` roughly `payout_rows x` the order payout, which is the duplication signature. For the `refunded_amount` question (the only number-moving write), a second read-only query lists orders with `refunded_amount > 0` so the owner can see which orders a later run could affect:

```sql
SELECT order_id, max(refunded_amount) AS refunded, max(total) AS total
FROM sales_ledger WHERE "Source" <> 'manual' AND refunded_amount > 0
GROUP BY order_id ORDER BY order_id;
```

### 2.7 If the owner overrides and says "run `--apply` now" (not recommended)

Preconditions, in order: (1) owner runs `--preview` and pastes the output; (2) owner confirms they accept that Net/Gross/Refunds may move for refunded orders and that duplicates can reappear on the next webhook update; (3) owner has the rollback CSV path; (4) owner runs `--apply` in a quiet window (no orders arriving); (5) afterwards the lead re-reads the same two SQL queries and compares: duplicates K -> 0 for those orders, and the hub Net/Refunds figures before/after (screenshots or the STATZ values). Rollback = reviewed `UPDATE ... SET actual_payout, refunded_amount` from the rollback CSV; per-row text fields (tags, hashes, statuses) are **not** in the rollback CSV and cannot be restored by it (another reason to defer: A6 extends the CSV). Claude would not run any of this.

---

## 3. Step 3: re-confirm production sign-ups are disabled (Q-E)

### 3.1 Method (read-only, no secrets)

`GET https://qefmeivpjyaukbwadgaz.supabase.co/auth/v1/settings` with the **publishable** key as the `apikey` header. Returns public auth settings including `disable_signup`.

### 3.2 RECORDED RESULT (run by the lead)

| Field | Value |
|---|---|
| Date | **2026-12-23** |
| Method | Public `/auth/v1/settings` endpoint, publishable key as `apikey`, read-only |
| `disable_signup` | **true** |
| `mailer_autoconfirm` | false |
| `phone_autoconfirm` | false |
| Providers enabled | email only (no social, no phone) |
| **Verdict** | **PASS: production sign-ups are disabled as of 2026-12-23.** Invite-only or admin-created users are the only way in. |

Validity: this is a point-in-time reading. **It must be re-run if auth settings ever change, and re-run once more immediately before the step 4 commit is pushed to `main`** (cheap: one GET). If that re-run returns anything but `disable_signup = true`, follow section 4.7.

### 3.3 Additional checks (recommended before flipping; all read-only)

| # | Check | Who | Expected |
|---|---|---|---|
| 3A | Anonymous read of the ledger is denied: `GET {SUPABASE_URL}/rest/v1/sales_ledger?select=id&limit=1` with the publishable key as `apikey` and **no** user token (anon role; `anon` still holds table grants `schema.sql:9784` and is stopped only by the `TO authenticated` policy) | Lead (public key only) | `[]` (empty array) or a permission error. **Any row returned is a Critical finding: keep the flag false and stop** |
| 3B | Dashboard > Authentication > Users: every listed account is a person the owner recognizes; note the count | Owner | Only known people. Unknown or old test accounts: delete or ban before flipping |
| 3C | Dashboard > Authentication > Sign In / Providers: **"Allow anonymous sign-ins" is OFF**, and "Confirm email" is ON | Owner | Off / On. If anonymous sign-ins are ON, treat like sign-ups-not-disabled (section 4.7). Do not test this by POSTing a signup: that would create a user |

Record 3A-3C results in the ADR note (section 4.6) as present/absent, no user emails.

---

## 4. Step 4: enable Export CSV

**Gate:** step 3 PASS (done) + checks 3A-3C pass + owner yes to flip + the re-run of the settings GET immediately before pushing. Step 2 is not a gate.

### 4.1 Code change (one constant plus its comment)

`assets/js/profit-forensicz-module.js`
- `:25` `const PF_EXPORT_ENABLED = false;` becomes `const PF_EXPORT_ENABLED = true;`
- `:24` replace the stale comment ("stays off until production sign-ups are re-confirmed disabled") with one stating: flag enabled 2026-12-23 after Q-E re-confirmation (`disable_signup = true`); set back to `false` immediately if sign-ups or anonymous sign-ins are ever re-enabled. No other line in the module changes.

What turns on (all pre-existing, no new code path): `ensureExportButton` (`:1442-1451`) creates `#pfExportBtn` (`btn-green`, text "Export CSV", `type=button`, `data-click="click_pfExportCsv"`, no inline handler) and inserts it first in the dialog actions on every `openProfitForensicz`; `window.click_pfExportCsv` (`:1640-1650`) builds the CSV for the current filtered scope (`view.ledger`) and downloads `profit-forensicz-YYYY-MM-DD.csv` via a Blob link (`downloadCsv`, `:1627-1638`). The delegator case already exists (`system-event-delegator.js:1636-1637`), so no token is dead or missing.

No new button is created (the Mermaid node for Export CSV already exists, `Master Reference:141`), so topological integrity needs only a **wording** change (4.5).

### 4.2 UI mutex and four states

- **Mutex / progress:** `window.executeWithButtonAction('pfExportBtn','Exporting...','Exported!', run)` already wraps the export (`:1646`). Label sequence: `Export CSV` -> `Exporting...` (button disabled, opacity 0.6) -> `Exported!` -> restores to `Export CSV`. Export is not a DB write, but the lock prevents double downloads. Note the helper writes labels through `safeHTML` (static strings only here).
- **Loading:** dialog builds the journal first; until `ready()` (journal and view exist) the handler returns without action (`:1641`). Acceptable for go-live; a silent no-op click during the first second is a minor UX gap, logged as optional Q-6 below (default: leave).
- **Error (with fallback):** `downloadCsv` failure sets the in-dialog status banner `Export failed: <message>` (`setStatus('error', ..., false)`, `textContent`), rethrows so the button shows its error state, outer catch swallows. Fallback = the existing on-screen ledger and Print P&L still work.
- **Empty:** an empty scope exports a header-only file (valid CSV). No change.
- **Success:** file downloads; button shows `Exported!`.
- **Zero-refresh:** no data mutation, so nothing to re-render.

### 4.3 CSV content review (data minimization)

Builder: `buildCsv` (`:504-520`), header `CSV_HEADER` (`:494`). 19 allowlisted columns, in order: `order_id, date, channel, types, units_kept, charges, refunds, tax_passthrough, gross_ex_tax, fees, fee_basis, postage, postage_basis, cogs, cogs_basis, net, residual, flags, postage_source`.

| Concern | Finding |
|---|---|
| PII | **None.** No customer name, email, phone, address, city, zip, tracking number or any `*_hash` column. Only `order_id` (a Shopify order name like `#1063` or a marketplace order number): a business identifier, linkable to a person only inside Shopify/the marketplace. Classified low sensitivity |
| Sensitive business data | Yes: per-order revenue, fees, postage, **COGS and Net profit**. This is the extraction value to a bad actor; it is why sign-up status gates the flip |
| `engineParts` or raw engine rows | **Not exported.** The builder reads only the journal order summary (`o.orderId`, `o.cents.*`, `o.basis.*`, `o.flags`, `o.postageSource`); no row spread. `postage_source` is the allowlisted key from `postageSourceKey()` (`:516` comment), never the raw DB string |
| Free-text cells | `order_id` is the only database-controlled free text; `channel` is mapped through `CHANNEL_LABEL`; `types`/`flags` come from allowlists; the rest are numbers or fixed basis labels |
| Scope | Exports the **current filtered scope** (`view.ledger`), not necessarily all orders |

### 4.4 Formula injection

`csvCell` (`:496-503`): numbers become fixed 2-decimal text (negatives unquoted, NaN/Infinity empty); pure numeric strings pass; any other string is double-quote wrapped, embedded quotes doubled, and if it starts (after optional whitespace) with `= + - @ TAB CR` or the full-width `＝ ＋ － ＠`, a leading apostrophe is added so Excel/Sheets treat it as text. Header cells go through the same function. File gets a UTF-8 BOM and CRLF line ends. **Assessment: adequate.** Residual notes (no change needed, add tests): leading-space and leading-newline variants are covered by the `\s*` prefix in the regex; a cell starting with `|` (DDE-style) is not guarded but cannot execute without a leading `=`/`+`/`-`/`@`, so accept and cover with a test that documents it.

### 4.5 Tests to update and add (`tests/profit-journal.test.js`; run by test-lint-runner, not by me)

Context: `PF_EXPORT_ENABLED` is a closure `const`, so tests cannot toggle it; flag-off behavior is pinned by static source assertions instead.

**Update (these three currently assert the disabled state and will fail after the flip):**
1. `:345-349` describe title and test: rename to "export is enabled and the button is created by script, not static markup". Change `expect(PF.PF_EXPORT_ENABLED).toBe(false)` to `.toBe(true)`. Keep the static `INDEX_HTML` check that `id="pfExportBtn"` is **not** in static markup (the button must stay script-created).
2. `:517-518` (dialog render test): replace `expect(document.getElementById('pfExportBtn')).toBeNull()` with: button exists, `textContent === 'Export CSV'`, `type === 'button'`, `getAttribute('data-click') === 'click_pfExportCsv'`, has no `onclick` attribute, is the first child of the actions container; opening the dialog a second time leaves exactly one `#pfExportBtn`.
3. `:804-809` (handler no-op test): replace with behavior tests below.

**Add:**
4. *Renders only when enabled (flag contract):* static source test on `MODULE_SRC`: the file contains exactly one `const PF_EXPORT_ENABLED = true;`; `ensureExportButton` contains `if (!PF_EXPORT_ENABLED)` removing any existing button; `window.click_pfExportCsv` contains `!PF_EXPORT_ENABLED || !ready()` as its first statement. This keeps the off-switch honest if someone flips back.
5. *Click flow and mutex:* stub `window.executeWithButtonAction = jest.fn(async (id, l, s, cb) => cb())`, `window.URL.createObjectURL = jest.fn(() => 'blob:x')`, `window.URL.revokeObjectURL = jest.fn()`, `HTMLAnchorElement.prototype.click = jest.fn()`; capture the Blob parts. Assert `executeWithButtonAction` called with `('pfExportBtn','Exporting...','Exported!', <function>)`; Blob type `text/csv;charset=utf-8`; content starts with `﻿`; download name matches `/^profit-forensicz-\d{4}-\d{2}-\d{2}\.csv$/`; the temporary anchor is removed from the DOM.
6. *No `engineParts`:* for the fixture ledger (and a hostile row), the full CSV text does not match `/engineParts|engine_parts|\{|\[object/i`; header row `===` `CSV_HEADER` quoted; every data row parses (small quote-aware splitter in the test) to exactly 19 cells.
7. *Allowlisted columns / minimization:* `CSV_HEADER` deep-equals the 19 names above (a frozen list: any added column fails the test and forces a review); no header matches `/hash|email|phone|name$|address|city|zip|tracking|tags/i`; a row built with `customer_email_hash`, `shipping_city`, `shipping_zip`, `tracking_number`, `tags` set to sentinel strings does not contain any sentinel in the CSV.
8. *Formula injection (extend the existing `test.each` at `:351-357`):* add `' =1+1'` (leading space), `'\n=2'`, `'=cmd|\' /C calc\'!A0'`, `'-1+1'`, `'@SUM(1)'` inside an `order_id` end to end through `buildCsv` (not only `csvCell`): the data row's first cell begins `"'`; a plain `#1063` stays `"#1063"`; numbers unchanged. Keep the existing hostile-order-id test at `:368-381`.
9. *Error state:* make `createObjectURL` throw; assert the status banner has `data-pf-kind="error"` and text starting `Export failed:`, and that no unhandled rejection escapes `click_pfExportCsv`.
10. *Static security self-check stays green:* the existing block at `:385-415` (no `innerHTML =`, one `.href =`, one `document.write` with DOMPurify, no `var`, no ternary) must pass unmodified. Do not edit it.

Other suites (`math-engine`, `sales-engine`, `forensic-engine`, `ui-button-states`) should pass unmodified; test-lint-runner confirms. A repo grep found no other reader of `pfExportBtn` or `PF_EXPORT_ENABLED` outside the module, the delegator case, and `profit-journal.test.js`.

### 4.6 Documentation updates

- **ADR `docs/architecture/statz-profit-forensicz.md` (in the step 4 commit):** (a) section 4.2 Q5: mark resolved, "Re-confirmed 2026-12-23: `disable_signup = true` via `/auth/v1/settings`; anon read of `sales_ledger` denied; users reviewed; anonymous sign-ins off. Re-run if auth settings change"; (b) record webhook v54 deployed 2026-12-23 (step 1); (c) D10 row: payout de-dup deferred to real-fees A6/A7, with the reason from section 2.3; (d) note Export CSV enabled 2026-12-23 and the allowlisted 19 columns.
- **Master Reference (deferred to `/wind-down`; NOT in the micro-commit, per the ledger-exemption rule):** `tools/SK8Lytz_App_Master_Reference.md:141` Mermaid label "Btn: Export CSV (not rendered while PF_EXPORT_ENABLED = false)" to "Btn: Export CSV (rendered since 2026-12-23; PF_EXPORT_ENABLED = true)"; and the PF paragraph at `:579` that says `Export CSV` is "intentionally not rendered while `PF_EXPORT_ENABLED = false` (pending re-confirmation that production sign-ups are disabled)" to "rendered; production sign-ups confirmed disabled 2026-12-23; flip back to `false` if sign-ups are ever re-enabled". The file currently has uncommitted owner edits: read it fresh and edit surgically then. No Database Schemas change (no schema change in this task).
- **Memory note (lead, outside this plan's file list):** update the security-posture note with the 2026-12-23 sign-up re-check and result.

### 4.7 If sign-ups (or anonymous sign-ins) are NOT disabled, now or at re-check

Do **not** flip. Keep `PF_EXPORT_ENABLED = false`, change nothing in code, and:
1. Log it as a **Critical security finding** in `tools/SK8Lytz_Bucket_List.md` under Technical Debt (at `/wind-down`, ledger hydration gate: pull `main` and re-read first), citing the settings output.
2. Tell the owner in plain words and ask them to turn sign-ups off in the Supabase dashboard (Authentication > Sign In / Providers); Claude does not change dashboard settings.
3. After the owner changes it, re-run section 3 (settings GET + 3A) and only then proceed.
Note the existing exposure (any logged-in account can read the ledger in the app) predates the export and is already tracked; the export just removes friction.

### 4.8 Execution sequence (after owner yes)

1. Re-run the settings GET (3.1). Must read `disable_signup = true`.
2. On `chore/profit-forensicz-go-live`, `git merge main` first if main moved.
3. Edit the constant and comment; update the tests (4.5) and ADR (4.6).
4. Post-task validation swarm in parallel: `xss-validator` (`node scripts/xss-audit.js --warn`: no new violations), `test-lint-runner` (`npm test`, `npx eslint .`), `test-guide-generator`.
5. Micro-commit `feat: enable PROFIT FORENSICZ Export CSV after Q-E sign-up re-check` with only the three Files Touched; ship via `/ship-it` (merge to `main` deploys to the public site).
6. Owner runs the manual testing guide; deliver in the CLAUDE.md format. Test location: **REVENUEZ > STATZ > PROFIT FORENSICZ dialog > Export CSV** (top of the dialog actions). Happy path: click, button reads `Exporting...` then `Exported!`, a `profit-forensicz-<date>.csv` downloads, opens in Excel with 19 headers, no names/emails/addresses, no `engineParts` text. Edge: filter to a search with zero matches and export (header-only file); a hostile `order_id` starting with `=` shows a leading apostrophe. Regression: Print P&L, Close, lens tabs, ORDER X-RAY. No database verification needed (read-only feature).

### 4.9 Rollback

Revert the commit (or set the constant back to `false`) and ship via the normal path; on next page load the button is removed (`ensureExportButton` deletes an existing button when disabled, `:1444`) and the handler no-ops. GitHub Pages redeploys in about a minute; users with a cached copy get it on reload. Files already downloaded cannot be recalled. Triggers to roll back immediately: sign-ups or anonymous sign-ins re-enabled, an unknown account appears in Users, or the CSV is found to contain a PII column.

---

## OWNER CHECKLIST (plain English)

You do not need to understand the code. In order:

1. **Webhook update (step 1): already done.** Nothing to do.
2. **Sign-ups are off (step 3): already checked today by Claude.** The public sign-up switch is off, so strangers cannot create accounts. Nothing to say yes to. Two quick looks for you in the Supabase dashboard (Authentication): (a) the **Users** list shows only people you know; (b) **"Allow anonymous sign-ins" is OFF**. Tell me "all good" or what you saw.
3. **The old payout cleanup script (step 2): I recommend we skip it for now.** It would not change anything you can see on screen, it would get undone the next time Shopify updates an order, and the better version is already planned inside the real-fees task. **Your decision:** say "skip for now" (recommended) or "run it". If you say "run it", I will ask you to run a read-only look first on your own computer with your private keys, which I never see.
4. **Turn on Export CSV (step 4): say "yes, turn it on".** I will re-check the sign-up switch one more time right before, make the one-word change, run the safety and test checks, and send it live. You then click **REVENUEZ, then STATZ, then PROFIT FORENSICZ, then Export CSV** and confirm a file downloads that has no customer names, emails or addresses.
5. **If anything looks off at any time:** say "turn export off" and I put it back the same day.

**What Claude does itself:** the settings re-check, the code change, the test updates, the safety scan, the documentation notes, the commit and ship through the normal workflow. **What only you can do:** look at the two dashboard items in item 2, say yes or no to items 3 and 4, and (only if you choose to run the cleanup script) run it locally with your own keys.

---

## Owner questions (defaults apply if no answer)

| # | Question | Default |
|---|---|---|
| Q-1 | Skip the payout cleanup script now and fold it into the real-fees task? | **Yes, defer** (do not run `--apply`) |
| Q-2 | Should I still run the read-only look (preview or the SQL) for the record? | No; optional. Lead may run Option B SQL if given a read-only session |
| Q-3 | Does the Users list contain only people you know, and are anonymous sign-ins off? | Required before step 4; no default. If you cannot check, step 4 waits |
| Q-4 | Turn Export CSV on? | Yes after Q-3 passes |
| Q-5 | OK that the export covers whatever orders are currently filtered on screen (not always everything)? | Yes |
| Q-6 | Add a "Still loading, try again" message when Export is clicked before the data is ready (currently the click does nothing for a moment)? | No, leave as is; log as minor debt |
| Q-7 | Anything in the 19 export columns you consider too sensitive (for example COGS or Net) for a logged-in user to download? | Keep all 19 |

---

## Files Touched

Step 4 (this task's commit):
- assets/js/profit-forensicz-module.js (`PF_EXPORT_ENABLED` constant and its comment, lines 24-25)
- tests/profit-journal.test.js (3 updated assertions, new export tests, section 4.5)
- docs/architecture/statz-profit-forensicz.md (Q-E result, webhook v54 date, D10 deferral note, export enabled)

Not in the commit (synced at `/wind-down` per the ledger exemption): tools/SK8Lytz_App_Master_Reference.md (`:141`, `:579`), tools/SK8Lytz_Bucket_List.md (task status, Critical finding only if 4.7 triggers).

Step 2: **no script change** under the recommendation (`scripts/backfill-shopify-operational-data.js` is owned by `feat/real-fees-and-exact-refunded-tax` Step A6). Step 3: no files (result recorded in the ADR above).
