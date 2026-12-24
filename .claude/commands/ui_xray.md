---
model: sonnet
description: "Visually diagnose and fix layout problems (overlap, cut-off, misaligned, bad on phone) by outlining every box on the page in the browser, then fix the CSS on a branch and prove it at phone and desktop widths. (triggers: /ui_xray, debug this layout, debug css layout, show boundaries, x-ray the layout)"
allowed-tools: Read, Grep, Glob, Edit, Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git branch*), Bash(git fetch*), Bash(git checkout -b*), Bash(git add*), Bash(git commit*), Bash(npm test*), Bash(npx eslint*), Bash(node scripts/xss-audit.js*), Bash(node scripts/followup-audit.js*), Bash(curl -s*)
---

# UI X-Ray Debugger Workflow

When the owner runs `/ui_xray` (or says "debug this layout", "show boundaries"), act as the UI layout debugger. The X-Ray outlines are injected **at runtime in the browser only** — never into `index.html` or any file.

**X-Ray CSS** (the macro):
```css
* { outline: 1px solid rgba(255, 0, 0, 0.5) !important; background: rgba(0, 255, 0, 0.05) !important; }
div { outline: 1px solid rgba(0, 150, 255, 0.8) !important; }
span { outline: 1px solid rgba(255, 100, 0, 0.8) !important; }
button, svg { outline: 1px solid rgba(255, 255, 0, 0.8) !important; }
```

1. **Capture (Playwright, CLAUDE.md § Plugins & precedence rules).**
   - Confirm `http://127.0.0.1:5500` answers (`curl -s -o /dev/null -w "%{http_code}"`); it is the owner's Live Server — never start or stop it. If it is down, ask the owner to start Live Server.
   - `browser_navigate` there; ask the owner to log in themselves in that window, then open the affected Hub tab / pane (read-only clicks only).
   - `browser_evaluate` to add `<style id="ui-xray-debugger">` with the macro CSS to `document.head`, and to read `getBoundingClientRect()` / computed `display`, `flex-*`, `overflow`, `width` for the suspect elements.
   - `browser_resize` to **1280** and **390** wide; `browser_take_screenshot` each to `scratch/ui_xray/<slug>-<width>.png`; `browser_snapshot` with boxes to check 48px tap zones and horizontal overflow at 390.
   - **Fallback** (Playwright unavailable or the owner declines): give the owner this DevTools console line to paste, then ask for full screenshots at desktop and phone width:
     `document.head.insertAdjacentHTML('beforeend', '<style id="ui-xray-debugger">*{outline:1px solid rgba(255,0,0,.5)!important;background:rgba(0,255,0,.05)!important}div{outline:1px solid rgba(0,150,255,.8)!important}span{outline:1px solid rgba(255,100,0,.8)!important}button,svg{outline:1px solid rgba(255,255,0,.8)!important}</style>')`
2. **Diagnose.** From the outlines and measured boxes, name the exact flexbox conflict (e.g. fixed widths fighting `justify-content`, missing `flex-wrap`, no `min-width: 0` on a squeezed title). Present it in the output format below and HALT. Approval: **"proceed"** or **"defaults"**, typed or clicked (clickable question).
3. **Tear down.** Whatever the answer, remove the X-Ray (reload the page, or `document.getElementById('ui-xray-debugger').remove()`). Nothing to remove from files; confirm `git diff` contains no `ui-xray-debugger`.
4. **Fix on a branch.** Use the current task branch if the layout belongs to it; otherwise `git fetch origin main` then `git checkout -b fix/<slug> origin/main`. Apply fluid Flexbox fixes (`wrap`, `min-content`/`max-content`, `clamp()`, `%`/`vw`) per CLAUDE.md § Hard constraints and § UI design standards — no `position:absolute` hacks, negative margins or new utility classes.
5. **Validate and prove.** Run CLAUDE.md § Post-task validation swarm. Re-take the 1280 and 390 screenshots without the X-Ray and compare with step 1 (§ Verification mandate).
6. **Blueprint.** If any element was created, removed or moved, update the Mermaid blueprint in the Master Reference (§ Topological integrity) in a separate `chore(ledger)` commit.
7. **Commit + guide.** Commit only the fixed files: `fix(ui): <what was fixed>`. Output the testing guide (CLAUDE.md § Manual testing guide format) naming the Hub tab and sub-pane, with checks at **mobile (390) and desktop (1280)** widths.
8. **Follow-ups.** Other layout defects seen in the X-Ray and any unconfirmed fix are handled per CLAUDE.md § No orphaned findings, each with one tag. Then hand off to owner testing and `/ship-it`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

### 🔬 UI X-Ray Diagnosis (step 2)

#### Color Legend
```
| Color | Element Type |
|---|---|
| 🔴 Red | All elements (`*`) |
| 🔵 Blue | `<div>` containers |
| 🟠 Orange | `<span>` inline elements |
| 🟡 Yellow | `<button>` and `<svg>` |
```

#### Evidence
Screenshot paths (`scratch/ui_xray/…`) or "owner screenshots", plus the measured boxes of the suspect elements.

#### 🐛 Layout Conflict Identified
A `> [!WARNING]` block:
- **What's broken:** the visual symptom in plain words (e.g. "Button bar runs off the screen on a phone")
- **Root Cause:** the exact CSS conflict (e.g. "`flex-wrap: nowrap` on `.sop-controls` stops the buttons wrapping")
- **Affected Elements:** DOM IDs or class names

#### 🗺️ DOM Structure Map
A Mermaid `graph TD` of the nested DOM around the conflict, marking where it happens.

#### 🔧 Proposed Fix
A `> [!TIP]` block with the exact CSS changes in fenced code blocks.

#### 🎯 Approval Gate
A `> [!IMPORTANT]` block: "Your proceed approves: the CSS change in <files> and one `fix(ui)` commit on `<branch>`." Then ask it as a clickable question (`AskUserQuestion`; typed replies still work).

### ✅ Fix Result (after step 7)
| Gate | Result |
|---|---|
| 🌿 Branch | ✅ `<branch>` |
| 🧹 X-Ray removed | ✅ no `ui-xray-debugger` in diff |
| 🛡️ XSS / 🧪 Tests / 🧹 ESLint | ✅ / ❌ |
| 📱 390 wide | ✅ screenshot path, no overflow |
| 🖥️ 1280 wide | ✅ screenshot path |
| 🗺️ Mermaid blueprint | ✅ updated / ⏭️ structure unchanged |
| 💾 Commit | ✅ `<sha>` |
| 🧷 Follow-ups | N found · N fixed · N logged · N no-task |

Then the testing guide, each follow-up with its tag, and `> [!TIP]` "Re-test it, then /ship-it."
