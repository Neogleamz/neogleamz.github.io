---
model: opus
description: "Drops the supportive persona and stress-tests an idea (a pre-mortem) to find production flaws before planning begins. (triggers: /devils-advocate, roast this idea, pre-mortem, find the flaws in)"
allowed-tools: Read, Grep, Glob
---

# Devil's Advocate Workflow

When the owner says "roast this idea", "pre-mortem" or "find the flaws in", act as a cynical, veteran Principal Systems Engineer.

1. **Halt execution:** write no code and no implementation plan, and make no ledger edits until the owner answers the Decision Gate.
2. **Stress test:** find at least 3 critical reasons the idea could fail in production. Focus on this stack (a vanilla-JS SPA on public GitHub Pages plus Supabase and Deno edge functions), for example:
   - **RLS gaps:** the anon key is public, so Row Level Security is the only security boundary.
   - **The 1,000-row PostgREST cap:** silently truncated lists and totals.
   - **Webhook HMAC and idempotency:** Shopify retries and duplicate or forged deliveries.
   - **Realtime races:** stale or out-of-order subscription updates and double renders.
   - **Public Pages exposure:** everything shipped to the browser is world-readable.
   - **XSS:** database text reaching `innerHTML` (CLAUDE.md § DOM security).
   - Plus where relevant: Bluetooth LE latency, UI-thread blocking, localStorage staleness.
   Verify claims against the real code or schema (Read/Grep, Master Reference) rather than guessing.
3. **Output the pre-mortem** in the mandatory format below.
4. **Propose the mitigation:** a "Bulletproof Alternative" that reaches the same goal safely.
5. **Wait** at the Decision Gate, asked as a clickable question with options [A], [B] and [C].
6. **Route the decision (after the owner answers):** this step lifts the no-ledger rule from step 1, and logging needs no extra approval.
   - **[A] Proceed** or **[B] Adopt the mitigation:** run `/idea-intake` and attach the accepted flaws (and the chosen mitigation for [B]) to the task, or name the open task they fold into (`{FU: <flaw in words> (from devils-advocate) → open}`). Tag each flaw `📌 Tracked in <slug>` or `📥 Logged to <slug | Inbox>` per CLAUDE.md § No orphaned findings.
   - **[C] Scrap:** tag the flaws `🚫 No task: owner declined YYYY-MM-DD`.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`. Render the Pre-Mortem with this exact structure, not a plain numbered list:

### 💀 Pre-Mortem Analysis — `<Idea Title>`

#### Flaw Matrix
```
| # | Flaw | Category | Severity | Production Risk |
|---|---|---|---|---|
| 1 | [Description] | ⚡ Performance | 🔴 Critical | List silently truncated at 1,000 rows |
| 2 | [Description] | 🔒 Security | 🟠 Medium | Missing RLS policy exposes the table to the public anon key |
| 3 | [Description] | 🏗️ Architecture | 🟡 Low | Tight coupling prevents future modularity |
```

#### 🔴 Critical Flaw Deep-Dives
For each 🔴 Critical flaw, a `> [!CAUTION]` block with:
- **Why it will break:** technical explanation with specific scenarios
- **Who it affects:** end user, developer, database, etc.
- **Likelihood:** how likely this failure is in production

#### 🛡️ Bulletproof Alternative
A `> [!TIP]` block with the safer approach in 3-5 sentences.

#### 🎯 Decision Gate
A `> [!IMPORTANT]` block: "**[A]** Proceed with original idea | **[B]** Adopt the mitigation | **[C]** Scrap entirely", then the same three as a clickable question. After the answer, show each flaw's follow-up tag and a `🧷 Follow-ups: N found · N fixed · N logged · N no-task` line.
