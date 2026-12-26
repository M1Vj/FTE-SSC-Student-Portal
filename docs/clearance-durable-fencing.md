# Clearance durable admission fencing (inactive)

> Historical integration note. For current route availability, access and recovery, use the [operator release](clearance-operator-release.md) and [desk guide](desk-guide.md#signing-and-printing).

The new migration and server adapters are an **unapplied, inactive substrate**, not a live clearance service. The production route still renders setup only. No migration, claim issuance, credentials, permission grants or deployment has been performed.

## Why admission is separate

An officer can lose a response, close a tab or switch devices while a save is still travelling. A pending row written only inside the save transaction would be invisible until commit and disappear on rollback. Instead, a separate committed admission reserves the case before execution. The existing commit entry point now requires that reservation and updates the case, audit and reservation atomically.

The private registry keeps only case ID, actor, request ID, command digest, scope digest, expected version, lifecycle status, committed version and creation time. It does not copy student names, student IDs, evidence descriptions, reasons, payment records or full commands. Scope is derived from the existing database row and hashed. The digest is a correlation binding, never authentication.

## Lifecycle and isolation

1. Validate existing session, CSRF/origin, bounded command and current command-specific policy on the server.
2. Commit admission separately. Only the first exact `admitted` response permits one execution attempt. Lost responses, repeated admission and unexpected data prohibit dispatch.
3. Execute using the original request. SQL rechecks current identity/epoch, grants, scope, version and source fingerprint. A different tab or officer cannot reserve another pending request for that case.
4. Case, immutable audit and registry become committed in the same transaction. A rollback leaves the separately admitted reservation pending.
5. On remount, obtain current authorized fence state before enabling actions, then obtain a fresh authorized case projection. A `clear` observation is not a dispatch permit; a new action still needs admission. A pending receipt, even one reported committed by recovery, remains blocked until reconciled through an accepted lifecycle.

An officer inspecting another actor's pending operation sees only generic blocked state, never request metadata. Session checks occur before and after the RPC, and SQL checks the current epoch and grant. A session change after admission does not remove the fence. The UI must discard old account data on logout/account switch. No localStorage, sessionStorage, IndexedDB, URL payload or cookie journal is introduced.

There is no timeout release, automatic retry, replay or deletion reset. An abandoned reservation stays pending even if inspection returns `not_found`. The separately gated [request resolution workflow](clearance-request-resolution.md) adds explicit terminal cancellation only for a durable primary administrator with current term access; a regular Clearance officer cannot resolve another officer's abandoned request. It preserves the original request ID and an immutable resolution audit, rejects every delayed original execution, and requires fresh review before a new decision. Pending work has no expiry. Retention and account-removal procedures still require project decisions before activation.

## Integration boundaries

The old commit implementation is renamed to a private, revoked helper; its original public function name now enforces admission. The table and all new functions, including the renamed helper, have grants revoked for public, anon, authenticated and service_role. A future trusted transport must expose only scoped functions, never direct helper execution or registry access. No live transport is installed. The [inactive remount wrapper](clearance-remount-integration.md) consumes the scoped inspection/admission contract with synthetic adapters.

Live end-to-end remount integration, a durable PostgreSQL instance restart, real concurrent connections/lock races, deployment grant verification, and actual desktop/mobile browser acceptance are still required. The synthetic SQL probes test constraints and sequential lifecycle/transaction rollback in PGlite; they do not prove PostgreSQL network/concurrency/load behavior or production durability. The caller-supplied test database must contain only synthetic fixtures.

## Research and design references

- PostgreSQL explicit locking and transaction lock lifetimes: https://www.postgresql.org/docs/current/explicit-locking.html
- PostgreSQL transaction isolation, including command snapshots: https://www.postgresql.org/docs/current/transaction-iso.html
- OWASP HTML5 guidance: avoid sensitive data in browser storage: https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html

## Verification

Run `probeClearanceDurableFence` from `scripts/clearance-sql-fence-probe.mjs` against a synthetic database with the foundation, atomic commit, scoped reader, recovery and durable fence migrations. It covers prepare-response loss, competing tabs/officers, session epoch change, digest/scope substitution, old API bypass, rollback, repeated execution, expiry resistance and revoked grants. Server adapter tests check strict envelopes, no replay, payload minimization and pre/post session isolation. A separate independent audit tests request-ID collisions and ledger damage.
