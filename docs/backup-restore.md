# Backup and restore

Supabase hosts Postgres. The current rehearsal project is on the free tier with
PITR disabled, so no retention, RPO or RTO promise is established. Record the
measured service tier and retention before making a production recovery promise.
Database backups contain Storage metadata, but not the object bytes; both parts
need an independent backup.

## Schedule and storage

- PITR: verify it is enabled on the project and record its current retention.
- Database export: take an encrypted logical dump or verified platform backup
  on a cadence set by the owner.
- Storage export: list every bucket and object, then save the object bytes with
  bucket/key, size, content type, and SHA-256 in an encrypted manifest. Use the
  Storage API or an authorized S3-compatible client; do not manipulate
  `storage.objects` rows directly.
- Keep database and object snapshots tagged with the same recovery point. An
  object deleted after a database snapshot will not return when only the
  database is restored.
- A backup counts only if a restore drill has proven it restorable.

## Targets

- RPO: TBD-owner (suggested ≤ 24 h with PITR enabled).
- RTO: TBD-owner (suggested ≤ 4 h for a full restore plus redeploy).

## Restore drill

1. Record a recovery point and export both database rows and Storage objects.
   Keep credentials out of manifests and reports. Verify the export can be
   opened and its files match their saved hashes.
2. Restore the database into a **new, non-production** Supabase project. Apply
   the required project configuration and migrations, then verify counts and
   representative rows for `projects`, `expenses`, `messages`,
   `meeting_attendance`, and `admin_audit_log`. Check RLS, grants and policies.
   Restore `admin_audit_log` rows together with the application data they
   describe so the history and restored state remain aligned. During a logical
   restore that inserts application rows, the audit triggers fire and create
   new entries for those restore inserts. Leave triggers enabled for a partial
   import or repair when the restore itself should be recorded as new activity.
   For an exact full-state restore where restored audit rows already describe
   the target state, either use Supabase's managed backup/restore path or set
   `session_replication_role = replica` during data loading with an
   appropriately authorized restore role permitted to change that setting so
   duplicate restore events are not recorded. Verify that the supported restore
   role is available on the isolated target before starting; if it is
   unavailable, stop rather than requesting broader access. Because `replica`
   mode suppresses other triggers, including foreign-key checks, run the
   restore in a controlled process and validate constraints and row counts
   afterward.
3. Recreate buckets and their access policies. Upload each object through the
   Storage API or S3-compatible endpoint, preserving the intended bucket/key
   and content type. Compare source and restored object counts, byte sizes and
   hashes. Verify representative public downloads and denied private access.
   Reconcile every database `file_path` against an actual restored object.
4. Point a preview deployment at the restored project and verify the homepage,
   `/projects`, `/events`, `/contact`, the health endpoint, admin reads and a
   controlled staging write. Confirm the write and its audit record agree.
5. Record snapshot time, restore start/end, measured RPO/RTO, count and hash
   differences, missing links, access-control results and remediation in the
   ops log. Trust the path only after a green drill.

Sources: [Supabase backups](https://supabase.com/docs/guides/platform/backups),
[Storage downloads](https://supabase.com/docs/guides/storage/management/download-objects),
and [Supabase backup/restore migration guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

See also: [deploy runbook rollback](deploy.md#5-rollback).
