# Inactive transaction-scoped clearance read transport

> Historical integration note. For current route availability, access and recovery, use the [operator release](clearance-operator-release.md) and [desk guide](desk-guide.md#signing-and-printing).

This server-only adapter connects existing verified sessions to two fixed read RPCs through an **already authorized** PostgreSQL pool. It creates no connection, credential, token, role membership, grant or route. It does not execute clearance writes or admission. No runtime installs it.

Each call borrows an exclusive idle connection, opens a read-only transaction, reduces its database role to `authenticated`, binds the verified session assertion with parameterized transaction-local `set_config`, invokes one fixed parameterized RPC, and commits. Existing session checks run before dispatch and after the response. RPC permission failures fail closed; the adapter never falls back to a privileged role. The currently revoked EXECUTE permissions therefore still block execution.

The pool must guarantee an exclusive, idle connection and implement `release(true)` by destroying it. A failed BEGIN or failed rollback destroys the connection. Successful rollback restores transaction-local role/claims before reuse. SQL/connection errors are sanitized, and no retry occurs. Results are copied before releasing the connection.

This is a direct trusted server transaction alternative to issuing per-officer JWTs. Database SQL still checks active term permissions and officer session epochs. It does not authenticate arbitrary client-supplied claims: the exported factory exposes only session-bound functions, not its internal assertion executor. The supplied session reader and pool are trusted server dependencies and must never come from browser input.

## Acceptance still required

- Review and authorize an existing least-privileged connection configuration and role membership; this patch does not supply one.
- Real PostgreSQL tests of role reduction, transaction-local cleanup, pooled concurrent callers, cancellation/timeout/restart, revoked permissions, actual deployed schema and connection loss.
- Trusted endpoint wiring with origin/rate controls and authorized source policies; the production clearance page remains setup-only.
- Durable cross-replica environment-admin revocation is unresolved in the inherited verifier. Officer epoch validation remains database-backed. Do not claim this transport fixes the environment-admin limitation.
- Separate mutation, admission and recovery integration and browser acceptance. A read transport is not operational clearance or release approval.

References: PostgreSQL [SET ROLE](https://www.postgresql.org/docs/current/sql-set-role.html), [SET](https://www.postgresql.org/docs/current/sql-set.html) and [transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html). Use transaction-local settings, never session-wide impersonation. No actual database was contacted for these synthetic tests.
