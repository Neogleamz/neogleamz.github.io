# Implementation Plan: PROFIT FORENSICZ Phase 2 (batches B2 and B3)

- **Branch:** `feat/profit-forensicz-phase-2` · **Priority:** P2 · **Target:** `main`
- **Builds on:** [feat-statz-profit-forensicz-1.md](feat-statz-profit-forensicz-1.md) (Group 2 contracts §4, security §7, roadmap §2 batches B2/B3) and the ADR [statz-profit-forensicz.md](../architecture/statz-profit-forensicz.md) (§2.4, §4.1 Phase 2). Phase 1 shipped on `main` in commits `2ad1d90`, `d0131a2`, `f8246d4`.
- **Status:** PLANNED. **HALT for owner approval.** No code is written until the owner accepts (or answers) §3. Every default in §3 is reversible and is an assumption, not a decision.
- **Method:** every file:line below was re-read against live `main` on 2026-12-23. Three line references in the task brief were stale; the live ones are in §1.2.
- **No schema change, no RLS change, no deploy, no database write** in either batch (§6). Master Reference **text** edits are required (Mermaid, flag list, operator syntax) and are made in the working tree but not micro-committed (§5, Q-P default).

---

## 1. Evidence (verified against live code)

### 1.1 What Phase 1 already gives us

| Fact | Live evidence |
|---|---|
| Dialog module is an IIFE, no load-time DOM, no `var`, `textContent` only | `assets/js/profit-forensicz-module.js:17-18`; self-check test `tests/profit-journal.test.js:385-443` |
| Journal order object (fields we extend) | `buildOrder` `profit-forensicz-module.js:197-315`; `summarizeOrders` `:317-338` (hard-codes the 4 flag counters at `:321`); `buildProfitJournal` `:345-364` |
| Scope pipeline: `filterPre(orders, range, query, now)` then `filterFlag` then `summarizeOrders` | `:389-406`, `computeView` `:638-654`. Totals row, tiles, headline, bridge and flags all sum the same `view.scope` array |
| Plain-text search only, tokens ANDed against `searchBlob` | `matchesQuery` `:384-387` ("operators deferred to B2"); blob built at `:313` from order id, SKU, recipe, channel, type labels |
| Ranges `all/ytd/d90/d30` | `RANGE_KEYS` `:34`, `rangeFromKey` `:371-379` (only a lower bound; no upper bound exists) |
| 4 flags `lost/noreconcile/nolabel/feesest` | `FLAG_KEYS` `:35`, `FLAG_INFO` `:79-84`, flag computation `:283-287`, static flag list `index.html:4028-4031`, flag subtitle text `renderFlags` `:879-899`, ledger chip labels `:921`, print table `:1650-1654`, CSV `flags` column `:486` |
| Drawer, resume-after-Sandbox state | `applyResume` `:1238-1251` copies `lens/range/q/flag/focus/sort/orderId` only; `click_pfOpenSandbox` `:1531-1551`. New scope state must be added here or a Sandbox round trip silently drops it |
| `openProfitForensicz({lens, trigger, resume})` | `:1369-1410`; returns `false` when markup or `showModal` is missing |
| Export CSV is built and tested but not rendered | `PF_EXPORT_ENABLED = false` `:25` (Q-E pending), `ensureExportButton` `:1412-1421` |
| Delegator: 17 click cases `click_pf*` plus `input_pfSearch` | `system-event-delegator.js:1581-1630` (click), `:1986-1987` (input); test asserts exactly 18 cases `tests/profit-journal.test.js:439-441` |
| Static markup between sentinels | `index.html:3726` (`<!-- PF:BEGIN -->`) to `:4142` (`<!-- PF:END -->`); scope row `:3960-3972`; lens tabs `:3974-3980`; bridge `:3988-4018`; flags `:4020-4034`; ledger `:4037-4115`; 3 templates `:4119-4141` (test asserts exactly 3, `profit-journal.test.js:420-421`) |
| Event `neogleamz:processed-sales` is dispatched after `window.processedSalesDB = a` | `sales-module.js:895-898`; engine listener `neogleamz-engine.js:1468`; PF listener `profit-forensicz-module.js:1697-1706`. `neogleamz:sandbox-closed` at `sales-module.js:1167` |
| Journal-backed charts already exist | `analytics-module.js:46-64` (journal + per-day trend data), waterfall `:130-211` (journal bars incl. Unexplained), doughnut `:218-253`, trends line `:260-308`; `destroyChartOn` helper `:115-121` (module var destroy plus `Chart.getChart`) |
| `engineParts` and row spread give the journal everything B2 needs | engine returns `{...r, ...}` at `neogleamz-engine.js:463-485`, so `shipping_province`, `net_profit`, `isCostOnlyItem`, `transaction_type` are on every processed row; `engineParts` built at `:559-575` incl. `isCarrier`, `carrierTier`, `taxCollected`. **No engine change is needed for B2.** |
| `shipping_province` is a DB column loaded by `select('*')` | `supabase/migrations/00000000000000_schema.sql:1819-1821`; webhook writes `order.shipping_address.province` (`shopify-webhook/index.ts:568`), a buyer-typed string |
| Stored `net_profit` is read by CEO/SIMULATORZ | `ceo-module.js:407`, `neogleamz-engine.js:1220`; written by `analytics-module.js:425` backfill and `sales-module.js` 481-488, 1007-1013, 1092-1102, 1403-1439 |

### 1.2 Corrections to the task brief (live line numbers)

| Brief says | Live reality |
|---|---|
| `renderActualNetList` at `sales-module.js` ~1735-1917 | `_netSortKey` `:1142`; `openActualNetModal` `:1144-1154`; `closeActualNetModal` `:1156-1159`; `actualNetSort` `:1765-1773`; `renderActualNetList` **`:1775-1957`** |
| Legacy Gross/Net generators in `kpi-reports-module.js` ~398-440 | `generateReport_statRevenuezGross` **`:431-450`**, `generateReport_statRevenuezNet` **`:452-473`**; switch cases `:67-68` |
| `#actual-net-modal` `index.html` ~3442 | Correct: **`:3441-3490`** (comment at 3441). Its launcher is the ORDERZ header button `index.html:2303` (`data-click="click_openActualNetModal"`) |

### 1.3 Full touch-point inventory for retiring ACTUAL NET

| Item | Location |
|---|---|
| Launcher button | `index.html:2303` |
| Modal markup, search input `#actualNetSearch`, container `#actualNetContainer`, 9 sort headers | `index.html:3441-3490` |
| Delegator cases: `click_openActualNetModal` `:614-616`, `click_closeActualNetModal` `:626-628`, `click_actualNetSort_{o,d,g,a,c,s,t,f,n}` `:641-667`, `input_actualNetSearch` `:1972-1974` | `system-event-delegator.js` (12 case labels to remove) |
| Functions | `sales-module.js:1142-1159`, `:1765-1957`; `window.actualNetEventController` created at `:1776-1778` |
| Realtime queue | `system-realtime-sync.js:76` (resolver), `:280` (`queueRender('renderActualNetList')`). The resolver returns `null` when the function is gone, so removal order is safe |
| ESLint stale globals | `eslint.config.mjs:63` (`actualNetSort`), `:106` (`closeActualNetModal`), `:190` (`openActualNetModal`), `:225` (`renderActualNetList`) |
| Mermaid | `tools/SK8Lytz_App_Master_Reference.md:136` (`RV_Bridge --> ActualNetModal[...Btn: ACTUAL NET]`) inside `subgraph H4` (`:131-147`) |
| Tests | none reference ActualNet (grep over `tests/` is empty) |
| Security side effect | `renderActualNetList` interpolates DB values (`${g.order_id}` in `data-oid` at `:1849`, `${g.order_id}` / `${l.storefront_sku}` at `:1889`, `:1891`) into HTML strings. Retiring it removes that sink (log as resolved in Technical Debt, ADR §3.2 MEDIUM item) |

### 1.4 Caller check for the legacy Gross/Net generators (done)

A repo-wide search (excluding `docs`, `.agents`, `.claude`, `node_modules`) for `generateReport_statRevenuezGross|Net` finds only: the definitions (`kpi-reports-module.js:431`, `:452`), the switch cases (`:67-68`), and one **test** that deliberately defines `window.generateReport_statRevenuezGross` as a fallback probe (`tests/profit-journal.test.js:999-1000`). No HTML, no dynamic `window['generateReport_'+id]` lookup, no other module calls them. `data-kpi-id="statRevenuezGross"` / `statRevenuezNet` (`index.html:2276-2277`, `:2327`, `:2331`) are all routed first by `PF_KPI_LENS` (`kpi-reports-module.js:7-13`, `:21-29`). Retirement is safe **after** the fallback message in B3.1 step 3 replaces the generators' fallback role. The implementer must re-run the search immediately before deleting.

---

## 2. Scope

### 2.1 In scope

**B2 (search, pivots, ranges, flags)**
1. Allowlisted search operators with strict parsing (§4.1).
2. Group-by pivots: month, lead product, channel, transaction type, ship-to state (§4.3), with drill-in that behaves as a scope filter.
3. Date presets `This quarter`, `Last quarter`, and a custom from/to range; operators `date:`, `month:`, `quarter:` (§4.2).
4. Four new Red Flagz: `drift` (stored net vs engine net), `unknowntype`, `cogsfallback`, `taxcostonly` (§4.4).
5. Static-markup, delegator and test updates that follow from the above.

**B3 (pane, ORDERZ repoint, retirements)**
6. STATZ-pane compact bridge (DOM, from the journal) and monthly trends (Chart.js, destroy before repaint).
7. Repoint ORDERZ **ACTUAL NET** to PROFIT FORENSICZ and retire `#actual-net-modal` and its functions, tokens, queue entry, ESLint globals and Mermaid node.
8. Retire the legacy Gross/Net KPI generators.
9. Master Reference and ADR updates.

### 2.2 Out of scope (explicit)

- Any engine, webhook or database change. Fees stay `Estimated` (Q-C, Q-S, roadmap B5). Label-cost source (B4), exact refunded tax (B6), D19-D21 engine behavior (B7), security debt B8, `sales_orders` header table (B9), Deno test harness (B10).
- Enabling Export CSV (`PF_EXPORT_ENABLED` stays `false`, Q-E). The CSV builder gets **no** new columns (state and lead product stay out of any export). New flag keys flow into the existing `flags` cell only.
- Negated operators (`-type:gift`), quoted phrases, OR groups, saved views, persisting group-by (all later; Phase 3 "saved views").
- Changing the Phase 1 engine totals, hub cards, or the Sandbox.
- `socialz-module.js:92` ternary and the other B8 items (not nearby).

---

## 3. Owner decisions

### 3.1 Carried over from the ADR and the Group 1/2 plan

The ledger entry (`tools/SK8Lytz_Bucket_List.md:42`) records "all 20 plan questions answered 'defaults'" (Q-A..Q-T) and ADR §4.2 items 1-6 are covered by those defaults (rename accepted, 82 units, eBay rate kept at 23.88% badged Estimated, no postage guess, no D19 behavior change). **Still open, with the status that matters to this work:**

| # | Open item | Default | Effect on B2/B3 |
|---|---|---|---|
| C-1 | **Q-E** re-confirm production sign-ups are disabled before setting `PF_EXPORT_ENABLED = true` | Export stays off | None to this plan. B2 adds no export surface. Do not add pivot export until answered |
| C-2 | Pending ops from the ledger: webhook deploy (`--no-verify-jwt`) and payout repair `--preview` then `--apply` | Not part of this branch | The new `drift` flag will fire on old rows until `backfillFinancials` or replays refresh stored `net_profit`. That is the flag working, not a bug. Say so in the test guide |
| C-3 | **Q-N** correct Reference §2.G (`✕ CLOSE`, absolute positioning) and §2.J (inline `onclick`) which contradict CLAUDE.md | CLAUDE.md wins; this plan does not edit those sections | Our new buttons use the word `Close`/`Apply range` and tokens, never inline handlers |
| C-4 | **Q-P** commit Reference edits with the batch or at `/wind-down` | Edit in the working tree during the task, commit at `/wind-down` (CLAUDE.md "Ledger exemption") | Reference is listed in Files Touched but is not part of the per-batch micro-commits |

### 3.2 New questions raised by this plan (answer, or accept the default)

| # | Question | Default (reversible) | Why it matters |
|---|---|---|---|
| P2-1 | Cost columns in numeric operators (`fees:`, `postage:`, `cogs:`, `refunds:`, `tax:`): compare the **magnitude** (cost as a positive amount) or the signed value shown in the ledger (negative)? | **Magnitude.** `fees:>5` means "fees over $5". `net:`, `gross:`, `charges:`, `residual:` stay signed (`net:<0` = lost money) | Changes what `fees:>5` returns. Help text states it |
| P2-2 | An unknown operator or an invalid value (`foo:1`, `net:abc`, `net:1e3`) | **Not applied.** Shown in an in-dialog warning line; the other clauses still apply | The alternative (match nothing) makes typos look like an empty business |
| P2-3 | Group-by **Type** for an order with several line types (exchange chains) | Group by the **carrier row's** type, so every order lands in exactly one group and the pivot adds up | The `type:` *operator* matches any line type, so `type:gift` and the Gift pivot row can differ. Documented in help |
| P2-4 | Ship-to **State** | Group by canonical US state via a frozen name/code table; anything else (non-US, typos, buyer free text) goes to one **Other / unknown** bucket. `state:tx` and `state:texas` both match | Bounds cardinality and means no buyer-typed string is ever displayed. Non-US provinces cannot be broken out in Phase 2 |
| P2-5 | Quarter definition | **Calendar quarters** (Q1 = Jan-Mar), local-time boundaries like the existing presets (R17) | A fiscal year offset would change `quarter:` and the presets |
| P2-6 | Stored-net drift tolerance | Flag when `\|engine net - stored net_profit\|` is **more than 5 cents** (one constant) and **every** row of the order has a stored value | Stored values are unrounded floats; 1 cent would flag rounding noise. Older rows will flag legitimately (ADR D13: about 22 orders) |
| P2-7 | Definition of "tax on a cost-only row" | The order's **carrier row is cost-only** (Gift, Warranty, NEEDS ATTENTION, refund-loss types) **and** order tax collected is non-zero (that tax is in Customer charges and then passes through; ADR D20/N4 cases) | A broader "any cost-only row carries tax" would also flag healthy multi-line orders |
| P2-8 | STATZ pane layout | The compact bridge **replaces** the "Profit Waterfall Analysis" chart card (ADR §2.3 says replace; DR-11 prefers DOM rows). The monthly chart **replaces** the daily "Revenue vs. Profit Trends" line when journal-backed; the daily line stays as the error fallback | Visual change the owner will notice |
| P2-9 | ORDERZ button after repoint | Keep the label **ACTUAL NET** and its place in the ORDERZ header; it opens the **Net Profit** lens (All time, no filters) | Muscle memory. Rename to PROFIT FORENSICZ is a one-line label change |
| P2-10 | Raw per-line columns that only ACTUAL NET showed (Price R, Subtot, Ship J, Tax K, Out.Bal AY, Total L) | **Accept the loss.** The Order X-Ray shows lines, bridge parts and entries. Out.Bal is not in the journal | Confirms the retirement is a deliberate consolidation |
| P2-11 | Persist `group` and custom dates in `sk8lytz_forensicz_v1`? | **No.** Keep storing only `{v, lens, sort}`; scope is never stored (plan §4.5 rule, deep links open All time) | Avoids a schema bump of the localStorage key |
| P2-12 | Merge shape | One branch, batches in order, validation swarm after each batch, **one `/ship-it`** after B3.3. B2 can ship alone if the owner prefers (B3 depends on B2 only through shared files) | Process only |

---

## 4. Design contracts

### 4.1 Search operators (B2.1, pure, in `profit-forensicz-module.js`)

`parseQuery(normalizedQuery)` returns `{ plain: string[], clauses: Clause[], invalid: {text:string, reason:string}[] }`. It is called once per query string (memoize the last result), never per order.

**Tokenizing.** Input is already `normalizeQuery`'d (lowercase, whitespace collapsed, max 80 chars; `maxlength=80` on `#pfSearch`). Split on single spaces. A token is an operator clause only if it contains `:` at index > 0 **and** the text before the first `:` is a key of a frozen `Set` of operator names (check with `Set.has`, never `in` or bracket lookup, so `__proto__:` and `constructor:` are plain text). Every other token stays a plain-text token (the Phase 1 behavior). Maximum 8 clauses; clause 9+ goes to `invalid` ("too many filters").

**Allowlist**

| Operator (aliases) | Kind | Value syntax | Matches against |
|---|---|---|---|
| `net` `gross` `charges` `residual` | money, signed | see below | `order.cents.*` |
| `fees` `postage` `cogs` `refunds` `tax` | money, magnitude (P2-1) | see below | absolute value of `order.cents.fees/postage/cogs/refunds/taxPassthrough` |
| `units` | integer | same comparators, integers 0..100000 | `order.unitsKept` |
| `type` | enum | slug, e.g. `gift`, `exchange-replacement`, `refunded-restocked` | any of `order.typeKeys` (slug = lowercase, runs of non-alphanumerics become `-`; match = whole slug or one whole hyphen-delimited word) |
| `ch` (`channel`) | enum | `web ebay etsy tiktok manual draft other` (`shopify` = `web`) | `order.channel` |
| `state` | enum | canonical state name (hyphenated) or 2-letter code, via a frozen table | `order.stateKey` (§4.3) |
| `flag` | enum | any key in `FLAG_KEYS` | `order.flags` (AND across repeated `flag:` clauses) |
| `month` | date | `YYYY-MM` or `YYYY-MM..YYYY-MM` | `order.month` |
| `quarter` (`q`) | date | `2026q2` or `2026-q2` | `order.dateKey` window |
| `date` | date | `YYYY-MM-DD`, `a..b`, or `>=`/`<=`/`>`/`<` + date | `order.dateKey` |
| `sku` `recipe` `order` | text | substring, 1..40 chars | new per-field blobs (`skuBlob`, `recipeBlob`; `order` uses `orderId`) |

**Money value grammar (no float parsing, no `RegExp` built from input).** Optional comparator (`<`, `<=`, `>`, `>=`, `=`, or none = `=`), or a range `a..b`. A number is accepted only by a **static** regex literal `^-?\d{1,7}(\.\d{1,2})?$` and converted to integer cents by string splitting (`'10.5'` becomes 1050). Range checks: result within +-1,000,000,000 cents; `lo <= hi` for ranges; no exponent, no `NaN`, no `Infinity`, no leading `+`, at most 2 decimals. Anything else is `invalid` with a fixed reason string from a code constant. Date values parse with `^\d{4}-\d{2}-\d{2}$` and a calendar check (year 2000-2100, real month/day).

**Hard rules:** no `new RegExp`, no `eval`/`Function`, no object-key lookup on user text, no throwing (a parse failure becomes an `invalid` entry), reasons are code constants, the offending token text is echoed only via `textContent`.

### 4.2 Date ranges (B2.1 logic, B2.2 controls)

- Replace `rangeFromKey` with `rangeBounds(range, now, custom)` returning `{ from, to }` as `YYYYMMDD` integers (`to = 0` means open). Keep `rangeFromKey` as a wrapper so existing callers and tests keep working.
- New `RANGE_KEYS`: add `qtd` (first day of the current calendar quarter, open end), `lq` (last full calendar quarter, closed both ends) and `custom` (`state.from`, `state.to`). Undated orders (`dateKey === 0`) are excluded from any bounded range, as today.
- `filterPre(orders, range, query, now, opts)` gains an optional 5th argument `opts = { custom:{from,to}, parsed }`. The 4-argument form keeps working (existing test `profit-journal.test.js:313`).
- Operator date clauses and the preset/custom range are **ANDed**.
- Custom-range UI contract (B2.2): `data-pf-range="custom"` reveals an inline panel with two `<input type="date" id="pfRangeFrom">` / `pfRangeTo` and an `Apply range` button (`click_pfRangeApply`). Apply validates with the same static date check, rejects `from > to` and out-of-bounds years, and reports errors in the in-dialog status region (never `showToast`, plan C18). An invalid Apply leaves the previous scope untouched.

### 4.3 Group-by pivots (B2.1 logic, B2.2 UI)

`groupOrders(orders, idxs, dim)` is pure and returns `[{ key, label, idxs, sums }]`, where `sums` is `summarizeOrders(orders, group.idxs)`. Dimensions (frozen allowlist): `none`, `month`, `product`, `channel`, `type`, `state`.

New order fields computed once in `buildOrder` (all additive, journal `version` stays `1`): `stateKey`, `leadKey`, `leadLabel`, `carrierType`.

| Dimension | Key | Label (rendered with `textContent`) | Order of groups |
|---|---|---|---|
| month | `order.month` (`''` = undated) | `YYYY-MM` or `Undated` | newest first |
| product | lead line: largest `revenueCents` (ties: largest `cogsCents`, then lowest line index); key = lead recipe, else lead SKU, else `Unmapped` | the DB text itself. **Hostile string rule applies** | gross desc |
| channel | `order.channel` | `CHANNEL_LABEL[...]` (static) | gross desc |
| type | `carrierType` (type of the carrier row; P2-3) | allowlisted type key or `Other type` | gross desc |
| state | canonical US state from the frozen table, else `other` | static label or `Other / unknown`. The raw `shipping_province` is read once in `buildOrder`, mapped, and **never stored or shown** | gross desc |

Cardinality guard: more than 200 groups folds the tail into one non-drillable `All other (n groups)` row whose sums still make the pivot total tie out.

**Drill-in is a scope filter.** Clicking a pivot row sets `state.gsel = {dim, key}` (key held in memory; the DOM carries only `data-pf-gidx`, an integer index into the current `view.groups`). A breadcrumb chip `Group <label>` (scope key `group`) lets the user remove it. The pivot always renders the groups of the **pre-drill** scope so the user can switch groups without un-drilling.

**Invariants (tests enforce):**
- I1. For every scope the ledger totals row equals the Penny Bridge, every cent key (existing Phase 1 acceptance, extended in §8).
- I2. Pivot group rows sum to `summarizeOrders(preDrillScope)` for every cent key and `unitsKept`; every order is in exactly one group.
- I3. With no drill, the pivot totals row equals the bridge. With a drill, the bridge and ledger equal the selected group row.
- I4. `gsel` is re-resolved by key after every rebuild; if the key vanished, drop the drill and say so in the status region (same pattern as the drawer, `renderAll` `:1159-1162`).

### 4.4 New Red Flagz

All computed in `buildOrder`, no engine change. `FLAG_KEYS`, `FLAG_SET`, `FLAG_INFO`, `summarizeOrders` counters, `renderFlags` subtitles, ledger chip labels, print table, static flag list and `click_pfFlag` allowlist all gain the four keys.

| Key | Severity | Rule (cents unless stated) | Subtitle text |
|---|---|---|---|
| `drift` | warning | every row has a non-null `net_profit`; `storedNetCents = sum(toCents(r.net_profit))`; flag when `abs(engineNetCents - storedNetCents) > 5` (P2-6). Orders with no stored value never flag | "Stored net differs from the engine by $X. CEO and SIMULATORZ read the stored value" |
| `unknowntype` | critical | any row has a non-empty `transaction_type` not in `TYPE_ALLOWLIST` (today it silently becomes type `other`, and the engine treats it like Standard) | "n orders use a type the engine does not know" |
| `cogsfallback` | warning | `basis.cogs` is `Live fallback` or `Mixed` (a row with no `cogs_at_sale` snapshot is costed at today's recipe price, so past profit can move) | "$X costed at today's recipe price" |
| `taxcostonly` | warning | P2-7: carrier row `isCostOnlyItem` and `taxCollectedCents !== 0` | "$X of tax sits on a cost-only order" |

`renderFlags` "all clear" logic (`:898`): `feesest` is already excluded from "any problem"; add `cogsfallback` to that exclusion list (informational) so the all-clear message stays reachable. Default chip display in the ledger row: at most 3 chips then `+n` (8 chips will not fit a row).

---

## 5. Batches

Batching rule: at most about four files per batch, one micro-commit per step with semantic prefixes, `npm test` + `npx eslint .` + `node scripts/xss-audit.js` + `node scripts/nomenclature-audit.js --warn` after each batch, validation swarm (xss-validator, test-lint-runner, test-guide-generator) before each commit set is accepted. `tools/SK8Lytz_App_Master_Reference.md` and `tools/SK8Lytz_Bucket_List.md` are never micro-committed (CLAUDE.md ledger exemption).

### B2.1 Pure logic and tests (2 files)

Files: `assets/js/profit-forensicz-module.js`, `tests/profit-journal.test.js`.
Commit prefix: `feat(forensicz):` / `test(forensicz):`. **Tests first for each step.**

1. **Journal fields and flags.** In `buildOrder` (`:197-315`) add `stateKey`, `leadKey`, `leadLabel`, `carrierType`, `storedNetCents` (or `null`), `driftCents`, `hasUnknownType`, `taxCostOnlyCents`, `skuBlob`, `recipeBlob`. Read `shipping_province` from the carrier row (fallback first row), map through the frozen US-state table, discard the raw string. Extend `FLAG_KEYS`/`FLAG_SET`/`FLAG_INFO`, the `flagCounts` initializer in `summarizeOrders` (`:321`) and the `flags.push` block (`:283-287`). Keep `searchBlob` unchanged (state and province stay out of the blob).
2. **Query parser.** Add `parseQuery`, `matchOrder(order, parsed)`, the frozen operator/alias tables and the state table. Replace `matchesQuery`'s call in `filterPre` with `matchOrder` (plain tokens keep AND-substring semantics). Memoize the last parse by query string.
3. **Range bounds.** `rangeBounds`, `qtd`/`lq`/`custom`, custom-date validator (static regex plus calendar check), `filterPre` 5th argument. Keep `rangeFromKey` as a thin wrapper.
4. **Group-by.** `groupOrders` with the dimension table in §4.3, the 200-group fold, sort rules.
5. **Scope plumbing.** Extend `freshState` (`:606`) with `from`, `to`, `group`, `gsel`; `computeView` (`:638-654`) computes `pre` (range plus operators), the pre-drill `groupScope`, `scope` (flag plus drill) and `view.groups`; `flagSub` gains the four new subtotals. `applyResume` (`:1238`) and the `resumeState` object in `click_pfOpenSandbox` (`:1537-1540`) carry `from/to/group/gsel`, each re-validated against the allowlists on resume.
6. **Exports.** Add to `window.ProfitForensicz`: `parseQuery`, `matchOrder`, `rangeBounds`, `groupOrders`, `isValidDateParts`.
7. **Tests** (extend `tests/profit-journal.test.js`, reusing its fixture helpers; add describe blocks, do not edit existing expectations in this batch):
   - Operators: one valid and one invalid case for every operator and alias; comparator and range edges (`net:<0`, `net:>=10.5`, `net:-5..5`, `fees:>5` magnitude, `net:5..-5` invalid, `net:1e3`, `net:0x10`, `net:1.234`, `net:99999999999`, `net:<` empty value, `units:1.5`, `date:2026-02-30`, `month:2026-13`, `quarter:2026q5`); alias parity (`ch`/`channel`, `q`/`quarter`); `__proto__:x`, `constructor:x`, `toString:x` are plain text; 9th clause is invalid; metacharacter fuzz (seeded, 300 strings of `( ) [ ] \ * + ? { } | ^ $ .`) never throws and parses in under 5 ms.
   - Scope identity: for each of >= 20 scopes (every range incl. `qtd`/`lq`/custom with an injected `NOW`, each operator, combined operator + flag + range, empty result) `summarizeOrders(scope)` equals the per-order sum for every cent key and `gross = charges + refunds + taxPassthrough`, `net = gross + fees + postage + cogs + residual`, and `net` equals the sum of journal entries (extends `profit-journal.test.js:301-322`).
   - Group-by: I2 and I3 for all five dimensions, including an undated order, a `__proto__` product name, a hostile state string (lands in `other`), 250 distinct products (fold row).
   - Flags: `drift` (stored equals engine, stored off by 5 vs 6 cents, null stored, partial stored), `unknowntype` (`'Mystery'` flags, `''`/null does not), `cogsfallback` (snapshot vs fallback vs mixed), `taxcostonly` (Gift carrier with tax flags, Standard carrier does not). Each flag count equals the flagged-order count; the flag scope equals the sum of those orders.
   - Quarter math with `NOW` in each quarter, in a leap year, and on the quarter boundary day.
   - Performance (asserted at 3x budget, value reported): `parseQuery` <= 1 ms, operator filter over 20,000 synthetic orders <= 150 ms, `groupOrders` over 20,000 orders <= 100 ms.
   - Static self-check still passes: no `new RegExp`, no `var`, no `innerText`, no `showToast`.
8. **Gate:** `npm test`, `npx eslint .` (0 errors, 0 warnings), `node scripts/xss-audit.js`, `node scripts/nomenclature-audit.js --warn`.

### B2.2 Controls, pivot panel, delegator, flag list (4 files plus the Reference working-tree edit)

Files: `index.html`, `assets/js/profit-forensicz-module.js`, `assets/js/system-event-delegator.js`, `tests/profit-journal.test.js`. (Reference edit in the working tree, not micro-committed.)
Commit prefix: `feat(forensicz):`.

1. **Markup** (inside the `PF:BEGIN`/`PF:END` sentinels; scoped under `#profitForensiczModal`; no inline handlers; no `id` inside `<template>`; no `position:absolute` structure, no negative margins; every control `min-height: 48px`):
   - `.pf-ranges` (`index.html:3961-3966`) gains `This quarter` (`qtd`), `Last quarter` (`lq`), `Custom` (`custom`) buttons, all `data-click="click_pfRange"`.
   - New `div.pf-custom[hidden]` with the two date inputs and `Apply range` (`data-click="click_pfRangeApply"`).
   - Search area: a `<details class="pf-ophelp">` operator cheat sheet (static text) and a `<p data-pf-ref="qhint" role="status">` line for invalid clauses. Placeholder text updated.
   - New `<section class="pf-panel pf-pivot" aria-label="Group by">` between the bridge/flags row and the ledger: segmented control of 6 buttons (`data-click="click_pfGroup"`, `data-pf-group`, `aria-pressed`), a table with `thead`, `tbody[data-pf-ref="pivot-rows"]`, `tfoot` totals row, and one new `<template id="pfTplPivotRow">` (row has `data-click="click_pfGroupRow"` and `data-pf-gidx`). Templates in the block go from 3 to 4.
   - Flag list `:4027-4032` gains four `li > button.pf-rrow[data-click=click_pfFlag][data-pf-flag]` entries (static markup like the existing four).
2. **Module rendering** (createElement / template clone / `textContent` only):
   - `renderPivot()` called from `renderAll` after `renderFlags`; `renderCrumbs` gains `group` and invalid-clause hint handling; `renderFlags` and the ledger chip builder handle 8 flags; `refs.count` text shows operator-scope counts.
   - Handlers: `window.click_pfGroup(el)`, `window.click_pfGroupRow(el)`, `window.click_pfRangeApply()`; extend `click_pfRange` (preset keys plus the `custom` panel toggle), `click_pfRemoveScope` and `SCOPE_KEYS` (`group`), `click_pfClearAll`, `click_pfFlag` (extended allowlist). Every attribute is validated against a frozen set or `Number.isInteger` plus bounds; unknown values are ignored without throwing.
   - Print P&L (`buildPrintBody` `:1630-1675`): scope line shows range and group; when a grouping is active, append a pivot table built with `createElement`/`textContent` (still one `document.write` statement with `DOMPurify.sanitize(`, still `window.open('', ...)`).
   - Do **not** add anything to the CSV builder.
3. **Delegator:** add three click cases `click_pfGroup`, `click_pfGroupRow`, `click_pfRangeApply` after the existing pf block (`system-event-delegator.js:1629-1631`), each `if (typeof window.click_pfX === 'function') window.click_pfX(el);`. Case labels unique.
4. **Four-state UX** (§7) implemented for the pivot, the custom-range panel and the operator hint.
5. **Tests** (update the assertions that Phase 1 hard-coded, then add):
   - `profit-journal.test.js:439-441` case count 18 becomes 21 (20 click + 1 input); `:420-421` template count 3 becomes 4; `:434` token minimum updated; the flag-list and chip expectations updated for 8 flags.
   - DOM-level: for each of the >= 20 scopes from B2.1, type the query / click the control and assert every `tfoot [data-pf-total]` cell equals the matching `.pf-wamt` bridge cell text (this is the acceptance criterion check, §8). Pivot totals row equals bridge with no drill; drill makes bridge = group row; Remove chip restores.
   - Sandbox round trip keeps `from/to/group/gsel`; a realtime `neogleamz:processed-sales` while a group is drilled keeps the drill, and drops it with a status message when the group disappears.
   - Hostile strings (existing `:812-861` suite): product group label, a hostile `shipping_province`, a hostile operator token and a hostile query string render as text; no attribute anywhere contains them; `data-pf-gidx` values are integers only.
   - Custom range: valid apply, `from > to`, year 1999 / 2101, empty field, garbage typed into the date field (jsdom lets any string through), all leave the scope unchanged and show an error.
6. **Master Reference (working tree, listed, not micro-committed):** extend the H4 Mermaid for the new surfaces (§6.2), add the operator syntax and the 8 flags to the PROFIT FORENSICZ description, note that group-by and custom dates are not persisted.
7. **Gate:** the four checks as in B2.1, plus a manual sink review of the full `git diff` of each changed file (§6).

### B3.1 Repoint ACTUAL NET and retire the legacy generators (4 files)

Files: `assets/js/kpi-reports-module.js`, `index.html`, `assets/js/system-event-delegator.js`, `tests/profit-journal.test.js`.
Commit prefixes: `feat(forensicz):` (repoint), `refactor(kpi):` (retire generators), `chore(revenuez):` (modal markup).

1. **New open handler** `window.click_openProfitForensicz(el)` in `kpi-reports-module.js` (next to `PF_KPI_LENS`, `:7-13`): read `data-pf-lens` (default `net`) and optional `data-pf-focus`, validate each against a frozen set (lens `gross net roc unit cogs`; focus `charges refunds tax gross fees postage cogs net units`), call `window.openProfitForensicz({ lens, focus, trigger: el })`. If the module is missing or returns `false` (no native `<dialog>`), call `window.showToast('PROFIT FORENSICZ needs a current Chrome with dialog support.', 'error')`. The dialog is not open in this path, so a toast is visible and the "no `showToast` in the PF module" rule is not violated (handler lives outside the module).
2. **Repoint the launcher:** `index.html:2303` becomes `data-click="click_openProfitForensicz" data-pf-lens="net"`, label unchanged (P2-9). Delegator gets the new case (token is not a `click_pf*` name, so the Phase 1 case-count test is unaffected; add its own test).
3. **Retire generators:** delete `generateReport_statRevenuezGross` and `generateReport_statRevenuezNet` (`kpi-reports-module.js:431-473`) and the switch cases (`:67-68`). Re-run the caller search first (§1.4). Replace the fallback for the five PF ids when `openProfitForensicz` is unavailable or returns `false`: set the modal title and body with `textContent` ("PROFIT FORENSICZ is unavailable in this browser. Use Chrome 120 or newer.") instead of falling through to the "under construction" default. Keep `statRevenuezRaw` and `statRevenuezBuilt` untouched.
4. **Remove the modal markup** `index.html:3441-3490` (comment plus `#actual-net-modal`). Remove the 12 retired case labels from the delegator (`:614-616`, `:626-628`, `:641-667`, `:1972-1974`). Leave the orphan functions in `sales-module.js` for B3.3 (they are inert: `renderActualNetList` returns when `#actualNetContainer` is missing, `system-realtime-sync.js:76` resolves to `null`).
5. **Tests:** replace the legacy-fallback probe at `profit-journal.test.js:998-1005` with a test that the five PF ids show the unavailable message (not "under construction", no HTML injection) when `openProfitForensicz` is absent or returns `false`; add tests that the ACTUAL NET button token resolves to a delegator case and a window handler, that a bad `data-pf-lens`/`data-pf-focus` is ignored, that `#actual-net-modal` and `actualNetSearch` no longer exist in `index.html`, and that no `actualNet|ActualNet` token remains in the delegator.
6. **Gate:** as above. Manual: ORDERZ pane, ACTUAL NET opens the dialog on Net Profit; Close returns focus to the ACTUAL NET button.

### B3.2 STATZ pane: compact bridge and monthly trends (4 files)

Files: `assets/js/analytics-module.js`, `assets/js/profit-forensicz-module.js`, `index.html`, `tests/profit-journal.test.js`.
Commit prefix: `feat(statz):`.

1. **Module: shared walk renderer.** Add `window.ProfitForensicz.renderCompactBridge(container, journal)`: builds the 8 bridge rows plus a residual line with `createElement`/`textContent`, each row a `<button type="button" class="pf-cwrow" data-click="click_openProfitForensicz" data-pf-lens="net" data-pf-focus="...">` (>= 48px, sign glyph and text, never color-only). Values come from `journal.summary.cents`, so they equal the dialog bridge at All time. Extend `openProfitForensicz` options with validated `focus`, `range` and `query` (query only via `normalizeQuery`; range via `RANGE_SET`) applied right after `freshState`. Expose `window.ProfitForensicz.monthlySeries(journal)`: `{months:[{key,gross,net}], undated:{gross,net}}` in cents.
2. **Pane markup (`index.html:2345-2360`):** replace the waterfall chart card (`:2351-2354`, `canvas#waterfallChart`) with `<div id="statzCompactBridge" role="region" aria-label="Profit bridge">`; keep the doughnut. Relabel `:2332` "Estimated Profit (Net)" to "Net Profit" (the one Boy Scout fix for this branch; hub already says Net Profit). Check 1280 px and 375 px wrapping.
3. **`analytics-module.js`:**
   - `renderAnalyticsDashboard` (`:23-109`): call `renderCompactBridge` inside `try/catch`; delete `renderWaterfallChart` (`:130-211`) and `let waterfallChart` (`:12`); drop the call at `:97`.
   - `renderTrendsChart` (`:260-308`): when journal-backed, plot **months** from `monthlySeries` (clustered bars for Gross ex-tax and Net; undated orders go in an `Undated` category so the sum of months equals the bridge). Keep the existing daily line as the Error fallback. Always `destroyChartOn(ctx, trendsChart)` before `new Chart` (helper `:115-121` already destroys the tracked instance and any `Chart.getChart` leftover, since the dataset type changes bar vs line). Optional drill: `options.onClick` opens the dialog with `query: 'month:' + key` where `key` is regex-validated `YYYY-MM` from the series (never raw DB text).
   - **Zero-refresh:** add one listener `neogleamz:processed-sales` that repaints `renderAnalyticsDashboard()` only when `#paneSalezAnalyticz` is visible (same visibility test as `inventory-module.js:411`), debounced 50 ms with `window.setTimeout`, so a Sandbox commit, a type edit or a realtime webhook updates the pane without a refresh. `renderProfitabilityMatrix` does not dispatch the event, so there is no loop.
4. **Four states (pane):** Loading = rows show `--` and "Waiting for the sales ledger..." before the engine has produced `window.processedSalesDB`; Error = journal throw or module missing shows a text line plus the three engine totals (Gross ex-tax, Net, COGS from `salesEngineTotals`) and the trends chart falls back to the daily line (existing code at `:65-77`), with `sysLog`; Empty = "No orders yet" row and an empty chart; Success = journal-backed.
5. **Tests:** compact bridge amounts equal the dialog bridge, `#kpiTotalRev` and the hub row for All time; Σ monthly gross and net equal `journal.summary.cents.gross/net` (with undated and `__proto__` order ids); `Chart.getChart` / `destroy` called before repaint (stub `window.Chart`, assert `destroy` count equals paint count minus one, no throw when `Chart` is missing); row buttons carry only allowlisted attributes; a `neogleamz:processed-sales` event repaints the pane only when visible; hostile product and order strings produce no markup in the pane.
6. **Gate:** as above. Manual: STATZ pane compact bridge, row click opens the dialog on that focus, month bar click scopes the dialog.

### B3.3 Dead-code removal, lint globals, docs (4 files plus the Reference edit)

Files: `assets/js/sales-module.js`, `assets/js/system-realtime-sync.js`, `eslint.config.mjs`, `docs/architecture/statz-profit-forensicz.md`. (Plus `tools/SK8Lytz_App_Master_Reference.md` in the working tree.)
Commit prefixes: `refactor(sales):`, `chore(lint):`, `docs(forensicz):`.

1. `sales-module.js`: delete `window._netSortKey` (`:1142`), `openActualNetModal`, `closeActualNetModal` (`:1144-1159`), `actualNetSort` (`:1765-1773`), `renderActualNetList` (`:1775-1957`) and the `window.actualNetEventController` use. Keep `closeMathSimulator` and its `neogleamz:sandbox-closed` dispatch (`:1161-1168`). Re-grep for `actualNet|ActualNet|_netSortKey|net-modal|net-child` across `index.html`, `assets/`, `tests/`, `scripts/`, `eslint.config.mjs`; the result must be empty outside docs.
2. `system-realtime-sync.js`: remove the resolver line (`:76`) and `queueRender('renderActualNetList')` (`:280`).
3. `eslint.config.mjs`: remove the four stale globals (`:63`, `:106`, `:190`, `:225`) and no other change.
4. **Master Reference (working tree, not micro-committed):** §6.2 edits, the STATZ pane description (`:629-633`, which still mentions the waterfall), the ORDERZ pane description, and a note that ACTUAL NET now opens PROFIT FORENSICZ.
5. **ADR:** status line, Phase 2 delivered (operators, pivots, ranges, flags, compact bridge, monthly trends, ACTUAL NET repoint), open items still pending (Q-E, ops).
6. **Gate:** full set plus the final xss-validator, test-lint-runner and test-guide-generator swarm. Technical Debt ledger note (applied at `/wind-down`): the ADR "MEDIUM" unescaped-interpolation items in `renderActualNetList` are resolved by deletion.

---

## 6. Security, schema and blueprint

### 6.1 Security requirements (plan §7 applied; ALL are MUST)

1. **No database string in an HTML string.** Everything new is DOM building: `createElement`, `<template>` clone, `textContent`. The only `innerHTML =` allowed in `profit-forensicz-module.js` is `= ''` (the Phase 1 self-check test enforces it) and the only `innerHTML` read stays the print serialization of a detached container. `window.safeHTML(x)` is not used for dynamic data in new code. The FORBIDDEN ternary (`window.safeHTML ? ... : x`) must not appear anywhere. Where static markup in `index.html` is a literal string, no wrapper is needed.
2. **Attributes carry only integers and enum keys:** `data-pf-gidx` (integer), `data-pf-group`, `data-pf-range`, `data-pf-flag`, `data-pf-lens`, `data-pf-focus` from frozen allowlists. Never an order id, SKU, recipe, state, query text, tracking number, name or zip.
3. **Treat these as hostile:** recipe/SKU text (group labels, X-Ray), `shipping_province` (read once, mapped to a static label or `other`, never displayed or stored), the search box text (echoed only through `textContent`, 80 chars), operator tokens (invalid-clause hint).
4. **No `new RegExp`, `eval`, `Function`, object-key lookup on user text.** Use frozen `Set`/`Map` (`has`/`get`). The only regexes are static literals (numeric grammar, date grammar, slug normalization).
5. **No `insertAdjacentHTML`, no `outerHTML`, no `document.write` outside the one print statement** (`DOMPurify.sanitize(` in the same statement, static head literal). Print still opens `window.open('', ...)` with a null check. **Print-window DOMPurify rule:** sanitize the assembled body string, then prepend the static head (`DOMPurify.sanitize` of a full `<html>` document drops `<head>`).
6. **No inline handlers** (`onclick=`, `onchange=`) in markup or strings; tokens only (`data-click`, `data-input`).
7. **Compact bridge in the STATZ pane (`analytics-module.js` is an older file with string-built HTML elsewhere):** do not add any new HTML string there. The pane code calls the module's DOM builder and sets `textContent`. Do not touch the existing `renderProfitabilityMatrix` templates (pre-existing debt, B8).
8. **Chart.js:** labels come from journal-derived `YYYY-MM` strings and static captions, never raw DB text; `destroy()` before every repaint; the `onClick` drill passes only a regex-validated month key.
9. **Delegator tokens:** names are static; `window.click_*` handlers validate every attribute value and ignore unknowns without throwing; `sysLog` carries counts and enum keys only.
10. **`localStorage`:** unchanged (`sk8lytz_forensicz_v1` = `{v, lens, sort}`), validated on read in `try/catch`; scope is never stored (P2-11).
11. **RLS:** no change. All data comes from the existing `select('*')` of `sales_ledger` under the `authenticated_full_access` policy; no new query, view, RPC or grant. `*_hash` PII columns never appear in the journal, the pivot, the print output or any export.
12. **Manual sink review in addition to a clean `node scripts/xss-audit.js`:** the scanner only sees `${` on the sink's own line. For every changed file read `git diff main -- <file>` and mark each sink SAFE/GUARDED/UNGUARDED (any UNGUARDED with data is Critical). Never use grep with negative-lookahead. Retiring `renderActualNetList` is a net security improvement.

### 6.2 Schema, RLS and Master Reference

- **Schema/RLS:** none. No new table, column, policy, grant, view or edge-function change. If implementation finds otherwise, STOP, update `## Database Schemas` in the Master Reference in the same task, and re-plan.
- **Mermaid (H4 subgraph, `SK8Lytz_App_Master_Reference.md:131-147`).** CLAUDE.md "Topological integrity" applies: every added or removed button/modal/panel must be reflected in the same task.
  - B2.2 adds under the existing PROFIT FORENSICZ block (`:138-143`):
    - `ProfitForensiczModal --> PF_Pivot["GROUP-BY PIVOT Panel<br>Btns: Month / Product / Channel / Type / State"]`
    - `ProfitForensiczModal --> PF_CustomRange["Custom Date Range<br>Btn: Apply range"]`
  - B3.3 **removes** line `:136` (`RV_Bridge --> ActualNetModal[Actual Net Breakdown Modal<br>Btn: ACTUAL NET]`) and adds:
    - `RV_Bridge -->|Btn: ACTUAL NET| ProfitForensiczModal`
    - `RV_Analyticz --> StatzCompactBridge["STATZ Compact Profit Bridge<br>DOM: statzCompactBridge<br>Rows open PROFIT FORENSICZ"]`
    - `StatzCompactBridge --> ProfitForensiczModal`
  - Quote labels that contain `&`, `(` or `/`. Verify the diagram still parses (render in the Mermaid live editor or a local parse) before committing.
- **Master Reference prose:** operator syntax table, the 8 flags, date presets, group-by dimensions, "group-by and custom dates are not persisted", STATZ pane (compact bridge, monthly trends; waterfall removed), ORDERZ pane (ACTUAL NET opens the dialog; modal retired), and the Sitewide Real-Time Synchronization note that the STATZ pane now also repaints on `neogleamz:processed-sales`. Reference has duplicated sections (Phase 1 finding N8): edit **both copies** of any section that appears twice.
- **ADR:** §4.1 Phase 2 delivered list and the note that DR-4 (real fee sources) is still open.

---

## 7. Four-state UX (every data component)

| Component | Loading | Error (with fallback) | Empty | Success |
|---|---|---|---|---|
| Operator search | Parse is synchronous; the 150 ms debounce keeps the previous scope visible (no flash) | Invalid or unknown clause: warning line (`role="status"`, `textContent`) naming the token and a fixed reason; valid clauses still apply | "No orders match this scope" plus Clear all (existing row), count line shows `0 of N` | Crumb chips and count line; totals row equals the bridge |
| Custom range | n/a (synchronous) | Bad or reversed dates: in-dialog status error, previous scope kept, Apply focus retained | Range with no orders: same empty row | `Range <from> to <to>` crumb, panel stays open for editing |
| Pivot panel | Inherits shell `aria-busy`; previous rows at reduced opacity, no skeleton flash | Pivot build throws: panel shows "Group-by unavailable" and the ledger and bridge keep working (`try/catch` around `renderPivot`, `log` the error) | "No groups in this scope" | Group rows plus a totals row labelled "All groups" (equals the bridge with no drill) |
| New flags | `0`/"None in this scope" until the journal exists | Journal error uses the existing banner and fallback tiles | "None in this scope" | Count plus subtitle |
| STATZ compact bridge | `--` rows and "Waiting for the sales ledger..." | Text line plus engine totals; no throw out of `renderAnalyticsDashboard` | "No orders yet" | 8 rows plus residual line, rows are buttons |
| Monthly trends chart | Previous chart stays until repaint | Falls back to the daily line from `salesEngineTotals`-era code path (`analytics-module.js:65-77`) and `sysLog`s | Empty chart with axis, no throw | Bars per month plus `Undated` |
| ORDERZ ACTUAL NET | Dialog opens immediately; its own Loading state applies | Dialog unsupported: toast error, no dead click | Dialog Empty state | Dialog Success |

## 8. UI mutex and zero-refresh

- **UI mutex:** B2/B3 add **no database mutation**. `Apply range`, group, range and flag buttons only change in-memory view state and are idempotent, so `window.executeWithButtonAction` is not required for them. Export CSV keeps its existing mutex wrapper (`click_pfExportCsv`, `Export CSV` to `Exporting...` to `Exported!`) and stays disabled. Button labels follow `Save`-style progress rules where an action exists (none here).
- **Zero-refresh matrix:**

| Mutation source (unchanged) | Existing refresh | New or confirmed consumers |
|---|---|---|
| `updateSaleType`, `updateSaleCell`, alias resolve, Sandbox commit, CSV import, realtime webhook, `loadData` | `renderSalesTable()` then `neogleamz:processed-sales` (`sales-module.js:895-898`) | PF dialog re-render (existing, now also re-resolves `gsel`, custom range, operator clauses); engine hub stats (existing `neogleamz-engine.js:1468`); **new** STATZ pane repaint listener (B3.2, visible-pane only) which re-invokes `renderAnalyticsDashboard()` (compact bridge, doughnut, monthly chart, matrix) |
| Realtime INSERT/UPDATE/DELETE | `queueRender('renderAnalyticsDashboard')` (`system-realtime-sync.js:286`) | unchanged; the removed `renderActualNetList` queue entry has no replacement because the dialog already listens to the event |
| Sandbox close | `neogleamz:sandbox-closed` | PF resume now restores the extended scope state |

---

## 9. Tests and acceptance

### 9.1 Acceptance criteria

1. **Ledger totals equal the bridge for every scope, including operator scopes.** For every scope in the matrix (each range incl. `qtd`, `lq`, custom; each operator with a valid value; operator + flag + range combinations; each of the 8 flags; each group drill; an empty result) every `tfoot [data-pf-total]` cell text equals the corresponding `.pf-wamt` bridge text, and numerically `sums.cents[k] = sum(order.cents[k])` for all nine cent keys, `gross = charges + refunds + taxPassthrough`, `net = gross + fees + postage + cogs + residual`, and `net = sum(journal entries)`.
2. Pivot invariants I2-I4 (§4.3) for all five dimensions.
3. Closes-to-the-cent meter and "Actual inputs" meter still compute from the scope (no regression); `Residual $0.00` chip unchanged for clean orders.
4. Operator grammar rejects every invalid case without throwing; no `RegExp` is built from input (static self-check); metacharacter fuzz passes.
5. Hub parity unchanged: All time, no filters: hub values equal dialog lens values, equal `#kpiTotalRev` / `#kpiTotalProfit`, equal compact bridge rows (§5 B3.2 test).
6. Σ monthly (incl. `Undated`) gross and net equal the journal summary exactly.
7. ACTUAL NET opens the dialog on the Net Profit lens; no `actual-net-modal`, `actualNet*` token, `renderActualNetList` or `generateReport_statRevenuezGross|Net` remains outside docs.
8. All four states exist and are test-covered for pivot, custom range, operator hint, compact bridge and monthly chart.
9. `npm test` green (baseline 185 tests plus the new ones); `npx eslint .` 0 errors and 0 warnings; `node scripts/xss-audit.js` zero new findings; `node scripts/nomenclature-audit.js --warn` zero new findings (use `pfWalk`/`compactWalk` style names, never an identifier containing `Bridge` longer than 6 chars, no `Salez`/`Prod[A-Z]`; every `data-click` token has a delegator `case`; no `id` inside `<template>`); Mermaid parses.
10. Browser APIs outside the ESLint globals list are reached via `window.` (plan C19); no `var`; no `position:absolute` structure or negative margins; tap zones >= 48px.
11. **Manual testing guide** (CLAUDE.md format, produced at the end by `test-guide-generator`). Required checks: REVENUEZ, STATZ hub card, each KPI row opens the dialog; in the dialog: type `net:<0`, `type:gift ch:ebay`, `fees:>5`, `month:2026-06`, `state:tx`, `foo:1` (warning), then Clear all; pick This quarter, Last quarter, Custom (valid, reversed, empty); each Group by button and a drill-in; each of the 8 flags; X-Ray, Open in Sandbox and return (scope kept); Print P&L with a group active. ORDERZ pane, ACTUAL NET opens the dialog. STATZ pane: compact bridge rows, monthly chart, month click, edit a transaction type in ORDERZ and watch the pane and dialog update without refresh. Regression: hub numbers, SANDBOX NET, doughnut, SKU Profitability Matrix, other KPI drilldowns (Raw Parts On Hand, Built Product Assets). Database verification: none (read-only), but confirm `sales_ledger` row counts are unchanged.

### 9.2 Rollback

- No schema, RLS or deploy, so rollback is `git revert` of the batch commits in **reverse order** (B3.3, B3.2, B3.1, B2.2, B2.1). B3.1 is the only behavioral replacement: reverting it alone restores the ACTUAL NET modal markup, the 12 delegator cases and the legacy generators, but only if B3.3 (function deletion) is reverted first. Do not squash B3.1 and B3.3 together.
- If the monthly chart or the compact bridge misbehaves in production, revert B3.2 only; the pane returns to the Phase 1 journal-backed waterfall and daily trend line.
- Reference and ADR edits are working-tree edits committed at `/wind-down`; revert them with the corresponding batch.

---

## Files Touched

- assets/js/profit-forensicz-module.js
- assets/js/kpi-reports-module.js
- assets/js/analytics-module.js
- assets/js/sales-module.js
- assets/js/system-event-delegator.js
- assets/js/system-realtime-sync.js
- index.html
- eslint.config.mjs
- tests/profit-journal.test.js
- tools/SK8Lytz_App_Master_Reference.md
- docs/architecture/statz-profit-forensicz.md

**Batch map (for `/bucketlist` grouping):**
- B2.1: `assets/js/profit-forensicz-module.js`, `tests/profit-journal.test.js`
- B2.2: `index.html`, `assets/js/profit-forensicz-module.js`, `assets/js/system-event-delegator.js`, `tests/profit-journal.test.js` (+ Reference working-tree edit)
- B3.1: `assets/js/kpi-reports-module.js`, `index.html`, `assets/js/system-event-delegator.js`, `tests/profit-journal.test.js`
- B3.2: `assets/js/analytics-module.js`, `assets/js/profit-forensicz-module.js`, `index.html`, `tests/profit-journal.test.js`
- B3.3: `assets/js/sales-module.js`, `assets/js/system-realtime-sync.js`, `eslint.config.mjs`, `docs/architecture/statz-profit-forensicz.md` (+ Reference working-tree edit)

**May this list grow?** Only if an owner answer changes behavior. The two realistic additions are `assets/js/neogleamz-engine.js` and `tests/forensic-engine.test.js` (if P2-7 is widened to "any cost-only row carries tax", which needs a per-row field in `engineParts`) and `scripts/` or `package.json` (none expected). Everything else is covered. `tools/SK8Lytz_Bucket_List.md` and `CHANGELOG.md` are intentionally not listed; they change at `/wind-down` only.
