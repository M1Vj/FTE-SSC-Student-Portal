# Clearance integration boundary

This branch combines reviewed workspace and inactive backend histories. It does not activate a clearance route, apply migrations, grant RPC execution, or process real student records.

The command HTTP adapter authenticates a server-resolved subject and calls a trusted CSRF/origin/rate guard before parsing or database reads. Its strict 16 KiB JSON contract accepts only command fields, with `expectedEvaluationDigest` as a lowercase SHA-256 digest of the server-issued evaluation token. Actor, student, grants and evidence are not accepted from request JSON. It recomputes this digest from authorized server evidence inside the transaction, then supplies the raw internal token to the existing reducer. This avoids transporting arbitrarily large evaluation/history strings.

Snapshot reads compare stable evidence and actor-authorization tokens before and after server source reads, as well as the case revision. Every returned evidence row must carry the shared source token. This is optimistic read consistency, not a database write lock: commit still must atomically validate case/source/grant revisions. Readers must be uncached and revisions monotonic. Read errors, missing grants, and inconsistent snapshots fail closed.

The response explicitly requires reloading; it is not the workspace's rich acknowledgement and must not automatically advance the queue. The eventual authenticated projection adapter must send the digest, reconcile persisted request identity after uncertain writes, and supply a fresh authorized projection matching the workspace acknowledgement contract.

Remaining activation gates: concrete source loaders with approved term/charge/identity bindings; actual authenticated route and session-revocation binding; real PostgreSQL concurrent/lock/load validation; durable uncertain-request reconciliation; access provisioning; synthetic end-to-end and desktop/mobile visual checks. No default officer grant or invented council fee policy is supplied.

Validation: independent boundary review 94/100; 21 implementation and 14 independent probes. The raw-token size regression was corrected with compact digests before publication. Full composed project checks are recorded separately; this is not operational clearance acceptance.
