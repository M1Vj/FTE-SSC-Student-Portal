# Inactive atomic roster application

This review branch contains an unapplied migration and unmounted server adapter. No operational route, pool, import grant or data import is installed. The ledger is separate from attendance, payment and clearance-decision tables. Membership never implies attendance, payment, waiver or signoff.

## Storage and authorization

Canonical institution IDs uniquely identify global roster identities. Target-term memberships use a separate (term, ID) primary key. Existing identity names are never overwritten and exclusions never remove existing records. All new tables have RLS and all table/RPC access is revoked. A separate explicit, active import grant is required in addition to current term read/configure grants (derived for durable primary and Clearance-section accounts) and the verified officer epoch. No import grants are seeded. Existing environment-admin durable revocation limitations remain an activation gate.

The scoped snapshot RPC returns only requested identity matches and the target term's memberships under a shared revision lock. The same singleton revision row is exclusively locked before any apply operation. This conservative global lock serializes cross-term identity creation and membership changes; a stale revision rejects the draft rather than rebasing it. Future scalability changes must preserve equivalent key-level conflict checks and snapshot completeness.

## Apply and recovery

Apply accepts a specific immutable stored draft ID and digest plus a new request ID after explicit officer review/confirmation. It validates ownership, term, expiry, payload checksum, required source digest, retained source-row linkage, exact-ID attestations, duplicate IDs, current identity/member preconditions and expected revision. It derives insertion arrays from locked current state and compares them with the reviewed plan. No arbitrary supplied insertion list is trusted. IDs are validated as ASCII before uppercasing; compatible Unicode name comparison uses NFKC normalization. Name comparison parity with JavaScript depends on the deployed database locale and must be tested before activation.

Identity inserts, term memberships, revision advancement, receipt and source/evidence audit commit together. Unique actor/term/request and unique consumed-plan constraints prevent replay under a different request. An existing matching receipt returns its historical revision/counts, including after draft expiry or later roster changes. It does not claim current roster state. Reusing a request with a different plan/digest conflicts.

The adapter binds an existing authenticated session to fixed parameterized RPCs, reduces the database role, checks the session before commit, validates every receipt field and discards uncertain COMMIT connections. It performs no automatic retry. Recovery reads the exact original request and returns either the historical receipt or fenced unknown; unknown is not permission to retry and never means the original operation cannot still commit.

## Acceptance still required

Synthetic adapter tests and SQL source checks are not real PostgreSQL verification. Before applying any migration: execute schema/syntax/locale checks; test parallel cross-term creation, stale snapshots, duplicate request IDs, same-plan different requests, rollback after each write, grant/epoch revocation, lock ordering/timeouts, uncertain COMMIT and restart recovery on actual PostgreSQL. Review evidence retention/access and safe operational recovery. Then integrate the authenticated snapshot reader, durable draft review and explicit confirmation route with origin/body/rate controls. Actual desktop/mobile, keyboard and lost-response UX must be verified. All gates precede protected-production approval and activation.
