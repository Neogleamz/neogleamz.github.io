# Plan: Webhook Math Test Harness and Shared Pure-Math Module

**Task:** `chore/webhook-math-test-harness`
**Type:** backend, numbers, tooling
**Logged by:** /wind-down follow-up recovery — 2026-12-24
**Source:** `docs/plans/feat-statz-profit-forensicz-1.md` section 2 roadmap, batch B10 (line 121, "Independent"); risk R14 (line 632, "No automated webhook test").

## Goal
Make the money math in the Shopify webhook testable and single-sourced: a Deno test harness for the webhook plus one shared pure-math module consumed by both the webhook and the browser engine, so the two can never drift.

## Items
1. **Inventory the webhook's money math** in `supabase/functions/shopify-webhook/index.ts` (line numbers at HEAD): `postageCents` (132), `parseLabelTagCents` (75), label precedence block (to line 197), `computeCogs` recursion (453), Stripe-style fee `(tot * 0.029) + 0.30` (493), payout `tot - trueFee` (516-517), refund totals (622-626), per-row `net_profit` (673-674), update-merge net adjustment (~820). Compare each with the engine's counterpart in `assets/js/neogleamz-engine.js` (`getEngineStripeFee`, carrier-row logic, COGS) and list every difference (the webhook still uses a flat 2.9% + $0.30 and a first-active-row fee, while the client uses per-channel estimates).
2. **Shared pure-math module.** One dependency-free ES module (for example `shared/profit-math.js`, no DOM, no Deno or Node APIs) with cent-quantized helpers (half away from zero), fee, COGS-line, net, refund-tax split. The browser loads it as a classic script exposing a namespace (no build step; vanilla JS, no `var`); the Deno function imports it as a module. Decide the directory and the packaging trick that satisfies both (UMD-style wrapper or dual export) and where Supabase's function bundler can read it (functions can only import files under `supabase/functions/`, so a symlink or copy step may be needed; resolve in the plan).
3. **Deno test harness.** `supabase/functions/shopify-webhook/*.test.ts` (or `deno test` in a `supabase/functions/_shared/` folder) covering the shared module with table-driven cases and golden orders from real data (anonymized): standard, discounted gift, partial refund, exchange, multi-quantity, recipe COGS recursion with cycle guard.
4. **Jest parity test.** Keep the existing source-reading tests (`tests/webhook-label-tags.test.js`) and add a Jest test that runs the same golden cases through the engine and asserts identical cents, which locks webhook-engine agreement.
5. **CI/dev command.** Add an `npm` script (for example `test:webhook`) documented in the Reference "Automated Testing Architecture" section; do not require Deno for the main `npm test` so existing hooks stay green.

## Security Considerations
- Pure functions only: no secrets, no network, no environment access in the shared module. Test fixtures must contain no customer PII (names, emails, addresses are stripped or hashed; order numbers only).
- Do not change webhook behavior in this task (pure refactor with parity tests); any behavior change belongs to `feat/profit-engine-corrections`. The signature verification and admin-JWT replay code stays untouched.
- Client side uses native DOM and Web APIs only; no frameworks, no Node shims.

## Database Changes
None.

## Deploys & Owner Approvals
Refactoring `shopify-webhook` to import the shared module changes a production function, so it requires the owner's explicit yes before deploy (`npx supabase functions deploy shopify-webhook --no-verify-jwt`, run from `main` at the end of `/ship-it`). Tests and the shared module alone need no approval. Installing Deno locally is a developer-machine step the owner should approve.

## Out-of-scope findings
- (none logged yet)

## Verification
- `deno test` for the harness; `npm test` (Jest parity suite plus all existing suites); `npx eslint .`; `node scripts/xss-audit.js`.
- Prove parity: for each golden order, webhook-computed `net_profit`, `cogs_at_sale`, `transaction_fees` equal the stored values produced before the refactor (read-only comparison against the live ledger via the Supabase MCP).

## Files Touched
- supabase/functions/shopify-webhook/index.ts
- supabase/functions/_shared/profit-math.ts (or shared JS module, location decided in item 2)
- supabase/functions/shopify-webhook/*.test.ts
- assets/js/neogleamz-engine.js
- assets/js/ (new shared math script, loaded in index.html)
- index.html
- tests/webhook-label-tags.test.js
- tests/ (new parity test)
- package.json

> This is a recovery stub; /bucketlist's pre-task swarm produces the full batch plan.
