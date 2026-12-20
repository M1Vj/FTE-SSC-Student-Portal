# Backup and recovery — FTE SSC Student Portal

Historical snapshot (2026-09-28): **No backup was verified in this record.** It records no agreed RPO or RTO, backup schedule, or successful restore drill. It does not establish current backup or drill status. Do not serve production data until the owner decisions below are made and a first drill passes. Existing technical detail lives in `docs/backup-restore.md`; this document is the decision tracker.

## What the September 28 record establishes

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

Before applying any pending migration to a database holding real data, use [current release verification](DEPLOYMENT.md#current-release-verification) to identify the pending set from the reviewed release's complete migration inventory. Take and verify a backup before applying those migrations. The September 28 inventory is historical and does not limit this safeguard.

## Drill log

| Date | Scope | Result                 | Evidence |
| ---- | ----- | ---------------------- | -------- |
| 2026-09-28 | Historical tracker snapshot | No drill recorded in this tracker | — |

The [November 16 non-production rehearsal](DEPLOYMENT.md#5-recovery-evidence-and-remaining-limits) is recorded in the deployment guide. That historical rehearsal does not verify a current recovery point or clear any of the owner and restore-drill requirements above.

Record each drill here: date, scope (database and/or Storage), pass/fail, and where the drill report lives.
