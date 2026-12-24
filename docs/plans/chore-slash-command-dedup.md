# Plan: Slash-Command De-duplication (one picker entry per workflow)

**Branch:** `chore/slash-command-dedup`
**Logged by:** `/idea_intake` — 2026-12-23
**Architecture:** [docs/architecture/slash-command-dedup.md](../architecture/slash-command-dedup.md) (Option B recommended)

## Goal

The `/` picker lists 52 entries for 34 workflows. Eighteen are one-line aliases that point to another file. Keep one entry per workflow, named the way the owner types it, with no lost behaviour and no dangling references.

## Decisions (owner confirmed 2026-12-23: hyphen style, proposed names accepted)

1. **Final names.** Proposed defaults (the owner confirms or changes each):

| Real file today | Final name |
|---|---|
| `release-manager.md` | `/release` |
| `silent-release.md` | `/release-silent` |
| `brainstorm.md` | `/whiteboard` |
| `tech-debt-janitor.md` | `/health-check` |
| `idea_intake.md` | `/idea-intake` |
| all other real files | keep their current hyphen name (`/wind-down`, `/ship-it`, `/bucketlist`, `/status-update`, ...) |

2. **Style.** Default: hyphens, matching the real files. Alternative: underscores everywhere (`/wind_down`).

## Steps

1. **Pre-flight.** Re-run the alias inventory. Confirm the list of 18 aliases and that every live reference is still where the ADR says.
2. **Rename real files** with `git mv` (names only, content unchanged): `release-manager.md`→`release.md`, `silent-release.md`→`release-silent.md`, `brainstorm.md`→`whiteboard.md`, `tech-debt-janitor.md`→`health-check.md`, `idea_intake.md`→`idea-intake.md`.
3. **Delete the 18 alias files** with `git rm`: `wind_down.md`, `ship_it.md`, `release.md`*, `release_silent.md`, `whiteboard_mode.md`, `rubber_duck_eli5.md`, `isolated_test_and_verify.md`, `product_alignment_check.md`, `supabase_schema_sync.md` (`supabase_sync.md` kept as real, see step 6), `zero_bypass_intake.md`, `legacy_audit.md`, `health_check.md`, `bug_hunter.md`, `debug_drill.md`, `devils_advocate.md`, `panic_button.md`, `simulate_ux.md`, `status_update.md`. (*the old alias `release.md` is replaced by the renamed real file in step 2; order the steps so the rename lands after the alias is removed.)
   - Also consolidate the duplicate underscore/hyphen pairs for `product_alignment` (`product_alignment_check` is an alias) and `rubber_duck` (`rubber_duck_eli5` is an alias).
4. **Rename skills** so each skill directory matches its command name: `release-manager`→`release`, `silent-release`→`release-silent`, `tech-debt-janitor`→`health-check`, `idea_intake`→`idea-intake`. Update each `SKILL.md` `name:` field and its delegation path.
5. **Update live references** to the new names (no Bucket List history changes, ledger is immutable):
   - `CLAUDE.md` (lines ~70, 112, 113, 121-ish: `/health_check`, `/release`, `/whiteboard_mode`, `/model`)
   - `.claude/commands/`: `bucketlist.md` (`/ship_it`, `/release`), `finalize_epic.md`, `red_team.md`, `teamwork_preview.md`, `ship-it.md` (`/release`), `save-point.md`, `release.md` (`/status_update`), `health-check.md` (`/health_check`), `isolated-test.md`, `idea-intake.md` (`/whiteboard_mode`), `silent-release` agent references
   - `CheatSheet.md` (locate in step 1; every alias line)
   - `docs/architecture/bucketlist-phase-roadmap-declaration.md` (refs to `/whiteboard_mode`)
   - `docs/plans/chore/agent-model-tiering.md` (`/status_update`)
6. **Fix dead trigger text.** Remove or correct the descriptions that advertise commands with no file: `/emergency_debug_drill`, `/ux-pass`, `/schema-diff`, `/cleanup`, `/repo_cleanup`, `/whiteboard` (now real), `/status` (now `/status-update`), `/teamwork-preview` (file is `teamwork_preview.md`; rename it to `teamwork-preview.md` so the description matches). Resolve the `/audit` overlap (`legacy-audit` vs `tech-debt-janitor`/`health-check`) and the `ELI5` overlap (`jargon_brake` vs `rubber_duck`).
7. **Keep history searchable.** Each renamed description gets a "(formerly `/old-name`)" note so an old name still finds the workflow.
8. **User memory (outside the repo; update after the repo change):** `owner-workflow-pipeline.md` and `MEMORY.md` (the pipeline names), `project-architecture.md`, `claude-code-integration.md` (says "8 flagship workflows", stale), `feedback-ledger-section-sweep.md`.
9. **Validation.**
   - `grep` for every removed alias name across `.claude/`, `CLAUDE.md`, `CheatSheet.md`, `docs/`, and `tools/` (excluding the Bucket List history). Expected: zero live hits.
   - `.claude/commands` contains exactly 34 `.md` files, and every skill delegates to an existing command.
   - `npm test` and `npx eslint .` unchanged (no JS touched).
10. **Restart Claude Code** and check the `/` picker: one entry per workflow, names as decided. Memory note: the picker reads `.claude/commands` only at launch.

## Risks

- **Muscle memory.** `/wind_down`, `/ship_it` and `/release_silent` stop working once removed. Mitigation: the picker's search still finds `/wind`, `/ship`, `/release`, and the ADR table is the cheat-sheet.
- **Behaviour drift.** Aliases never forwarded arguments, so removing them cannot break argument passing. The real `ship-it.md` forwards `$1`, which is the intended behaviour.
- **Partial renames.** A missed reference leaves a dead name in a workflow. Mitigation: step 9 grep, and the ADR list is the checklist.
- **Skill auto-triggers.** Renaming a skill directory changes its name; check that plain-language triggers ("ship it", "wind down") still fire after step 4.
- **Unverified Claude Code behaviour:** whether a same-name skill and command both appear, and whether description text ever becomes a slash name. Step 10 is the real test.

## Files Touched

- `.claude/commands/` (18 alias files deleted; 5 real files renamed; references in ~10 files updated)
- `.claude/skills/` (4 directories renamed; 16 `SKILL.md` files checked)
- `.claude/commands/teamwork_preview.md` → `teamwork-preview.md`
- `CLAUDE.md`
- `CheatSheet.md`
- `docs/architecture/bucketlist-phase-roadmap-declaration.md`
- `docs/plans/chore/agent-model-tiering.md`
- `docs/architecture/slash-command-dedup.md` (status updated to Accepted after the owner decision)
