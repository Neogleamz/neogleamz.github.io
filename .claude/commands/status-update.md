---
model: haiku
description: "Generates a Situation Report (SITREP) from live Git state and the Bucket List. (triggers: /status-update, whats up, status update, where are we, what's happening)"
allowed-tools: Read, Grep
---

# Status Update Workflow

When the owner invokes `/status-update` (or asks "whats up", "status update", "where are we", "what's happening"), immediately dispatch the whole task to the **`status-reporter`** subagent (Agent tool, `subagent_type: status-reporter`, haiku). It reads live git and ledger state itself and needs no conversation context. Do not gather git context or parse the ledger yourself.

Relay the agent's dashboard verbatim. Do not summarize, shorten or reformat it.

**Follow-ups (nothing is left orphaned):** the agent cannot write to the ledger, so every trap it tagged `📥 Needs logging` and every item in its "Out-of-scope findings" section is handed to `/idea-intake` (or its Follow-up Inbox path), per CLAUDE.md § No orphaned findings rule 3. Logging needs no approval. This command stays read-only: the logging happens inside `/idea-intake`. Show the final tag for each item (`📌 Tracked in <slug>` / `📥 Logged to <slug | Inbox>` / `🚫 No task: <reason>`) and add one line under the dashboard: `🧷 Follow-ups: N found · N fixed · N logged · N no-task` (or "0 follow-ups"). Then wait for the owner's next command and take no further action.
