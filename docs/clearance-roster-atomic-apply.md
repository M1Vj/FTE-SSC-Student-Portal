# Atomic roster application

The release-gated Settings endpoint confirms an immutable draft through the operator transaction. The separate `roster-apply.ts` adapter is unmounted. Membership alone establishes no attendance, payment, waiver or clearance signoff.

## Storage and authorization

Global identities use canonical institution IDs. Memberships use a term and student ID key. Existing verified names stay intact. Excluding a proposed row leaves any existing membership in place. The operator needs a current session and term read and configure authority. The access functions in `20261130000501_clearance_remove_offices.sql` use the same check for planning and import. The legacy import grant table does not control this decision.

The scoped snapshot RPC returns identity matches for requested IDs already in the target term and all its memberships under a shared revision lock. The same singleton revision row is exclusively locked before any apply operation. This conservative global lock serializes cross-term identity creation and membership changes. A stale revision rejects the draft. Future scalability changes must preserve equivalent key-level conflict checks and snapshot completeness.

## Apply and recovery

Apply accepts a specific immutable stored draft ID and digest plus a new request ID after explicit officer review/confirmation. It validates ownership, term, expiry, payload checksum, required source digest, retained source-row linkage, exact-ID attestations, duplicate IDs, current identity/member preconditions and expected revision. It derives insertion arrays from locked current state and compares them with the reviewed plan. No arbitrary supplied insertion list is trusted. IDs are validated as ASCII before uppercasing. Unicode name comparison uses NFKC normalization. Name comparison parity with JavaScript depends on the deployed database locale and must be tested before activation.

Identity inserts, term memberships, revision advancement, receipt and source/evidence audit commit together. Unique actor/term/request and unique consumed-plan constraints prevent replay under a different request. An existing matching receipt returns its historical revision/counts, including after draft expiry or later roster changes. It does not claim current roster state. Reusing a request with a different plan/digest conflicts.

## Proposed term profiles

Migration `20261223010000_roster_term_profiles.sql` adds a private profile per membership. Its audit trigger matches retained positions and exact-ID proofs before writing the term name, program, year and archive state inside the same transaction. A mismatch rolls back the receipt too. The membership foreign key cascades term cleanup. Trash capture supports restoration without replaying historical imports.

Archive and restore change inclusion in the active term directory. The shared `admin_read_settings_roster` reader projects corrected term names and excludes archived students from both the rows and count for new attendance and payment lists. Clearance retains the verified identity and membership. Existing attendance and payment history stays intact.

The migration copies the old read function into a private helper and replaces the read, stage and recovery functions in place. Their original OIDs must survive because existing connections can cache them in `clearance_assert_operator_acl`.

## Acceptance still required

The HTTP and PGlite fixtures exercise staged drafts, populated upgrades, identity changes between review and confirmation, receipts, cleanup and recovery. Before activation, verify PostgreSQL locale parity and the 2,000-profile case under the normal statement timeout. Test concurrent cross-term creation, retries with conflicting requests, competing claims and abandonment, term deletion, access revocation, rollback, lock timeouts, uncertain commits and restart recovery with independent connections. Review evidence retention and operational recovery before approving deployment.
