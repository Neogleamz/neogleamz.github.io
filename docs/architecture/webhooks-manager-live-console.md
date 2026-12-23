# ADR: Webhooks Manager Live Realtime Console & Standardized Table Overhaul

*Whiteboard session — 2026-12-23*

---

## 1. Context & Objectives

**Business Problem:**
The Webhooks Manager in **NEXUZ → SALEZ** (`#paneNexlSalez`, `index.html:3043-3058` and `#webhooksModal`, `index.html:6992-7018`) currently suffers from three operational defects:
1. **Stale Static Card Placeholder:** The inline card only displays `"System ready. Awaiting webhook events."` (`#webhookStatsSummary`) until the operator manually clicks `OPEN MANAGER`, because `fetchWebhookLogs()` (`assets/js/sales-module.js:2128`) is never called on pane load and never listens to Supabase Realtime.
2. **Broken `#webhooksModal` Table Layout:** The modal uses a raw `<table>` with `table-layout: auto` and an empty radio-button `<th></th>`, causing the radio column to expand to ~60% of the modal width, misaligning `<thead>` headers from `<tbody>` columns, and pushing `TOPIC`, `TIMESTAMP`, and `STATUS` past the viewport edge. It has no sorting, no column resizing, no search, no status filtering, and no column-width persistence.
3. **32 Historical Stuck `pending` Rows:** Across **606** logged rows in `public.shopify_webhook_logs` (49 `orders/create`, 524 `orders/updated`, 1 `fulfillments/create` processed; 0 failed), **32** historical `fulfillments/create` webhooks created before `v1.6.0` remain stuck at `status = 'pending'` because the prior Edge Function returned `200 OK` without updating log status.

**Objectives & Scope:**
1. Upgrade the **NEXUZ → SALEZ** Webhooks Manager card into a **live auto-loading console** displaying KPI summary pills (`Total`, `Processed`, `Pending`, `Failed`) and a scrollable dark-monospace recent-events feed matching sibling `#paneNexlSalez` cards, updating automatically via Supabase Realtime with zero manual refresh.
2. Overhaul **`#webhooksModal`** into a full **Neogleamz OS standard table** powered by `applyTableInteractivity('webhooksTableWrap')` — aligned fixed headers, drag-to-resize columns, drag-to-reorder columns, click-to-sort columns, `cloudTablePrefs` persistence, status filter pills, search bar, `↻ Refresh`, `↔️ Auto-Fit`, and persistent row selection across live updates.
3. Safely clear the **32** historical stuck `pending` `fulfillments/create` rows with an age-guarded one-time SQL backfill (after confirming they require no replay).
4. Harden DOM rendering against XSS/attribute injection (`createElement`/`textContent` instead of raw template interpolation) and project Realtime events down to metadata only so large Shopify JSONB `payload` blobs are never retained in client memory.

---

## 2. Architectural Overview (Context Level)

This overhaul plugs directly into existing Neogleamz OS infrastructure — **zero new WebSocket channels, zero polling intervals, and zero third-party dependencies**:

```mermaid
flowchart TD
    subgraph Supabase["Supabase Backend"]
        WHLogs[("public.shopify_webhook_logs<br/>(already in supabase_realtime)")]
    end

    subgraph Realtime["Existing Global Realtime Bus"]
        SRS["system-realtime-sync.js<br/>channel.on('postgres_changes')<br/>Project to metadata-only (drop JSONB payload)"]
    end

    subgraph Salez["NEXUZ → SALEZ (sales-module.js + index.html)"]
        Pane["showNexlPane('salez')<br/>Auto-triggers fetchWebhookLogs({ silent: true })"]
        Card["Inline Live Console Card<br/>KPI Pills + Dark Monospace Mini-Feed (15–20 rows)"]
        Modal["#webhooksModal<br/>Toolbar: Status Pills + Search + Refresh + Auto-Fit<br/>#webhooksTableWrap + applyTableInteractivity()"]
        Cache["cachedWebhookLogs (capped at 100, metadata only)<br/>+ selectedWebhookEventId (preserved across renders)"]
    end

    WHLogs -->|INSERT / UPDATE / DELETE| SRS
    SRS -->|slim CustomEvent / allowlisted handler| Cache
    Pane --> Cache
    Cache --> Card
    Cache -->|only when modal open| Modal
```

### Live Prerequisites Verified
- `public.shopify_webhook_logs` is **already registered** in the `supabase_realtime` publication (`supabase/migrations/00000000000000_schema.sql:3901`).
- `fetchWebhookLogs()` (`assets/js/sales-module.js:2134-2138`) already omits the heavy `payload` JSONB column (`.select('id, shopify_event_id, topic, status, created_at')`).
- `system-realtime-sync.js:128,137` already subscribes to `{ event: '*', schema: 'public' }` and dispatches `neogleamz:realtime` `CustomEvent`s.

---

## 3. Industry Standard Validation

Two read-only specialized validation subagents audited security, performance, Realtime lifecycle, `applyTableInteractivity` mechanics, and `#paneNexlSalez` UI/UX conventions.

### Security & Performance (Security & Performance Validator)
1. **Realtime Payload-Size Mitigation:** Because `postgres_changes` broadcasts full table tuples, `shopify_webhook_logs.payload` JSONB is already transmitted over the WebSocket. In `system-realtime-sync.js`, immediately project `newRecord`/`oldRecord` down to `{ id, shopify_event_id, topic, status, created_at }` and discard `payload` before passing to `sales-module.js` so large Shopify JSON payloads are never retained in `cachedWebhookLogs` or `CustomEvent.detail`.
2. **Long-Term Egress Optimization (Optional Follow-Up):** Switching to Supabase Realtime **Broadcast** (emitting slim metadata from `shopify-webhook` / DB trigger) and removing `shopify_webhook_logs` from `supabase_realtime` would eliminate full JSONB WebSocket egress entirely — noted as a future optimization, not required for this UI overhaul.
3. **XSS & Attribute-Injection Hardening (`sales-module.js:2148-2186`):** `window.safeHTML()` allows `ADD_ATTR: ['value', 'type', 'class', 'style', ...]` and `ADD_TAGS: ['iframe', 'video', 'source']`. Currently `log.shopify_event_id`, `log.topic`, `log.status`, and `err.message` are interpolated raw into template literals before DOMPurify runs. **Fix:** Build table rows and mini-feed items with `document.createElement` + `.textContent` and `input.value = String(log.shopify_event_id ?? '')` (zero HTML parsing, completely immune to attribute breakout or allowed-tag injection).
4. **Optimal Auto-Load Lifecycle (`index.html:5030-5042`):** Trigger `fetchWebhookLogs({ silent: true })` inside `showNexlPane('salez')` right alongside `renderAliasManager()`. Because `loadData()` invokes `switchTab(savedTab, true)` → `showNexlPane(...)` on reload (`index.html:4916,4952`), this handles both cold reload on SALEZ and tab navigation **without** adding unnecessary Supabase calls to unrelated hubs. Add a `webhookLogsFetchInFlight` guard to coalesce bursty calls.
5. **Historical `pending` Backfill Safety:** `shopify-webhook` checks `status` on `23505` collisions (`processed` or fresh `pending` `< 120s` returns deduplicated `200`). Guard the one-time SQL backfill with `AND created_at < now() - interval '10 minutes'` so in-flight webhooks are never prematurely flipped. Note that admin manual replay (`action: 'replay'`) ignores `status` and remains unaffected.

### Vanilla JS & Data Flow (Vanilla JS & UI/UX Validator)
1. **`applyTableInteractivity('webhooksTableWrap')` Gotchas (`index.html:5523-5740`):**
   - **Non-Empty Header Text Required:** `cleanTitle` keys `window.cloudTablePrefs`. An empty `<th></th>` breaks `doNativeAutoFit` and forces the radio column to `105px+`. Give the selection column a real short label (`Sel`) and seed compact default widths in `window.cloudTablePrefs` (`Sel: 44px`, `Event ID: 220px`, `Topic: 180px`, `Timestamp: 170px`, `Status: 110px`).
   - **Full Table Rebuild Per Render:** Never replace only `tbody.innerHTML` and re-call `applyTableInteractivity` (stacks duplicate listeners on persistent `<thead>` `<th>`s). Always rebuild the full `<table style="border-collapse: separate; border-spacing: 0;"><thead>...</thead><tbody id="webhooksTableBody">...</tbody></table>` inside `#webhooksTableWrap` on render.
   - **Constant `tr.className`:** `applyTableInteractivity` builds `uniquePrefsId` from `tbody.firstElementChild.className`. Do **not** toggle dynamic classes (`selected`, `status-failed`) on `<tr>` — use `data-selected="true"` or inline styles so `cloudTablePrefs` keys never fragment.
   - **Visible-Only Execution:** Never call `applyTableInteractivity('webhooksTableWrap')` while `#webhooksModal` has `display: none` (`offsetWidth === 0` snaps columns to `105px`).
   - **Sort vs. Resize Guard:** Guard click-to-sort handlers with global `if (isResizing) return;` and style active sort headers using standard `.sorted-asc` / `.sorted-desc` classes (`index.html:840-841`).
   - **Sticky Headers & Dual Scroll:** Wrap `#webhooksTableWrap` with `flex: 1; min-height: 0; overflow: auto;` and apply sticky `<th>` styles (`position: sticky; top: 0; z-index: 20; background: var(--bg-bar);`).
2. **In-Memory Realtime Patching & Persistent Selection:**
   - Patch `cachedWebhookLogs` in place on `INSERT` (prepend & cap at 100), `UPDATE` (match by `id`/`shopify_event_id`), and `DELETE`, then call `renderWebhookLiveConsole()` and (only if modal is visible) `renderWebhooksTable()`.
   - Track `selectedWebhookEventId` in module state so incoming live webhooks or re-sorts never wipe the operator's radio selection before clicking **Manually Run Selected**.
3. **Event Delegation (`system-event-delegator.js`):**
   - Register `click_selectWebhookRow`, `click_filterWebhooksStatus`, `keyup_filterWebhooksSearch`, `click_sortWebhooks`, `click_autoFitWebhooksTable`, and `click_refreshWebhooks` in the existing `switch` delegator. Because `system-event-delegator.js` does not `preventDefault()` on `TR`/`INPUT[type=radio]`, full-row click selection works cleanly.

### UI/UX Strategy (Glanceable Console & Symmetry)
- **Inline Live Console Card (`#paneNexlSalez`, `index.html:3043-3058`):** Match sibling cards (`SHOPIFY ORDERZ`, `SHOPIFY BILLING CSV`, `SKU Alias Manager`) with:
  1. Existing header (`🪝 Webhooks Manager`, `⚡ FORCE SYNC`, `OPEN MANAGER`).
  2. Compact KPI pill strip (`Total`, `Processed`, `Pending`, `Failed`) in a flex row (`gap: 6px`).
  3. Dark monospace mini-feed (`background: #0b1121; border: 1px solid var(--border-color); border-radius: 4px; padding: 10px; max-height: 180px; overflow-y: auto; font-family: monospace; font-size: 10px;`) with `> WEBHOOK_STREAM: LIVE` pulsing status bar showing the 15–20 most recent events (`time`, `topic`, truncated `shopify_event_id`, colored status pill). Clicking a row opens `#webhooksModal` with that event pre-selected.
- **`#webhooksModal` Standardized Layout:** Toolbar above `#webhooksTableWrap` with status filter pills (`All`, `Processed`, `Pending`, `Failed` with live counts), search input (`Event ID / Topic...`), `↻ Refresh`, and `↔️ Auto-Fit`. Footer keeps `Manually Run Selected` (`#btnManuallyRunWebhook`) and `Close`.

---

## 4. Design Decisions & Trade-offs

### Decision 1: Reuse `system-realtime-sync.js` + Metadata Projection (No Second Channel)
- **Chosen:** Route `shopify_webhook_logs` events through the existing `neogleamz-global-sync` channel, immediately stripping `payload` JSONB before caching or emitting downstream.
- **Alternative Considered:** Opening a dedicated `supabaseClient.channel('webhooks-live')` inside `sales-module.js` or polling with `setInterval`. Rejected because it wastes connections/queries and risks duplicate listeners on re-renders.
- **Trade-off Accepted:** Full `payload` JSONB still crosses the Supabase WebSocket layer until a future Broadcast refactor, but client memory/DOM parsing stays lean and zero DB triggers/Edge Function changes are required now.

### Decision 2: Full `applyTableInteractivity` Reuse with Seeded Widths & `createElement` Rows
- **Chosen:** Rebuild the full `<table>` inside `#webhooksTableWrap` on render, use a named `Sel` column (`44px`), keep `tr.className` constant (`wh-row`), build rows via `createElement`/`textContent`, and invoke `applyTableInteractivity('webhooksTableWrap')` only when the modal is visible.
- **Alternative Considered:** Writing a bespoke webhook-only table sort/resize widget or keeping the raw `<table>` with tweaked CSS percentages. Rejected because Neogleamz OS already has a battle-tested cloud-persisted sort/resize/reorder engine, and bespoke table logic violates consistency and maintainability.

### Decision 3: Trigger Auto-Load in `showNexlPane('salez')` + One-Time Age-Guarded Backfill
- **Chosen:** Call `fetchWebhookLogs({ silent: true })` inside `showNexlPane('salez')` (not globally inside `loadData()`), and run the age-guarded SQL backfill flipping the 32 pre-`v1.6.0` `fulfillments/create` rows from `pending` to `processed`.
- **Trade-off Accepted:** If a user sits on an unrelated hub (e.g., `STOCKZ`) and never opens `NEXUZ → SALEZ`, the initial snapshot isn't fetched until they navigate there — keeping app boot fast and lean while guaranteeing instant live data the moment `SALEZ` is viewed (including cold reload directly onto `SALEZ`).
