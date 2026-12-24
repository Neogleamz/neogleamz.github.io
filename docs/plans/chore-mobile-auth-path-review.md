# Plan: Mobile Auth Path Review (stub)

**Task:** `chore/mobile-auth-path-review`
**Type:** security, backend
**Logged by:** /bucketlist backend-hardening Batch 2 — 2026-12-24 (follow-up; neutral wording on purpose, public repository; specifics stay in `scratch/` until fixed)

## Goal
Review one authentication path used by the SK8Lytz mobile app and move it to a server-side function, then retire the old path.

## Items
1. Confirm the current mobile-app flow with the owner.
2. Design the server-side replacement (Supabase edge function) with rate limiting and generic errors.
3. Update the mobile app (external repository) and release it first.
4. Then retire the old path with an additive, reversible migration and a rollback note.

## Database Changes
One later migration, after the app update is live.

## Deploys & Owner Approvals
A new edge-function deploy (end of /ship-it) and the mobile app release (owner).

## Out-of-scope findings
- (none logged yet)

## Files Touched
- supabase/functions/<new>/index.ts
- supabase/migrations/<new>.sql
- tools/SK8Lytz_App_Master_Reference.md (ledger commit)

> This is a stub; /bucketlist's pre-task swarm produces the full batch plan.
