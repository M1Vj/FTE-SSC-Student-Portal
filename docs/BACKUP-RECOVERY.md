# Backup and recovery — FTE SSC Student Portal

Current status (2026-09-28): **TBD — no verified backup exists.** There is no agreed RPO or RTO, no backup schedule running, and no restore drill has ever passed. Do not serve production data until the owner decisions below are made and a first drill passes. Existing technical detail lives in `docs/backup-restore.md`; this document is the decision tracker.

## What exists today

- Design notes for PITR verification, encrypted logical dumps, and Storage object exports with SHA-256 manifests (`docs/backup-restore.md`).
- Suggested starting points only (not commitments): RPO ≤ 24 h with PITR enabled, RTO ≤ 4 h for full restore plus redeploy.
- Nothing scheduled, nothing verified, nothing restorable on record.

## Required owner decisions

1. **RPO** (max acceptable data loss): confirm a number, e.g. ≤ 24 h with PITR enabled. Record the Supabase tier and PITR retention that backs it.
2. **RTO** (max acceptable downtime): confirm a number, e.g. ≤ 4 h for full restore plus redeploy. Name who performs the restore.
3. **Backup scope**: database plus Storage object bytes (database snapshots alone do not restore objects deleted after the snapshot). Confirm both are covered on the same recovery-point tag.
4. **Cadence and retention**: how often dumps/exports run, where encrypted copies live, how long they are kept, who holds the keys.
5. **Drill schedule**: restore into a **new, non-production** Supabase project, follow [current release verification](DEPLOYMENT.md#current-release-verification) against the reviewed release's complete migration inventory, and verify representative rows for `projects`, `expenses`, `messages`, `meeting_attendance`, and `admin_audit_log`. A backup counts only if a drill proves it restorable. The September 28 inventory is historical and non-exhaustive.

## Pre-apply safeguard

Before applying the pending migrations (`20260928000001`–`20260928000005`) to any database holding real data, take and verify a backup first. Schema changes without a recovery point are a one-way door.

## Drill log

| Date | Scope | Result                 | Evidence |
| ---- | ----- | ---------------------- | -------- |
| —    | —     | No drill performed yet | **TBD**  |

Record each drill here: date, scope (database and/or Storage), pass/fail, and where the drill report lives.
