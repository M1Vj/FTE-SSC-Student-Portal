# Clearance Node runtime (not activated)

> Historical integration note. For current route availability, access and recovery, use the [operator release](clearance-operator-release.md) and [desk guide](desk-guide.md#signing-and-printing).

`createOfficerClearanceRuntime` creates one lazy node-postgres pool and a request handler. It is not imported by any production route. Calling it does not create credentials, change database grants, apply migrations or connect until the first authorized request needs SQL.

The host uses existing signed officer sessions with database-backed account activity and session epochs. Environment administrator cookies are deliberately not accepted. Durable primary accounts and accounts with the Clearance section receive derived term read/configure/sign-all authority. Only durable primary accounts also derive override, another person's revocation, manual verification and abandoned-case resolution; regular Clearance officers revoke only their own recorded sign-off, and historical grant rows are deactivated. Legacy role values remain signable, and accounts without the Clearance section have no operational clearance access. Existing pinned-origin policy and request-local revalidation protect each operation. Read throttling is bounded to3000 requests/minute/account and1024 account windows; mutations use the existing30/minute limiter once per HTTP request. These limits are process-local abuse reduction, not distributed protection or an uptime guarantee.

The dedicated connection URL must be copied from the approved provider's connection screen, never guessed. URL query parameters are rejected to prevent SSL/options override. TLS checks certificate and hostname; an approved provider CA may be supplied explicitly. Never use rejectUnauthorized:false. The runtime supplies every identity/host/database field explicitly, uses safe startup options, UTF8, unnamed parameterized queries, a one-connection pool, five-second connect/statement timeout, one-second lock timeout and ten-second query/idle-transaction timeout. Uncertain connections are discarded. The application runtime needs no migration-owner or service-role login. Username checks reject common owner identities, but actual least-privilege database membership must still be verified before activation.

Supabase's free shared transaction pooler supports IPv4 and custom-role connection names. Every operation keeps one checked-out client for its explicit transaction, using SET LOCAL fte_clearance_runtime and verified claims so state cannot leak to a later pooler client. No named prepared statements or session-state assumptions are used. Connection pool max1 avoids multiplying database connections per serverless instance. Atomic approval checks run in the existing locked SQL transaction, not through a second pool checkout, avoiding single-slot deadlock.

Required activation decisions and inputs:

- Exact approved database project/host, dedicated login, connection method and provider CA if required. Configure credentials only through the authorized secure channel, never chat or repository files.
- Explicit approval to create/configure persistent runtime access and the exact reviewed RPC execute permissions; no blanket table/service-role grants. This implementation does not grant them.
- Apply reviewed clearance migrations using a separately authorized migration identity. Verify actual schema versions, rollback/recovery plan and real concurrent transactions first.
- Approved term/template, actual officer permissions, exact-ID roster, and operational cases. Unknown fields or unrecorded payments/attendance cannot be invented.
- Mount the approved Node route and UI only after real database/browser acceptance and protected production release authorization.

Sources reviewed November9,2026:

- https://node-postgres.com/features/ssl (URL SSL settings can replace explicit TLS options)
- https://node-postgres.com/features/transactions (exclusive client required for an entire transaction)
- https://supabase.com/docs/guides/database/connecting-to-postgres (shared transaction pooling, custom-role connection details)
- https://supabase.com/kb/troubleshooting/disabling-prepared-statements-qL8lEL (unnamed statements for transaction pooler)

The officer runtime now requires the isolated execution-role migration and per-transaction ACL preflight described in [clearance-runtime-role.md](clearance-runtime-role.md). Do not grant its login membership in the shared authenticated role. Operator adapters are not enabled through this login.
