# Clearance backend foundation

This patch is **not a deployable clearance API**. It adds explicit permission evaluation, a transaction orchestration contract, and private additive schema. No routes, grants or real student records are created. Do not enable signing from the UI yet.

## Implemented boundaries

- Server session identity is a stable `env:` or `officer:` subject, not an email/name from request JSON.
- Explicit exact-term read/configure/override/revoke grants are separate. Signing requires an exact office role grant plus read access. Super-admin and payment sections do not automatically confer signing authority.
- Malformed permission data fails closed; fresh grants are required each request and inside each mutation transaction.
- The command executor loads case identity, template and evidence from its trusted transaction, checks origin/rate guard, applies the domain command and returns only a matching durable acknowledgement.
- The schema provides immutable-version identities and unique case/request audit keys. RLS is enabled with no public policies. Public/anon/authenticated have no access. Service role has SELECT only, so an unfinished store cannot mutate cases.
- Synthetic SQL probe takes an already-isolated database transport; it never connects to a live database or applies migrations itself.

## Required integration before activation

1. Implement the session and mutation guard using existing server authentication, allowed origins, bounded JSON and rate limits.
2. Build server-owned queries for actual roster, template, payments and final/provisional attendance evidence. Bind every source to exact term/student/obligation identity.
3. Implement a database transaction/RPC that locks or checks **all** relevant source/template/grant revisions with the case version and writes state plus audit atomically. Separate REST reads followed by a write do not satisfy this contract. Source changes between evaluation and saving must conflict, never produce a stale approval.
4. Add narrowly scoped RPC execution privileges only after independent review and SQL race/rollback tests. No browser or authenticated client may write these tables directly.
5. Check grants revoked during a transaction, duplicate retries, audit failure rollback, concurrent officers and source updates; return non-sensitive errors and private/no-store responses.
6. Review and apply migrations in an authorized environment, then wire authenticated routes and the dedicated officer page. Current successful mocked transaction tests are not evidence that durable source locking exists.

Template version, role labels and term are configurable. The supplied paper template does not establish digital-signature authority or council power to sign for other offices.

## Atomic commit prototype (second migration, not activated)

The second migration adds a source fingerprint and source-bound commit RPC. It hashes all configured payment/attendance source rows, template and actor grants under SHARE table locks. New receipts, changed versions, changed excuses and unsynced-device state change the fingerprint. Commit then locks the case, compares version, preserves audit prefix and writes case plus audit in the same database transaction. No browser/anon/authenticated/service-role EXECUTE privilege is granted yet.

The first strategy intentionally uses conservative table locks. Before activation, test it on concurrent PostgreSQL connections and measure contention on attendance/payment writes; a single-connection PGlite rehearsal does not prove concurrent scheduling or production performance. Trusted loader reads must be consistent with the fingerprint (read fingerprint before and after loading; fail/retry if changed), and the evidence adapters must receive the stable `evidenceToken` as their sourceToken, never the actor-specific `transactionToken`. The latter binds current permissions/account state for CAS while stable evidence tokens permit multi-office signoff. Session identity remains server-derived; no browser actor/grant/source flags.

Manual verification is distinct from policy waiver: an explicit `verify_manual` grant controls verify/remove actions. Required reason, confirmation details and snapshots are maintained by the audited command reducer. It does not change original payment/attendance records or manufacture official signatures.

Evidence hashes exclude actor permissions/account state, and include only case-student receipts/records/registrations/excuses where identities can be resolved. Unidentifiable source rows conservatively invalidate. Global event/payable configuration, roster and prepared-device changes still affect the case. Never hash per-read generatedAt timestamps.

SQL accepts candidate state only from the trusted audited command reducer; it is not an independently implemented business-rule evaluator. ENV account sessions cannot be atomically revoked through admin_accounts: current environment-account session validation is required for every request, while explicit database clearance grants remain the transactional authority gate. Officer account active/session-epoch changes are included in the authorization token.
