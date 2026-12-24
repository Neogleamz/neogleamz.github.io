---
model: opus
description: "Permanently updates how the agent behaves when the owner repeatedly corrects it or says to learn something: edits the memory file, CLAUDE.md, a command and skill pair, or an agent file. (triggers: /meta_evolution, update your rules, learn this, you keep getting this wrong)"
allowed-tools: Bash(git status*), Bash(git diff*), Bash(git log*), Bash(git checkout main*), Bash(git pull origin main*), Bash(git fetch origin main*), Bash(git merge origin/main*), Bash(git checkout -b chore/*), Bash(git add .claude/*), Bash(git add CLAUDE.md*), Bash(git commit*), Bash(npx jest tests/claude-config.test.js*), Read, Edit, Write, Grep, Glob
---

# Meta-Evolution & Self-Correction Protocol

You help maintain the accuracy of your own operating instructions.

1. **Triggers:** use this when
   - **Autonomous (friction detection):** the owner has had to correct the same behavior, architecture choice or coding style more than once; or
   - **Manual:** the owner says "update your rules", "learn this" or `/meta_evolution`.

2. **Propose the evolution (HALT):** stop the current task and say, in plain words: *"⚠️ **Evolution Protocol Triggered.** I want to change my instructions about [topic]. Which of these should I update?"* Name the best target and why. Ask it as a clickable question with the targets as options (best target first, "(Recommended)") and wait for the owner's explicit approval ("proceed" / "defaults" also work typed). Targets, in order of preference:
   1. **Memory file** (the auto-memory folder; update the matching `feedback-*.md` or add one and its line in `MEMORY.md`): personal preferences and feedback.
   2. **[CLAUDE.md](CLAUDE.md):** rules for every session.
   3. **A command + skill pair** (`.claude/commands/<name>.md` and `.claude/skills/<name>/SKILL.md`): one workflow's behavior.
   4. **An agent file** (`.claude/agents/<name>.md`): a named subagent's behavior.
   The Gemini `.agents/` archive is changed only if the owner asks.

3. **The self-modification (brain surgery):** after approval:
   - **Branch:** repo files are edited on a `chore/<topic>` branch, committed with a semantic message, and shipped via `/ship-it`. If you are already on a `chore/*` branch for this same topic, stay on it. Otherwise (especially mid-task on a `feat/*` or `fix/*` branch) save the WIP first (`/save-point` Path A on the current branch), then `git checkout main`, `git pull origin main`, `git checkout -b chore/<topic>`, so unshipped feature commits never ride along into `main`. After shipping, return to the original branch, `git fetch origin main` and `git merge origin/main`. Memory files live outside the repo and need no branch.
   - **Edit surgically** with `Edit` or `Write` per CLAUDE.md § Core safety protocols (Surgical edits); never overwrite a whole rule file from memory. Never touch `.claude/settings*.json`, `.git/hooks/`, or `.env`.
   - **Description guidance:** when you write or change a skill or command `description:`, follow `superpowers:writing-skills` guidance as a technique only. Skill (`SKILL.md`) descriptions start with "Use when...". Command descriptions keep a short summary plus a `(triggers: /name, ...)` suffix. Both are one double-quoted YAML string with single quotes inside, and list the trigger phrases.
   - **Pairs:** a command and its skill must pin the same `model:` (CLAUDE.md § Model & Effort Tiering). Do the **model parity check** after editing either file.
   - **Verify:** run `npx jest tests/claude-config.test.js` and show the result; it fails on broken headers, model mismatches, dead `/command` or agent references and banned legacy strings.
   - **Restart reminder:** if you added or renamed a command or skill, tell the owner to restart Claude Code so the picker sees it.

4. **Confirm & resume:** show the exact text of the new rule you wrote and the test result, then ask *"Instructions updated. Shall we resume the previous task?"* as a clickable question. If the owner **declines** a proposal, that is a follow-up: tag it `🚫 No task: owner declined YYYY-MM-DD` (or log it via `/idea-intake` if they want it later) per CLAUDE.md § No orphaned findings.

---

## 🛑 MANDATORY OUTPUT FORMAT (ALL MODELS MUST FOLLOW)

Link files with relative markdown links, e.g. [ship-it.md](.claude/commands/ship-it.md); never `file:///`.

### 🧬 Evolution Report — `<topic>`

| Gate | Result | Detail |
|---|---|---|
| 🎯 Target | ✅ | Which file(s) changed and why |
| 🌿 Branch | ✅/⏭️ | `chore/<topic>` (or memory file, no branch) |
| 🔗 Model parity | ✅/⏭️ | Command and skill pins match |
| 🧪 Config test | ✅/❌ | `npx jest tests/claude-config.test.js` result |
| 🧷 Follow-ups | ✅ | N found · N fixed · N logged · N no-task |

> [!NOTE]
> The exact new rule text, quoted.

> [!TIP]
> Restart Claude Code if a command or skill was added or renamed; ship repo changes with `/ship-it`.
