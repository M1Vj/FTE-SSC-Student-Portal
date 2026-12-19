# Inactive uncertain-request recovery

This is a workspace-only, synthetic implementation. It mounts no route, creates no credentials or claims, changes no grants, invokes no live database, and enables no production mutation. The new SQL migration is unapplied and revokes EXECUTE from PUBLIC, anon, authenticated and service_role. A trusted identity-bound transport remains an activation prerequisite; a generic service-role JWT does not qualify.

## Durable binding

The existing mutation boundary and internal executor now stamp only the newly appended audit entry with `commandDigest`. Existing history is unchanged. The atomic commit migration already writes the case and complete audit detail in one transaction, with case-version CAS and unique `(case_id, request_id)` protection. No separate receipt write or success side channel is introduced.

The digest is SHA-256 over the UTF-8 JSON encoding of this fixed array:

1. `clearance-request:v1`
2. Canonical case ID
3. Server-authenticated actor
4. Request ID
5. Original expected version
6. Original expected evaluation digest
7. Action
8. Role or requirement ID
9. Exact reason, or JSON null if absent
10. Exact manual evidence description, or JSON null if absent

Command strings are not normalized. UUID-shaped case identifiers are normalized to lowercase/dashed form before mutation reads, commits, digest binding and recovery. Bounded non-UUID slugs remain available only to synthetic adapters; the real SQL parameter is a UUID. Object property order is irrelevant. The wire input is strictly validated and cannot supply an actor, digest, grants, evidence, or student identity. Internal evaluation tokens are hashed to the same wire digest. The binding is a correlation checksum, not an authorization token, signature, or evidence of an approved identity transport.

## Observation and response

`clearanceRecoveryResponse` is a dormant POST-only read boundary. Authentication and origin/rate checks precede parsing and RPC reads. POST avoids placing a reason in a URL. Replies are private/no-store with no referrer or indexing. `recoverClearanceRequest` freezes the command before awaiting the injected trusted read capability and rejects malformed, additional, or mismatched response fields. It cannot call a mutation.

`clearance_recover_request` checks trusted private claims and current officer active/council/session epoch, takes account/grant locks before the case row lock in the same order as commit, then requires current term read permission. Before any conclusive result, it checks the entire ordered case history against the complete durable ledger and compares the JSON actor/request/action/target/reason with their scalar audit columns. These are observational locks, not database writes; the call cannot run in a PostgreSQL read-only transaction because it takes a row lock. Trusted transports must freshly revalidate the existing session before and after the read, particularly for environment identities whose revocation is not represented by an officer row. No new JWT issuer is provided.

- **committed**: the unique durable audit row, matching full actor/case/command digest, expected version + 1, and unchanged case history agree. Return only historical version, request ID and case ID to the client.
- **not_found**: no row and no matching case-history entry were visible at the serialized observation. This is not permanent proof of non-commit. A delayed original request can still reach the case lock afterward.
- **unknown**: legacy history without a digest, mismatch, inconsistent or pruned history, malformed response, unavailable storage, or otherwise unproven outcome. Authentication failures remain denied rather than being represented as a missing record.

Missing and inaccessible cases share an access-denied response at the SQL boundary. A different actor's receipt yields unknown, even if that actor can read the case. No original actor, reason, student record, audit detail, evidence token or command digest is returned by the HTTP result.

## Retry contract

Every result requires reload and forbids automatic retry. A committed receipt is historical: a later revoke, hold, changed source, or newer decision may mean clearance is no longer valid. Never advance the officer queue or infer current eligibility from the receipt alone.

Keep the original command and request ID intact for reconciliation. Reloading does not authorize rewriting `expectedVersion`, `expectedEvaluationDigest`, reason, or any other field under that ID: doing so changes the digest and is a conflict, not an idempotent retry. Repeating the original unchanged command retains the same ID and is protected by both CAS and unique audit identity; a stale original must fail instead of being silently adapted. This module does not itself authorize or execute such a retry.

Do not turn not_found or unknown into a new-ID submission. An eventual UI protocol must settle or fence the old attempt, then separately authorize a fresh reviewed command if necessary. Timeout, retry exhaustion, an empty HTTP body, a failed query, or a stale replica is never proof of not_found. The original receipt must remain discoverable even when later decisions change the current case.

## Acceptance and remaining gates

Synthetic tests cover strict canonical binding, lost acknowledgement after an atomic commit, matching recovery, rejected replay without a second signoff, current revocation, actor/case mismatch, legacy/malformed history, privacy, and fail-closed missing results. PGlite tests execute the unapplied migrations against an isolated in-memory synthetic database. They exercise SQL behavior and denied role access, not multi-session PostgreSQL locking or hosted authentication.

Before any activation: independently audit the frozen files, validate real PostgreSQL commit/lookup/revocation interleavings and lock timeout behavior, connect the approved trusted session bridge, define the client recovery/fencing flow, run end-to-end officer tests, and obtain applicable production-feature merge/deployment authorization. No real PostgreSQL race acceptance or live integration is claimed.
