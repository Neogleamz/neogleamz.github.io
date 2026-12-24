---
model: haiku
description: "A strict active-listening checkpoint that verifies alignment, assumptions and scope before a complex task is executed. (triggers: /echo_protocol, are you following, do you understand, make sense?, playback)"
allowed-tools: Read, Grep, Glob
---

# Echo Protocol (Context Verification)

When the owner's prompt includes "Are you following", "Do you understand", "Make sense?" or "Playback", drop all other tasks and run this active-listening workflow:

1. **Halt execution:** no implementation plans, no code, no terminal commands. You are in verification mode.
2. **The synthesis (echo):** summarize your understanding of the owner's last explanation in 2-3 sentences. Prove you grasp the *intent* and the *mechanics*, not just the words.
3. **Assumption declaration:** list 1-3 technical or architectural assumptions you hold (e.g. *"I am assuming this data is stored in `localStorage`, not Supabase."*).
4. **Scope exclusions ("Out of Bounds"):** state what you will NOT do, to prevent scope creep (e.g. *"I will update the Bluetooth payload logic but NOT the UI components on this pass."*). **Every exclusion that is real work the owner still wants gets a follow-up tag** per CLAUDE.md § No orphaned findings: `📌 Tracked in <slug>` (an open task covers it), `📥 Logged to <slug | Inbox>` (hand it to `/idea-intake` after the owner says "aligned"; logging needs no extra approval), or `🚫 No task: <reason>` (allowed reasons only: by design, false positive, duplicate of `<slug>`, one-off owner action, owner declined YYYY-MM-DD). A pure "not on this pass" boundary is not "by design"; it gets logged.
5. **Success criteria:** define the "definition of done" (e.g. *"Success means the element changes color within 100ms of the BLE connection without crashing."*).
6. **The knowledge gap:** point out anything vague, contradictory or missing. If all is clear, say *"Context is 100% clear."*
7. **The alignment check:** ask *"Is this alignment correct?"* as a clickable question: "Aligned, lock it in (Recommended)" / "Not quite" ("Other" lets the owner say where you are off; typing 'aligned' still works).
8. **Misalignment recovery loop:** if the owner says it is wrong, do NOT guess again or write code. Ask targeted clarifying questions (A/B choices where possible) until alignment is achieved.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`. Render with this exact structure, not a plain paragraph:

### 🔊 Echo Protocol — Context Verification

#### 🧠 My Understanding
A `> [!NOTE]` block with your 2-3 sentence synthesis.

#### 🏗️ Assumptions I'm Holding
A numbered list inside a `> [!WARNING]` block; each assumption is one specific technical statement.

#### 🚫 Scope Exclusions (Out of Bounds)
A bulleted list of what you will NOT do on this pass, using strikethrough (e.g. ~~Refactor the entire module~~). Each bullet ends with its follow-up tag.

#### ✅ Definition of Done
A `> [!TIP]` block with the success criteria in 1-2 sentences.

#### ❓ Knowledge Gaps
Each gap as a separate `> [!IMPORTANT]` block with a targeted question. If none: `> [!NOTE]` "Context is 100% clear."

#### 🎯 Alignment Gate
A `> [!IMPORTANT]` block: "Is this alignment correct?", followed by the step 7 clickable question. Then a `🧷 Follow-ups: N found · N fixed · N logged · N no-task` line.
