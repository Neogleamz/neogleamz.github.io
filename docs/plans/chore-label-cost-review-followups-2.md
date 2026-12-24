# Execution Plan: chore/label-cost-review-followups (the 5 review follow-ups)

- **Branch:** `chore/label-cost-review-followups`, cut from current `main` (clean at planning time) | **Target:** `main` via `/ship-it`
- **Builds on:** [chore-label-cost-review-followups.md](chore-label-cost-review-followups.md) (the intake plan, NOT modified) and [feat-label-cost-source-3.md](feat-label-cost-source-3.md) (the shipped hand-entry box, v1.6.4).
- **Status:** PLANNED. **HALT for owner approval before any code.** Written read-only (Read/Grep/Glob plus this one file). Nothing was run, queried, applied or deployed. No `.env` read. `.git/hooks` untouched.
- **Discovery Mode:** not needed. Every fact below is read from the repo at the lines cited (verified 2026-12-23; if a line moved, re-locate by the quoted text).
- **Lead decisions incorporated (2026-12-23):** (1) protect zero-cost rows whose source is `billing_csv`, `etsy_statement` or unrecognised; (2) a protected row anywhere in the order refuses the whole order; (3) item 4 clears zero-cost sibling markers `not_required` AND `label_tag` on a "set" save, and the set-noop check counts them as a change; "No label was needed" is unchanged except it also clears zero-cost `label_tag` siblings; (4) logs: order id and row ids allowed, old cost as a number, old source via the allowlisted `postageSourceKey`, prefer `error.code` over `error.message` in log lines, nothing DB free text on screen; (5) docs: exactly the 6 listed lines, no CLAUDE.md change (on-disk CLAUDE.md is already clean), leave `slash-command-dedup.md` and "(formerly ...)" notes alone.
- **Deploy statement (plain):** **No SQL. No migration. No Supabase function deploy. No webhook change.** `supabase/` is not touched, so no deploy approvals are needed. The site change ships as a normal `/ship-it` merge to `main` (GitHub Pages publishes it).

---

## 0. Corrections to the intake plan (verified in live code)

| Intake said | Live code says | Consequence |
|---|---|---|
| `isProtected` at `neogleamz-engine.js` ~2186 | `neogleamz-engine.js:2191` (rule `:2191-2192`, inside the sentinel block `:2099-2315`; `commitOrderPostagePlan` is `:2277-2313`: pre-write validation `:2280-2287`, loop `:2292-2311`, CAS `:2296-2299`, error `:2303`, conflict `:2304`, success `:2312`; the engine logs nothing) | Use `:2191`. |
| Item 1: log in the commit path (engine ~2316) | The audit data already lives in `plan.updates[i] = { id, cost, source, oldCost, oldSource }` (built `:2206-2228`), and the commit result `{ ok, written, total, conflict, error }` is pinned with `toEqual` in 3 existing tests (`tests/order-postage-entry.test.js:316, 333, 344`). `sysLog` is reachable from the module via `log()` (`profit-forensicz-module.js:561-563`). | **Log from the module, not the engine.** Engine commit return shape stays unchanged; written rows are inferred as `plan.updates.slice(0, written)` (the commit writes strictly in array order and stops on the first failure). The partial outcome (`:1856-1857`) does not carry the plan today, so it must be extended. |
| Item 4 "harmless" | True for the journal. But it also affects `noop` detection (`:2209`, `:2211`) and the success sentence "N other lines were cleared so the order is counted once" (`finishLabelSave` `:1779`, `:1784-1785`, which counts every non-target update). | Section 5 handles both. |
| Item 5: 4 doc files | Confirmed hits: section 6. `docs/architecture/slash-command-dedup.md` also contains old names, but it is the rename record itself. | Leave it alone. |

---

## 1. Cross-cutting rules (apply to every item)

### 1.1 Security
- **XSS:** no new `innerHTML` / `insertAdjacentHTML` / `outerHTML` / `document.write` sink anywhere. Every on-screen string is a fixed string set with `textContent` (existing `setLabelNote` path). Numbers in messages come from integer cents through `fmtCents`. **Never** add the ternary `window.safeHTML ? ... : ...`. Run `node scripts/xss-audit.js` before (baseline) and after; read every added line in `git diff`; the scanner only sees `${` on a sink's own line.
- **Logs (items 1 and 2):** `sysLog` (`index.html:4715-4755`) is an in-page terminal; it escapes the message via `textContent` before insertion, but the same string also goes to `console` and to the terminal header, so the content rule stays strict: **only fixed strings, the order id (already logged today), row ids (uuid), numbers, and tokens from a fixed allowlist.** No DB free text, no raw typed input, and nothing from the DB error object on screen. In log lines the DB error is reduced to `error.code` when present (else a fixed token `no code`), not `error.message` (applied to the existing failure line at `:1801-1803` too). Row ids pass a token filter (`/^[A-Za-z0-9_-]{1,64}$/`, else `?`), so even a non-uuid id cannot inject markup. Old sources are logged through the existing allowlisted `postageSourceKey` (`profit-forensicz-module.js:85-89`): `label_tag`, `manual`, `not_required`, `billing_csv`, `etsy_statement`, `not_recorded` (NULL), `unrecognised`. Old costs: `fmtCents` for a number, the literal `null` for a NULL cost (it matters for the compare-and-set restore, which uses `IS NULL`).
- **RLS / schema:** unchanged. Writes still go through the existing `authenticated_full_access` policy and the existing CHECK (`label_tag, billing_csv, manual, etsy_statement, not_required`, migration `20261224010000`, `:65`). Item 4 writes only `actual_shipping_cost = 0` and `postage_source = NULL`, both already legal and already written by the sibling pass today. No new writer value. No print window, so no DOMPurify change.
- **Data safety:** item 3 only makes refusals stricter. Item 4 only adds writes of the form (cost 0, source NULL) on rows that carry a zero-cost marker, each under the same compare-and-set as every other write. `ENTRY_WRITABLE_SOURCES` (`:2109`) and the commit-time validator (`:2280-2287`) are not loosened.

### 1.2 Vanilla JS constraints
No `var` (a static guard test enforces it, `tests/order-postage-entry.test.js:370-388`), no framework, native DOM only, Web Bluetooth not involved. No new buttons, ids, `data-click` tokens, `data-pf-ref` keys or delegator cases. **Therefore no Mermaid change** (the CLAUDE.md topological rule is not triggered).

### 1.3 4-state UX (the label box already has all four; this task corrects two messages and one count)
- **Loading:** unchanged (buttons/input disabled, `aria-busy`, "Saving...").
- **Error (with fallback):** item 2 makes the error text truthful. Fallback unchanged: the previous value stays displayed and the typed input is kept.
- **Empty:** unchanged ("No label cost on file.").
- **Success:** unchanged, except item 4 stops a marker-only clear being described as "other lines cleared so the order is counted once".

### 1.4 UI mutex
Unchanged: both save buttons already run inside `window.executeWithButtonAction('pfLabelSaveBtn' | 'pfLabelNoneBtn', 'Saving...', 'Saved!', run)` (`profit-forensicz-module.js:1866`). This task adds no new mutation button. Item 4's extra writes are extra entries in the same `plan.updates`, executed inside the same `run` callback, so the same mutex covers them.

### 1.5 Zero-refresh
No new render calls. After any write the existing `repaintAfterLabelSave()` (`:1766-1771`: `renderSalesTable`, `renderActualNetList`, `updateHubStats`) and `renderLabelSection(selectedOrder())` (`:1807`) still run; item 4's extra writes are patched into the live `salesDB` by `commitOrderPostagePlan` (`:2306-2310`) like every other row. Item 2 only changes which text appears after the (unchanged) repaint.

---

## 2. Item 1: audit trail for saved and partial saves

### 2.1 Verified cause
- The only success log is one summary line (`finishLabelSave` `:1790-1791`: `label cost saved: order <order_id> $X [keys] -> $Y [src], N row(s) written`): no row ids, no per-row old cost, so a cleared sibling's before-value is unrecoverable.
- On failure the log (`:1800-1804`) writes only `outcome.kind` and the DB error message. The `partial` outcome (`:1857`) carries `written, total, error` but **not the plan**, so the cleared rows' old values are not available at that point.
- The data exists: `plan.updates[i].oldCost / .oldSource` (siblings first, target last). `commitOrderPostagePlan` returns `written` = count of successful writes in array order (`:2305`, `:2303-2304`).
- Honesty limit: `sysLog` is the on-page terminal plus the browser console. It is **not persisted**; a reload clears it (a durable history table was declined, Q-B3-8). Section 2.4 offers an optional localStorage mirror.

### 2.2 Exact fix (module only; the engine is untouched for this item)
1. **Keep the plan on the partial outcome.** In `saveLabel`'s `run` (`:1845-1862`) the partial branch (`:1856-1857`) also carries `plan: plan` (already in scope from `:1848`).
2. **New module helper** `logLabelBeforeValues(orderId, plan, written, total, complete)` next to `finishLabelSave` (new code before `:1773`):
   - Rows listed = every update in `plan.updates` (cleared siblings and the target; the target's before-value is needed to restore it too). Cap at 50 rows, then append `(+N more not listed)`.
   - Per row: `<id> was <cost> [<sourceKey>] <written|NOT written>`; row `i` is `written` iff `i < written`. `<cost>` = `fmtCents(cents)` or `null`; `<sourceKey>` = `postageSourceKey(oldSource)`.
   - One `log()` call: `label cost before-values, order <order_id> (saved|partial, <written> of <total> rows written): <row>; <row>; ...`
   - `log(line, !complete)`: partial is an error line (red, like the other incomplete outcomes), saved is a normal line.
3. **When it runs:** inside `run`, **immediately after `commitOrderPostagePlan` returns** and before anything else can throw: `if (res && res.written > 0) logLabelBeforeValues(orderId, plan, res.written, res.total, !!res.ok)`. The record then exists even if the later ledger refresh or repaint fails. One call site covers saved (`written === total`) and partial (`0 < written < total`).
4. **No before-values line for `failed` and `stale`, on purpose:** both always mean **zero rows written** (stale comes from the fresh re-plan mismatch before any write, `:1849-1851`, or from a conflict on the very first write, where `written === 0` routes to `stale` at `:1858`; a conflict after at least one write is `partial`). Nothing was changed, so there is nothing to restore. The existing "did not complete" line (`:1803`) stays, with the `error.code` tweak from 1.1.
5. **Existing summary line stays byte-for-byte** (`:1790-1791`): `tests/order-postage-entry.test.js:607-608` pins the substring `'$3.00 [label_tag] -> $5.10 [manual]'`.
6. If `window.sysLog` is missing, `log()` already swallows it (`:562`); the helper adds no throw path (build the line inside the same try as `log`).

### 2.3 How much to log (decision)
Every row the plan writes, both outcomes, capped at 50 rows. A normal order has 1 to about 6 rows, so each save adds exactly one extra line. Not logged: unchanged rows, voided rows the plan never touches, raw input, DB error text beyond `error.code`.

### 2.4 Owner option (not in scope unless approved)
Mirror the same line into `localStorage` under `sk8lytz_label_audit` as a ring buffer of the last 20 lines (ids/numbers/keys only, try/catch for quota or private mode). About 15 lines, no DDL. Default: **not included**; the owner checklist says to read the System Log before reloading after a "Part of the change was saved" message.

---

## 3. Item 2: message honesty (refresh result)

### 3.1 Verified cause
`saveLabel` calls `await window.refreshSalesLedger({ reason: 'label-cost' })` (`:1873-1875`, only for `stale` and `partial`) and discards the result. `finishLabelSave` (`:1792-1795`) then always says "The numbers were refreshed" (`LABEL_MSG.stale`, `:110`) or "The numbers on screen were refreshed" (partial, inline at `:1795`). `refreshSalesLedger` (`neogleamz-engine.js:1773-1816`) never rejects and returns one of:
- `{ skipped: 'not-loaded' }` (no `ok`): **not refreshed**
- `{ ok: false, error, refused? }` (fetch error, or the shrink guard refused): **not refreshed**
- `{ ok: true, changed: false, added: 0, removed: 0 }`: refreshed (screen already matched the DB)
- `{ ok: true, changed: true, ... }`: refreshed
- `{ ok: true, changed: false, skipped: 'superseded' }`: refreshed (a newer full load replaced the data)
- function missing, or an unexpected rejection: **not refreshed**

### 3.2 Exact fix
1. **Capture the result** at `:1873-1875`: `refreshed` is `true` iff the call returned an object with `ok === true`; `false` for any other return, a missing function, or a rejection (belt and braces). Store it as `outcome.refreshed` on the existing outcome object, only when `outcome.kind` is `stale` or `partial` (the only kinds that call refresh). `saved` and `failed` never read it.
2. **Branch the wording in `finishLabelSave`** (`:1792-1795`):
   - stale: `outcome.refreshed ? LABEL_MSG.stale : LABEL_MSG.stale_unrefreshed`
   - partial: `'Part of the change was saved (' + written + ' of ' + total + ' lines). ' + (outcome.refreshed ? LABEL_MSG.partial_refreshed : LABEL_MSG.partial_unrefreshed)`
3. **New fixed strings in `LABEL_MSG` (`:100-116`)**, frozen, plain English, no "X" close glyphs:
   - `stale_unrefreshed`: `This order changed while you were working (probably a new update from Shopify). The numbers on screen may be out of date. Close this panel and open the order again to see the latest, then try again.`
   - `partial_refreshed`: `The numbers on screen were refreshed. Check the order, then save again.` (the existing tail, so today's exact message stays byte-identical)
   - `partial_unrefreshed`: `The numbers on screen may be out of date. Close this panel and open the order again, check it, then save again.`
   - Existing `stale` (`:110`) is **unchanged**, so tests `:665` and `:713` and the partial test `:683` keep passing as written (their mock refresh returns `{ ok: true, changed: false }`, `:451`).
   - Deliberately **no** "reload the page" advice: a reload would wipe the item-1 audit lines.
4. Tone stays `warn`. Technical detail goes only to `console.error` and `log` (`:1802-1803`), never the DOM.
5. Why "may be out of date" is the right claim on a partial with a failed refresh: the written rows are already patched in the in-memory ledger by the commit helper (`:2306-2310`), so those rows are right on screen, but the row that conflicted may not be.

---

## 4. Item 3: protection rule (`isProtected`)

### 4.1 Verified cause
`neogleamz-engine.js:2191`: `const isProtected = (r) => costCentsOf(r) !== 0 && sourceOf(r) !== null && !ENTRY_REPLACEABLE_SOURCES.has(sourceOf(r));` (refusal `:2192`, over **all** rows including voided/donor rows; `''` counts as non-null, so it is unrecognised). It requires a non-zero cost, so a row holding `billing_csv`, `etsy_statement` or an unrecognised string at cost 0 is not protected and could be re-stamped `manual` (and the target row has no source check, `:2194-2197`). The test `tests/order-postage-entry.test.js:170-174` currently asserts that gap.

Reachability (so the owner knows the real risk): the Billing importer stamps `billing_csv` only when a row's amount is above zero and resets zero rows to NULL (`neogleamz-engine.js:2011-2017`); the webhook writes only `label_tag` or NULL, and its ghost-cancel zeroes the cost **and clears the source** (`supabase/functions/shopify-webhook/index.ts:849-850`). Today a zero-cost invoice-sourced row can only come from hand-run SQL or a backup restore. This is a guard-rail, not a live bug.

### 4.2 Exact fix
Replace the predicate at `:2191` with a source-only rule:
`const isProtected = (r) => sourceOf(r) !== null && !ENTRY_REPLACEABLE_SOURCES.has(sourceOf(r));`
- A strict superset of the old rule (everything the old rule protected stays protected, so the existing "cost != 0" behaviour holds).
- `ENTRY_REPLACEABLE_SOURCES` (`:2108`) stays `{ label_tag, manual, not_required }`. Protected = `billing_csv`, `etsy_statement`, or any other non-null string (including `''`).
- Whole-order refusal code stays `protected_invoice` (lead decision 2: a protected row anywhere refuses the order; no per-row skipping).
- The importer's own `isProtected` (`:1981`) is **not** changed: different, deliberate semantics (it must be able to re-import over `billing_csv`). Out of scope.

### 4.3 Decision on an unrecognised source at cost 0: **protect (fail closed)**
(1) The same string at cost above 0 is already refused; an amount-dependent rule is inconsistent. (2) The CHECK allows only 5 values, so an unrecognised string appears only after a future migration adds a source (for example the planned Etsy/eBay/TikTok statements, B4d); "do not overwrite a source this screen has never heard of" is the safe default and matches the webhook's fail-safe rule and the importer. (3) Cost of being wrong: the owner cannot fix such an order from this box ("locked here"); recovery is a reviewed SQL reset with the owner's yes, or add the reviewed source to `ENTRY_REPLACEABLE_SOURCES`.

### 4.4 Decision table: row state to outcome (any row of the order; the strictest row wins)

| Cost on row | `postage_source` on row | Outcome | Changed by this task? |
|---|---|---|---|
| 0 or NULL | NULL | Allowed. No confirm. | no |
| 0 | `label_tag` | Allowed. No confirm. As a sibling it is cleared on a save (item 4). | no (item 4 adds the clear) |
| 0 | `manual` | Allowed. No confirm. | no |
| 0 | `not_required` | Allowed. No confirm. As a sibling it is cleared on a "set" save (item 4). | no (item 4 adds the clear) |
| 0 | `billing_csv` | **Refuse `protected_invoice`** | **yes (new)** |
| 0 | `etsy_statement` | **Refuse `protected_invoice`** | **yes (new)** |
| 0 | unrecognised string (e.g. `zz`, `MANUAL`, `''`) | **Refuse `protected_invoice`** | **yes (new)** |
| above 0 | NULL (legacy) | Allowed, confirm "Replace it?" | no |
| above 0 | `label_tag` | Allowed, confirm | no |
| above 0 | `manual` | Allowed, confirm | no |
| above 0 | `not_required` (odd but possible) | Allowed, confirm (existing) | no |
| above 0 | `billing_csv` / `etsy_statement` | Refuse `protected_invoice` | no (existing) |
| above 0 | unrecognised string | Refuse `protected_invoice` | no (existing) |

Display note: a locked zero-cost order shows "No label cost on file..." (and may be flagged) while Save says "locked here". Unreachable today; accept, add no UI, note it in the commit message.

### 4.5 Existing tests: what must change and why
| Test (`tests/order-postage-entry.test.js`) | Status |
|---|---|
| `:161` `a cost with source %p on ANY row refuses protected_invoice` | **Holds unchanged.** Keep; add the cost-0 cases as a sibling table (7.3). |
| `:170-174` `a billing_csv marker with cost 0 is not protected` | **Must flip.** It asserts the old gap. A `billing_csv` row at cost 0 now refuses `protected_invoice` with empty `updates`. Rename `a zero-cost billing_csv row is protected too`. |
| `:176`, `:183` | Hold. |
| `:246` seeded property test | Holds (its SOURCES list has no invoice values); extend per 7.3. |
| `:544` UI refusal test | Holds (cost above 0); add a zero-cost twin per 7.3. |
| `:370-387` static guard (`source:` literals only `manual` / `not_required` / `null`) | Holds (item 4 writes `null`); add one pin for the new predicate text (7.3). |

---

## 5. Item 4: clear zero-cost sibling markers when a cost is saved

### 5.1 Verified cause
`buildOrderPostagePlan` clears only siblings with a cost (`othersWithCost`, engine `:2207`, pushed `:2219-2221`). A sibling at cost 0 with source `not_required` or `label_tag` is left alone. The journal ignores such a marker when a cost exists, but the data no longer matches the order, and the webhook reads `not_required` as "no label" (`index.ts:154`). Also, the set-noop (`:2209`) ignores sibling markers, so with the target already holding the cost a stale marker could never be cleared.

### 5.2 Exact fix (engine)
1. In `buildOrderPostagePlan`, compute `othersMarker = others.filter(r => costCentsOf(r) === 0 && (sourceOf(r) === 'not_required' || sourceOf(r) === 'label_tag'))` for `kind === 'set'`, and `others.filter(r => costCentsOf(r) === 0 && sourceOf(r) === 'label_tag')` for `kind === 'none'` (lead decision 3: "No label was needed" is unchanged except it also clears zero-cost `label_tag` siblings; zero-cost `not_required` siblings are left alone for `none`, as today).
2. Emit one **sibling clear** per marker row: `{ id: r.id, cost: 0, source: null, oldCost: rawCost(r), oldSource: sourceOf(r) }`.
   - Same sibling pass: iterate `others` in the existing sorted order (`:2194`), include a row if it has a cost **or** is a marker per step 1. Siblings stay first and the **target stays LAST** (invariant at test `:268`; the module's last-update-is-target logic stays true).
   - Written by the unchanged commit helper under the unchanged compare-and-set: `.eq('id', id)` + (`.eq('actual_shipping_cost', old)` or `.is(..., null)` for a NULL raw cost) + `.eq('postage_source', <old>)`, `.select('id')`; zero rows matched = conflict, which stops the plan. It passes the commit validator as-is (cost 0, source null, `:2284-2286`).
3. `needsConfirm` and `confirm.oldTotalCents` stay driven by rows with a **cost** only (`withCost`, `:2200-2204`, `:2217`): clearing a zero-cost marker loses no recorded money, so it never triggers "Replace it?". One correctness exception: if the target already holds exactly the entered cents as `manual`, no sibling holds a cost, and only markers remain (marker-only cleanup), set `needsConfirm = false` (otherwise the owner is asked to "replace $4.55 with $4.55").
4. Failure ordering: a marker clear that fails before the target is written leaves a flagged missing cost, the same visible, non-silent class the cost-sibling pass already has. Not separately engineered.

### 5.3 Effect on "nothing to change" (`noop`)
- `set` (`:2209`): `noop = othersWithCost.length === 0 && othersMarker.length === 0 && target cost === cents && target source === 'manual'`. A state "target already manual at the same amount, but a stale marker sibling exists" is **no longer** "Nothing to change": saving clears the marker (plus an idempotent rewrite of the target to the same value; accepted, because it keeps the target-last invariant and avoids special-casing the target out of the plan).
- `none` (`:2211`): `noop = withCost.length === 0 && some row is not_required && no zero-cost label_tag row anywhere`. The existing noop case at test `:223` (a `not_required` sibling, no label_tag) therefore stays noop and passes unchanged.
- `fingerprint` already includes every row's source (`:2159`), so a marker clear is covered by stale detection with no change.

### 5.4 Success wording (module `finishLabelSave`, `:1779`)
`cleared = plan.updates.length - 1` would now call a marker-only clear "1 other line was cleared so the order is counted once", which is false. Count only updates before the target whose `oldCost` is non-zero: `plan.updates.slice(0, -1).filter(u => Math.round(Number(u.oldCost || 0) * 100) !== 0).length`. Marker clears are not mentioned on screen (they appear in the item-1 audit line). The summary log's `plan.updates.length ... row(s) written` (`:1791`) stays (it counts real writes).

### 5.5 Existing tests: what must change and why
| Test | Status |
|---|---|
| `:189-205` `siblings with a cost are cleared...`; `s3` (cost 0, `not_required`, `:194`) is asserted **untouched** | **Must change.** Expected `updates` now `[s1, s2, s3-clear, t]` with `s3-clear = { id:'s3', cost:0, source:null, oldCost:0, oldSource:'not_required' }`; `confirm` unchanged (`oldTotalCents 500`); total after `applyPlan` still `650`. Update the comment. |
| `:183` not_required marker as the **target** to a cost, no confirm | Holds. |
| `:218-227` noop test (`:223` `none` with a `not_required` sibling) | Holds (no label_tag marker present); add the marker cases (7.4). |
| `:246` property test | Holds; add the assertions in 7.4. |
| `:311-326`, `:328-347` commit tests | Hold (no markers in fixtures). |
| `:619-635` UI sibling test | Holds (both siblings have costs). |

---

## 6. Item 5: docs, exact replacement text (exactly the 6 lines; the token only, nothing else on the line)

Do not touch: `docs/plans/**`, the ledger/Bucket List, archive folders, `CHANGELOG.md`, `.agents/**`, `docs/architecture/slash-command-dedup.md` (the rename record), any "(formerly ...)" note, `CLAUDE.md` (no change planned; on-disk copy is already clean).

| File : line | Current text | Replacement |
|---|---|---|
| `docs/architecture/command-center-expansion-vision.md:35` | `is \`/idea_intake\` to formally log selected items to the bucket list for real planning.` | `is \`/idea-intake\` to formally log selected items to the bucket list for real planning.` |
| `docs/architecture/command-center-expansion-vision.md:283` | `**Are we ready to initiate \`/idea_intake\` to officially log this idea?** If so, tell me which` | `**Are we ready to initiate \`/idea-intake\` to officially log this idea?** If so, tell me which` |
| `docs/architecture/nomenclature-audit-engine.md:53` | `...via \`/health_check\`; remediation ships via \`/bucketlist\` batches;...` | `...via \`/health-check\`; remediation ships via \`/bucketlist\` batches;...` |
| `docs/architecture/nomenclature-audit-engine.md:107` | `### Phased delivery plan (for /idea_intake)` | `### Phased delivery plan (for /idea-intake)` |
| `docs/architecture/statz-profit-forensicz.md:3` | `*Whiteboard session — 2026-12-23 · Status: **Proposed** (awaiting \`/idea_intake\`)*` | `*Whiteboard session — 2026-12-23 · Status: **Proposed** (awaiting \`/idea-intake\`)*` |
| `scripts/xss-audit.js:5` | ` * Replaces grep-based health_check scans that fail on long lines and` | ` * Replaces grep-based health-check scans that fail on long lines and` |

Notes: the current names `/idea-intake`, `/health-check`, `/release`, `/release-silent`, `/whiteboard`, `/wind-down`, `/ship-it` were all checked against these four files: only `idea_intake` and `health_check` occur there, so no other replacement is needed. `scripts/xss-audit.js:5` is in a header comment (no code change), but the file is the security scanner, so run it and `npx eslint .` after. Proof: `git grep -nE "idea_intake|health_check" -- docs/architecture scripts` returns only `docs/architecture/slash-command-dedup.md` lines (historical rename record).

---

## 7. Tests (`tests/order-postage-entry.test.js`; extend existing helpers `prow`, `mockClient`, `line`, `load`, `openOrder`, `typeAmount`, `msg`, `settle`)

### 7.1 Item 1 (audit line content; UI part, jsdom, real module; `window.sysLog` is already a `jest.fn`)
- **saved with a cleared sibling** (reuse `#S`, `:619`): a `sysLog` call contains `before-values`, `order #S`, `saved, 2 of 2 rows written`, both row ids, `$3.00 [label_tag]`, `$2.00 [not_recorded]`, `written` per row; the existing summary line is still present and unchanged.
- **partial** (reuse `#Q`, `:672`, first write ok, second conflicts): contains `partial, 1 of 2 rows written`, first row `written`, second `NOT written`, each row's old cost and source key; logged with `isError === true` (2nd argument).
- **content hygiene:** a fixture row with a markup id (e.g. `a<img src=x onerror=1>`): logged text has no `<`, `>` or `onerror`, shows `?` for that id; a NULL old cost prints `null`; the text never contains the typed amount nor DB error text; a DB error object `{ code: '42501', message: 'secret <b>' }` yields `42501` in the failure log line and never `secret`.
- **no before-values line for non-writes:** conflict on the first write (`#K`, `:657`) and DB error on the first write (`#E`, `:688`).
- **survives a refresh failure:** with `refreshSalesLedger` rejecting, the partial line is still logged (proves it is emitted before the refresh).
- **cap:** 60 rows lists 50 and ends `(+10 more not listed)` (a stubbed plan into the helper is acceptable if a 60-row UI order is too heavy).

### 7.2 Item 2 (wording on refresh result)
Parameterise over `refreshSalesLedger` behaviour, on both paths (stale via first-write conflict `#K`; partial via `#Q`):
- `({ ok: true, changed: false })`, `({ ok: true, changed: true })`, `({ ok: true, changed: false, skipped: 'superseded' })`: refreshed wording (existing exact strings, `:665`, `:683`).
- `({ ok: false, refused: 'shrink', error })`, `({ ok: false, error })`, `({ skipped: 'not-loaded' })`, a rejection, and the function deleted: `stale_unrefreshed` / `partial_unrefreshed` exactly, tone `warn`, and the text must **not** contain `were refreshed`.
- The DOM never contains the error text. The `stale` path through fingerprint mismatch (`#F`, `:704`) is also covered for the unrefreshed variant.

### 7.3 Item 3 (every row of the decision table, engine level, `test.each`)
`[cost, source, expected refuse or null, needsConfirm]`, each for both `set` and `none`: (0,null), (0,'label_tag'), (0,'manual'), (0,'not_required') allowed, no confirm; (0,'billing_csv'), (0,'etsy_statement'), (0,'something_new'), (0,'MANUAL'), (0,'') refuse `protected_invoice` with `updates` empty; (4.55, null/'label_tag'/'manual'/'not_required') allowed with confirm; (4.55,'billing_csv'/'etsy_statement'/'something_new'/'') refuse. Plus:
- the protected row can be a **voided or donor** row (e.g. `Cancelled` with zero-cost `billing_csv`) and a **sibling** (not the would-be target): still refused (whole order).
- a NULL cost (`actual_shipping_cost: null`) with `billing_csv`: refused.
- extend the seeded property test (`:246`): add `billing_csv`, `etsy_statement`, `zz` to SOURCES with random cost including 0; assert `refuse.code === 'protected_invoice'` exactly when any row has a non-null source outside `{label_tag, manual, not_required}`, and a refusal has empty `updates`.
- UI twin of `:544`: an order with a zero-cost `billing_csv` row shows the "locked here" message on both buttons, no `confirm`, no `executeWithButtonAction`, `client.calls` empty.
- static guard: the entry block contains the literal `const isProtected = (r) => sourceOf(r) !== null && !ENTRY_REPLACEABLE_SOURCES.has(sourceOf(r));`.

### 7.4 Item 4
- `set` with a sibling zero-cost `not_required`: `updates` contains `{ id, cost: 0, source: null, oldCost: 0, oldSource: 'not_required' }` in sibling position, target last, `needsConfirm` and `confirm` unchanged by the marker; after `applyPlan` no row is `not_required` or zero-cost `label_tag`, total equals the entered cents. Same for a zero-cost `label_tag` sibling (`oldSource: 'label_tag'`).
- A NULL raw old cost on a marker row is carried as `null` (so the commit uses `IS NULL`).
- `none`: a zero-cost `label_tag` sibling is cleared; a zero-cost `not_required` sibling is **not** cleared (unchanged); `none` noop false when a zero-cost `label_tag` row exists, still true for the `:223` fixture.
- `set` noop: target manual at the same cents + sibling marker is **not** noop and its `needsConfirm` is `false`; the same state without a marker is still noop.
- commit: the marker-clear write carries `eq id`, `eq actual_shipping_cost 0`, `eq postage_source <old key>`, `select id`, payload exactly `{ actual_shipping_cost: 0, postage_source: null }`; a zero-row result is a conflict that stops the plan.
- UI: a marker-only clear success message has **no** "other line was cleared" sentence; a cost sibling plus a marker says "1 other line was cleared" (cost rows only).
- property test: after any `set` plan applied, no row has `postage_source === 'not_required'` (and no zero-cost `label_tag`).

### 7.5 Must stay green untouched
`billing-import`, `webhook-label-tags`, `ledger-paging`, `profit-journal`, `orderz-ledger-visibility`, `ui-button-states`, `backup-schema`, `forensic-engine`, `sales-engine`, `math-engine`; the whole PF drawer suite except the engine tests named in 4.5 and 5.5. Before editing, grep `tests/` for the failure-log wording `did not complete` to see whether the `error.code` tweak (1.1) is pinned anywhere.

---

## 8. Ordered micro-commits (branch `chore/label-cost-review-followups` from `main`; stage only listed files per commit; ledger and Master Reference are NOT in micro-commits)

| # | Commit | Files | Gate |
|---|---|---|---|
| 0 | Baseline only: `git checkout -b chore/label-cost-review-followups`; run `node scripts/xss-audit.js`, `npm test`, `npx eslint .`; record counts. Re-read `neogleamz-engine.js:2176-2230` and `profit-forensicz-module.js:100-116`, `:1773-1881`. | none | baseline recorded |
| 1 | `test(postage): follow-up coverage for audit trail, refresh wording, zero-cost protection, marker clear (failing)`: new tests of section 7; the two edited tests of 4.5 and 5.5. | `tests/order-postage-entry.test.js` | new tests fail for the right reasons |
| 2 | `fix(engine): protect any invoice-sourced row at any cost; clear zero-cost marker siblings` (items 3 and 4) | `assets/js/neogleamz-engine.js` | engine tests green |
| 3 | `fix(forensicz): log before-values on saved and partial label saves` (item 1, incl. the `error.code` log tweak) | `assets/js/profit-forensicz-module.js` | item-1 tests green |
| 4 | `fix(forensicz): say "may be out of date" when the ledger refresh fails; count only cost rows as cleared` (item 2 plus 5.4) | `assets/js/profit-forensicz-module.js` | item-2 and item-4 UI tests green |
| 5 | `docs: use current command names in design docs and scanner header` (item 5) | 3 docs + `scripts/xss-audit.js` | grep proof (section 6) |
| 6 | Validation swarm (xss-validator, test-lint-runner, test-guide-generator), then `/ship-it` | none | all clean or accepted |
| 7 | `/wind-down` after ship: Master Reference text and ledger (pull `main`, re-read the ledger first) | `tools/SK8Lytz_App_Master_Reference.md`, `tools/SK8Lytz_Bucket_List.md` | after ship |

Receipts after commits 2 to 5: test counts before/after, `xss-audit` before/after (no new findings), `git grep` proof that the only `postage_source` literals written by the entry block are still `'manual'`, `'not_required'`, `null`, and `git diff --stat` proving `supabase/` and `types/` are untouched.

---

## 9. Master Reference sync (at `/wind-down`; no schema change, so no `## Database Schemas` edit; no Mermaid edit)
Text only, in the label-cost writer/Tag Parsing notes: (a) the hand-entry box refuses any row whose source is `billing_csv`, `etsy_statement` or unrecognised, even at cost 0 (whole order); (b) saving a cost also clears zero-cost `not_required` / `label_tag` markers on sibling rows, and "No label was needed" clears zero-cost `label_tag` siblings; (c) saves that write rows log the before-values (ids, numbers, source keys) to the System Log, which is session-only; (d) the "refreshed" wording depends on the refresh result. Pull `main` and re-read the file before editing.

---

## 10. Rollback
- **Code:** `git revert` the branch's commits in reverse order (2, 3, 4, 5 are independent). The client is served from `main`; no function, schema or data to undo.
- **Data:** no new kind of data is written. The only behavioural data difference is item 4 (stale zero-cost markers removed on a later save); an unwanted removal is restored by saving "No label was needed" again on that order. Rows touched by a save are recoverable from the item-1 System Log line while the page stays open.

---

## 11. Risks and the riskiest step

| # | Risk | Mitigation |
|---|---|---|
| R1 (**riskiest**) | Item 4 changes the plan shape that three layers rely on (tests pinning `updates`, the commit loop, the module's "last update is the target" and cleared-count logic). A mistake could double-count postage or mislabel the success text. | Target-last invariant kept and re-asserted by the property test; marker clears are cost 0 / source NULL, so the commit validator and the "one row holds the cost" invariant are untouched; the `cleared` count is rewritten in the same effort; the two existing tests pinning the old shape are edited deliberately (5.5). Do item 4 in commit 2 with its tests, not mixed into the UI commits. |
| R2 | Item 3 locks an order that already has a zero-cost invoice-sourced row. | Unreachable via importer/webhook (4.1); optional read-only count below; recovery is reviewed SQL; reversible by one line. |
| R3 | Audit line leaks free text. | Token and allowlist filters (1.1), hygiene tests (7.1). |
| R4 | Audit line lost on reload. | Stated plainly; optional localStorage mirror (2.4); messages do not recommend reloading. |
| R5 | Changing `isProtected` disturbs the importer. | Importer has its own predicate (`:1981`), unchanged. |
| R6 | The comment edit in `scripts/xss-audit.js` trips a test reading the file. | Grep of tests found no reference; `npm test` is the gate anyway. |

**Optional read-only check (no changes, under the owner's single "proceed"):** count of `sales_ledger` rows with `postage_source in ('billing_csv','etsy_statement')` and a zero or NULL cost, expected 0 (last verified state: every row NULL). Not a deploy, not DDL.

---

## 12. OWNER CHECKLIST (plain English)

You run nothing. Claude does the work; you say yes at the points below.

**What this changes, in one breath:** four small clean-ups to the "Label cost" box in the ORDER X-RAY panel of PROFIT FORENSICZ, plus a wording fix in some old design notes. Nothing new appears on screen except more accurate messages.

**Database changes (SQL): none. Server function deploys: none. Your Shopify order intake is not touched.**

**What is different afterwards:**
1. When a save clears other lines on an order, or fails half-way, the old numbers of every changed line are written to the System Log (the terminal strip in the app), with line ids and dollar amounts only. The log is wiped if you reload the page, so after a "Part of the change was saved" message, read the System Log before reloading.
2. If the app cannot re-read the sales data after a conflict or half-way failure, the message now says the screen "may be out of date" and tells you to close the panel and open the order again, instead of claiming it was refreshed.
3. The box now refuses to change an order if any of its lines came from an invoice or statement, even when that line's cost shows $0.00 (it says "locked here"). Today's data cannot contain that case; this is a safety net.
4. When you save, a leftover $0.00 "no label needed" or old tag mark on another line of the same order is removed, so the order carries one clear record.
5. Old command names in design notes now match today's commands (`/idea-intake`, `/health-check`).

**You will be asked to say yes to:** (1) this plan (or change any answer in section 13); (2) the optional read-only count above; (3) the usual ship step, which merges to `main` and GitHub Pages publishes it.

**A few minutes of checking afterwards:** REVENUEZ, STATZ pane, open PROFIT FORENSICZ, click **Shipped with no label cost** under RED FLAGZ, open an order. In the **Label cost** box type a cost and press **Save label cost**: it should still say Saving... then Saved! with the same green message as before. On an order that already has a cost you still get the "Replace it?" question. Normal use looks identical; the changes show up in failure cases and in the System Log.

---

## 13. Owner questions (each with a proposed default; defaults are reversible assumptions, not decisions)

| # | Question | Default |
|---|---|---|
| Q1 | A line with an unrecognised source and a $0 cost: lock it (refuse the whole order) or let the box overwrite it? | **Lock it** (fail closed; lead decision 1 and 2). |
| Q2 | Keep before-values only in the System Log (cleared on reload), or also keep the last 20 lines in the browser (`localStorage`, no database change)? | **System Log only** (matches the earlier decision against a durable history); the mirror is a small add if wanted. |
| Q3 | When leftover markers are removed, mention it on screen? | **No** (it is in the log; the on-screen sentence stays about cleared costs). |
| Q4 | Log the before-value of the line that receives the new cost too, not just the cleared lines? | **Yes** (needed to put the order fully back). |
| Q5 | In the rare case "same cost already saved by hand, but a stale marker sits on another line", saving rewrites the same amount and removes the marker without a "Replace it?" question. OK? | **Yes.** |

(No CLAUDE.md question: the on-disk file is already clean and no change is planned. `slash-command-dedup.md` and "(formerly ...)" notes are left as the rename record.)

---

## 14. Files Touched

- assets/js/neogleamz-engine.js (items 3 and 4: `isProtected` `:2191`; marker-clear plus `noop` / `needsConfirm` logic `:2206-2229`; inside the existing ORDER POSTAGE ENTRY sentinel block only)
- assets/js/profit-forensicz-module.js (item 1: `logLabelBeforeValues` plus the call in `run` `:1853-1861`, `error.code` tweak `:1801-1803`; item 2: `LABEL_MSG` additions `:100-116`, refresh result capture `:1873-1875`, wording branch `:1792-1795`; item 4: `cleared` count `:1779`)
- tests/order-postage-entry.test.js (new tests; edit the tests at `:170-174` and `:189-205`)
- docs/architecture/command-center-expansion-vision.md (lines 35, 283)
- docs/architecture/nomenclature-audit-engine.md (lines 53, 107)
- docs/architecture/statz-profit-forensicz.md (line 3)
- scripts/xss-audit.js (header comment, line 5)
- tools/SK8Lytz_App_Master_Reference.md (text sync at `/wind-down` only; not in micro-commits)
- tools/SK8Lytz_Bucket_List.md (ledger sync at `/wind-down` only; pull `main` and re-read first)

**Verified, not edited:** supabase/functions/shopify-webhook/index.ts (no deploy), supabase/migrations (no new file), types/types.ts, index.html (no markup, CSS or Mermaid change), assets/js/system-event-delegator.js (no new token), assets/js/sales-module.js, assets/js/system-tools-module.js (importer unchanged), docs/plans/chore-label-cost-review-followups.md (intake plan), `.env*`, `.git/hooks`.
