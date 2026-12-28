# PROFIT FORENSICZ Phase 3 - Batch 1 of 5: the `sales_orders` order-header table, its backfill, and the two writers (Shopify webhook + CSV import)

Branch: `feat/profit-forensicz-phase-3` · Pass 1 · Baseline (read-only, a 2026-12-24 recovery stub written before Phase 2 shipped): `docs/plans/feat-profit-forensicz-phase-3.md` · ADR: `docs/architecture/statz-profit-forensicz.md` (DR-6, DR-13, DR-14, DR-15, Phase 3) · Rollback SQL (written in advance): `docs/plans/feat-profit-forensicz-phase-3_ROLLBACK.sql`.
Live line numbers come from the 2026-12-28 touch-point map (`scratch/feat-profit-forensicz-phase-3-map.md`) and win over the stub. The security scout's ten rules are copied into § Security. Only read-only database queries were run for this plan (SELECT / catalog views); nothing was written, applied or deployed.

## What this plan does (plain English)

- **The problem:** order-level money (shipping charged, tax collected, refund, refunded tax) is copied onto every line of an order in `sales_ledger`, and the copies do not always agree (10 of the 84 orders have more than one line, and several of those disagree). The profit engine papers over that with two guesses: "take the largest value across the lines" and "the first active line carries the order's money". Phase 3 fixes the root: one row per order in a new header table.
- **Phase 3 is five small batches** (see § Batches & Roadmap) so each one can ship alone and the old code keeps working at every step. **This plan details Batch 1 only**; Batches 2 to 5 are outlined so they can be picked up later, each with its own pass plan and its own owner stop.
- **Batch 1 (this one) only adds and fills the header table.** It adds the table, copies today's order-level numbers into it from the existing ledger (using exactly the engine's current "largest across lines" rule, so the header equals what the screens already show), and makes the two places that create orders (the Shopify webhook and the CSV import) keep it up to date. **Nothing reads the table yet, so no number on any screen can change in Batch 1.** The profit engine starts reading it in Batch 2, with a live "old engine vs new engine" replay.
- **No new button, modal or screen in Batch 1.** No new library. No sign-up change.

## Type (kits)

`[Type: numbers, backend, ui]`. Batch 1 is mostly `backend`; the `numbers` kit starts to bite in Batch 2 (replay); `ui` is Batches 3 to 5.
- **numbers kit:** the builder for any engine / money file uses **opus**. Test-first for pure logic in `assets/js/neogleamz-engine.js` (has `tests/forensic-engine.test.js`) and, from Batch 3, `assets/js/profit-forensicz-module.js` (has `tests/profit-journal.test.js`): write failing Jest cases first. A **live replay** of the real money columns (old engine from `git show HEAD:<file>` vs new engine, hashed tracking numbers, no names or addresses, files only under `scratch/`) proves only planned orders move, to the cent, and database totals recomputed with read-only SQL match the screen penny for penny (§ Live replay steps). Owner-locked money rules apply unchanged: tax is taken out of gross; COGS is frozen at sale; per unit; actual fees.
- **backend kit:** an options table for each schema choice (§ Database Changes); rollback SQL written in advance (done); migrations additive and safe for the current code; new table has row security on before it ships; `NOTIFY pgrst, 'reload schema'` after added columns; never `supabase db push`; the `shopify-webhook` redeploy happens at the end of `/ship-it` from `main`.
- **ui kit (Batches 3 to 5):** Mermaid blueprint updates planned per batch; browser walkthrough at 1280 px and 390 px; 48 px tap zones; no sideways scroll; Close buttons say "Close" (red `btn-red`); four-state UX; `window.executeWithButtonAction` on any button that writes; zero-refresh; any new `.panel-card` gets `justify-content:flex-start`; any chart box capped with `clamp()` and `min-width:0` (no chart is planned).

## Global Constraints

- **Vanilla JS only**, `const`/`let` only (no `var` in new code), no framework, no new npm package or CDN library (nothing here needs `/dependency_diet`). **Web Bluetooth:** not relevant. **Edge function** is TypeScript on Deno (existing), no new import.
- **Layout (Batches 3 to 5):** Flexbox with `vh`/`vw`/`%`/`calc`/`clamp()`; no `position:absolute` structural hacks, no negative margins; tap zones at least 48 px; no sideways scroll at 390 px.
- **XSS:** only the allowed patterns in CLAUDE.md § DOM security. No `innerHTML` with database text; never the `safeHTML ? x : y` ternary; no inline event handlers; database strings (state names, view names, source text) go in through `textContent` / the module's `el()` helper. The PF static self-check in `tests/profit-journal.test.js` (no `.innerHTML =`, `insertAdjacentHTML`, `outerHTML`, `new RegExp`, `eval`, `Function(`, `var`, `innerText`, `showToast`, `safeHTML`, inline `on*`) must stay green. Batch 1 adds no DOM at all.
- **Four-state UX** (§ 4-state UX), **UI mutex** (§ UI mutex), **zero-refresh** (§ Zero-refresh), **Close buttons** say "Close" (never an X glyph), **RLS** (§ Security).
- **No new top-level field on rows the engine returns.** The CSV import spreads each engine row into its insert (`sales-module.js:690-696`, stripped list `:767`). A new key not in that list, or not a real `sales_ledger` column, would make the insert fail. Anything new from the engine goes inside `engineParts` (stripped) or a separate accessor. This is the single most dangerous trap of the whole phase.
- **Scope (CLAUDE.md § Scope):** website objects only. Every database object below is tagged **WEBSITE** or **SK8Lytz phone app**. Only website objects are touched; no SK8Lytz phone app object is read, changed or logged. The sign-up path is **not** touched (nothing in this plan changes it).
- **Naming-audit trap:** no new code name (function, id, class, token, file, test title) may contain an old pane name ("Bridge" or "Salez"). If any markup is removed in a later batch, its lookups, emitters and `case` lines leave in the same batch.
- **Branching and commits:** implementers do not commit; the dispatcher commits the code batch after validation, then a separate `chore(ledger)` commit for the Master Reference and ledger.

## Review Focus (riskiest first, whole phase)

1. **Header equals today's numbers.** The backfill and the engine's current "largest across lines" rule must give the same value for every order. Proof: the live replay (zero orders move in Batch 2) and a SQL-vs-JavaScript equality check (Batch 1, replay-lite).
2. **A stale header is worse than no header.** If the header ever differs from the lines (webhook header write fails, a realtime line event arrives first, CSV partial import), Batch 2's engine must fall back to the lines, never trust old header numbers. Batch 1 sets this up (non-fatal header write with best-effort delete on failure; the replay and drift check re-prove it).
3. **No new top-level key on engine rows** (see Global Constraints) and **no change to the existing ledger payload** in the webhook (byte-identical ledger writes; the header write is purely additive after them).
4. **Row security and rights on the new table:** admin-only rule like `sales_ledger`, no rights for the logged-out role or PUBLIC, service role for the webhook; the new table must be on the NEXUZ backup list before the next full backup (otherwise that export stops safely).
5. **Webhook behaviour on failure:** a header failure must never fail the order write (Shopify disables a webhook that keeps failing). The header decision block must be an importable, self-contained block so a test can run it (there is no test seam today).

## Batches & Roadmap

Each batch ships alone through `/ship-it`; the site keeps working after each one; each later batch gets its own pass plan (`...-pass2.md` to `...-pass5.md`) with fresh line numbers and its own owner stop.

| # | Batch | Visible to the owner? | Database | Edge function | Kit |
|---|---|---|---|---|---|
| **1 of 5** | **Header table + backfill + writers** (webhook upsert per order, CSV import header write, backup list entry, pure helper that derives a header from ledger lines) | No (nothing reads it) | new table (WEBSITE), backfill data write | `shopify-webhook` redeploy at end of `/ship-it` | backend |
| 2 of 5 | **Engine reads the header** for shipping, tax, refund and refunded tax (lines stay as fallback); header loaded at app start and on ledger refresh; realtime line events mark an order's header stale; **live replay proves zero orders move** | No (numbers identical by construction; replay proves it) | none | none | numbers (opus) |
| 3 of 5 | **Tax by state:** DB-generated 2-letter `ship_state` column, PF reads it (browser-side guessing removed), new TAX BY STATE panel with Close; 9 orders without a state show "Unknown", never patched (DR-14) | Yes (new panel, "Unknown" label) | 1 added column + 1 lookup function (WEBSITE) | none | backend + ui |
| 4 of 5 | **Period-over-period comparison** (previous period / same period last year) with an Empty state | Yes (compare strip) | none | none | numbers + ui |
| 5 of 5 | **Saved views** (named filter/group presets) stored per browser; close-out docs (ADR, Master Reference, DR-6 decision recorded) | Yes (saved views panel) | none | none | ui |

**Why this shape (differs slightly from the sketch in the task):** the sketch put "engine reads the header" in Batch 1. This plan splits writing from reading, for three reasons. (a) The reading change is the only part that can move a money number; it deserves its own opus build, its own live replay and its own bug-test. (b) Batch 1 then runs in production first and accumulates real header rows from real orders; Batch 2's pre-flight can prove "header equals lines for every order" on real data before the engine trusts it. (c) It removes a deploy-order hazard: if the engine read the header before the webhook that writes it is live, an order updated in that window would carry a stale header. Tax by state moves to Batch 3 (not 2) because the state column is generated by the database from the raw province text that Batch 1 already stores, so the webhook needs only one redeploy for the whole phase. **If the owner prefers the sketch (merge Batches 1 and 2), say so in Owner question 2.**

**Deliberately NOT done in Phase 3 (decisions, see Owner questions):** no `v_profit_journal` view (DR-6); per-line label cost (`actual_shipping_cost`, `postage_source`) and the "first row" postage target stay on the lines (one order can legitimately have several parcels); fees and payout stay on the lines (several importers write them and carry trust flags); the webhook keeps writing the per-line copies so every other reader keeps working.

**Optional Batch 6 (owner decides after Batch 5):** retire the "largest across lines" fallback in the engine and stop writing per-line copies, only if header coverage is 100% and a replay shows zero moves. Default: keep the fallback (Owner question 7).

## Live facts (read-only queries run 2026-12-28)

All queries below were SELECT-only through `mcp__supabase__execute_sql`. Nothing was written.
- `sales_orders` and `v_profit_journal` do not exist yet; no saved-views table exists. **WEBSITE** objects involved: `sales_ledger` (read), the new `sales_orders`. Existing **WEBSITE** helper `is_admin()` is used by the new rule (not changed). No SK8Lytz phone app object is involved; `user_saved_presets` and `custom_builder_presets` are SK8Lytz phone app tables and are **never** reused.
- `sales_ledger`: 94 lines, 84 distinct orders, 10 orders with more than one line. DR-6's "about 5,000 orders" threshold is about 60 times away and no database-side consumer of a journal view exists (every reader is browser code).
- Across the lines of one order, province, sale date and source never differ (0 orders). Money columns used have at most 2 decimals except `total`, which carries long floating-point tails (so the header rounds it to cents; the engine does not read it, see Database Changes).
- 6 orders have no "active" line (all lines returned or cancelled), which matters for the webhook rule in Owner question 6.
- Refunded tax is unknown (NULL) on most lines; the header keeps NULL = unknown, so the engine keeps its pro-rata estimate where it uses one today.
- 9 orders have no ship-to province or country (they will show as "Unknown" in Batch 3; never patched).
- **Q-E sign-up re-check (read-only):** the sign-up path was re-checked read-only (website-side evidence only) and is unchanged by this plan. Details are kept in the private notes.
- Existing rule on `sales_ledger`: one admin-only rule for authenticated (`is_admin()`), same shape the new table copies. `channel_fee_rates` follows the same pattern (precedent for a new website table: row security on, admin-only rule, no rights for the logged-out role, listed on the backup list, soft-fail load).

## Database Changes (Schema changes with options)

### Batch 1 objects

| Object | Tag | Change |
|---|---|---|
| `public.sales_orders` | WEBSITE (new) | One row per order. Columns: `id uuid` primary key (default `gen_random_uuid()`); `order_id text` NOT NULL **UNIQUE** (length 1-64) - same text as `sales_ledger.order_id`; `sale_date date`; `source text`; `shipping_collected`, `tax_collected`, `order_total`, `outstanding_balance`, `refunded_amount` all `numeric(12,2)` NOT NULL default 0, CHECK 0 to 10,000,000; `refunded_tax numeric(12,2)` NULL (NULL = unknown), same CHECK; `ship_province text`, `ship_country text` (raw text as stored today, each capped at 64 chars; input to Batch 3's generated column); `written_by text` NOT NULL CHECK in (`backfill`, `webhook`, `csv_import`); `created_at`, `updated_at timestamptz` NOT NULL default `now()` (set explicitly by writers; no trigger). Index: the unique `order_id`; one on `sale_date` (Batch 4 range reads). No foreign key (orders can exist in the ledger before a header, and a header must never block a ledger write). |
| Row security | WEBSITE | `ENABLE ROW LEVEL SECURITY`; one rule `sales_orders_admin_all` FOR ALL TO authenticated USING / WITH CHECK `(SELECT is_admin())` (identical shape to `sales_ledger_admin_all`). `REVOKE ALL` from the logged-out role and PUBLIC (new tables must not rely on defaults); `GRANT SELECT, INSERT, UPDATE, DELETE` to authenticated; service role full (the webhook). |
| Backfill (data write) | WEBSITE | One idempotent `INSERT ... SELECT ... GROUP BY order_id ... ON CONFLICT (order_id) DO UPDATE ... WHERE sales_orders.written_by = 'backfill'` (it never overwrites a row the webhook or CSV import wrote). Reads `sales_ledger` only. |
| `sales_ledger` | WEBSITE | **Not changed** (no column, rule, index or data change). |
| `shopify-webhook` (edge function, live v59) | WEBSITE | Adds one non-fatal header upsert after the existing ledger writes. |
| `shopify-force-sync` (v17) | WEBSITE | Not changed, not redeployed (it only proxies to the webhook). |

**Backfill rule (decision, Owner question 5):** for each order, exactly what the engine computes today. `shipping_collected = GREATEST(0, MAX(shipping))`, same for `tax_collected`, `refunded_amount`, `outstanding_balance`, `order_total` (all rounded to cents); `refunded_tax = MAX(refunded_tax) FILTER (WHERE refunded_tax >= 0)` (NULL if none); `sale_date`, `source`, `ship_province`, `ship_country` = the first non-empty value in (`line_item_id` with blanks last, then `id`) order, which is equal for every line of every order today (verified). This reproduces today's numbers exactly; no planned change to any order in Batch 1.

### Options tables (backend kit)

**A. Where does order-level money live?**

| Option | Pro | Con | Verdict |
|---|---|---|---|
| 1. Header table written by the webhook and the CSV import (recommended) | Root-cause fix (DR-15); one writer per path; room for state, comparison and views; old code unaffected | Two writers to keep in step; freshness work in Batch 2 | **Chosen** |
| 2. Header derived from the lines by a database trigger | Always in step with the lines | Keeps the "largest across lines" guess, now hidden in SQL; fires on every ledger write; new trigger on a hot table | Rejected |
| 3. Keep the guesses forever (DR-15's rejected option) | No work | The bug class stays (D11, D13, D14) | Rejected |

**B. Which money moves to the header in Phase 3?**

| Field | Header? | Why |
|---|---|---|
| shipping charged, tax collected, refunded amount, refunded tax | Yes (engine reads in Batch 2) | Genuinely order-level; only the webhook and CSV import write them |
| order total, outstanding balance | Stored, **not read** by the engine in Phase 3 | The engine uses each line's own total / balance as that line's revenue; only a display field uses the order maximum. Stored for completeness and reconciliation |
| label cost and postage source | No | Per parcel; several writers (label tag, billing CSV, manual entry); the ORDER X-RAY label save targets a line |
| fees (`transaction_fees`, `fee_source`) and payout | No | Written by several importers with trust flags and caps; moving them is a separate, riskier task |

**C. Ship-to state format (Owner question 4; built in Batch 3):**

| Option | Pro | Con | Verdict |
|---|---|---|---|
| 1. Browser guesses from raw text (today) | Nothing to build | A guess in the UI (DR-14 says fix at the source); two copies of the rules | Retired in Batch 3 |
| 2. Writers compute a code (webhook TypeScript + CSV JavaScript) | Simple column | Three copies of a 56-entry list that can drift | Rejected |
| 3. **Generated column `ship_state` (2-letter code) derived by one database function from the raw province + country** (recommended) | One copy; automatic for every writer; backfills itself; NULL for unknown | One small function + column | **Chosen** |
| 4. Store the full state name | Matches the raw text | Messy to join/sort; typos survive | Rejected |

**D. Saved views (Owner question 3; built in Batch 5):** (1) **per-browser `localStorage`, key `sk8lytz_forensicz_views_v1` (recommended)**: no schema, no RLS, no sign-up impact, matches how the module already stores prefs; not shared between devices. (2) A new per-user website table with row security `user_id = auth.uid()`: cross-device, but a new table, new RLS to test, and a name/filter text stored server-side. Never reuse the SK8Lytz phone app tables.

**E. DR-6, the `v_profit_journal` view (Owner question 1):** **skip now (recommended).** 84 orders, no database consumer, and the journal is computed by browser JavaScript with money rules (exchange pools, fee caps, refund concessions) that a SQL view would have to copy: two implementations that drift. Revisit at about 5,000 orders or when a second consumer appears; if built, `WITH (security_invoker = true)`, `REVOKE` from the logged-out role and PUBLIC, no `*_hash` columns (ADR). The decision and the live counts are recorded in the ADR in Batch 5.

### Required Master Reference update (corporate brain sync)

`## Database Schemas` (`tools/SK8Lytz_App_Master_Reference.md`, section at line 552): add a `sales_orders` entry (columns above, row security, `written_by` meaning, "nothing reads it until Batch 2"). In the same `chore(ledger)` commit, close the doc drift found by the map (the sales_ledger column list omits several live columns and the province semantics). Batch 3 adds `ship_state` and `us_state_code`. New table has row security on before it ships (verified by a read-only query in Step 3).

## Security (XSS + RLS)

**Row security (Batch 1):** `sales_orders` is financial data. Rule and rights as in § Database Changes: admin-only through the existing `is_admin()` check, no rights for the logged-out role or PUBLIC, service role for the webhook. Row security is the only security boundary on this public site (the key is public). Verified after apply with read-only queries: row security on, one rule with the expected text, `has_table_privilege('anon', 'public.sales_orders', 'SELECT')` is false, and the rule's roles are `{authenticated}`. A logged-out read must return zero rows and no table rights. The CSV import writes the header with the logged-in admin client (the rule allows it); the webhook uses the service role.

**Scout rules for saved views, tax by state and period deltas (all ten, binding for Batches 3 to 5; scanner baseline: 2 advisory hits outside the target files, 0 violations in the PF module, engine, sales module or PF markup; the PF module has zero `innerHTML` assignments today and uses `el()` / `textContent`):**
1. View names: `textContent` / `el()` only. Never `innerHTML` or a template, not even through `window.safeHTML` (it keeps `data-click`, `style`, `class`).
2. Never build `data-click` tokens from stored strings. Add fixed delegator cases (for example `click_pfApplyView`) and address a view by numeric index (`data-pf-vidx`) or a generated id matching `^[a-z0-9-]{1,36}$` looked up in the in-memory list. Never use the name as a key, selector, id or trusted `data-*` value.
3. Attributes (`title`, `aria-label`, `value`, `data-*`) are set with `setAttribute` / properties on DOM-built nodes only.
4. Validate on load, not just on save: version field, allowlist every enum (lens, range, group, flag, sort key and direction), `isValidCustom` for dates, `capLabel` / `GROUP_KEY_MAX` lengths, a cap on the number of views, drop bad entries silently, re-run `normalizeQuery`, `try/catch` around `JSON.parse`.
5. Name input: `maxlength`, trim, strip control characters, handle duplicates, reject empty.
6. If a view were ever stored in a database table: per-user row security, length and shape checks; never trust stored filter JSON (not planned: Owner question 3 default is browser storage).
7. Print / CSV of names or filters: `el()` text nodes; `csvCell` for CSV.
8. Tax by state: state values are database strings, so `textContent`; keys from an allowlist or index; no new `window.open`.
9. Comparison deltas: `fmtCents` plus `textContent`.
10. Any database-writing save / delete uses `window.executeWithButtonAction`.

**Batch-specific points:**
- **Batch 1:** the webhook header block builds its payload from numbers and two capped text fields only (no raw JSON stored); text fields are cut to 64 characters; the database CHECKs repeat the caps. The header write never changes any existing ledger value. No new DOM, no new `innerHTML`.
- **Batch 2:** header values are validated before use (finite, 0 to 10,000,000, string order id) and an invalid header is ignored whole (falls back to the lines). Nothing from the header is rendered as markup.
- **Batch 3:** `ship_state` is checked against the module's own state list before use; anything else is "Unknown". State names reach the DOM through `textContent`.
- **Gate (every batch):** `node scripts/xss-audit.js` must stay at the 2 advisory findings outside these files (0 new), plus a manual read of every sink in `git diff` (SAFE / GUARDED / UNGUARDED).
- **Public-repo wording:** this plan, the migrations' comments, test titles, the ADR and the Master Reference describe only the finished design. Anything found later and left open is described by category and fix only.

## 4-state UX

- **Batch 1:** no screen changes. Nothing to render.
- **Batch 2:** the header load is a soft-fail like the fee-rate table. *Loading:* normal startup, rows path. *Error with fallback:* the load fails or returns invalid data, so the header map stays empty, one `sysLog` line is written, and the engine uses the lines (identical numbers); no blocking message. *Empty:* the table is empty, so the lines are used. *Success:* header used for orders that have one. Because numbers are identical in all four states, no user-visible banner is needed.
- **Batch 3 to 5 (each new panel):** *Loading* (fixed "Loading..." text), *Error* (fixed text plus a way back to the normal journal), *Empty* (a clear sentence, for example "No tax recorded for this range." / "No orders in the previous period to compare." / "No saved views yet."), *Success*.

## UI mutex (`window.executeWithButtonAction`)

Batch 1 adds no button. Batches 3 and 4 add no database write (they read). Batch 5: **Save view** and **Delete view** use `window.executeWithButtonAction('<id>', 'Saving...', 'Saved!', async () => {...})` (Save → Saving... → Saved!; delete: Delete → Deleting... → Deleted!) even though browser storage is local, for double-click protection and consistent feedback; **Apply view** is a plain read.

## Zero-refresh

- **Batch 1:** the CSV import's existing completion path already re-invokes `renderSalesTable()`, `renderInventoryTable()` and `renderAnalyticsDashboard()` (`sales-module.js:794-796`); the header write is awaited before them, nothing else to repaint (nothing reads headers yet).
- **Batch 2:** after a header reload (initial load, `refreshSalesLedger`) the existing repaint list `SALES_REPAINT_FNS` in `system-realtime-sync.js` (line 35) re-runs; the engine pass inside `renderSalesTable()` publishes `window.processedSalesDB` and the `neogleamz:processed-sales` event that the PF dialog and STATZ already listen to.
- **Batches 3 to 5:** after Save / Delete view, re-render the saved-view list and call the module's `renderAll()` pass; compare mode and tax panel repaint from `renderAll()` too. Never ask the user to refresh.

## Files Touched

**Batch 1 (this pass)** - parallel groups with disjoint files are marked:

| Group | File | Change |
|---|---|---|
| A | `supabase/migrations/20261228150000_create_sales_orders.sql` (new) | Table, checks, indexes, row security, rights, self-check, NOTIFY |
| A | `supabase/migrations/20261228150100_backfill_sales_orders.sql` (new) | Idempotent backfill + equality self-check |
| A | `docs/plans/feat-profit-forensicz-phase-3_ROLLBACK.sql` (new, **already written**) | Rollback in three levels |
| A | `tests/sales-order-header.test.js` (new) | Static scan of the two migration files and the rollback file |
| B | `supabase/functions/shopify-webhook/index.ts` | `ORDER HEADER DECISION` block + one non-fatal upsert after the ledger writes |
| B | `tests/webhook-order-header.test.js` (new) | Extracts and runs the decision block |
| C | `assets/js/neogleamz-engine.js` | Additive pure helpers only: `deriveOrderHeaderFromRows`, `buildSalesOrderHeaderPayloads`, `commitSalesOrderHeaders`. `runForensicAccounting` is **not** edited |
| C | `assets/js/sales-module.js` | CSV commit: call `commitSalesOrderHeaders` after the ledger insert succeeds |
| C | `assets/js/system-tools-module.js` | Add `sales_orders` to `APP_TABLES` (`sheetName` `Sales_Orders`, conflict key `order_id`) |
| C | `tests/forensic-engine.test.js` | New cases for the three helpers |
| C | `tests/backup-schema.test.js` | Pin: `sales_orders` is on the backup list, not on the skip list, sheet name at most 31 chars |
| ledger commit (dispatcher) | `tools/SK8Lytz_App_Master_Reference.md`, `docs/architecture/statz-profit-forensicz.md` (status line + Phase 3 progress note), `tools/SK8Lytz_Bucket_List.md` | `## Database Schemas`; ledger `[Files:]` line gains `supabase/functions/shopify-webhook/index.ts` and `assets/js/sales-module.js` (map drift) |

Not touched in Batch 1: `index.html`, `profit-forensicz-module.js`, `system-event-delegator.js`, `system-app-core.js`, `system-realtime-sync.js`, `analytics-module.js`, `kpi-reports-module.js`, `eslint.config.mjs` (all helpers hang off `window`, already allowed), `tests/csp-policy.test.js` (no script added), `shopify-force-sync`.

**Batches 2 to 5 (future; planned lists):**
- **Batch 2:** `assets/js/neogleamz-engine.js`, `assets/js/system-app-core.js` (soft-fail header load next to the fee-rate load, `:528`), `assets/js/system-realtime-sync.js` (stale mark in the sales ledger branch `:976-995`), `tests/forensic-engine.test.js`, `tests/realtime-sync.test.js`, `tests/profit-journal.test.js` (parity). Replay scripts only under `scratch/`.
- **Batch 3:** new `supabase/migrations/<ts>_sales_orders_ship_state.sql`, `assets/js/neogleamz-engine.js` (an accessor, no new row keys), `assets/js/profit-forensicz-module.js`, `assets/js/system-event-delegator.js` (PF block `:1573-1638`), `index.html` (PF markup `PF:BEGIN`..`PF:END`), `tests/profit-journal.test.js`, `tests/sales-order-header.test.js`, ledger commit: Master Reference (Database Schemas + Mermaid).
- **Batch 4:** `assets/js/profit-forensicz-module.js`, `assets/js/system-event-delegator.js`, `index.html`, `tests/profit-journal.test.js`, Master Reference (Mermaid).
- **Batch 5:** `assets/js/profit-forensicz-module.js`, `assets/js/system-event-delegator.js`, `index.html`, `tests/profit-journal.test.js`, `docs/architecture/statz-profit-forensicz.md`, Master Reference (Mermaid + prose), ledger close.
- Batches 3 to 5 all edit the PF module, so they are sequential, never parallel.

## Implementation Steps - Batch 1

Implementers do not commit. Edit each file bottom-up so line numbers stay valid. Run the Step 0 checks first; if any expectation fails, STOP and report.

### Step 0 - Read-only re-checks (Claude, before writing code)
- `mcp__supabase__execute_sql`: `select to_regclass('public.sales_orders')` returns NULL; `select count(*), count(distinct order_id) from public.sales_ledger` (expect 94 / 84, or higher if new orders arrived: re-run the equality checks in Step 3 against the then-current numbers).
- `Grep` `sales_orders` in `assets/`, `supabase/`, `tests/`: no hits except this plan's files. `Read` `supabase/functions/shopify-webhook/index.ts:1236-1252` (insertion point), `:410-441` (refunded-amount block, the pattern the new block copies), `:814-817` (`ship`, `tax`, `tot`, `balance`), `:1075-1080`, `sales-module.js:734-800` (commit function), `system-tools-module.js:1464-1500` (backup list), `tests/webhook-refunded-amount.test.js` (how a test extracts a block).
- Confirm no phone-app object is touched: the new table's name is new; no migration references `user_saved_presets` or `custom_builder_presets`.

### Step 1 - Tests first (expect red)

**1a. `tests/forensic-engine.test.js` (new `describe` blocks, written before the helpers exist):**
1. `window.deriveOrderHeaderFromRows(rows)` returns `{ orderId, shippingCents, taxCents, refundedAmountCents, refundedTaxCents (null = unknown), orderTotalCents, outstandingBalanceCents, saleDate, source, shipProvince, shipCountry }` using the engine's exact rules: largest value across lines, starting at 0 (negatives and non-numbers ignored); refunded tax = largest finite value at least 0, else null; money in whole cents via `window.quantizeEngineMoney`; text from the first non-empty line in (`line_item_id`, `id`) order; input order cannot change the result (permute the rows, same output); empty or missing input returns null.
2. A fixture matrix: single line; two lines `0 | 6.72` shipping; the shapes seen live (shipping on the second line, refund on the second line, identical refund on both lines, all-returned order with zero shipping); a line with a `NaN`/text value; refunded tax present on one line only.
3. **Parity with the engine (the key test):** for every fixture order, build rows, run `runForensicAccounting(rows)`, and assert the engine's order-level parts equal the helper's cents: `shipCollected` (carrier line) equals `shippingCents/100` when the carrier is charge-bearing, `concession` consistent with `refundedAmountCents`, `taxCollected` equals `taxCents/100`. (The helper and the engine's current harvest loop at `neogleamz-engine.js:810-855` must agree.)
4. `window.buildSalesOrderHeaderPayloads(rows)` groups lines by `order_id` and returns one upsert object per order with the exact column names of Database Changes, `written_by: 'csv_import'`, `updated_at` set, `refunded_tax` omitted when unknown, text fields cut to 64 characters, never an `id`, never a hash column, never any key that is not a `sales_orders` column.
5. `window.commitSalesOrderHeaders(client, payloads)` (client injected, like the billing commit): one `from('sales_orders').upsert(chunk, { onConflict: 'order_id', ignoreDuplicates: true })` per chunk of 200; never calls `delete`, never touches another table; on an error object it resolves `{ ok: false, error }` and does not throw; an empty list does not call the client; returns `{ ok: true, written: <count> }`.

**1b. `tests/webhook-order-header.test.js` (new):** extract the source between `// --- ORDER HEADER DECISION (BEGIN)` and `(END)` in `index.ts` (same technique and same block rules as `tests/webhook-refunded-amount.test.js`: self-contained, no outer variables, no async, only `: string` / `: number` / `: any` annotations) and evaluate `buildOrderHeaderPayload(input)`. Cases: an order with an active line gets `shipping_collected`, `tax_collected`, `order_total`, `outstanding_balance` from the order; an order with **no** active line gets zeros for those four (mirrors what the lines carry, so the header equals the lines; Owner question 6); `refunded_amount` is the order's total refund; unknown refunded tax leaves the `refunded_tax` key **out** (an existing stored value is never blanked); known refunded tax is included; text fields cut to 64 chars; `written_by` is `'webhook'`; no key outside the table's columns; non-finite or negative numbers become 0 (and are never NaN).

**1c. `tests/backup-schema.test.js`:** add the pin mirroring the `channel_fee_rates` one (`:204-213`): regex for `tableName: 'sales_orders', sheetName: 'Sales_Orders', conflictKey: 'order_id'`, not in `IGNORED_TABLES`, name at most 31 characters. Add `sales_orders` to the "listed but not yet created is skipped" expectations only if that test enumerates tables (read it first).

**1d. `tests/sales-order-header.test.js` (new, static; red until Step 2):** read both migration files and the rollback file and assert: create migration has `ENABLE ROW LEVEL SECURITY`, a rule `sales_orders_admin_all` using `(SELECT is_admin())`, `REVOKE ALL ... FROM anon` and `FROM PUBLIC`, no `GRANT ... TO anon`, `UNIQUE` on `order_id`, the `written_by` CHECK list, `NOTIFY pgrst`, one transaction, **no statement touching `sales_ledger` other than a read** (no `ALTER TABLE public.sales_ledger`, `UPDATE public.sales_ledger`, `DELETE FROM public.sales_ledger`, `CREATE POLICY ... ON public.sales_ledger`), no mention of `user_saved_presets` / `custom_builder_presets`; backfill file only `INSERT INTO public.sales_orders ... SELECT ... FROM public.sales_ledger` with `ON CONFLICT (order_id) DO UPDATE ... WHERE ... written_by = 'backfill'`; rollback file drops only `public.sales_orders` in its active section.

**Verify (red first):** `npx jest tests/forensic-engine.test.js tests/webhook-order-header.test.js tests/backup-schema.test.js tests/sales-order-header.test.js` fails for the new cases before Steps 2 to 7; all green after.

### Step 2 - `supabase/migrations/20261228150000_create_sales_orders.sql` (new; group A)
Follow the house style of `20261226100000_real_fees_and_refunded_tax.sql` (header comment with plan path, rollback path, apply command, ordering notes, verify queries; one transaction; before/after self-check; idempotent `CREATE TABLE IF NOT EXISTS`, rule dropped then re-created). Contents: the table and checks from § Database Changes; the unique index; the `sale_date` index; row security; `REVOKE ALL` then `GRANT`; a self-check that fails the whole transaction if `sales_ledger`'s rules, rights or row count changed, if the new table lacks row security, or if the logged-out role has any right; after `COMMIT`, `NOTIFY pgrst, 'reload schema'`. **Ordering note in the header:** take a full SQL backup export right before applying; from the moment the table exists until the Batch 1 client ships, the NEXUZ full backup stops safely on an unlisted table (precedent from the fee-rate batch).
Verify: `npx jest tests/sales-order-header.test.js` (create-file cases green).

### Step 3 - `supabase/migrations/20261228150100_backfill_sales_orders.sql` (new; group A)
Idempotent insert from the lines using the Backfill rule in § Database Changes; `written_by = 'backfill'`; `ON CONFLICT (order_id) DO UPDATE SET ... , updated_at = now() WHERE public.sales_orders.written_by = 'backfill'`. End with a self-check that raises (cancelling the transaction) unless: header rows equals distinct ledger orders; the column sums equal the sums of the per-order maxima computed in the same statement; no header has a negative value; and no order's province, date or source differed across its lines (the rule's assumption; if one now does, the self-check prints the count and the dispatcher stops and asks).
Verify (read-only, after apply; expect zero rows from both mismatch queries):
```sql
-- orders without a header, and headers without an order
select count(*) from (select distinct order_id from public.sales_ledger) l
  full join public.sales_orders h using (order_id) where l.order_id is null or h.order_id is null;
-- every header money column equals the per-order maximum of the lines (cent resolution)
select h.order_id from public.sales_orders h join (
  select order_id,
         round(greatest(0, max(shipping)), 2) s, round(greatest(0, max(taxes)), 2) t,
         round(greatest(0, max(refunded_amount)), 2) r,
         max(refunded_tax) filter (where refunded_tax >= 0) rt
    from public.sales_ledger group by order_id) x using (order_id)
 where h.shipping_collected is distinct from x.s or h.tax_collected is distinct from x.t
    or h.refunded_amount is distinct from x.r or h.refunded_tax is distinct from x.rt;
```

### Step 4 - `supabase/functions/shopify-webhook/index.ts` (group B; bottom-up)
1. **Insertion at `:1244`** (after the alias upserts are awaited, before the inventory note and the `processed` log update at `:1249-1251`): build the payload with `buildOrderHeaderPayload` from the variables already in scope (`orderIdStr`, `dateStr`, `order.source_name`, `ship`, `tax`, `tot`, `balance`, `orderTotalRefunded`, `orderRefundedTax`, whether any ledger row has `isFirstRow` (that is `hasActiveRow`, computed at `:1064` inside the loop; recompute it once from `ledgerRows`), `order.shipping_address?.province`, `.country`). Then `await supabase.from('sales_orders').upsert(payload, { onConflict: 'order_id' })` inside its own `try/catch`. **On any error:** `console.error` with `buildErrorRef()` (the same reference style as the ledger errors, no payload logged), then a best-effort `supabase.from('sales_orders').delete().eq('order_id', orderIdStr)` so a failed update can never leave an old header beside new lines (a missing header just means the lines are used), then continue: the HTTP answer stays **200** and the log status stays `processed`. The existing ledger writes, their error paths and their response are not edited.
2. **New block after the refunded-amount block (`:441`)**, marked `// --- ORDER HEADER DECISION (BEGIN)` / `(END)`, self-contained for tests (see 1b): `buildOrderHeaderPayload(input: any)`. Money cleaned to finite, at least 0, whole cents; the four "kept-line" fields zero when there is no active line; `refunded_tax` key omitted when unknown; text capped at 64; `written_by: 'webhook'`; `updated_at` ISO string; no other keys.
3. The block comment states the reason for zeros on an order with no active line ("mirrors the lines; Batch 2 compares header and lines").
4. Do **not** touch the refund decision block, the fee/tax block, the postage logic or `sales_ledger` payloads (Review Focus 3).
Verify: `npx jest tests/webhook-order-header.test.js tests/webhook-refunded-amount.test.js tests/webhook-fee-tax-helpers.test.js tests/webhook-label-tags.test.js`; `git diff` shows the ledger insert/update payload code unchanged.

### Step 5 - `assets/js/neogleamz-engine.js` (group C; additive, near `fetchAllSalesLedgerRows`, `:2131`)
Add `window.deriveOrderHeaderFromRows`, `window.buildSalesOrderHeaderPayloads`, `window.commitSalesOrderHeaders` (signatures and rules from Step 1a). The derive helper reuses `engineStrictNumber` and `window.quantizeEngineMoney` semantics, and is the **single JavaScript statement of the header rule** that the replay later compares with the SQL backfill. Do not edit `runForensicAccounting`. Add JSDoc (`@param`, `@returns`) on all three.
Verify: `npx jest tests/forensic-engine.test.js`; `npx eslint assets/js/neogleamz-engine.js`.

### Step 6 - `assets/js/sales-module.js` (group C)
In the production commit function, right after the ledger insert succeeds and the rows are cached (`:770-787`, before `renderSalesTable()` at `:794`): `const hdr = window.buildSalesOrderHeaderPayloads(salesDB.filter(r => affectedOrderIds.has(String(r.order_id))))` where `affectedOrderIds` is the set of `order_id` values in `cleanPayload`; then `const hdrRes = await window.commitSalesOrderHeaders(supabaseClient, hdr)`. On `hdrRes.ok === false`: `syncTrace` + `sysLog` one warning line that names the count (never the error text from the database inside markup) and carry on; the import itself succeeded and the lines remain the source of truth until the next refresh (insert-if-absent means an existing webhook header is never overwritten by a CSV re-import). The sandbox (dry run) path writes nothing and stays untouched. No new key is added to `salesPayload` rows.
Verify: `npx jest tests/sales-engine.test.js tests/ledger-backfill.test.js tests/billing-import.test.js tests/forensic-engine.test.js`; `npx eslint assets/js/sales-module.js`.

### Step 7 - `assets/js/system-tools-module.js` (group C)
Add `{ tableName: 'sales_orders', sheetName: 'Sales_Orders', conflictKey: 'order_id' }` to `APP_TABLES` (`:1465`) in alphabetical position. Verify: `npx jest tests/backup-schema.test.js`.

### Step 8 - Apply, backfill, verify (dispatcher, after validation, per CLAUDE.md HYBRID rule)
1. Full SQL backup export (existing NEXUZ backup) before the first apply.
2. `npx supabase db query --linked -f supabase/migrations/20261228150000_create_sales_orders.sql` then verify with read-only MCP queries: table exists; `relrowsecurity` true; one rule `sales_orders_admin_all` (roles `{authenticated}`, `is_admin()` text); `has_table_privilege('anon','public.sales_orders','SELECT')` false; `to_regclass('public.v_profit_journal')` still NULL; `sales_ledger` rule and rights unchanged; a read-only query for the new columns through `information_schema`.
3. `npx supabase db query --linked -f supabase/migrations/20261228150100_backfill_sales_orders.sql` then the two mismatch queries in Step 3 (both zero rows) and the Live replay-lite below.
4. **Never** `supabase db push`, never `migration repair`.

### Step 9 - Gate (after Steps 1 to 7)
- `npm test` (all green; baseline 3368 plus the new cases) and `npx eslint .` (0 errors, 0 warnings).
- `node scripts/xss-audit.js`: still the 2 advisory findings outside this batch; manual read of every changed sink.
- `node scripts/nomenclature-audit.js --warn`: no new findings (no old pane name in any new identifier).
- `node scripts/followup-audit.js` per the close-gate rules at close.
- Final validation swarm (xss-validator, test-lint-runner, test-guide-generator) per CLAUDE.md.

### Step 10 - Ledger commit (separate `chore(ledger)`; run the hydration gate first)
Master Reference `## Database Schemas`: `sales_orders` entry. ADR: status line and one Phase 3 progress note ("Batch 1 delivered"), DR-6 decision text lives in Batch 5. Bucket List: update the task's `[Files:]` line (add `supabase/functions/shopify-webhook/index.ts`, `assets/js/sales-module.js`, `assets/js/system-tools-module.js`) and un-park note; attach the Out-of-scope tokens below.

## Live replay steps

### Batch 1 (replay-lite; the engine is not edited, so every number must already be unchanged)
1. **[READ-ONLY, Claude]** Before applying anything, open the app locally in Playwright (the owner logs in; never type credentials; screenshots only under `scratch/`; delete any capture that shows autofilled text) and record the PROFIT FORENSICZ "All time" headline numbers and the STATZ pane numbers into `scratch/pf3-before.json` as text values. Port 5500 is the owner's Live Server: use it if it is already running, never stop it.
2. **[READ-ONLY]** Export the money columns from `sales_ledger` with SELECT only into `scratch/pf3-replay/lines.json`: `id, order_id, line_item_id, transaction_type, qty_sold, actual_sale_price, discount_amount, cogs_at_sale, shipping, taxes, total, "Outstanding Balance", refunded_amount, refunded_tax, actual_shipping_cost, postage_source, transaction_fees, fee_source, fulfillment_status, lineitem_fulfillment_status, "Source", sale_date, shipping_province, shipping_country, md5(tracking_number) as tracking_number`. No names, addresses, e-mail or phone hashes, cities or ZIP codes are selected; tracking numbers are hashed.
3. **[READ-ONLY]** Run `scratch/pf3-replay/header-check.js` (a throwaway Node script, `vm` context loading the working-copy engine): group lines by order, call `deriveOrderHeaderFromRows`, and compare each order with the corresponding row of `public.sales_orders` read after the backfill (second SELECT export). **Pass rule: zero orders differ, in any column, to the cent.**
4. **[READ-ONLY]** Penny check with SQL (compare to the replay and later to the screen):
```sql
select count(*) orders, sum(shipping_collected) ship, sum(tax_collected) tax,
       sum(refunded_amount) refunded, sum(refunded_tax) refunded_tax from public.sales_orders;
select count(*) orders, sum(s) ship, sum(t) tax, sum(r) refunded, sum(rt) refunded_tax from (
  select order_id, round(greatest(0, max(shipping)),2) s, round(greatest(0, max(taxes)),2) t,
         round(greatest(0, max(refunded_amount)),2) r,
         max(refunded_tax) filter (where refunded_tax >= 0) rt
    from public.sales_ledger group by order_id) x;
```
Both must be identical, and `ship`, `tax`, `refunded` must equal the journal's shipping collected, tax collected and refunds for the whole range as computed by the unchanged engine in the replay.
5. **[READ-ONLY]** Re-record the headline numbers after the apply and compare with `scratch/pf3-before.json`: **identical**.
6. Delete the replay files' contents of any real order ids from anything outside `scratch/` (none should exist); `scratch/` is gitignored.

### Batch 2 (the real replay; details fixed when pass 2 is written)
1. Pre-flight (read-only): header coverage (zero orders without a header), drift check (Step 3 mismatch queries zero rows). If any mismatch: re-run the same backfill file (it only refreshes `written_by = 'backfill'` rows) and re-check; anything else stops the batch.
2. Export as above into `scratch/pf3-replay/`. Load **old engine** from `git show HEAD:assets/js/neogleamz-engine.js` and **new engine** from the working copy into two separate `vm` contexts with the same stubs (`window.getEngineTrueCogs`, fee table, `quantizeEngineMoney`).
3. For every order run both with the header map for the new engine; compare every returned line's `net`, `fee`, `cogs`, `actShipCost`, `engineGrossCaptured`, `applied_order_refund` and every `engineParts` number in **whole cents**, plus `buildProfitJournal` per-order `cents`. **Pass rule: the list of moved orders is empty** (the planned set for Batch 2 is "none"); any moved order is listed with its before and after cents and stops the batch unless the owner approves it as a planned change.
4. Build three synthetic worlds from the same lines and require the same answer: (a) no header at all; (b) header derived from the lines; (c) header for half the orders. Result must be identical to the old engine in all three. Then one deliberate world (d) where a header disagrees with the lines (header wins), proving the new path is really read.
5. Screen check: PROFIT FORENSICZ and STATZ headline numbers equal `scratch/pf3-before.json` and the SQL penny queries.

### Batches 3 to 5
- **Batch 3:** replay money (must be unchanged) plus group membership: the list of orders whose state group changes between the browser guess and the stored column must be empty for the 75 orders that have a state; the 9 without show "Unknown"; tax by state totals equal the SQL `sum(tax_collected) - sum(refunded_tax estimate path)` as the journal computes, and the panel footer equals the headline tax pass-through to the cent.
- **Batch 4:** no money change; delta arithmetic checked against SQL sums over the same date windows.
- **Batch 5:** no money change; a saved view applied reproduces the same journal totals as setting the same controls by hand.

## Production Changes (owner approval)

Batch 1 only. Your **proceed** approves all of these, once. Later batches list theirs as "future".

1. **Take a full SQL backup export** (the existing NEXUZ backup) right before step 2. Reading only; protects the live database.
2. **Create one new website table, `sales_orders`** (one row per order), with row security on and an admin-only rule like `sales_ledger`, no rights for logged-out visitors. File `supabase/migrations/20261228150000_create_sales_orders.sql`, applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`. Additive: the old code never reads or writes it, and no existing table, rule or right changes. Then `NOTIFY pgrst, 'reload schema'` so the API knows the new table. Verified with read-only queries.
3. **Production data write: fill the new table from today's ledger** (the backfill, one row per order, 84 at plan time) with `supabase/migrations/20261228150100_backfill_sales_orders.sql`. It only reads `sales_ledger` and only inserts into the new table, so nothing existing changes. **Backup / rollback:** the table starts empty, so undo is `DELETE FROM public.sales_orders WHERE written_by = 'backfill'` (Section 0 of `docs/plans/feat-profit-forensicz-phase-3_ROLLBACK.sql`), or drop the table (Section A); the rows can be rebuilt any time by re-running the same file.
4. **Redeploy the `shopify-webhook` edge function** (live v59) so every new or updated Shopify order also writes its header row. Deployed automatically at the end of `/ship-it` from `main` after the pre-flight checks (diff vs the deployed version, every written column exists, the API schema cache knows the new table), then verify the live version. A failed header write never fails the order (it is logged and the old header is removed so the lines are used). Rollback: redeploy the previous source as described in the rollback file.
5. **Test run (optional, owner-only, writes the database):** after the deploy, one existing order can be re-sent with the existing FORCE SYNC action, or simply wait for the next real order; Claude then confirms the header row with a read-only query (`written_by = 'webhook'`).
6. **Future (not part of this approval):** Batch 3 adds one generated column and one lookup function to `sales_orders` (its own migration, rollback Section B). Batches 2, 4 and 5 have no database or deploy steps.

Not changed and not approved here: any sign-up setting, any SK8Lytz phone app table or function, `shopify-force-sync`, `v_profit_journal` (not built, Owner question 1).

## UI Topology

- **Batch 1: None.** No button, modal or element is added, removed or moved. (Blueprint: PROFIT FORENSICZ block at Master Reference line 146-157.)
- **Batch 2: None.**
- **Batch 3 (planned edit):** under `ProfitForensiczModal`, one new node and edge: `ProfitForensiczModal --> PF_TaxByState["TAX BY STATE panel<br>DOM: pfTaxPanel, pfTaxOpenBtn, pfTaxCloseBtn<br>Btns: Tax by state, Close<br>Reads the stored ship-to state (sales_orders.ship_state)<br>States: Loading, Error, Empty, Success"]`.
- **Batch 4 (planned edit):** `ProfitForensiczModal --> PF_Compare["Period comparison strip<br>DOM: pfCompareOff, pfComparePrev, pfCompareYear, pfCompareStrip<br>Btns: Off, Previous period, Same period last year<br>States: Loading, Error, Empty (no prior data), Success"]`.
- **Batch 5 (planned edit):** `ProfitForensiczModal --> PF_SavedViews["SAVED VIEWS panel<br>DOM: pfViewName, pfViewSaveBtn, pfViewList (Apply, Delete per view)<br>Stored in this browser (sk8lytz_forensicz_views_v1)<br>States: Loading, Error, Empty, Success"]`.
- Element ids and node names above contain no old pane name. Each batch's own pass plan re-checks the ids against the live markup and the delegator test pin (`tests/profit-journal.test.js:608-612`, currently 22 `click_pf*` cases; each new fixed case is added to that pin).

## Owner questions (defaults take effect on "proceed" / "defaults")

| # | Question | Default |
|---|---|---|
| **1** | **DR-6: build the `v_profit_journal` view now?** (84 orders against a ~5,000-order threshold; no database-side consumer; a view would copy the browser's money rules.) | **Skip.** Record the decision and live counts in the ADR; revisit at ~5,000 orders or a second consumer. (The ledger task line names the view; skipping means it is closed as "owner declined / by design" at the close gate.) |
| **2** | **Batch shape:** 5 batches with writing (Batch 1) split from reading (Batch 2), or merge them as the sketch suggested? | **5 batches, split.** Reading gets its own replay and bug-test, and runs against real header data. |
| **3** | **Saved views storage:** this browser only, or a new per-user database table? | **This browser only** (`sk8lytz_forensicz_views_v1`). No new table, no RLS, no sign-up impact. Never reuse the SK8Lytz phone app tables. |
| **4** | **Ship-to state format and home:** 2-letter code, full name, or guessed in the browser? Where does it live? | **2-letter code in a generated `ship_state` column on `sales_orders`, derived by one database function from the stored province + country; "Unknown" (NULL) when not a US state or not recorded; never patched (DR-14).** Built in Batch 3. |
| **5** | **How the backfill picks each order's money when lines disagree** (10 multi-line orders) | **Exactly what the engine does today:** the largest value across the order's lines (0 minimum); refunded tax NULL when no line has one. Reproduces every current number; no order is changed on purpose. |
| **6** | **A webhook order with no active line** (all lines returned or cancelled; 6 such orders today): should the header record the shipping/tax Shopify charged, or mirror the lines (zeros)? | **Mirror the lines (zeros)** so the header equals what the engine sees today and no number moves. Storing Shopify's real charge would be a visible change for those orders; revisit as its own decision. |
| **7** | **After Phase 3: retire the "largest across lines" fallback in the engine and stop writing per-line copies (optional Batch 6)?** | **Keep the fallback** as a documented safety net for orders without a header. Retire only if the owner asks, coverage is 100% and a replay shows zero moves. |
| **8** | **Webhook header write fails:** fail the order (Shopify retries; repeated failures can make Shopify disable the webhook) or log and carry on? | **Log and carry on**, remove the order's old header so the lines are used, answer 200. |
| **9** | **Period comparison (Batch 4):** which comparisons, and do the other filters apply to both periods? | **Previous period of the same length and same period last year; the same lens, search, flag and group filters apply to both; "All time" has no prior so the control is disabled with a hint.** |

## Out-of-scope findings

All website scope. Final tags set by the dispatcher on 2026-12-28 (Batch 1).
- Batch 2 of 5: engine reads the order header for shipping, tax, refund and refunded tax; header load at startup and on ledger refresh; realtime line events mark a header stale; live replay with zero moved orders [Files: assets/js/neogleamz-engine.js, assets/js/system-app-core.js, assets/js/system-realtime-sync.js, tests/forensic-engine.test.js, tests/realtime-sync.test.js, tests/profit-journal.test.js] → 📥 Logged to feat/profit-forensicz-phase-3
- Batch 3 of 5: stored ship-to state (generated column + lookup function), browser-side state guessing removed from the journal, TAX BY STATE panel with Close, 9 orders shown as "Unknown" [Files: supabase/migrations/, assets/js/profit-forensicz-module.js, assets/js/neogleamz-engine.js, assets/js/system-event-delegator.js, index.html, tests/profit-journal.test.js] → 📥 Logged to feat/profit-forensicz-phase-3
- Batch 4 of 5: period-over-period comparison with an Empty state [Files: assets/js/profit-forensicz-module.js, assets/js/system-event-delegator.js, index.html, tests/profit-journal.test.js] → 📥 Logged to feat/profit-forensicz-phase-3
- Batch 5 of 5: saved views (browser storage), ADR close-out including the DR-6 decision, the ADR row counts and a wording refresh, Master Reference sync [Files: assets/js/profit-forensicz-module.js, assets/js/system-event-delegator.js, index.html, tests/profit-journal.test.js, docs/architecture/statz-profit-forensicz.md] → 📥 Logged to feat/profit-forensicz-phase-3
- Optional Batch 6: retire the row-maximum fallback and the per-line copies of order-level money, only on the owner's ask and with a zero-move replay [Files: assets/js/neogleamz-engine.js, supabase/functions/shopify-webhook/index.ts, assets/js/sales-module.js] → 🚫 No task: owner declined 2026-12-28 (default "keep the fallback"; revisit only on the owner's ask)
- The owner-run fee/refunded-tax backfill script writes refunded tax to ledger lines only; whether it should also refresh the header is decided in Batch 2 [Files: scripts/backfill-shopify-operational-data.js] → 📥 Logged to feat/profit-forensicz-phase-3 (inside the Batch 2 token)
- DR-6 `v_profit_journal` view not built (revisit trigger: about 5,000 orders or a second consumer) [Files: docs/architecture/statz-profit-forensicz.md] → 🚫 No task: owner declined 2026-12-28 (default "skip"; recorded in the ADR in Batch 5)
- Documentation drift: Master Reference schema entry for the new table and the ship-to province format → ✅ Fixed in the Batch 1 ledger commit; ledger `[Files:]` line missing the webhook, sales and backup modules → ✅ Fixed in the Batch 1 ledger commit; a stale delegator-count citation in an older plan → 🚫 No task: below threshold

## Follow-ups

Found while building and validating Batch 1 (2026-12-28).
- Batch 2 must keep the engine's rule that an order's shipping and tax count as 0 when the line that carries its money is voided, so reading the header cannot move those orders (header tax sum $202.83 vs journal tax collected $192.59 today, by design of that rule) → 📥 Logged to feat/profit-forensicz-phase-3 (inside the Batch 2 token)
- The webhook header adds refunded tax only when the order has a refund, while the backfill takes it from the lines; 0 live orders differ today; Batch 2's header-vs-lines drift check covers it → 📥 Logged to feat/profit-forensicz-phase-3 (inside the Batch 2 token)
- Order numbers: all 94 ledger lines use the "#1234" form, so CSV and webhook headers cannot split one order today → 🚫 No task: below threshold
- Whether the local FULL SQL BACKUP dump includes the new table is unverified (the XLSX export includes it via the backup list) → 🚫 No task: below threshold
- Existing type-check notes and an old pane name in untouched lines of the touched files → 🚫 No task: below threshold
- A dev-only QA page still has two advisory scanner hits → 🚫 No task: below threshold
- Move two existing status messages to DOM text building → 🚫 No task: below threshold
- The webhook decision block is now importable by tests (closes the missing test seam noted by the map) → ✅ Fixed in the Batch 1 code commit
