# Clearance evidence ingestion and off-system verification

The scoped source reader uses the existing payment and attendance storage formats. Store-written cash receipts and reviewed digital receipts are credited only while verified. Refunded receipts are not credited, pending receipts remain unknown, and overpayment is not credited beyond the approved order total. Attendance remains provisional while prepared devices may contain unsynced records. An absent required student is outstanding, not automatically excused.

## Current attendance scope

Migration `20261110000017_clearance_attendance_evidence_scope.sql` rechecks the attendance row's canonical `public_event_id` against the public event's current council and term before projecting any roster, attendance or excuse payload. An unlinked source, a different term, or a different council is unavailable to the old clearance case, even when the original source plan was approved.

The private source fingerprint now includes only the linked public event's ID, council ID and term ID, in addition to the existing attendance row and records. Public event title edits and unrelated events do not invalidate clearance decisions. The source transaction holds the public-events table lock through the decision commit alongside its existing source locks. This is a conservative implementation; native PostgreSQL multi-connection contention acceptance remains a release gate.

**Upgrade effect:** existing attendance-linked cases receive a changed evidence token once when migration 17 is applied. Electronic attendance evidence, dependent manual overrides and signoffs must be refreshed and reviewed. A previously signed case must not be represented as still cleared until the new evaluation is checked. Cases without attendance requirements retain their previous token behavior. No decision history is rewritten, deleted or automatically re-signed.

The migration replaces two existing functions without changing their signatures, owners, SECURITY DEFINER settings or isolated role ACLs. It creates no login, membership, officer grant or live configuration.

## Recovering an unavailable source read

A source read can legitimately fail after an approved payable or event is moved to a different term. The officer sees unknown electronic evidence; a durable primary administrator may then use the explicit off-system verification action after inspecting the paper evidence.

Each scoped source query in the authoritative decision transaction now uses a savepoint. A query exception is rolled back to that savepoint before the mapper reports unknown evidence. The transaction's earlier authorization, approved-configuration, roster and source locks remain held. This avoids leaving PostgreSQL in an aborted transaction while the interface offers manual verification.

Savepoint creation, rollback or release failures abort the entire decision. The application does not retry a source query or a decision, infer a waiver, bypass a read or manual-verification grant, or ignore session changes. The normal durable admission and commit fences remain authoritative. Restoring electronic source availability requires fresh review of any now-stale manual verification or signature.

## Local acceptance evidence

The full-schema tests apply the complete migration history with synthetic provider scaffolding, then use real source-write functions, the operator approval/roster/initialization workflow, the officer HTTP host, the scoped reader, the evidence mapper and the atomic decision transaction.

Coverage includes:

- Store-shaped manual attendance and cash/digital receipts, corrected absence, refund and pending verification, and unsynced-device finality.
- Explicit off-system verification and signing after a normal payable remapping, with durable primary manual-verification authority and durable audit records.
- Attendance term drift invalidating a prior signature, off-system verification after that drift, and stale verification after electronic evidence returns.
- Populated upgrades, fresh installation and migration replay; wrong term/council and missing linkage; privacy projection, unchanged function metadata/ACLs, and unrelated metadata stability.
- Savepoint failure boundaries and session revocation, with no decision commit after failed isolation or lost authority.

PGlite checks do not replace native PostgreSQL concurrent-session, abrupt-crash or browser acceptance. No test activates the production routes, applies a live migration, provisions privileges, or changes deployment settings.
