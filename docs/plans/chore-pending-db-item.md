# Plan: Refuse deleting a recipe that has sales history (`chore/pending-db-item`)

## Batch 1 of 1: database rule, honest delete screen, tests, docs

Batch 1 of 1 means this is the only batch and finishing it closes the task. There is no linked baseline plan. The cause and the owner's decision come from the explore-mapper (a read-only research agent) and the owner's click on 2026-12-27. Short form of the structure used in [fix-refund-amount-sync.md](fix-refund-amount-sync.md) (read-only, not edited).

Only read-only queries were run while planning (Supabase MCP `SELECT` and catalog queries). Nothing was applied, deployed or written. No customer data appears in this file.

Plain-English labels used here: "Recipe" is one row of `full_landed_costs` (the table behind MAKERZ → BOM; every recipe has a unique id column `item_uuid`). "Sales link" is the column `sales_ledger.recipe_item_uuid`, which points each sales row at its recipe. "Refused delete" means the database says no to a delete because other rows still point at the row. "Cascade" means deleting the recipe automatically deletes the rows that point at it. "Mutex" is the project's button lock, `window.executeWithButtonAction`, which disables a button while its save runs and shows its progress and result. "Zero-refresh" means the screen updates itself after a change, with no page reload.

## Goal
1. **Database:** a recipe that has sales history can no longer be deleted. The sales link changes from "delete the sales rows too" to "refuse". Every other link keeps cascading.
2. **Screen:** deleting such a recipe in MAKERZ → BOM now shows a clear fixed message and keeps the confirm window open. It also fixes an existing bug: today a failed delete shows a success label and closes the window, because the error is swallowed.
3. **Tests and docs:** pin both behaviours with tests (seen red first) and record the delete rules in the Master Reference.

**Acceptance bar:** the new tests are seen red and then green; after the migration is applied the sales link reads "ON DELETE RESTRICT" in the live catalog, the other ten links still read CASCADE, and row counts and row-security settings are unchanged; the screen shows the fixed message on a refused delete and the modal stays open; a delete of a recipe without sales still works and the lists refresh without a reload.

## Type
`[Type: backend, ui, bug]`.
- **Backend kit:** the database is the guard (explicit foreign key, no front-end guessing); live schema read first; additive, idempotent migration with a self-check and a rollback file; Master Reference `## Database Schemas` updated.
- **UI kit:** 4-state behaviour, mutex labels, fixed text only (database error text is never shown), zero-refresh, Close-button rule reviewed.
- **Bug kit:** the failed-delete-shows-success defect gets a regression test seen red first.

## Owner decision (clicked 2026-12-27)
When a recipe with sales history is deleted from MAKERZ → BOM, the database **refuses** the delete and the screen shows a clear message. Only the sales-history link changes. All other links keep cascading: recipe lines, aliases, SOPs, work orders, labels, print queue, inventory logs.

## Live facts (read-only, 2026-12-27)
- `full_landed_costs` (website table) has exactly 11 foreign keys pointing at its `item_uuid`, all `ON DELETE CASCADE`, `ON UPDATE NO ACTION`, not deferrable, validated: `fk_sl_recipe` (from `sales_ledger`, the one to change), `fk_sa_recipe`, `fk_pack_sop_recipe`, `fk_recipes_product`, `fk_recipes_filament`, `fk_wo_product`, `fk_label_product`, `fk_prod_sop_product`, `fk_pq_part`, `fk_inv_consumption_item`, `fk_inv_adj_item`. (So "the other 10" are those ten besides `fk_sl_recipe`.)
- Current definition of `fk_sl_recipe`: `FOREIGN KEY (recipe_item_uuid) REFERENCES full_landed_costs(item_uuid) ON DELETE CASCADE`, match type simple, not deferrable, validated. The column `recipe_item_uuid` is nullable.
- `sales_ledger` has 94 rows; 13 distinct recipes are referenced. Row security is on for both tables.
- No foreign key points at `sales_ledger`, and no foreign key points at any of the ten cascading child tables, so a refused delete has no deeper chain to worry about. Neither table has a non-internal trigger.
- Only the in-app **Delete Recipe** action deletes `full_landed_costs` rows in `assets/js`. Three manual command-line scripts also do (see "Manual scripts" below). No edge function or SQL file deletes them. The backup restore is upsert-only, so it is not affected.

## Global Constraints
- **Scope (CLAUDE.md § Scope):** website objects only. `sales_ledger` and `full_landed_costs` are website tables (one constraint on `sales_ledger` is changed; `full_landed_costs` is not altered). `bom-module.js`, `index.html` (not edited) and the delegator (not edited) are website files. No SK8Lytz phone-app table, rule, routine, right, edge function, scheduled job or limit is touched or logged. **This batch does not touch the sign-up path**, so no "also affects SK8Lytz phone-app sign-ups" line is needed.
- Vanilla JS only: `const`/`let`, no `var` in new code, no new npm package, no CDN library. Web Bluetooth untouched.
- Flexbox only: no markup or style layout is added; the existing confirm modal is reused. No `position:absolute` hack, no negative margin.
- Tap zones: unchanged (existing 100px-wide Confirm and Cancel buttons are not resized; the new message appears in the modal's text line, not in the button).
- **XSS:** the refusal message is a fixed string set with `textContent`; the button error label goes through the wrapper's existing `window.safeHTML` call with a fixed string. Database error text (message, details, hint) is **never** displayed or put in the DOM; it is only reduced to a code check. No `innerHTML` with dynamic data, no ternary fallback, no inline handler. `node scripts/xss-audit.js` must show no new finding.
- **4-state UX:** Loading (button shows `PROCESSING...` while the delete runs, button locked), Error (fixed message, modal stays open, button error state, then the button resets so the user can retry or press Cancel), Empty (no recipe selected: the delete action does nothing, as today), Success (modal closes, lists refresh).
- **UI mutex:** the confirm button keeps `window.executeWithButtonAction('recipeModalConfirmBtn', 'PROCESSING...', '✅ DONE!', ...)`. This task's fix is to let the error reach it, so the error state is real. Labels on this existing modal button stay as they are (`PROCESSING...`, `✅ DONE!`); they are not renamed to Save → Saving... → Saved! because the button is a shared Create/Delete confirm and the rename is cosmetic (below threshold).
- **Zero-refresh:** on success the existing calls stay: `populateDropdowns()` and `window.renderProductList()` (plus the cleared product pane). On refusal nothing changes in memory or on screen except the message, so nothing needs re-rendering.
- **Close button rule:** the modal's secondary button is labelled "Cancel" today (a confirm dialog, not an X-style close). It is not changed here; no "X", "✕" or "&times;" is added.
- **RLS implications:** none. Row security and every rule on both tables are unchanged (the migration self-check proves it). A foreign-key refusal is enforced by the database for every delete.
- Secrets: no `.env` file is opened.
- Anti-hallucination: the only place that deletes a recipe in the UI is `executeDeleteCurrentProduct` (`assets/js/bom-module.js` lines 612-628), reached via the Delete Recipe button (`index.html:2057`, token `click_showRecipeModal_delete`, delegator `system-event-delegator.js:327-329`), the confirm modal (`index.html:4376-4386`, confirm token `click_submitRecipeModal`, delegator `:908-910`) and `submitRecipeModal` (`bom-module.js:551-561`).

## The existing bug (evidence)
- `executeDeleteCurrentProduct` (lines 612-628) deletes the recipe at lines 618-619, rethrows a copy of the error at line 620 (dropping the error code), then its own `catch` at lines 626-627 only logs and **does not rethrow**.
- `submitRecipeModal` (lines 551-561) therefore believes the delete worked: it runs line 559 (hides the modal) and `executeWithButtonAction` (`system-app-core.js` lines 451-508) shows `✅ DONE!`.
- The wrapper already does the right thing when an error reaches it: it shows `❌ ERROR: <message>` (lines 491-498) and rethrows (line 498).
- So with the new database rule and no JS fix, the owner would press Delete, see "DONE", and the recipe would silently stay in the database while disappearing from the list in memory. That is why the UI part is part of this task, not optional.

## Options

### Option set 1: RESTRICT or NO ACTION (Owner question 1)
| | RESTRICT | NO ACTION |
|---|---|---|
| Behaviour | Refuses at once, before any cascade work | Refuses at the end of the statement |
| Same error code (23503) | yes | yes |
| Differs only if the constraint is deferrable | never (RESTRICT cannot be deferred) | would allow a later deferral to change behaviour |
| Says what we mean | yes, spelled out as "RESTRICT" | looks like the default |
| **Decision** | **Recommended**: states the owner's intent explicitly and cannot be loosened by a later `DEFERRABLE` change | Works identically today |

`ON UPDATE` stays `NO ACTION` (unchanged; recipe ids are never updated).

### Option set 2: check for sales before trying the delete (Owner question 2)
| | (a) No pre-check, rely on the database refusal | (b) Pre-check: count the recipe's sales rows when the delete window opens |
|---|---|---|
| Extra database read | none | one read of `sales_ledger` per opened window |
| Race safety | the database is always right | a sale could arrive between check and click, so the database rule is still needed |
| Message timing | after Confirm | before Confirm |
| Code size | small | adds a second path to test |
| **Decision** | **Recommended**: one rule, one place; the message is clear and the window stays open | Alternative |

### Manual scripts (item 5 of the request)
`scripts/merge-phantoms.mjs` (line 70), `scripts/fix-orphan-recipes.mjs` (line 55) and `scripts/fix-inventory-mapping.mjs` (line 58) delete cost rows by id and never check the result, so for a recipe with sales history they will quietly delete nothing. **Decision: note only.** They are one-off owner tools, are not part of the app, and the old behaviour (silently deleting sales history) was the hazard being removed. The Master Reference note (below) tells future readers. A one-line "report the error" guard in each is available if the owner prefers (Owner question 4); it is not planned by default. Below threshold, no task.

## What changes, by file

### `supabase/migrations/<timestamp>_sales_link_refuse_recipe_delete.sql` (new; the timestamp is fixed when the file is written, after the latest local migration `20261227120000`)
One transaction, same pattern as `20261226100000_real_fees_and_refunded_tax.sql`:
1. Header comment: plan path, rollback path, apply command, scope, "additive and safe for the old code" explanation (see Production Changes for the honest wrinkle), and the verify queries.
2. `BEGIN;` then `SET LOCAL lock_timeout = '5s'` so the migration fails fast and cleanly instead of queueing behind a long-running transaction. The exclusive lock itself is brief: 94 rows to re-check.
3. **Before-record** `DO` block, stored in transaction-local settings: row counts of `sales_ledger` and `full_landed_costs`; a fingerprint (md5) of the definition, name and table of **every foreign key in `public` except `fk_sl_recipe`**; a fingerprint of every rule in `pg_policies` for `public`; the row-security setting of every `public` table; the table-rights list of every `public` relation; the routine-rights list.
4. `ALTER TABLE public.sales_ledger DROP CONSTRAINT IF EXISTS fk_sl_recipe;` then `ADD CONSTRAINT fk_sl_recipe FOREIGN KEY (recipe_item_uuid) REFERENCES public.full_landed_costs (item_uuid) ON DELETE RESTRICT ON UPDATE NO ACTION;` (same name; default match type simple, not deferrable, validated at creation). Idempotent: re-running leaves the same result.
5. `COMMENT ON CONSTRAINT` explaining: refuses deleting a recipe with sales history (owner decision 2026-12-27).
6. **Self-check** `DO` block (any surprise raises and cancels the whole transaction):
7. **Also fix Create Recipe and the post-delete part-list saves** (same file, same bug class: errors are swallowed so a failed save shows success, and part-list saves after a delete do not check for errors)? Default: **yes** — same fixed-message pattern, test-first; adds about 2 test cases.
   - (a) exactly one constraint named `fk_sl_recipe` on `sales_ledger`, kind foreign key, on column `recipe_item_uuid`, pointing at `full_landed_costs(item_uuid)`, `confdeltype = 'r'` (restrict), `confupdtype = 'a'` (no action), match simple, not deferrable, validated.
   - (b) the other ten foreign keys into `full_landed_costs` still exist and still have delete rule cascade (count = 10, all `'c'`); the fingerprint of all foreign keys except `fk_sl_recipe` equals the before-record.
   - (c) `sales_ledger` and `full_landed_costs` row counts equal the before-record (94 now).
   - (d) rules, row-security settings, table rights and routine rights equal the before-record.
   - (e) **Behaviour proof** (Owner question 3, default yes): pick one recipe that has sales rows and try to delete it inside a sub-block that expects the foreign-key refusal (`foreign_key_violation`) and swallows only that; if the delete unexpectedly succeeds the block raises an ordinary error, which is not swallowed, so the whole transaction (including any cascade) is rolled back. After the sub-block, the row counts are re-checked against the before-record.
7. `COMMIT;`. No `NOTIFY pgrst` (no column or table was added or changed; the API's schema picture does not change).

### `docs/plans/chore-pending-db-item_ROLLBACK.sql` (new)
Same shape: `BEGIN`, `SET LOCAL lock_timeout`, drop `fk_sl_recipe` if it exists, re-add it with `ON DELETE CASCADE ON UPDATE NO ACTION` (exactly the old definition above), a small self-check that it reads cascade and the row counts are unchanged, `COMMIT`. Safe to run any time; it moves no data.

### `assets/js/bom-module.js`
Lines 551-561 (`submitRecipeModal`) and 612-628 (`executeDeleteCurrentProduct`) only. No other function changes.
- **New fixed texts** (constants near the modal code, named for what they say): a "has sales history" message, **"This recipe has sales history and can't be deleted."**, and a generic one, **"Could not delete the recipe. Try again."**
- **New small mapper** (exposed on `window` so tests can call it): takes a Supabase error object (or nothing) and returns the matching fixed text. Rule: error code `23503` (foreign-key refusal; compared as a string) gives the sales-history text, because `fk_sl_recipe` is the only refusing link on this delete (checked live, above); every other error or missing code gives the generic text. It never returns the error's own message, details or hint.
- **`executeDeleteCurrentProduct`:** keep the early return when no recipe is selected, the log line and the UUID lookup. A missing UUID now throws the generic text instead of a raw string. After the delete call, `if (error)` throws an error object that carries only the fixed text from the mapper (named so `submitRecipeModal` can recognise it as the screen-safe kind); the raw error is logged once with `sysLog` as a code plus the fixed text (never the raw message into the page). The `try/catch` that swallowed the error is removed for the **database step** so the error propagates. The in-memory clean-up and screen refresh that follow a **successful** delete (removing the recipe from the lists, from other recipes' part lists and from the UUID maps, then `populateDropdowns` and `renderProductList`) stay as today but are wrapped so that a fault there is logged and does **not** turn an already-completed delete into an error message.
- **`submitRecipeModal`:** the modal is hidden only after the delete has succeeded (the existing line, which now really is reached only on success). The call to `executeWithButtonAction` is wrapped in a `try/catch` that runs after the wrapper has already shown the error state on the button: it writes the fixed message into the modal's text line (`#recipeModalText`) with `textContent` and red text (so the message is readable, not squeezed into a 100px button), logs once, and leaves the modal open. This catch also prevents an "unhandled promise" log line, since the click handler does not await. A non-recognised error shows the generic text.
- **`showRecipeModal`** (lines 515-550): when the window opens, the text line's colour is reset to the normal text colour so a previous error does not stick. The existing reset of the confirm button's stale timers is kept. (This is a one-line addition inside the same modal code; it does not move or add any element.)
- **Create path (owner question 7):** success behaviour unchanged; both inserts are now checked, a failure shows a fixed message and keeps the window open, and a half-made master row is removed so a retry cannot leave a duplicate.
- No pre-check (Option 2a unless the owner chooses (b); if (b), add one count read to `showRecipeModal('delete')` with the same fixed text and a disabled Confirm).

### `tests/bom-recipe-delete.test.js` (new; jsdom) and static migration checks
See "Test plan".

### `tools/SK8Lytz_App_Master_Reference.md` (separate `chore(ledger)` commit, after the migration is applied and verified)
- `## Database Schemas`:
  - `full_landed_costs` entry (line 568): add `item_uuid` (uuid, NOT NULL, UNIQUE, default `gen_random_uuid()`; the id every recipe link points at).
  - `sales_ledger` entry: add `recipe_item_uuid` (uuid, nullable; FK `fk_sl_recipe` → `full_landed_costs(item_uuid)`).
  - New **recipe delete rules** line: deleting a recipe from `full_landed_costs` is **refused** while any `sales_ledger` row points at it (`fk_sl_recipe`, `ON DELETE RESTRICT`, since 2026-12-27; error code 23503; the screen shows the fixed message); it **cascades** to `storefront_aliases` (`fk_sa_recipe`), `pack_ship_sops` (`fk_pack_sop_recipe`), `product_recipes` (`fk_recipes_product`, `fk_recipes_filament`), `work_orders` (`fk_wo_product`), `label_designs` (`fk_label_product`), `production_sops` (`fk_prod_sop_product`), `print_queue` (`fk_pq_part`, already documented at line 574), `inventory_consumption` (`fk_inv_consumption_item`), `inventory_adjustments_log` (`fk_inv_adj_item`). `ON UPDATE` is `NO ACTION` everywhere.
  - A note that the three manual cost-row scripts now quietly delete nothing for recipes with sales history.
- **Mermaid blueprint** (lines 68-78, MAKERZ RECIPEZ branch; see UI Topology).
- **Line 717 wording fix** (`recipeActionModal` bullet): it also drives **Delete Recipe**: the confirm window (Cancel / Confirm); a recipe with sales history is refused and the window stays open with the fixed message.
- Out of this task's scope: the webhook version wording drift elsewhere in the file (below threshold, not edited).

## Files Touched
For `/bucketlist` batching (the two build groups use disjoint files):
- tests/bom-recipe-delete.test.js (new)
- assets/js/bom-module.js
- supabase/migrations/<timestamp>_sales_link_refuse_recipe_delete.sql (new)
- docs/plans/chore-pending-db-item_ROLLBACK.sql (new)
- tools/SK8Lytz_App_Master_Reference.md (separate `chore(ledger)` commit)
- docs/plans/chore-pending-db-item.md (this plan)

Not touched: `index.html`, `assets/js/system-event-delegator.js`, `assets/js/system-app-core.js` (read only; the wrapper already rethrows), `scripts/*` (Owner question 4 default), `tests/csp-policy.test.js` (no script tag changes), any other test, `jest.config.js`, `eslint.config.mjs`. If a builder finds one must change, it stops and reports.

Throwaway files (gitignored `scratch/`, never committed): before and after catalog exports.

## Test plan (red first)

### `tests/bom-recipe-delete.test.js` (default jsdom; no network; synthetic data only)
Loader pattern of [channel-fee-panel.test.js](../../tests/channel-fee-panel.test.js): the real `assets/js/bom-module.js` loaded into jsdom, the confirm-modal markup cut from the real `index.html`, a mocked `supabaseClient` on `window`, and a mutex stand-in that behaves like the real wrapper (disables the button, shows the loading label, on success the success label, on error the error label, then **rethrows**). A separate source pin confirms the real wrapper in `system-app-core.js` still rethrows in its error branch, since the fix depends on it. Globals the module expects (`productsDB`, `laborDB`, `pricingDB`, `isSubassemblyDB`, `currentProduct`, `window.uuidMap`, `window.uuidToNameMap`, `sysLog`, `populateDropdowns`, `renderProductList`) are set up per test. If the module cannot be loaded standalone, the builder stops and reports instead of editing the loader pattern.

**Red first:** against today's code the refusal cases below fail (modal hidden, success label, no message), so the whole refusal group is shown red before any edit to `bom-module.js`.

Cases:
1. **Refused delete (code 23503):** the mocked delete returns an error with code `23503` and a long raw message naming the constraint and table. Expect: the button's label is the error state containing the fixed sales-history text and never `✅ DONE!`; the modal is still displayed; `#recipeModalText` shows the fixed sales-history text; the raw message text appears **nowhere** in the document; the recipe is still in `productsDB`, `laborDB`, `pricingDB`, `isSubassemblyDB` and both UUID maps; `currentProduct` is unchanged; no `product_recipes` update was sent; `renderProductList` and `populateDropdowns` were not called; `submitRecipeModal` resolves (no unhandled rejection).
2. **Generic database error** (code `42501`, `500`, or no code, with an obviously secret-looking message): generic fixed text; same "modal open, nothing removed" expectations; the secret text appears nowhere in the document.
3. **Thrown failure** (the mocked call rejects, as a network failure would): generic fixed text, modal open.
4. **Missing UUID** (recipe not in the UUID map): generic fixed text, no database call made, modal open.
5. **Success path unchanged:** the delete is sent to `full_landed_costs` filtered on `item_uuid` with the right UUID; the recipe is removed from all four lists and both maps; other recipes' part lists that referenced it are cleaned and saved (one `product_recipes` update per affected recipe); `currentProduct` becomes null; `populateDropdowns` and `renderProductList` are called; the button shows `✅ DONE!`; the modal is hidden.
6. **Clean-up fault after a real delete:** the database delete succeeds but `populateDropdowns` throws: the user still sees the success state and the modal closes (the delete really happened); the fault is logged.
7. **Retry after refusal:** after case 1, opening the delete window again clears the old message and red colour; once the 1-second reset runs (fake timers) the button is enabled again with its original label; a second confirm with a mocked success now removes the recipe.
8. **Double-click:** a second confirm while the first is running sends only one delete (mutex).
9. **Create mode unchanged:** `recipeModalMode = 'create'` with a name still calls the create function and hides the modal (guards against collateral damage); create's failures now surface a fixed message (owner question 7).
10. **Mapper:** `23503` (string) gives sales-history text; numeric `23503`, `null`, `undefined`, `{}` and `{code:'23505'}` handle as specified (numeric `23503` is treated like the string; the rest are generic); the function never returns any part of the error's message.
11. **Source pins:** the changed delete code assigns the message with `textContent`, uses no `innerHTML` for it, and contains no `new Error(error.message)` for the database error.

### Migration and rollback static checks (same test file or a sibling `tests/` file named by the builder)
The migration is found by file-name pattern `*_sales_link_refuse_recipe_delete.sql`. Red first (file does not exist). Checks: begins with `BEGIN` and ends with `COMMIT`; contains `DROP CONSTRAINT IF EXISTS fk_sl_recipe` and `ADD CONSTRAINT fk_sl_recipe` with `ON DELETE RESTRICT` and `ON UPDATE NO ACTION`; touches only the table `public.sales_ledger` in `ALTER TABLE` statements; contains no `CREATE POLICY`, `DROP POLICY`, `GRANT`, `REVOKE`, `ALTER ... COLUMN`, `DROP TABLE`, `TRUNCATE`, `NOTIFY`, `db push`; the only data statement is the behaviour-proof delete inside the expected-refusal block (if Owner question 3 is "no" the file has no data statement at all); has a self-check block with `RAISE EXCEPTION`; mentions each of the ten cascading constraint names in its check; rollback file contains `ON DELETE CASCADE`, `DROP CONSTRAINT IF EXISTS fk_sl_recipe` and the same transaction wrapper.

**Verify (green) commands:** `npx jest tests/bom-recipe-delete.test.js`; `npx jest tests/csp-policy.test.js tests/claude-config.test.js` (unchanged, still pass); `npm test` (current total plus the new cases, no other test touched); `npx eslint .` (0 errors, 0 warnings); `node scripts/xss-audit.js` (no new finding); `git diff -- assets/js/bom-module.js` read line by line: only the two functions, `showRecipeModal`'s text-colour reset and the new constants and mapper.

## Order of work (how /bucketlist should run the batch)
1. **Tests agent first** (`tests/bom-recipe-delete.test.js`): write the failing tests and show them red.
2. **Then, in parallel with disjoint files:** (a) UI builder (`assets/js/bom-module.js` only); (b) migration author (migration file and rollback file only; not applied yet; a database-rule file, so use the `opus` implementer for it per the escalation rule for row-rule files).
3. Validation swarm (XSS validator, test and lint runner, test guide generator).
4. **Apply the migration** (below), verify with read-only queries.
5. **Only then commit** the code (tests, `bom-module.js`, migration file, rollback file) in one batch commit, and the plan file (the migration naming the constraint is fine because it is already applied).
6. Docs `chore(ledger)` commit; run the close gate.

## Implementation steps (per file, with verify commands)
1. **Tests:** write `tests/bom-recipe-delete.test.js` (and the static migration checks). Verify RED: `npx jest tests/bom-recipe-delete.test.js` (refusal group and static checks fail; success-path and mapper-independent cases may pass).
2. **`assets/js/bom-module.js`:** constants, mapper, `executeDeleteCurrentProduct`, `submitRecipeModal`, `showRecipeModal` colour reset. Verify GREEN: `npx jest tests/bom-recipe-delete.test.js`; then `git diff -- assets/js/bom-module.js`.
3. **Migration and rollback files:** write them. Verify by reading only: static checks go green; the proof delete is inside the expected-refusal block; the rollback file restores exactly the definition captured in "Live facts".
4. **Whole-suite gates:** `npm test`, `npx eslint .`, `node scripts/xss-audit.js`.
5. **Pre-apply checks (read-only, Claude):** re-run the constraint query (still 11 cascade links, `fk_sl_recipe` still cascade), take a catalog export of all foreign keys into `scratch/` (before-snapshot), confirm row counts (94 sales rows).
6. **Apply (Claude, after validation, under the owner's single "proceed"):** `npx supabase db query --linked -f supabase/migrations/<timestamp>_sales_link_refuse_recipe_delete.sql`. Expected: no error. If the self-check raises, the whole transaction is cancelled and nothing changes; report and stop.
7. **Verify (read-only, Claude):** see the verify queries in "Production Changes".
8. **Your turn (owner clicks, local app, logged in):** see the testing guide. Because deleting a recipe for real is a **production data write**, the guide uses a **throwaway recipe with no sales** for the success path and a recipe **with** sales for the refusal path (the refusal deletes nothing).
9. **Docs and close gate:** Master Reference edits in a separate `chore(ledger)` commit; resolve this task's follow-up tokens; run `node scripts/followup-audit.js --closing chore-pending-db-item`.

## Production Changes (owner approval)
Your single "proceed" approves every line below; nothing asks again.
- **SQL (one rule change, no row of data is changed or removed):** `supabase/migrations/<timestamp>_sales_link_refuse_recipe_delete.sql`, applied during `/bucketlist` after validation with `npx supabase db query --linked -f <file>`. In plain English: on the website table `sales_ledger`, the link from each sale to its recipe is changed from "deleting the recipe also deletes its sales rows" to "deleting a recipe that has sales is refused". Same name (`fk_sl_recipe`), done in one transaction, with a self-check that confirms the new rule, that the other ten links still cascade, that no row count, row-security setting or access right moved, and (Owner question 3) a built-in proof that a delete of a recipe with sales really is refused (rolled back automatically if it is not). The table is locked for a moment (94 rows to re-check; the file stops itself after 5 seconds rather than waiting behind a long operation). No `NOTIFY pgrst` (no column or table added). Verified afterwards with read-only queries. Never `supabase db push`. *Rollback:* `docs/plans/chore-pending-db-item_ROLLBACK.sql` (puts "cascade" back; moves no data).
- **Safe for the old code?** Data-wise yes: the only effect is that a delete which used to wipe sales history is now refused. One honest wrinkle: until this branch ships, the live site still has the old screen bug, so a delete of a recipe with sales on the live site would show "DONE" while the database refuses. Nothing is lost; the recipe just reappears after a reload. Please do not delete recipes with sales between the SQL step and `/ship-it`.
- **Production data writes:** None. (The built-in proof delete is refused by design, and if it were not refused the whole transaction cancels itself, so no row is ever removed.)
- **Edge function deploys:** None.
- **Owner's FULL SQL BACKUP (optional, Owner question 5):** not needed (no data changes; rollback file ready).
- **Read-only items:** the catalog queries and browser checks. No environment file is opened by Claude.
- **Listed so nothing surprises you (not production changes):** the code commit on the branch (tests, `bom-module.js`, migration, rollback) and the docs commit; both merge only through `/ship-it`.

**Verify after applying (read-only; expectations):**
- `fk_sl_recipe`: delete rule restrict (`r`), update rule no action (`a`), not deferrable, validated.
- The other ten links into `full_landed_costs`: all cascade, same definitions as the before-snapshot.
- `sales_ledger` still 94 rows; `full_landed_costs` row count equals the before-snapshot; rules and row-security flags unchanged from the before-snapshot.

## UI Topology
Required by CLAUDE.md § Core safety protocols (the behaviour of an existing modal changes and the blueprint is missing these nodes). No element is added, removed or moved in `index.html`. Master Reference Mermaid edits (docs commit), under `MK_Builder` (line 72 area):
- Add `MK_Builder --> RecipeDeleteBtn[Delete Recipe Action<br>Btn: Delete Recipe]`.
- Add `RecipeDeleteBtn --> RecipeDeleteConfirm[Confirm Delete Modal<br>DOM: recipeActionModal<br>Btns: Cancel / Confirm]` and a note edge `RecipeDeleteConfirm -.-> RecipeDeleteRefused[Refused: recipe has sales history<br>fixed message, modal stays open]`.
- Keep the existing `RecipeModal` node for **+ CREATE** (same `recipeActionModal`).
The builder verifies the exact node ids against the live blueprint before editing, and the diagram must still render (the repo's Mermaid check, if any, stays green).

## Database Changes
- **Schema:** none added or removed. One existing constraint on the website table `public.sales_ledger` (`fk_sl_recipe`) is dropped and re-added with the delete rule changed from CASCADE to RESTRICT. No table, column, index, policy or grant changes; no new table, so no new RLS work. `full_landed_costs` and the other ten links are untouched.
- **Data:** none changed.
- **SK8Lytz phone-app objects:** none touched. Website objects: `sales_ledger` (constraint changed), `full_landed_costs` (referenced only).
- **Rollback SQL path:** `docs/plans/chore-pending-db-item_ROLLBACK.sql`.
- **Master Reference `## Database Schemas` update (required, docs commit):** the items listed under "What changes, by file".

## Numbers that move
None. No profit, revenue or stock number changes; no ledger row is edited.

## Review Focus
1. **The migration's self-check must prove the other ten links, row counts and row-security settings are unchanged**, and the proof delete must be impossible to leave committed (an unexpected success must cancel the whole transaction).
2. **Error must reach the button and the modal must stay open on refusal**: the test must fail against today's code, and the swallowed-error `catch` must be gone for the database step only (not for the post-delete clean-up).
3. **Never show database text:** the refused message and the generic message are fixed strings; confirm no raw message, detail or hint can reach the page (button label, modal text or log shown on screen).
4. **Mapping 23503 to "has sales history"** is correct today because `fk_sl_recipe` is the only refusing link; if another refusing link is ever added to this delete, the mapper must be refined (check the constraint name in the error).
5. **Retry and double-click:** after a refusal the modal text colour resets on re-open, the button re-enables after the 1-second reset, and a second click while running sends only one delete.

## Owner questions
1. **RESTRICT or NO ACTION for the sales link?** RESTRICT is explicit and cannot be changed by a later deferral; both refuse with the same error. **Default: RESTRICT.**
2. **Check for sales before the delete is tried (a message before you press Confirm)?** (a) No, the database refusal is the single rule and the window stays open with the message. (b) Yes, one extra read when the delete window opens. **Default: (a).**
3. **Include the built-in proof inside the SQL file (it tries to delete one recipe that has sales, expects the refusal, and cancels everything if it is not refused)?** It proves the rule really works the moment it is applied. **Default: yes.**
4. **Manual cost-row scripts** (`merge-phantoms`, `fix-orphan-recipes`, `fix-inventory-mapping`): note in the Master Reference only, or add a one-line "report the error" guard to each? **Default: note only.**
5. **Take a FULL SQL BACKUP first?** Nothing in the data changes and a rollback file is ready. **Default: no, skip it.**
6. **Docs:** record the delete rules, the new columns, the blueprint nodes and the line 717 wording in the Master Reference after the SQL is applied. **Default: yes.**

## Out-of-scope findings
Threshold applied (website scope; a real bug a user can hit, or Medium-or-higher security).
- Create Recipe has the same defect as Delete had: a failed save shows a success label and closes the window [Files: assets/js/bom-module.js] → ✅ Fixed (this batch's code commit, owner question 7)
- After a recipe delete, the clean-up that saves other recipes' part lists does not check for save errors, so a failed save leaves a stale part reference [Files: assets/js/bom-module.js] → ✅ Fixed (this batch's code commit, owner question 7)
- N minor items below threshold (button label wording, "Cancel" wording on the confirm modal, documentation wording drift and similar): not listed. → 🚫 No task: below threshold

## Follow-ups
Found while building and testing this batch.
- Create with an empty or duplicate name still closes the window with a success label without creating anything (existing early return, no data loss) → 🚫 No task: below threshold
- A few other recipe helpers log the database message to the system log or do not check their insert results (outside the changed functions) → 🚫 No task: below threshold
- The three manual clean-up scripts will quietly skip recipes that have sales history (owner question 4: note only) → 🚫 No task: by design
- The refusal text is long for the small confirm button; the full message is shown in the window body → 🚫 No task: below threshold

## Batch 1 evidence
- Tests red first: 38 failed / 11 passed of 49 (the first failure was the existing bug: the delete showed a success label); after the fix 49/49; whole suite 65 suites, 3303/3303; ESLint 0; XSS scanner unchanged.
- Migration applied 2026-12-27 with `npx supabase db query --linked -f` (self-check and built-in refused-delete proof passed): `fk_sl_recipe` is now ON DELETE RESTRICT, ON UPDATE NO ACTION, validated; the other ten links still cascade; sales_ledger 94 rows and full_landed_costs 340 rows unchanged.
- Owner local check: deleting a recipe that has sales showed "This recipe has sales history and can't be deleted.", the window stayed open, and the recipe remained after reload (row counts unchanged).
