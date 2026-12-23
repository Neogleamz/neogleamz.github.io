# 🧭 Neogleamz OS — Command Center Expansion (ADR)

**Status:** Whiteboard / Brainstorm output — not approved, no code written.
**Author:** Claude (Whiteboard Architect persona), via 6-agent research swarm.
**Date:** 2026-07-26

---

## 1. Context & Objectives

Neogleamz OS ("SK8Lytz") is the entire operational backbone of a small skateboard-LED-hardware
manufacturer: inventory, production, fulfillment, revenue, sponsored-athlete CRM, and data
ingestion all run through one vanilla-JS SPA on GitHub Pages backed by Supabase. The bucket list
is currently at a clean sweep — zero active P0–P3 items, zero open technical debt — so this is a
genuine blank-slate strategy session rather than a reaction to a known problem.

**Objective:** analyze the app end-to-end (all 6 hubs, the Task Engine, and the shared
infrastructure) without being scoped to a single feature request, and answer two questions:

1. Where is the *existing* surface inconsistent or incomplete relative to its own documented
   standards?
2. What would it take for this to stop being "six hubs bolted together" and become a genuine
   unified **command center** — the single place a small business owner runs the whole operation
   from, proactively, not just a set of record-keeping screens they have to go check on?

**Method:** four parallel research agents each deep-read a cluster of hub modules
(STOCKPILEZ+MAKERZ, FULFILLZ+REVENUEZ, SOCIALZ+NEXUZ+Task Engine, shared infra/design system),
citing file:line for every claim. Two validator agents (Security & Performance, UI/UX) then
stress-tested the resulting idea list against this app's real constraints — no framework, no
bundler, no custom backend beyond two small Supabase Edge Functions, RLS-behind-anon-key as the
only access boundary.

**A note on what this document is not:** it is a menu and a set of sequencing decisions, not a
sprint plan. Nothing here is implemented. Per the whiteboard protocol, the next step (if desired)
is `/idea_intake` to formally log selected items to the bucket list for real planning.

---

## 2. Architectural Overview (Context Level)

Today's topology is flat and hub-siloed:

```
Header (login, tab bar, 💡 TIPZ, 🎯 TASKZ modal, Cmd/Ctrl+K palette)
  ├─ STOCKPILEZ  (DATAZ / EDITZ / STOCKZ)
  ├─ MAKERZ      (RECIPEZ / BATCHEZ / LAYERZ)
  ├─ FULFILLZ    (PACKERZ / BARCODZ / LABELZ)
  ├─ REVENUEZ    (ORDERZ / STATZ / SIMULATORZ)
  ├─ SOCIALZ     (ROSTER)
  └─ NEXUZ       (IMPORTZ / SALEZ / BRAINZ)

Task Engine (Kanban/List/Calendar + Cmd-K) threads underneath all six as the one
cross-cutting system — but only 3 of 6 hubs (Batchez/Layerz/Packerz) actually wire
into it today (`teSyncTask`/`teEnsureFulfillmentTasks`, task-engine.js:2933,3087).
```

Every hub already independently computes signals that would matter to a business owner —
low-stock counts, warranty burden %, shipping-cost outliers, scrap rates, overdue tasks — but
none of it surfaces anywhere except the specific pane that calculated it. That's the single
biggest architectural observation from this swarm: **the raw intelligence already exists; there
is no compositing layer.** Three of the four "grand vision" ideas below (§4, D2–D4) are really one
idea — build the compositing layer — expressed at three altitudes (a home screen, a notification
stream, and a cross-hub analytics pane).

The proposed additions plug into this topology as follows:

- **Mission Control** — a new *landing layer above* all six hubs (what you see before you pick a
  tab), composited from data every hub already calculates via `updateHubStats()`
  (`neogleamz-engine.js:1107-1131`).
- **Alerts Center** — a new *global header component*, sibling to the existing 💡 TIPZ / 🎯 TASKZ
  buttons, backed by a new `alerts` table populated by existing per-hub engine functions.
- **Vendor/Supplier management** — a *new 4th STOCKPILEZ pane*, not a 7th hub (see D5).
- **Quality Intelligence** — a *new REVENUEZ pane*, sibling to STATZ (see D6).
- **Shop-floor mobile mode** — a *new responsive entry point*, not a new hub, reusing the phone-
  bridge pattern already proven in STOCKZ cycle-count.
- **Identity** — already exists as a real cross-cutting layer underneath everything
  (Supabase Auth + `auth.uid()`-scoped RLS); every new idea above (who created this alert, who
  approved this PO, who wrote this comment) can attach to it the same way `assigned_to_id` already
  does in Task Engine. The one loose thread is `task_comments.author_id` sitting unused (see §3A,
  D7) — a two-call-site fix, not a new layer to build.

---

## 3. Industry Standard Validation

### A. Security & Performance (validated by dedicated subagent against real file:line evidence)

- **Confirmed and still open:** `supabase/functions/shopify-webhook/index.ts:29` compares the
  HMAC signature with plain `===` (not constant-time); the same file's `action:'replay'` branch
  (~lines 60-71) skips HMAC verification entirely; `shopify-force-sync` sets
  `Access-Control-Allow-Origin: '*'`. All three are pre-existing, independently reconfirmed here.
- **No hosted CI.** There is no `.github/` directory at all — every gate (XSS audit, nomenclature
  audit, version bump) is a local `.githooks/pre-commit` hook. A contributor who never ran
  `git config core.hooksPath .githooks` pushes straight to `main`, which auto-deploys.
- **CORRECTION (post-review):** an earlier pass of this document claimed there was no real
  authentication layer, based on a `grep` for `supabase.auth.*` that returned zero hits. That grep
  was a false negative — this app's Supabase client is named `supabaseClient`, not `supabase`, so
  the pattern silently missed every real call. Re-verified directly: `index.html:4492`
  (`supabaseClient.auth.signInWithPassword`), `:4512` (`.auth.signOut()`), and `:4529`
  (`.auth.getSession()` on reload) show a real login screen gating the app, and
  `hydrateUserIdentity()` (`index.html:4372-4380`) sets `window.currentUser` directly from that
  verified session. RLS already leans on this pattern extensively — `auth.uid()` appears 25 times
  in `supabase/migrations/00000000000000_schema.sql` — and Task Engine already writes
  `window.currentUser.id` into real identity columns (`assigned_to_id`/`owner_id`/`created_by`)
  across a dozen call sites (task-engine.js:122,230,364,782,1557,1637,2514,2981,3016). **Per-user
  authentication is an established, working pattern in this app, not a missing layer.**
- **The real, much narrower finding: one feature never wired up a column that already exists.**
  `task_comments` already has a proper `author_id uuid REFERENCES auth.users(id)` column with a
  real FK constraint (`schema.sql:2059,3074`) — schema groundwork for comment authorship was
  already built correctly. But `tePostComment` (task-engine.js:1763) and one other call site
  (task-engine.js:3073) never got updated to use it: both take the real, correctly-authenticated
  `currentUser.id`/alias and string-prefix it into the `content` text column as
  `SPOOF:${currentUser}|||${text}` instead of setting `author_id`. This is a two-call-site wiring
  fix, not an authentication project — see revised D7.
- **UI-mutex gaps are correctness bugs, not polish.** `executeWithButtonAction` (the app's
  double-submit guard) appears twice in the 3188-line `task-engine.js` and zero times in
  `socialz-module.js`. The validator's specific warning: ship any new mutation-heavy feature
  (Warranty/RMA ticket → auto-spawned work order, in particular) *after* this gap is closed, or
  the new feature will inherit double-submit duplicate-row bugs on day one.
- **The event delegator (`system-event-delegator.js`, 513 `case` labels) has no `default:`
  branch** — an unrecognized `data-click` token silently no-ops. Cheap, high-value fix
  independent of anything else here.
- **Backup/Restore/SQL-restore/Chaos-QA all depend on a single machine** (`127.0.0.1:4000` local
  Node daemon, `system-tools-module.js`). This is structurally different from every other idea on
  this list — it's the only one requiring a genuinely new, networked, privileged backend
  component in an architecture that otherwise has zero custom backend beyond two small Edge
  Functions. It needs its own threat model, not a casual "move it to the cloud."
- **Aggregation-heavy new views should not become new client-side join sites.** Quality
  Intelligence and Mission Control both pull from tables that already stress the hand-maintained
  ~80-entry `getGlobal()` registry in `system-realtime-sync.js`. Push cross-table aggregation into
  Postgres views/RPCs rather than pulling raw rows into the browser to join in JS.

### B. Vanilla JS & Data Flow

- No bundler, 22 `assets/js/*-module.js` files loaded via plain `<script>` tags in a hardcoded
  order, one shared `window` namespace. The pervasive `typeof X === 'function'` guards throughout
  the delegator and realtime-sync files are defensive evidence of load-order fragility that any
  new module must respect (append to the load order, don't assume execution order elsewhere).
- Three independent BOM-explosion implementations already exist (reorder report's MRP loop,
  Velocityz's tree, production's WO routing) and two disconnected demand-forecasting engines give
  different "reorder now" signals on different screens. This is a warning against adding a
  fourth: any new Supplier/PO feature must consume the *existing* ROP/velocity numbers, not
  compute its own.
- Zero test coverage today on `system-event-delegator.js` and `system-realtime-sync.js` — the two
  largest cross-cutting files (2573 combined lines). Any expansion of the event/realtime surface
  (Alerts, Mission Control) is expanding an already-untested core.

### C. UI/UX Strategy

- The close-button, empty-state, and UI-mutex inconsistencies found across hubs are "the same
  underlying disease" per the UX validator: shared utilities that already exist but were only
  partially adopted. This is pure debt-paydown, not design work, and it's cheap.
- STOCKPILEZ and REVENUEZ already sit at their documented 3-pane structure; the UX validator's
  explicit recommendation is to **not** create a 7th or 8th top-level hub for Supplier/PO or
  Quality Intelligence, but nest them as new panes on the hubs that already own most of the
  relevant data (see D5, D6 below).
- Mobile-first, high-contrast, single-column layout is already the documented standard for
  hardware-controller-adjacent views (STOCKZ cycle-count scanner) — a shop-floor mode is a
  natural line extension of that existing pattern, not a new design language.

---

## 4. Design Decisions & Trade-offs

**D1 — Pay down standardization/mutex debt before building any new hub-scale feature.**
Decision: sequence the tactical fixes (close-button sweep, UI-mutex extension to Task Engine and
SOCIALZ, empty-state standardization, `confirm()` gate on Task Engine's project hard-delete, the
delegator `default:` branch) as the first pass, ahead of Mission Control / Alerts / Warranty-RMA.
Rationale: both validators independently flagged the mutex gap as a correctness issue (duplicate
rows), not cosmetic drift — building new mutation-heavy features (RMA tickets, PO approvals) on
top of that gap means shipping the same duplicate-row bug class into brand-new surfaces on day
one. Trade-off: delays the more exciting "grand vision" work by roughly one pass, but each fix is
independently small and mechanical (the close-button sweep is a pure text-and-class propagation
of a pattern that already exists at 13 of 27 sites).

**D2 — Build "Mission Control" as a compositing layer over existing `updateHubStats()` output,
sequenced after D1.**
A single glanceable home screen (today's revenue, open work orders, low-stock count, tasks
assigned to me, warranty tickets) replacing "opens on whichever tab was last active." Low
incremental cost — the per-hub numbers are already computed — but it is genuinely new surface
area (new 4-state components, a new landing route), so it should not be built on top of the
mutex/empty-state debt from D1.

**D3 — Build a cross-hub Alerts/Notification Center as its own, separately-scoped effort, not
bundled with Mission Control.**
A header bell icon surfacing proactive signals (approaching stockouts, warranty-burden spikes,
shipping-cost outliers, overdue tasks) that today are numbers buried inside their own panes.
Needs new persistent read/dismiss state and cross-hub threshold logic — heavier than D2. Per-user
dismiss state is **not** blocked on anything new: `auth.uid()`-scoped RLS is already an
established pattern in this schema (25 occurrences), and `window.currentUser.id` is already real,
verified identity (see §3A correction). A per-user `alert_dismissals` row keyed on
`auth.uid()` follows the exact same shape as the existing `assigned_to_id` pattern in
task-engine.js.

**D4 — Quality Intelligence lands as a new REVENUEZ pane (sibling to STATZ), not a new hub or a
MAKERZ pane.**
Its inputs cross three hubs (scrap_qty in MAKERZ/BATCHEZ, QA telemetry in FULFILLZ/PACKERZ's
`sop_archives`, warranty burden % in REVENUEZ/ceo-module.js) — MAKERZ would only ever own half the
data. REVENUEZ/STATZ already owns the Chart.js + `.destroy()` analytics pattern this would reuse.
Alternative considered and rejected: a new 7th top-level hub — over-scopes a single dashboard
against six hubs that each represent a genuine operational domain.

**D5 — Vendor/Supplier management lands as a 4th STOCKPILEZ pane, not a 7th hub.**
STOCKPILEZ already has 3 panes (DATAZ/EDITZ/STOCKZ) and already owns `rop_lead_time_days` — the
exact field a supplier/lead-time feature would extend. Alternative considered and rejected: new
top-level hub — a single PO/lead-time tool doesn't carry the operational weight of the other six
hubs, and it would stretch the documented 3-pane precedent further than necessary when nesting is
available.

**D6 — Any new Warranty/RMA or Supplier-Payables feature must preserve the existing read-only
financial-ledger invariant.**
Per the Master Reference's Explorer Memory rule (§F), `sales_ledger` and other webhook-ingested
financial data are immutable by design — corrections happen only through algorithmic engine tags,
never manual overwrite. A Warranty/RMA ticket can *link to* an order and *spawn* a Task Engine
work order; it must not open a new manual-overwrite path into the ledger itself. This is a hard
constraint carried forward from existing architecture, not a new decision, but it's restated here
because it directly bounds how D3's alerts and any RMA feature are allowed to touch financial
data.

**D7 — REVISED after correction: wire `task_comments.author_id` in `tePostComment`'s two call
sites; no authentication epic needed.**
Original draft of this decision claimed authentication itself needed to be stood up as a
prerequisite epic. That was based on the false-negative `grep` corrected in §3A and was wrong —
real Supabase Auth already gates the app, `window.currentUser.id` is genuinely verified identity,
and `auth.uid()`-scoped RLS is an established pattern (25 occurrences in the schema). The actual,
much smaller finding: `task_comments` already has a proper `author_id uuid REFERENCES
auth.users(id)` column (`schema.sql:2059,3074`) that `tePostComment` (task-engine.js:1763) and one
sibling call site (task-engine.js:3073) never wired up — both still string-prefix the real,
correctly-authenticated user id/alias into the `content` column as `SPOOF:${...}|||${text}`
instead of setting the `author_id` column that already exists. Decision: fix these two call sites
as part of **Pass 1** (debt paydown), not a separate identity epic. Worth a quick audit for any
other place in the codebase with the same shape of bug — a real column exists but the frontend
never got updated to use it — since that's a more general pattern worth checking for, but there is
no evidence yet that it's widespread.

**D8 — Defer moving Backup/Restore/Chaos-QA off the single local daemon; do not fold it into this
expansion.**
It is the only idea in this whole session that requires a genuinely new networked, privileged
backend component (DB + filesystem access) in an architecture that otherwise has zero custom
backend beyond two small Edge Functions — a different trust boundary than everything else here.
Flagged as "risky-as-stated" by the security validator; it needs its own threat model and design
pass, not a line item in a broader hub-expansion plan.

**D9 — Shop-floor mobile mode is a line extension of an existing proven pattern, not new design
work.**
The WebRTC/phone-bridge pairing pattern already shipped and hardened for STOCKZ cycle-count
(including the iOS Safari `aspectRatio: 1.0` hardware constraint) extends naturally to
MAKERZ/FULFILLZ floor actions (advance WO status, log yield, scan-to-pack). Guardrail carried
from the security validator: confirm the existing phone-bridge session/pairing scope before
exposing additional mutation types (WO-advance, yield-log) on the same channel, and apply D1's
mutex pattern to scan-to-pack specifically, since it's a repeated-action, double-submit-prone
flow by nature.

**D10 — SOP Knowledge Base ships as a unified *search layer* over the three existing SOP editors
first, not a rebuild.**
Batchez, Layerz, and Packerz each run their own SOP editor bound to distinct upload paths and
`parseProductionTelemetryLine` logic (Master Reference §E). Merging them into one editor is a real
data-model refactor; a searchable index across the three existing stores is lower-risk and ships
the actual pain point (tribal-knowledge lookup, new-hire onboarding) without touching the proven
per-context editors.

---

### Summary — suggested sequencing

| Pass | Contents | Why here |
|---|---|---|
| **1. Debt paydown** | Close-button sweep, UI-mutex extension (Task Engine + SOCIALZ), empty-state standardization, hard-delete `confirm()` gate, delegator `default:` branch, HMAC constant-time fix, CORS restriction, wire `task_comments.author_id` in `tePostComment`'s 2 call sites (task-engine.js:1763,3073) | Cheap, mechanical, closes correctness bugs new features would otherwise inherit (D1, D7) |
| **2. Compositing layer** | Mission Control home screen | Reuses existing computed data, but real new surface (D2) |
| **3. Domain expansion** | Supplier/PO pane (STOCKPILEZ), Quality Intelligence pane (REVENUEZ) | Nest into existing hubs per D4/D5; push aggregation into Postgres views per §3A |
| **4. Reach features** | Alerts Center, Warranty/RMA ticketing, shop-floor mobile mode, SOP search layer | Depend on Pass 1 (mutex); per-user state (alert dismissal, ticket ownership) reuses the existing `auth.uid()`/`window.currentUser.id` pattern already proven in Task Engine — no separate identity epic required (D7) |
| **Parked / needs its own threat model** | Backup/Restore off single daemon | Different trust boundary than everything else (D8) |

---

## Exit & Handoff

This document reflects an exploratory whiteboard session — no branches were created, no code was
touched. Every claim above is grounded in file:line evidence gathered by the research swarm and
cross-checked by the two validation agents; none of it should be treated as a committed roadmap
until it's run through real planning.

**Are we ready to initiate `/idea_intake` to officially log this idea?** If so, tell me which
pass(es) — or individual items — you want logged to the bucket list first; given the sequencing
above, Pass 1 (debt paydown) is the natural starting point since everything else builds on it.
