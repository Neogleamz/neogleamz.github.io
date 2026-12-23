# Implementation Plan: `feat/webhooks-manager-live-console`

*Derived from `/brainstorm` ADR: [docs/architecture/webhooks-manager-live-console.md](../architecture/webhooks-manager-live-console.md)*

## Design Decisions & Rationale

The Webhooks Manager in **NEXUZ → SALEZ** currently shows a static `"System ready. Awaiting webhook events."` placeholder until `OPEN MANAGER` is clicked, leaves `#webhooksModal` rendered as an unstyled auto-layout table with misaligned headers and a ~60%-wide radio column (no sorting, resizing, filtering, or search), and displays **32** historical `fulfillments/create` rows stuck at `'pending'` from before `v1.6.0`.

We adopt a **zero-new-channel, standard-reuse architecture**:
- **Reuse `neogleamz-global-sync` Realtime bus:** `public.shopify_webhook_logs` is already in `supabase_realtime` (`supabase/migrations/00000000000000_schema.sql:3901`). Projecting `newRecord`/`oldRecord` down to metadata-only (`id, shopify_event_id, topic, status, created_at`) inside `system-realtime-sync.js` keeps live updates instantaneous without retaining heavy Shopify JSONB `payload` blobs in client memory or opening duplicate WebSocket channels.
- **Trigger auto-load in `showNexlPane('salez')`:** Loads both on cold reload directly onto SALEZ and on tab switch right beside `renderAliasManager()`, without adding boot latency to unrelated hubs.
- **Reuse `applyTableInteractivity('webhooksTableWrap')`:** Gives `#webhooksModal` identical drag-to-resize, drag-to-reorder, click-to-sort, sticky headers, and `cloudTablePrefs` persistence as every other table in Neogleamz OS — avoiding `applyTableInteractivity` pitfalls by using a non-empty `Sel` header seeded to `44px`, constant `tr.className` (`wh-row` + `data-selected="true"`), full `<table>` rebuilds per render, and visible-only invocation.
- **XSS-immune DOM construction:** Building mini-feed items and table rows with `document.createElement` + `.textContent` (and `input.value = ...`) eliminates attribute-breakout and `ADD_TAGS`/`ADD_ATTR` bypass risks from raw DB strings (`shopify_event_id`, `topic`, `status`, `err.message`).

---

## Phase 1: One-Time Historical Data Cleanup (Live DB)

Before (or alongside) UI verification, run the age-guarded backfill on the linked Supabase project (after confirming no in-flight deliveries):

```sql
UPDATE public.shopify_webhook_logs
SET status = 'processed'
WHERE status = 'pending'
  AND topic IN ('fulfillments/create', 'products/create', 'products/update')
  AND created_at < now() - interval '10 minutes';
```

Verify afterward:
```sql
SELECT topic, status, COUNT(*)
FROM public.shopify_webhook_logs
GROUP BY topic, status
ORDER BY topic, status;
```

---

## Phase 2: Realtime Metadata Projection (`assets/js/system-realtime-sync.js`)

### `[MODIFY]` `assets/js/system-realtime-sync.js`
1. Add allowlisted lookup in `getGlobal()` for `applyWebhookLogRealtimeEvent` (if exposed on `window`) or `fetchWebhookLogs`.
2. Add a `if (table === 'shopify_webhook_logs')` handler in the `postgres_changes` listener that **immediately strips `payload`** before calling downstream:
   ```js
   const rec = eventType === 'DELETE' ? (oldRecord || {}) : (newRecord || {});
   const slim = {
       id: rec.id,
       shopify_event_id: rec.shopify_event_id,
       topic: rec.topic,
       status: rec.status,
       created_at: rec.created_at
   };
   if (typeof window.applyWebhookLogRealtimeEvent === 'function') {
       window.applyWebhookLogRealtimeEvent(eventType, slim);
   }
   ```
   - Never push full `newRecord` (with JSONB `payload`) into any global cache array.
   - Do not open a second Supabase Realtime channel or add `setInterval` polling.

---

## Phase 3: Inline Live Console Card & Standardized `#webhooksModal` (`index.html`)

### `[MODIFY]` `index.html`
1. **Inline Card (`#paneNexlSalez`, `L3043-3058`):**
   - Keep header (`🪝 Webhooks Manager`, `⚡ FORCE SYNC`, `OPEN MANAGER`).
   - Replace centered static `<span id="webhookStatsSummary">` with:
     - **KPI pill strip:** `#webhookKpiBar` (flexbox row, `gap: 6px`) displaying `Total`, `Processed`, `Pending`, `Failed` pills.
     - **Live console header bar:** `> WEBHOOK_STREAM: LIVE` with pulsing green status dot and `#webhookStatsSummary` compact status line.
     - **Scrollable mini-feed:** `#webhookLiveFeed` (`background: #0b1121; border: 1px solid var(--border-color); border-radius: 4px; padding: 8px 10px; max-height: 180px; overflow-y: auto; font-family: monospace; font-size: 10px; flex: 1; min-height: 120px;`) showing the 15–20 most recent webhook events.
2. **Standardized `#webhooksModal` (`L6992-7018`):**
   - Expand modal max-width smoothly (`width: 95vw; max-width: 1180px; max-height: 85vh;`).
   - Add toolbar above table:
     - Status filter pills (`All`, `Processed`, `Pending`, `Failed` with live counts, `data-click="click_filterWebhooksStatus"`, `data-status="..."`).
     - Search input (`#webhookSearchInput`, placeholder `"Search Event ID or topic..."`, `data-keyup="keyup_filterWebhooksSearch"`).
     - `↻ Refresh` button (`data-click="click_refreshWebhooks"`).
     - `↔️ Auto-Fit` button (`data-click="click_autoFitWebhooksTable"`).
   - Replace raw `<table>` wrapper with `<div id="webhooksTableWrap" style="flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--border-color); border-radius: 6px; background: var(--bg-panel);"></div>` (full `<table>` rebuilt inside on render by `renderWebhooksTable()`).
   - Keep footer buttons: `Manually Run Selected` (`#btnManuallyRunWebhook`) and `Close`.
3. **Auto-Load Hook (`showNexlPane`, `L5030-5042`):**
   - Right beside `if (paneId === 'salez' && typeof renderAliasManager === 'function') renderAliasManager();`, add:
     ```js
     if (paneId === 'salez' && typeof window.fetchWebhookLogs === 'function') {
         window.fetchWebhookLogs({ silent: true });
     }
     ```

---

## Phase 4: Webhook Console State, Table Renderer & Safe DOM (`assets/js/sales-module.js`)

### `[MODIFY]` `assets/js/sales-module.js`
1. **Module State:**
   - `cachedWebhookLogs = []` (capped at 100 metadata-only rows)
   - `webhookLogsFetchInFlight = false`
   - `selectedWebhookEventId = null` (preserved across Realtime updates, filters, and sorts)
   - `webhookStatusFilter = 'all'` (`'all' | 'processed' | 'pending' | 'failed'`)
   - `webhookSearchQuery = ''`
   - `webhookSortState = { col: 'created_at', dir: 'desc' }`
2. **`fetchWebhookLogs({ silent = false } = {})`:**
   - Guard with `webhookLogsFetchInFlight`.
   - Select metadata only: `.select('id, shopify_event_id, topic, status, created_at').order('created_at', { ascending: false }).limit(100)`.
   - Only show loading state in `#webhooksTableWrap` if `!silent` and modal is open.
   - Always call `renderWebhookLiveConsole()`, and call `renderWebhooksTable()` only if `#webhooksModal` is visible (`style.display !== 'none'`).
   - On error, render error message safely via `textContent` (never raw HTML interpolation).
3. **`window.applyWebhookLogRealtimeEvent(eventType, slim)`:**
   - `INSERT`: prepend if not already present by `id`/`shopify_event_id`, cap array at 100.
   - `UPDATE`: replace matching entry by `id`/`shopify_event_id` (or prepend if new).
   - `DELETE`: remove matching entry by `id`/`shopify_event_id`.
   - Re-render `renderWebhookLiveConsole()`; re-render `renderWebhooksTable()` only when `#webhooksModal` is visible.
4. **`renderWebhookLiveConsole()`:**
   - Update KPI pill counts (`Total`, `Processed`, `Pending`, `Failed`) using `textContent`.
   - Render top 20 entries into `#webhookLiveFeed` via `document.createElement` + `textContent`: timestamp, topic, truncated `shopify_event_id`, and allowlisted color status pill.
   - Clicking a mini-feed row triggers `data-click="click_openWebhookFromFeed"` with `data-event-id`, opening `#webhooksModal` with that row pre-selected.
5. **`renderWebhooksTable()` (Standardized `applyTableInteractivity`):**
   - Filter `cachedWebhookLogs` by `webhookStatusFilter` and `webhookSearchQuery`, then sort by `webhookSortState`.
   - Seed default column widths in `window.cloudTablePrefs['webhooksTableWrap_wh-row']` if absent: `{ Sel: '44px', 'Event ID': '240px', Topic: '180px', Timestamp: '180px', Status: '110px' }`.
   - Rebuild the full `<table style="border-collapse: separate; border-spacing: 0;"><thead>...</thead><tbody id="webhooksTableBody">...</tbody></table>` inside `#webhooksTableWrap` using `createElement` + `textContent`.
   - Every `<th>` uses sticky header styling (`position: sticky; top: 0; z-index: 20; background: var(--bg-bar); box-shadow: inset 0 -1px 0 var(--border-color), inset -1px 0 0 var(--border-color); border: none;`), non-empty text (`Sel`, `Event ID`, `Topic`, `Timestamp`, `Status`), `data-click="click_sortWebhooks"`, `data-col`, and `.sorted-asc` / `.sorted-desc` classes.
   - Every `<tr>` uses constant `className = 'wh-row'` (preserving `cloudTablePrefs` key integrity), `data-click="click_selectWebhookRow"`, `data-event-id`, and `data-selected="true"` highlight styling.
   - Radio input sets `input.value = String(log.shopify_event_id ?? '')` and `input.checked = (selectedWebhookEventId === log.shopify_event_id)`.
   - Call `if (typeof applyTableInteractivity === 'function') applyTableInteractivity('webhooksTableWrap');` **only after modal is visible**.
6. **Event Handlers & Replay Compatibility:**
   - Implement `window.click_selectWebhookRow(el)`, `window.click_openWebhookFromFeed(el)`, `window.click_filterWebhooksStatus(el)`, `window.keyup_filterWebhooksSearch(el)`, `window.click_sortWebhooks(el)` (with `if (typeof isResizing !== 'undefined' && isResizing) return;`), `window.click_autoFitWebhooksTable()`, and `window.click_refreshWebhooks()`.
   - Update `click_manuallyRunWebhook()` to read `selectedWebhookEventId` (falling back to checked radio input) and clear/refresh cleanly.
   - Update `click_openWebhooksModal()` to set `modal.style.display = 'flex'`, render the table + apply interactivity, and run `fetchWebhookLogs({ silent: true })`.

---

## Phase 5: Event Delegation (`assets/js/system-event-delegator.js`)

### `[MODIFY]` `assets/js/system-event-delegator.js`
Register `switch` cases following existing repo conventions:
- `click_selectWebhookRow`
- `click_openWebhookFromFeed`
- `click_filterWebhooksStatus`
- `keyup_filterWebhooksSearch`
- `click_sortWebhooks`
- `click_autoFitWebhooksTable`
- `click_refreshWebhooks`

---

## Verification & Testing Plan

### Automated Gates
- `npm test` — 59/59 tests pass (0 failures).
- `npx eslint .` — 0 errors, 0 warnings.
- XSS Audit — 0 new violations (verify zero raw HTML interpolation of DB fields in webhook console/modal).

### Live & Browser Verification (`127.0.0.1:5500`)
1. Run the age-guarded SQL backfill and confirm `SELECT topic, status, COUNT(*)` shows **0** historical stuck `pending` `fulfillments/create` rows.
2. **Cold Reload on NEXUZ → SALEZ:** Confirm the inline **Webhooks Manager** card immediately populates KPI pills + recent events mini-feed without clicking `OPEN MANAGER`.
3. **Live Realtime Update:** Leave **NEXUZ → SALEZ** open and trigger a **⚡ FORCE SYNC** (or Shopify webhook); confirm the new event prepends into `#webhookLiveFeed` and increments the KPI counts automatically with zero page refresh.
4. **Standardized `#webhooksModal` Table:** Click `OPEN MANAGER` (or click a mini-feed row); verify:
   - Aligned sticky headers (`Sel`, `Event ID`, `Topic`, `Timestamp`, `Status`) — no 60%-wide radio column.
   - Drag-to-resize columns, drag-to-reorder columns, `↔️ Auto-Fit`, and click-to-sort all work and persist across modal close/reopen.
   - Status filter pills (`All`/`Processed`/`Pending`/`Failed`) and search input filter cleanly.
   - Selecting a row preserves selection even when a live Realtime event arrives, and **Manually Run Selected** replays successfully.
