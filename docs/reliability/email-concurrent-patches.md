# Email partial-update concurrency repair

The new `admin_patch_email_settings_v2` endpoint accepts only changed fields,
creates a default row if necessary, locks the current row, and merges inside
that lock before delegating to the existing atomic settings/secret/audit RPC.
It requires the replacement RPC from migration `20260929000011_sectfix_round2.sql`.
The application still fails closed on failed preflight reads. Returned settings
come from the committed RPC row; separately fetched key status is not part of
that atomic snapshot. This guarantee applies to the `saveEmailSettings` DAL
result. The existing server action subsequently fetches settings again, so its
final response is a fresh read rather than the original committed snapshot. First-save audit before-state is the bootstrapped defaults.

## Validation and release gates

- Original standalone branch validation: 3,046 unit tests passed. This historical count is not the combined-candidate result.
- Synthetic PGlite SQL rehearsal: sequential disjoint patches, first-row creation,
  key removal, malformed patches, settings/secret/bootstrap rollback on audit
  failure, and anonymous/authenticated execution denial passed.
- PGlite is single-session. It does **not** establish actual multi-session locking.
- Before release, exercise existing-row and absent-row races against disposable
  PostgreSQL using two connections, including transaction rollback and lock waits.
- Drain all legacy app writers and in-flight requests before reopening email
  writes. The legacy full-snapshot RPC remains callable for compatibility; an
  old app can still overwrite newer v2 changes. Migration-first alone is not a
  safe concurrency rollout. No database migration has been applied here.
- Do not retry an uncertain POST automatically: a lost response can follow a
  committed transaction. Read/reconcile before another intentional save.

## Combined candidate regression

This repair incorporates the earlier failed-read guard rather than duplicating it.
The implementation and SQL are retained from reviewed branch commit
`e1d0a49cfc777bb13aa14f5b4ffd2ee9db132127`. The response-validation tests use a
valid nonempty request and assert that POST occurred, so malformed RPC cases
cannot pass merely because input validation rejected the request first.

`tests/email-settings-full-schema-sql.test.ts` applies the complete combined
migration history, including the clearance permission and source-binding fixes.
It covers sorted fresh installation and a populated upgrade where this older
migration is applied after all newer migrations, then replayed. It checks row
preservation, service-role-only execution, both clearance ACL assertions,
settings/secret/audit rollback, bootstrap rollback, key-removal status, unrelated
council isolation, and actual application save/remove functions through an
SQL-backed synthetic transport. All addresses and secrets are synthetic and no
email is sent. PGlite's catalog-read adjustment exists only in the test fixture.
Set `CLEARANCE_PGLITE_MODULE` to an installed PGlite module to enable this test;
the ordinary default suite otherwise skips SQL cases.

The imported migration predates newer clearance migrations. A real environment
whose migration history already includes those newer versions needs a separately
reviewed migration-reconciliation plan; do not rename published migration history
or use an include-all option without reviewing the target first. The regression
shows SQL compatibility, not permission to change a live migration ledger.

The email patch changes no UI. No hosted validation or deployment is claimed.

## Authoritative basis

PostgreSQL READ COMMITTED returns the updated row after a waiting SELECT FOR
UPDATE, and INSERT ON CONFLICT DO NOTHING can wait on a conflicting insertion.
The subsequent statement obtains a fresh snapshot. Row locks last until the
transaction ends. Higher isolation may reject with serialization errors, which
must remain failures rather than silent success.

- https://www.postgresql.org/docs/current/transaction-iso.html
- https://www.postgresql.org/docs/current/explicit-locking.html
