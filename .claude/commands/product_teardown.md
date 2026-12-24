---
model: opus
description: "Reverse-engineers a competitor app or UI pattern into a written teardown map (HTML structure, CSS layout, vanilla-JS interaction logic, 4-state behavior) before an Epic is planned. Read-only; writes only the teardown doc. (triggers: /product_teardown, teardown this app, reverse-engineer this UI, how does X do this)"
allowed-tools: Read, Grep, Glob, Write, mcp__plugin_playwright_playwright__browser_navigate, mcp__plugin_playwright_playwright__browser_snapshot, mcp__plugin_playwright_playwright__browser_take_screenshot, mcp__plugin_playwright_playwright__browser_console_messages
---

# The Passive Product Teardown Protocol

When the owner asks to inspect a competitor app, reverse-engineer a UI pattern, or run a "teardown" before an Epic, map it with this sequence. Passive: you document, you do not build.

1. **Ingestion & reconnaissance:**
   - Analyze any screenshots or HTML fragments the owner provides.
   - If a public URL is available, explore it with the Playwright browser tools (`browser_navigate`, `browser_snapshot`, `browser_take_screenshot`) to read the real DOM structure, flexbox strategy and event behavior (e.g. click to edit, blur to save). Never type credentials, never log in for the owner, never submit forms or change data; screenshots only under `scratch/` (CLAUDE.md § Plugins & precedence, Playwright rules). If Playwright is unavailable, ask the owner for screenshots or saved HTML instead.
2. **Deconstruction (the 4-state matrix):** account for Loading, Error, Empty and Success states, and how the UI keeps state without a framework (hidden inputs, `contenteditable`, CSS class toggles).
3. **Artifact:** write `docs/plans/research/<product>-teardown.md` (lowercase product name, hyphens; that folder already exists; never the repo root). It MUST contain:
   - **UI Architecture:** explicit HTML structure patterns.
   - **CSS Topology:** how flexbox/grid is used.
   - **Interaction Logic:** the vanilla JS needed to mimic it (e.g. `element.addEventListener('focusout', ...)`), shown as short illustrative snippets inside the doc only.
   - **Fit for Neogleamz OS:** which ideas respect CLAUDE.md § Hard constraints and § UI design standards, and which do not.
4. **Hard stop, then route:** write no feature code. Show the owner the doc path and a plain-English summary, then **finish through `/idea-intake`** so the roadmap becomes tracked Bucket List tasks (plan docs plus `[Type:]` and `[Files:]` tags). Pass `/idea-intake` the teardown doc path so the new plan doc links to it and the doc is included in the `chore(ledger): [/idea-intake] ...` commit (`/idea-intake` stages only exact paths, so an unlisted teardown doc would stay untracked and show up later as a loose end). Anything you noticed but are not recommending gets a follow-up tag per CLAUDE.md § No orphaned findings. Implementation only starts later via `/bucketlist`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

### 🔬 Teardown Complete — `<Product>`

| Gate | Result | Detail |
|---|---|---|
| 🔎 Recon | ✅/⏭️ | Live DOM read via Playwright, or screenshots supplied |
| 🧱 4-state matrix | ✅ | Loading / Error / Empty / Success covered |
| 📄 Artifact | ✅ | Link to `docs/plans/research/<product>-teardown.md` |
| 🧷 Follow-ups | ✅ | N found · N fixed · N logged · N no-task |

> [!TIP]
> Next: run `/idea-intake` to turn the roadmap into Bucket List tasks.
