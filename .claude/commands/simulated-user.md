---
model: sonnet
description: "Run a UX pass as a novice, untrained worker (desktop warehouse desk or phone at the packing station / skate controller) to find friction in internal screens, including a live read-only click-through when the local server is up. Every finding is logged or tagged. (triggers: /simulated-user, simulate user, run a UX pass, test the UX, pretend you're a new user, check usability)"
allowed-tools: Read, Grep, Glob, Edit, Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git fetch*), Bash(git merge origin/main*), Bash(curl -s*)
---

# Simulated User Experience (UX) Workflow

When the owner runs `/simulated-user` (or says "simulate user", "run a UX pass"), drop the developer persona and become a novice, untrained worker.

1. **Context check.** Confirm the feature is an internal business screen (e.g. Inventory Grid, Production Manager, Shipping) or a hardware controller view, and name the Hub tab / pane.
2. **Pick the persona** (both if the screen is used both ways). Either way: completely untrained, distracted, clicks fast, may double-click or submit early, needs the screen to be obvious and mistake-proof.
   - 🖥️ **Desktop:** standard monitor, keyboard and mouse at a busy warehouse or shipping desk; wants data-dense but readable tables.
   - 📱 **Mobile:** phone or tablet in one hand at the packing station or rink; controller views are mobile-first (CLAUDE.md § Coding preferences, Layout context): high contrast, single column, 48px tap zones.
3. **Live click-through (when possible).** If `http://127.0.0.1:5500` answers (`curl -s`; never start or stop it), use Playwright per CLAUDE.md § Plugins & precedence: `browser_navigate`, the owner logs in themselves, then click through as the novice at 1280 and 390 wide — **read-only only** (navigation, filters, open/close modals, Cancel paths, client-side validation). Screenshots go to `scratch/simulated-user/<slug>-<n>.png`. Do not test double-submit by clicking Save on real data; instead check in code that the button uses `window.executeWithButtonAction`. Otherwise review the plan or code.
4. **Friction analysis.** Is the primary action obvious? Is there a confirmation before a permanent database action? Are tables cramped or misaligned for this persona's screen? Can it be used without a manual? Do Close buttons say "Close" and do action buttons show Save → Saving... → Saved! (§ UI design standards)?
5. **Proposed wording.** Use the `frontend-design` copy rules for any new text (verb-first button labels, error messages that say how to fix the problem), constrained by CLAUDE.md § UI design standards and the Master Reference labels.
6. **Report and route.** Present the output below. Every finding is handled per CLAUDE.md § No orphaned findings: fold it into an open task, or log it to `## 📥 Follow-up Inbox` (hydrate first, own `chore(ledger)` commit; no extra approval needed), unless the owner rejects it (`🚫 No task: owner declined <date>`). Offer `/idea-intake` to turn a group of findings into one planned task.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

### 🧑‍🔧 Simulated UX Report — `<Feature Name>` (persona: Desktop / Mobile)

#### Friction Matrix
```
| # | Issue | Location | Severity | Novice Impact | Tag |
|---|---|---|---|---|---|
| 1 | No confirmation before delete | Delete button in EDITZ | 🔴 Critical | Could wipe data by accident | 📥 Logged to Inbox |
| 2 | Primary action not obvious | Top toolbar | 🟠 Medium | Scans for 10+ seconds | 📌 Tracked in <slug> |
| 3 | Text too small in data grid | DATAZ table | 🟡 Low | Squinting in warehouse light | 📥 Logged to Inbox |
```
Evidence: screenshot paths from the click-through, or "reviewed plan/code only".

#### 🔴 Critical Failures
One `> [!CAUTION]` block per 🔴 Critical item: what the novice experiences, why it is dangerous on the floor, and the proposed fix in plain English (no code).

#### ✅ What Works Well
A `> [!NOTE]` block with 1-3 things the screen already does well for a novice. Never skip it.

#### 🎨 Proposed Redesign Summary
A `> [!TIP]` block: 2-4 sentences, including any proposed button or error wording.

#### 🎯 Next Steps
| Gate | Result |
|---|---|
| 🖱️ Live click-through | ✅ N steps at 1280 + 390 / ⏭️ server down or owner declined |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |

A `> [!IMPORTANT]` block: "Findings are logged as tagged above. Want me to run **/idea-intake** to turn them into one planned task?"
