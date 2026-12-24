# ADR: Slash-Command De-duplication

**Status:** Accepted and implemented on branch feat/label-cost-source (batch lane), 2026-12-23
**Owner question:** "Why do I have duplicate / commands for a lot of my stuff?"

## 1. Context & Objectives

The Claude Code `/` picker shows the same workflow under two names. Examples are `/wind_down` and `/wind-down`, and `/whiteboard_mode` and `/brainstorm`.

**Cause.** When the Gemini workflows (`.agents/workflows/`) were ported to Claude Code, each of the 34 real workflows got a command file. Then 18 one-line **alias** files were added so old spellings kept working. Each alias says "Execute the full workflow defined in `.claude/commands/<target>.md`". Claude Code lists every file in `.claude/commands/` as its own slash command, so each alias shows up as a second entry. The Gemini originals never had these aliases; they exist only in the Claude port.

**Inventory (verified 2026-12-23):**
- 52 command files: 34 real and 18 aliases.
- 16 skills. Each delegates to the command with the same name.
- No mechanism in the repo hides a command without deleting it: no `user-invocable`, `hidden` or `disabled` key exists in any file or setting. Removing a picker entry means removing or renaming the file.

**Objective.** One picker entry per workflow, under the name the owner actually types, with no behaviour lost and no broken references.

## 2. Architectural Overview (Context Level)

| Layer | Location | Role |
|---|---|---|
| Commands | `.claude/commands/*.md` | Every file becomes `/<filename>` in the picker |
| Skills | `.claude/skills/<name>/SKILL.md` | Auto-trigger on phrases ("wind down", "ship it"); each delegates to a command of the same name |
| Subagents | `.claude/agents/*.md` | Pinned-tier workers. They reference only canonical names; no alias is referenced |
| Gemini source | `.agents/workflows/*.md.bak` | Historical; only the 34 real names |
| Docs / ledger / memory | `CLAUDE.md`, `CheatSheet.md`, Bucket List, Master Reference, user memory | Mention both spellings |

**Duplicate sets.** There are 18, each with the alias first and the real file second.

8 pairs differ only in separator (`_` vs `-`):
- `wind_down` → `wind-down`
- `ship_it` → `ship-it`
- `bug_hunter` → `bug-hunter`
- `debug_drill` → `debug-drill`
- `devils_advocate` → `devils-advocate`
- `panic_button` → `panic-button`
- `legacy_audit` → `legacy-audit`
- `status_update` → `status-update`

10 pairs use different names:
- `release` → `release-manager`
- `release_silent` → `silent-release`
- `whiteboard_mode` → `brainstorm`
- `health_check` → `tech-debt-janitor`
- `rubber_duck_eli5` → `rubber_duck`
- `isolated_test_and_verify` → `isolated-test`
- `product_alignment_check` → `product_alignment`
- `supabase_schema_sync` → `supabase_sync`
- `zero_bypass_intake` → `intake`
- `simulate_ux` → `simulated-user`

**Names the owner used this session:**
- Aliases: `/whiteboard_mode`, `/ship_it`, `/release_silent`, `/release`, `/wind_down`.
- Real files: `/idea_intake`, `/bucketlist`, `/ship-it`.

## 3. Industry Standard Validation

**Behavioural safety.**
- **Models match.** Every alias declares the same `model:` as its target (18 of 18), and every skill matches its command (16 of 16), so removing aliases changes no model tier.
- **`allowed-tools` drift.** Aliases do not carry the targets' `allowed-tools` (12 targets declare it).
- **Arguments.** `ship_it.md` does not forward `$1` the way `ship-it.md` does. Calling the real file directly is the more correct path.

**References that would dangle.**
- *Live workflow steps:*
  - `bucketlist.md:81-82` (`/ship_it`, `/release`)
  - `finalize_epic.md:13,39,84`
  - `red_team.md:78-79`
  - `teamwork_preview.md:32,56`
  - `ship-it.md:45`
  - `save-point.md:45`
  - `release-manager.md:50`
  - `tech-debt-janitor.md:81`
  - `isolated-test.md:37`
  - `idea_intake.md:13`
  - `CLAUDE.md:70,112,113`
- *Docs and memory:* `CheatSheet.md`, user memory (`MEMORY.md`, `owner-workflow-pipeline.md`, `project-architecture.md`, `claude-code-integration.md`, `feedback-ledger-section-sweep.md`).
- *Historical:* the Bucket List (immutable history, so leave it untouched).

**Dead trigger text.** Several descriptions advertise slash names that have no file:
- `/emergency_debug_drill`, `/ux-pass`, `/schema-diff`, `/cleanup`, `/repo_cleanup`, `/whiteboard`, `/status`
- `/teamwork-preview` (also cited in `CLAUDE.md:27`; the real file is `teamwork_preview.md`)

**Overlapping triggers.**
- `/release`: the alias, `release-manager.md` and its skill all claim it.
- `/audit`: `legacy-audit` vs `tech-debt-janitor`.
- `ELI5`: `jargon_brake` vs `rubber_duck`.

**UX.**
- One entry per workflow halves the picker list from 52 to 34.
- The picker filters as you type, so `/wind` still finds the workflow under either spelling once one entry remains. Whether an exact mistyped spelling plus Enter still resolves is unverified.
- Claude Code reads `.claude/commands` at launch, so a restart is needed after files change (memory: command-picker-restart).

**Skills stay.** They are the auto-trigger entry points ("wind down" in plain words). The screenshots show one picker entry per skill and command name, so same-name pairs do not visibly duplicate.

## 4. Design Decisions & Trade-offs

| Option | Result | Pros | Cons |
|---|---|---|---|
| **A. Canonical names only** | Delete the 18 alias files and update the live references to canonical names | Smallest change. All agents, skills and the Gemini source already use these names. Fixes `$1` forwarding | The names the owner types most (`/wind_down`, `/ship_it`, `/release`, `/whiteboard_mode`) change; muscle-memory cost |
| **B. Owner's names win (recommended)** | For each set, keep ONE file under the name the owner uses and move the real workflow content into it. Rename skills and references to match. Default: hyphen style, using the owner's words (`/wind-down`, `/ship-it`, `/release`, `/release-silent`, `/whiteboard`, `/health-check`, ...) | One entry per workflow, under names that read the way the owner thinks; fixes `/release` ownership, dead triggers and `$1` forwarding | Larger change: about 10 renames, skill dir renames, CLAUDE.md and memory updates, and a restart |
| **C. Keep files, relabel aliases** | Prefix alias descriptions with "(alias of /x)" | Zero breakage | The picker stays doubled; the owner's complaint isn't solved |

**Recommendation: B, executed as a `chore/slash-command-dedup` task.**
- One file per workflow, named in the owner's vocabulary, in a single consistent hyphen style.
- Rename the matching skills, update live references, retire the dead trigger text, and add a "renamed from" line to each description so old names stay searchable in the description text.
- Leave the Bucket List's historical mentions untouched (immutable ledger).
- Restart Claude Code afterwards.

**Owner decision (2026-12-23):** hyphen style; the proposed names below are accepted.

| Workflow (real file today) | Proposed final name |
|---|---|
| `wind-down.md` | `/wind-down` |
| `ship-it.md` | `/ship-it` |
| `release-manager.md` | `/release` |
| `silent-release.md` | `/release-silent` |
| `brainstorm.md` | `/whiteboard` |
| `tech-debt-janitor.md` | `/health-check` |
| `status-update.md` | `/status-update` |
| `idea_intake.md` | `/idea-intake` |
| `bucketlist.md` | `/bucketlist` |

All other workflows keep their canonical hyphen name.

## 5. Outcome (implemented 2026-12-23)

- **Final state:** 34 command files and 16 skills, one picker entry per workflow, hyphen style. Underscore names that remain (for example `red_team`, `schema_diff`, `ui_xray`, `echo_protocol`) are deliberate: all other real workflows keep their current names.
- **Six renames:** `release-manager` to `release`, `silent-release` to `release-silent`, `brainstorm` to `whiteboard`, `tech-debt-janitor` to `health-check`, `idea_intake` to `idea-intake`, and `teamwork_preview` to `teamwork-preview`. Four skill folders were renamed to match (`release`, `release-silent`, `health-check`, `idea-intake`).
- **18 alias files deleted** (including the old `release.md` alias, which had to go before `release-manager.md` could take its name).
- **No behaviour change:** workflow bodies are unchanged. Descriptions list each workflow's own slash name, renamed ones carry a "(formerly ...)" note, and dead trigger text was removed. The helper agent keeps its name `silent-release-agent`.
- The history in the sections above is left as written.
