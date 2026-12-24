---
model: sonnet
name: health-check
description: Full codebase health check: audit dependencies, hunt TODO/FIXME/HACK, scan for unguarded innerHTML, check for hardcoded secrets and legacy var declarations, triage findings into the bucket list. Use when the user says "health check", "scan the codebase", or "/health-check". (formerly tech-debt-janitor)
---

# health-check (skill)

Execute the workflow defined in [.claude/commands/health-check.md](.claude/commands/health-check.md) — that command file is the single source of truth for the steps and output format. Read and follow it; do not duplicate the steps here.
