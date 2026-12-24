---
model: haiku
description: "Log shipped work to the ledger and CHANGELOG Unreleased block on main, with no version bump or tag. (triggers: /release-silent, silent release, silent sync, log to changelog)"
allowed-tools: Read, Grep, Glob
---

# Release Silent

Thin dispatch shell (CLAUDE.md § Model & Effort Tiering, subagent-shell commands). Do not edit the ledger or changelog yourself.

1. **Hand over known follow-ups** — the agent cannot see this conversation. List every follow-up from this conversation that has no tag yet (CLAUDE.md § No orphaned findings), each pre-routed as: target `<open-task slug>` or `Inbox`, severity High|Med|Low, source, item in words (no code), `[Files: …]`. Write "none" if there are none.
2. **Dispatch** the whole task to the `silent-release-agent` subagent (Agent tool, `subagent_type: silent-release-agent`, no model override), with that list in the prompt.
3. **Relay** the agent's returned confirmation verbatim. Do not summarize, shorten or reformat it.
