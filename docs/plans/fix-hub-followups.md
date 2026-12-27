# Plan: Hub Follow-ups (`fix/hub-followups`, base `main`)

Written 2026-12-26 by the implementation planner. No linked plan existed, so this is the task's first plan (no `-pass` suffix). It builds on three read-only baselines that were not edited: [fix-hub-bug-fixes.md](fix-hub-bug-fixes.md), [fix-hub-bug-fixes-pass1.md](fix-hub-bug-fixes-pass1.md) and [fix-hub-bug-fixes-pass2.md](fix-hub-bug-fixes-pass2.md) (item H there was built and then undone).

While planning, only files were read and **only read-only database queries were run**. No `.env` file was read.

**Public-repository note.** This file is committed to a public repository. One further hardening item (Batch 2) is **not fixed yet**, so it is described here only by category ("details withheld until fixed"). Every specific is in gitignored private notes under `scratch/` (`hub-followups-private.md`, `hub-followups-private-addendum.md`, `hub-followups-scout.md`, `hub-followups-map.md`, `hub-followups-plan-full-private.md`). The owner can read them there.

## Goal
Three leftovers from the Hub Bug Fixes review, in plain English:

| # | Plain-English problem | Fix in one line | Batch |
|---|---|---|---|
| 1 | A MAKERZ work order selected on screen can keep an older copy after a live update from another signed-in session, so a later save could drop the other session's newer fields. A first fix was undone because it could overwrite the user's own quick step clicks that had not come back from the server yet. | When the selected order's list entry updates, **merge** the incoming copy into the selected copy (newest change per step wins), and make the quick step saves read the latest saved step block and change only their own steps before writing. | Batch 1 of 2 |
| 2 | Hardening item (Medium, details withheld until fixed). | Tighten how stored rich text is sanitized, using a separate stricter sanitizer; the shared sanitizer used by about 300 app templates stays as it is. | Batch 1 of 2 |
| 3 | Further hardening item (details in private notes). | Details in private notes. | Batch 2 of 2 |

## Type
`[Type: bug, security]` (the ledger line says `bug, hardening`).
- **bug kit:** root cause first; the merge is a pure function tested before it is wired in; no unrelated edits; Boy Scout rule is off.
- **security kit:** `node scripts/xss-audit.js > scratch/xss-before.txt` first and `scratch/xss-after.txt` after (no new hit); every changed template line is read by hand; the blind spots in CLAUDE.md § DOM security are checked by hand (multi-line ternaries, `${}` inside attributes, bare-variable assignments).
- **Batch 2:** its own plan sets the kit.

## Scope and ownership (CLAUDE.md § Scope)
- **Website objects only:** the work orders table (read through the live-update handler; the quick step saves gain one extra read of the same row, no new object) and the stored-rich-text tables (read only; their admin-only row rules are unchanged). Batch 2: website objects only (details in private notes).
- **SK8Lytz phone app: untouched.** No SK8Lytz phone-app table, row rule, routine, right, edge function, scheduled job or limit is read or changed, and no task is logged for any.
- **Shared sign-up path:** not touched.

## Global Constraints
- **Vanilla JS only**, `const` / `let`, no `var` in new code; no new package or CDN library (dependency gate not triggered); Web Bluetooth not touched.
- **Flexbox only**, no `position:absolute` hacks, no negative margins; **48px tap zones**. Batch 1 adds no visible control, so there is no new tap zone; Batch 2 changes no layout.
- **XSS (CLAUDE.md § DOM security):** only the allowed patterns; never the ternary fallback; database strings via DOM building and `textContent` where a whole element is built; stored rich text that must stay HTML goes through the stricter stored-rich-text sanitizer first and then through the direct `window.safeHTML(...)` call on the whole template. No inline `on...=` handlers. The inline-handler pin in `tests/csp-policy.test.js` must not rise.
- **4-state UX:** see below.
- **UI mutex:** `window.executeWithButtonAction` on every DB-mutation button, with the Save -> Saving... -> Saved! labels. This task adds **no** new mutation button (see below).
- **Zero-refresh:** after a live update is merged, the existing queued renders run: `renderWOList`, `renderActiveWO`, `renderArchiveList`, `renderStagedBatchItems`, `renderProductionTelemetryPreview` (already queued by the handler). After a quick step save merges the server's latest block back, `renderActiveWO(currentWO.wo_id)` re-runs. After a reload of the whole order list, `renderWOList()` re-runs (existing).
- **Close buttons:** none added. Any new dialog text uses the word **Close**, never X.
- **RLS implications:** Batch 1: none (no row rule changed; the extra read uses the same admin-only rule as today's saves). Batch 2: details in the Batch 2 plan.
- **Database (HYBRID):** Batch 1 has no SQL. Batch 2: see the Batch 2 plan.
- **Wording:** the Batch 2 item stays neutral in every tracked file (plan, tests, commit messages, Master Reference) until fixed.

## 4-state UX
- **Item 1 (live refresh and quick step saves):** Loading: n/a (in-memory; the quick save's extra read is quiet). Error: an unreadable incoming step-state value keeps the local copy unchanged and writes one line to the System Log (`sysLog`); if the pre-save read fails, the save falls back to today's behaviour (writes the local block) and logs one line, so a click is never blocked; the panel never blanks. Empty: no order selected, or the updated order is not the selected one -> the list entry is replaced as today. Success: the selected order shows the other session's change and keeps the user's own un-echoed step clicks.
- **Item 2 (stored rich text):** the Tipz list and SOP views keep their existing Loading / Error / Empty states; Success renders the same text, bold, lists and images as before. Text that loses disallowed markup simply renders without it.

## UI mutex and zero-refresh (this task)
- No button is added. The existing quick step checkboxes, "check all in group", pipeline pause / resume and scrap-draft save keep their current look and labels; the scrap-draft button already uses `executeWithButtonAction` and stays wrapped. The change underneath: each registers a short-lived "pending save" note and saves in order per work order (Item 1).
- Zero-refresh: the merged selected order is updated **in place** (same object), so every function that holds a reference to it (`currentWO`, `targetWO` in a status change, the pause timer object) keeps working across the update, and the renders show the result without a page refresh.

## Review Focus (riskiest first)
1. **The merge never loses the user's own quick step clicks and never loses another session's step change** (own save in flight, own echo arriving late, two clicks before the first echo, another session's change landing between).
2. **Quick-save ordering and fallback:** two fast clicks save in order (the second waits for the first), a failed pre-save read falls back to the old write, and a failed save removes its pending note.
3. **In-place update keeps one object identity** for `currentWO` and its list entry; saves in flight at the moment of an update (status change, pause timer, scrap draft) still write a complete, current step block. The status-change path (inventory and money) is kept to the smallest possible change.
4. **The stricter stored-rich-text sanitizer** removes every action-bearing attribute and nothing the editors legitimately produce (bold, lists, colors, sizes, inserted images with the zoom behaviour), it is applied to the database string before it enters a template at every site, and the shared sanitizer is unchanged.
5. **Batch 2 behaviour** (details in private notes).

## Item 1 design: merge rule for the selected work order

### What is wrong today (verified in the code and the live table)
- The live-update handler replaces the list entry (`workOrdersDB[idx] = newRecord`, `assets/js/system-realtime-sync.js:519-520`) but the selected order (`currentWO`, `assets/js/system-app-core.js:41`) keeps pointing at the old object.
- The panel renders from the list (`renderActiveWO` finds the order in `workOrdersDB`, `production-module.js:1506-1509`), but five save paths write the **whole** `wip_state` block from `currentWO`: `toggleWIPCheckbox` (`:1337-1347`), `checkAllInGroup` (`:1371-1388`), `togglePipelinePause` (`:1421-1441`), `advanceWO` (`:1891-2073`, materials-pulled save at `:1990`) and the scrap draft (`:3404-3421`). After another session's update, the next quick save writes the old block and erases the other session's keys.
- The work orders table has **no updated-at or version column and no triggers** (checked read-only), so "newest wins" cannot come from the database; the client has to track its own pending changes.
- The whole order list is re-assigned after a catch-up reload (`system-app-core.js:645`), which detaches `currentWO` the same way.
- A user's own save echoes back through the same channel. Taking the echo as-is overwrites a quick click made after that save, which is why the first attempt was undone.
- Existing model to reuse: the PACKERZ QA sign-off already reads the fresh block, merges its own keys and writes (`packerz-module.js:1099-1243`).

### Two layers (both client-only, no SQL)
**Layer 1, receive side: "pending local changes win until their echo arrives; everything else comes from the server".** Step state is a block of named keys (step checkboxes, timer fields, scrap draft, QA sign-off, `materials_pulled`, and so on). The rule works per **top-level key** of that block, plus the few top-level order fields a status change writes (`status`, `started_at`, `completed_at`).
1. Every local save first records a **pending note** for each key it changes: `{ value, markedAt, settledAt: null }`, kept in memory only, per work order id, in one small store.
2. When the save call finishes, the note is **settled** (`settledAt = now`). If the save failed, the note is removed (the server's value will win, matching the database).
3. When a live update for the selected order arrives, build the merged copy:
   - start from the **incoming** record (the server is the base for every key);
   - for each pending key:
     - if the incoming value **equals** the pending value, that is the echo of our own save: drop the note, keep the incoming value;
     - if the incoming value **differs**, the local change has not come back yet (or the other session wrote first): keep the **local value** and keep the note. Updates arrive in commit order, so our own echo (with our value) always follows and then clears the note;
     - if the note is too old (settled more than 15 s ago, or never settled after 60 s) it is dropped and the incoming value wins (a lost or rejected save cannot pin a stale value forever);
   - keys that are in the local block, not pending and not in the incoming block are dropped (the server removed them).
4. The merged result is applied **in place** onto the selected order object, and the list entry is set to that same object. A non-selected order is replaced as today.
5. A step block stored as a JSON string (older rows) is parsed first; if the incoming one cannot be read, the local copy is kept and one `sysLog` line is written.

**Layer 2, write side: "read the latest saved block, change only my own steps, write" (the QA sign-off pattern), for the four quick-save paths** (checkbox, group check, pause / resume, scrap draft):
1. The save waits for any earlier save of the same work order to finish (one queue per work order, so fast clicks cannot reorder).
2. It reads the order's current `wip_state` from the database, applies **only the keys this save changed** (pure helper `applyKeys`), writes that block, and then merges the written block back in place into the selected copy so the screen and the next save already include the other session's keys.
3. If the read fails, it falls back to today's write of the local block and logs one line.
4. `advanceWO` (status change, materials pulled; inventory and money path) is **not** given a fresh read by default (Owner question 2); its copy is kept current by Layer 1, and it registers pending notes for the keys it changes.

Why per-key pending notes instead of per-step timestamps stored in the data: timestamps would change the stored shape that other code and the SOP / QA flows read, would need every writer changed and old rows migrated, and would still need local pending tracking for the in-flight window. The two layers need no stored-data change and no SQL.

What stays open (listed under Out-of-scope findings): the read and the write are two calls, so two sessions saving within the same few milliseconds can still overwrite each other on the server; a single server-side per-key save would close it completely (needs SQL, separate decision).

### Where the code lives (Owner question 3, default: existing tested file)
The pure functions go in the pure core of `assets/js/system-realtime-sync.js` (`window.NeoRealtimeSync`, which already has `tests/realtime-sync.test.js`, no DOM, injected clock), so no new script tag, no script-order change and no CSP pin change are needed. Contract used by the three parallel agents:

- `NeoRealtimeSync.sameValue(a, b)` deep equality (objects order-insensitive).
- `NeoRealtimeSync.diffKeys(before, after)` top-level keys whose value changed.
- `NeoRealtimeSync.applyKeys(freshBlock, changes)` returns a **new** block: the fresh block with only the given keys set (pure).
- `NeoRealtimeSync.createPendingStore()` -> `{ mark(woId, { wip, fields }, now), settle(woId, keys, ok, now), entries(woId), consume(woId, remaining), clear(woId) }`.
- `NeoRealtimeSync.mergeWorkOrder(local, incoming, entries, now)` -> `{ record, remaining }` (pure; no mutation of inputs).
- `NeoRealtimeSync.applyInPlace(target, record)` copies the merged record onto the target keeping object identity (the step block object is updated key by key).
- `window.neoWoPending` (one store instance) and `window.neoWoTrack(wo, { wip: [keys], fields: [names] })` -> `{ done(ok) }`, created in `system-realtime-sync.js`; callers guard with `typeof`.
- `window.neoWoSaveKeys(wo, keys, extra)` (quick-save helper: queue, fresh read, `applyKeys`, write, merge back, settle) lives in `production-module.js` (agent P) and uses the contract above.

## Item 2 design: stricter sanitizer for stored rich text (details in private notes)
Category: stored database rich text is sanitized with the same permissive settings as app-built templates. Fix direction (public level):
- Add a **separate, stricter sanitizer function** for stored rich text in `assets/js/neogleamz-engine.js`. The shared `window.safeHTML` is **not changed** (about 300 app-template call sites rely on its behaviour). Test-first.
- It keeps the formatting the editors produce and the one legitimate image behaviour (an image with a validated https address), and removes everything that can act on click, focus or edit. The stricter function is configured with explicit allow-lists.
- It is applied to the database string **before** it is embedded in a template (then the whole template still goes through the direct `window.safeHTML(...)` call). For the line parser that turns stored text into checklist markup, the raw line is sanitized first and then parsed (the parser emits legitimate tokens itself).
- Marker values in both line parsers (image, file, video, barcode, QR and camera markers) are quote-escaped before they go into an attribute, and media markers only accept addresses with no quotes, spaces or angle brackets, so stored text cannot add an attribute through a marker. Found by the post-build security check and the security review; fixed in this batch (owner click "Fix it now", 2026-12-26) with a regression test in each test file.
- Pictures pasted into the editors are stored inline as raster image data (PNG, JPEG, GIF, WebP); the stricter sanitizer keeps those images (without any action token) and still removes SVG and other inline data. Found in Claude's browser walkthrough (three TIPZ entries rendered blank); fixed in this batch with a regression test.
- Live data check (read-only, 2026-12-26 walkthrough): all 24 TIPZ entries and the 50 stored step / check texts in the 6 SOP rows keep every picture and all their text after the stricter sanitizer, so there is no data migration.
- Public-level test wording only: "regression test pinning the new sanitizer behavior"; a second test pins that the shared sanitizer's behaviour did not change (the existing Tipz delegator test that pins the shared sanitizer must keep passing unedited).

## Item 3 (Batch 2)
One further hardening item. Design, options and owner questions are in private notes; its own plan and approval come when the batch starts.

## Files Touched
All paths are website files. Disjoint file sets per parallel agent in Batch 1; `production-module.js` is owned by agent P alone.

### Batch 1 of 2 (client only, no SQL, no deploy)
| Agent | Files | Items |
|---|---|---|
| **M** (merge core + live handler + reload path) | `assets/js/system-realtime-sync.js`, `assets/js/system-app-core.js` (one call after the order list is reloaded, near `:645`), `tests/work-order-merge.test.js` (new), `tests/realtime-sync.test.js` | 1 |
| **S** (stored-rich-text sanitizer) | `assets/js/neogleamz-engine.js`, `assets/js/tipz-module.js`, `assets/js/packerz-module.js`, `assets/js/print-module.js`, `tests/stored-rich-text-sanitize.test.js` (new) | 2 |
| **P** (production module, both items) | `assets/js/production-module.js` (item 1: quick-save helper and pending notes at the save sites; item 2: sanitize stored text at its template sites and in the line parser), `tests/work-order-step-tracking.test.js` (new), `tests/stored-rich-text-wiring.test.js` (new), `tests/packerz-wo-qa-signoff.test.js` (only if its "separate objects" pin needs a small adjustment after the in-place merge) | 1, 2 |
| Separate `chore(ledger)` commit | `tools/SK8Lytz_App_Master_Reference.md` | Replace the "tracked in `fix/hub-followups`" note in the Live-updates paragraph (~line 233) with the merge rule; add the stricter sanitizer to the Security Patterns section (neutral wording until the owner says it is fixed) |
| not committed | `scratch/xss-before.txt`, `scratch/xss-after.txt` | evidence |

Contract between M, S and P: the pure-core API, `window.neoWoTrack` and `window.neoWoSaveKeys` listed under Item 1; the sanitizer is a global function on `window` (name fixed when S writes it; P calls it only if it exists and otherwise leaves the text unrendered rather than raw, "fail closed").

### Batch 2 of 2
Files: listed in the Batch 2 plan.

Not touched: `package.json`, `scripts/*`, `.agents/*`, `tools/local-engine.js`, `index.html` script order (no new script), the three baseline plans.

## Implementation Steps (Batch 1 of 2)
Step 0 (dispatcher): `git branch --show-current` is `fix/hub-followups`; `git fetch origin main` and `git merge origin/main` if behind; `npm test` (baseline from the last batch: 49 suites / 2164 tests); `npx eslint .`; `node scripts/xss-audit.js > scratch/xss-before.txt`. Implementers never commit; one batch commit after validation.

### Agent M: `assets/js/system-realtime-sync.js`, `assets/js/system-app-core.js` (test-first)
1. **Tests first** (`tests/work-order-merge.test.js`, new, loads the pure core as `tests/realtime-sync.test.js` does `loadPure`; fixed clock values, no real timers) [READ-ONLY]. All red before the code exists:
   - `sameValue`: equal primitives, nested equal objects in a different key order, arrays, `null` vs missing, number vs string not equal.
   - `diffKeys`: added, removed, changed, unchanged keys; non-object inputs give an empty list.
   - `applyKeys`: returns a new object (inputs not mutated); only the named keys change; keys the fresh block has and the change list lacks are kept; a missing fresh block (`null`) gives a block with just the changes.
   - Merge, base cases: no pending -> incoming wins for every key and local-only keys are dropped; incoming step block as JSON string is parsed; unreadable incoming block -> local block kept, `record` flagged unreadable.
   - Merge, the owner's scenarios: (a) own save k1 pending, echo arrives with k1 equal -> note cleared; (b) k1 saved then k2 clicked before the echo of k1 -> echo of k1 lacks k2: k2 kept, k1 cleared, then echo with both clears k2; (c) k1 toggled on then off quickly: echo of "on" arrives while pending is "off" -> local "off" kept; echo of "off" clears; (d) other session changes k9 while k1 pending -> result has the other session's k9 **and** the local k1; (e) other session changes the same key k1 before our echo -> our value kept until our echo, then the later incoming wins; (f) a note settled more than 15 s ago and never echoed is dropped and the incoming value wins; (g) an unsettled note older than 60 s is dropped; (h) a failed save removes the note at once.
   - Top-level fields: a pending `status` is kept against an older echo, incoming `status` wins when nothing is pending.
   - Purity: inputs are not mutated; `remaining` lists only still-pending keys.
   - `applyInPlace`: the target object keeps its identity and so does its step-block object; removed keys disappear; added keys appear.
   - Store: `mark` twice for the same key keeps the latest value; `settle(ok=false)` removes; `clear(woId)` empties one order only.
   - Handler cases (add to `tests/realtime-sync.test.js` near `:652`, same harness): UPDATE for the selected order -> the selected object is the same object as the list entry and carries the other session's fields; UPDATE for a different order -> list entry replaced, selected object untouched; nothing selected -> no throw; INSERT and DELETE unchanged; an UPDATE with a pending local key keeps it; the queued renders still run.
2. **Implement** in the pure core: the functions in the contract above; constants `SETTLED_GRACE_MS = 15000`, `UNSETTLED_MAX_MS = 60000`; the store instance and `window.neoWoTrack`.
3. **Implement** in the work-order branch (`:506-535`): the UPDATE path becomes: find index; if the entry is the selected order (same object, or same id as `currentWO`) -> `mergeWorkOrder` with the store entries, `applyInPlace` onto the selected object, list entry set to it, store updated with `remaining`; otherwise replace as today. The selected order is read through the existing `typeof currentWO !== 'undefined'` pattern (`:201`); no assignment to `currentWO` is needed, so no `/* global */` write permission is added. The product-name rehydration on the incoming record stays before the merge. A DELETE of the selected order clears its store entries.
4. **Implement** in `system-app-core.js`, right after the list is re-assigned (`:645`): if there is a selected order, merge the freshly loaded row for the same id into it (same function, same pending notes), apply in place and put the selected object in the list. Guarded; failure leaves the list as loaded.
5. **Verify:** `npx jest tests/work-order-merge.test.js tests/realtime-sync.test.js tests/orderz-ledger-visibility.test.js --coverage=false`; `npx eslint assets/js/system-realtime-sync.js assets/js/system-app-core.js`.

### Agent S: `assets/js/neogleamz-engine.js` and the stored-rich-text sites (test-first)
1. **Tests first** (`tests/stored-rich-text-sanitize.test.js`, new; real engine and real DOMPurify as `tests/url-scheme-guard.test.js` loads them) [READ-ONLY]: regression test pinning the new sanitizer behavior (stored rich text loses every attribute that can act on click, focus, change, input or edit; keeps formatting, lists, colors, sizes and the one legitimate image pattern with a validated https address; drops other URL schemes and embedded frames); a second case pins that the shared `window.safeHTML` still returns the same output as before for the existing app-template shapes (including one existing action attribute round trip) so the 300 call sites are unaffected.
2. **Implement:** the stricter sanitizer in `neogleamz-engine.js` (a separate function; `safeHTML` untouched); apply it to the database string at the sites in `tipz-module.js`, `packerz-module.js`, `print-module.js` (exact lines are in the private notes; the implementer re-greps every embed of stored rich text, because the list in the notes is a starting point). Optional extra (Owner question 6): also run it on the Tipz text when it is saved.
3. **Verify:** `npx jest tests/stored-rich-text-sanitize.test.js tests/url-scheme-guard.test.js tests/alias-tipz-delegator.test.js tests/print-document-escape.test.js --coverage=false`; `npx eslint assets/js/neogleamz-engine.js assets/js/tipz-module.js assets/js/packerz-module.js assets/js/print-module.js`; `node scripts/xss-audit.js > scratch/xss-after.txt`.

### Agent P: `assets/js/production-module.js` (item 1 wiring and item 2 call sites)
1. **Tests first** (`tests/work-order-step-tracking.test.js`, new; loads the real production module and the real pure core in jsdom as the existing SOP tests do; mocked client whose `select` and `update` can be held open) [WRITES DB] (mock only):
   - Toggling a step checkbox registers a pending note for exactly that key before the save is sent, settles it when the save resolves, removes it when the save returns an error.
   - Write side: the update payload equals the **fresh** block returned by the mocked read plus only the toggled key (red today: it sends the local block); a key written by another session between the clicks is in the payload; a failed read falls back to the local block and logs one line; the written block is merged back so the selected copy gains the other session's keys.
   - Two quick toggles (second before the first save resolves, echo arriving in between) write in order (second write starts after the first resolves) and end with both steps checked in the selected copy and in the second payload.
   - After a simulated other-session update (via the real handler), the next quick save payload contains the other session's key **and** the user's own change (red today).
   - "Check all in group", pipeline pause / resume and the scrap-draft save each go through the same helper and register the keys they change.
   - The status-change path registers the changed step keys (found with `diffKeys` against a snapshot taken before the changes) and the changed order fields, otherwise behaves exactly as before; a status change running while an update arrives still saves a complete block.
   - Source pins: every `from('work_orders').update(` site that writes a step block is either the quick-save helper or wrapped by `neoWoTrack` (so a new unwrapped writer fails the test).
2. **Tests first** (`tests/stored-rich-text-wiring.test.js`, new): the SOP row editor, the SOP step viewer and the checklist line parser pass stored text through the stricter sanitizer before embedding (feed text carrying action attributes; none survive in the DOM); the parser still emits its own legitimate tokens.
3. **Implement:** the helper `window.neoWoSaveKeys` (queue per work order, fresh read, `applyKeys`, write, merge back in place, settle, `renderActiveWO(currentWO.wo_id)` where the old code rendered); route the four quick-save paths through it (keeping their step-comment sync and System Log lines); in `advanceWO` add only the pending-note calls; apply the stricter sanitizer at the stored-text template sites and in the line parser (raw line first, then parse). Keep every existing line otherwise.
4. **Verify:** `npx jest tests/work-order-step-tracking.test.js tests/stored-rich-text-wiring.test.js tests/sop-upload-product-id.test.js tests/sop-editor-toolbar.test.js tests/packerz-wo-qa-signoff.test.js --coverage=false`; `npx eslint assets/js/production-module.js`.

### Dispatcher, after all three agents
Run the three agents' test files together, then `npm test`, `npx eslint .`, `node scripts/xss-audit.js > scratch/xss-after.txt` (compare with before; no new hit). Validation swarm: XSS validator on every changed JS file; test and lint runner; test-guide generator. Claude's read-only browser steps (below). One code commit; then the `chore(ledger)` commit for the Master Reference.

## Implementation Steps (Batch 2 of 2)
Outline in private notes; the full steps go in the Batch 2 plan.

## Production Changes (owner approval)
Your "proceed" approves all of these (one approval, never asked twice):
- **Batch 1 of 2: no database change, no edge-function deploy, no production data write by the code.** No migration, no `NOTIFY pgrst`, no `supabase db push`, no SQL Editor use. It ships as a normal static push to `main` (GitHub Pages) at `/ship-it`; the pre-commit hook bumps the version stamp. (Behaviour note: each quick step click now also reads the order's latest step block once before saving.)
- **Batch 2 of 2:** see the Batch 2 plan.
- **Production data writes:** none by the code. Test-time writes (owner-run, restorable): in Batch 1, one work order step toggled in two sessions (restore afterwards).

## UI Topology
**None.** No button, modal or element is added, removed or moved in Batch 1. Batch 2: see the Batch 2 plan.

## Database Changes
- **Batch 1:** None. No table, column, row rule, routine or right changes. Only the existing work-orders live feed, the existing work-orders row (one extra read per quick click) and the existing rich-text columns are read.
- **Batch 2:** see the Batch 2 plan.

## Test Plan
**Automated (new files red first, then green)**
- `npx jest tests/work-order-merge.test.js tests/work-order-step-tracking.test.js tests/stored-rich-text-sanitize.test.js tests/stored-rich-text-wiring.test.js tests/realtime-sync.test.js tests/packerz-wo-qa-signoff.test.js tests/alias-tipz-delegator.test.js tests/url-scheme-guard.test.js tests/csp-policy.test.js --coverage=false`
- `npm test` and `npx eslint .` clean (compare with Step 0); XSS scanner no new hit; manual read of every changed template line.

**Browser, Claude, read-only (Chrome 120+, `http://127.0.0.1:5500`; the owner logs in; Claude never types credentials or mutates)**
1. [READ-ONLY] MAKERZ -> BATCHEZ work order list: select an order; the panel renders; console shows no script error.
2. [READ-ONLY] Console: `window.NeoRealtimeSync` exposes the merge functions; `window.neoWoPending` exists.
3. [READ-ONLY] A Tipz entry and an SOP step with bold, a list and an inserted image still render the same; clicking the image still zooms.

## Manual Testing Guide (skeleton; the test-guide generator fills the final version)
**Selected work order (two signed-in sessions, A and B) [WRITES DB]**
1. In session A open **MAKERZ -> BATCHEZ** and select a work order.
2. In session B change that order (for example press **Pause** or check a step).
3. In A the panel shows B's change within a moment, without a refresh.
4. In A click two or three steps quickly. Expected: all of them stay checked, including after the live updates arrive; reload A: all of A's and B's changes are saved.
5. Edge: in A click a step while B changes a different step at the same moment: both remain after both screens settle.
6. Restore the work order afterwards.

**Stored rich text [READ-ONLY]**
1. **Tipz** and an SOP editor: text, bold, lists and inserted images look the same as before; image click still zooms.

**Regression checks:** quick step saves, pipeline timer, scrap draft, status changes; PACKERZ QA sign-off; SOP editor save; print preview of an SOP.

## Out-of-scope findings
Single leftovers list for this plan. Format: `<item> [Files: ...] -> <tag>`.
- A selected print job may keep an older copy after a live update (same pattern as item 1) [Files: assets/js/system-realtime-sync.js, assets/js/print-module.js] -> 📥 Logged to fix/hub-followups
- The status-change save still writes the whole step block from the selected copy (kept current by the merge but not re-read just before writing), and the quick saves are a read then a write, so a same-millisecond overwrite between two sessions is still possible; a single server-side per-key save would close it [Files: assets/js/production-module.js] -> 🚫 No task: below threshold
- Further hardening items (details in private notes) -> 📥 Logged to fix/hub-followups
- The Batch 2 item itself -> 📌 Tracked in fix/hub-followups
- Minor items below threshold (style, naming, dead code, doc drift, test tooling) -> 🚫 No task: below threshold

## Follow-ups
Every leftover from the research, build, validation and walkthrough of Batch 1, one tag each.
- Stored text could still add an attribute through a checklist marker (found by the security check and the security review) -> ✅ Fixed (this batch's code commit)
- Pictures pasted into TIPZ entries rendered blank under the stricter sanitizer (found in the browser walkthrough) -> ✅ Fixed (this batch's code commit)
- Marker text kept inside a stored attribute (for example a tooltip) could still be expanded into a link-opener control by the checklist parsers (found by the ship gate's security check; Low, https-only openers) -> ✅ Fixed (ship-gate fix commit: the stricter sanitizer drops any kept attribute containing a marker bracket; regression test added; 74 stored texts re-checked, nothing lost)
- A selected print job may keep an older copy after a live update (same pattern as item 1) -> 📥 Logged to fix/hub-followups
- Further hardening items (details in private notes) -> 📥 Logged to fix/hub-followups
- Same-millisecond overwrite between two sessions still possible in theory (server-side per-key save would close it) -> 🚫 No task: below threshold
- Clicking into and out of an older TIPZ entry saves its cleaned copy (no visible change; checked: no picture or text lost in any entry) -> 🚫 No task: below threshold
- A status-change save that throws (rather than returning an error) leaves its pending note until it expires after 60 seconds -> 🚫 No task: below threshold
- The quick step checkbox now writes a System Log line when its save fails (the old code ignored the error) -> 🚫 No task: by design
- Fourteen minor items (style, doc drift, test tooling) -> 🚫 No task: below threshold

## Batch 1 evidence
- Baseline: 49 suites / 2164 tests, ESLint 0, XSS scanner 2 advisory hits (unchanged dev page).
- After: 53 suites / 2352 tests, ESLint 0, XSS scanner 0 new hits.
- Red first: merge tests 63 failed before the merge code; step-tracking and wiring tests 33 failed before the production wiring; sanitizer tests 64 failed against the old engine (the 10 that passed pin the unchanged shared sanitizer); the two marker regression tests failed with the marker fix removed and passed with it.
- Browser walkthrough (127.0.0.1:5500, owner logged in): MAKERZ BATCHEZ empty state shown (no active work orders); TIPZ shows all 24 entries with their pictures and no action attributes inside stored text; console shows only the expected local-server reload-script block; no sideways scroll at 390 px.

## Owner questions (numbered, default first)
1. **Batches.** Batch 1 of 2 = item 1 (selected work order merge) + item 2 (stricter sanitizer), both client-only with no SQL and no deploy; Batch 2 of 2 = one further hardening item with its own plan and its own approval click. **Default: two batches as described.** (Owner answer 2026-12-26: default.)
2. **How strong the work-order fix is.** (a) Merge on receive **plus** a fresh read before the four quick-save paths write (the QA sign-off pattern); the status-change path only gets pending notes. (b) Receive-side merge only (smaller, leaves a wider overwrite window). (c) (a) plus a fresh read in the status-change path too (touches the inventory and money path). Separately: leave the rare same-millisecond overwrite on the server as a tracked follow-up (default) or add a server-side per-key save now (needs SQL). **Default: (a); server-side save stays a tracked follow-up.** Timestamps stored in the data are not recommended (they change the stored shape and need every writer changed).
3. **Where the merge code lives.** In the existing tested pure core of `system-realtime-sync.js` (no new script tag, no script-order or CSP-pin change), or a new `*-engine.js` file (new script tag, order pin and index change)? **Default: existing file.**
4. **Batch 2 questions.** Kept in private notes until the item is fixed. (Owner answer 2026-12-26: defaults.)
5. **Also fix the reload path.** After the whole order list is reloaded (for example after a reconnect), merge the selected order the same way (touches one line in `system-app-core.js`). **Default: include.**
6. **Stored rich text.** The stricter sanitizer keeps formatting and images only (no embedded frames or video) because the editors only ever insert images. Also clean Tipz text when it is saved (extra layer; reading is already covered)? **Default: formatting and images only; also clean on save: no** (read-side is the authority; save-side can follow).
7. **Announcement.** "Batch 1 of 2" now, "Batch 2 of 2" with its own plan. **Default: yes.**

## Roadmap
- **Batch 1 of 2 (this plan, now):** items 1 and 2. -> ✅ Fixed (c2fa1ed)
- **Batch 2 of 2:** one further hardening item; its own plan and approval come when the batch starts. -> ✅ Fixed (85f888d)
- After both batches: `/ship-it`, then `/release`; the Master Reference gets the merge rule and (once fixed) the neutral security notes in `chore(ledger)` commits. -> 🚫 No task: by design

## Type (kits)
`[Type: bug]` (bug kit), `[Type: security]` (security kit); Batch 2: its own plan sets the kit.
