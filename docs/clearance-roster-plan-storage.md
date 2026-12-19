# Inactive durable roster draft storage

This increment implements only immutable draft-plan staging and recovery, not student identity or membership import. `/admin/clearance` remains setup-only. No migration, grant, pool configuration or live route is activated.

The server-only plan builder reuses the reviewed ID parser and requires global touched-ID references, explicit evidence attestations and target membership preconditions. Plans and previews must have been issued by their trusted server functions and remain unchanged. A browser-supplied/rehashed plan or preview is rejected. Stage verifies retained source rows and source digest agree, then retains the complete original-row/correction/exclusion audit beside the planned insertions. A candidate or stored draft is not identity proof, attendance/payment evidence, clearance eligibility or import authorization.

## Durable storage and receipts

The inactive migration defines private RLS-protected draft and audit tables. All table access and RPC execution are revoked from public, anonymous, authenticated and service roles. It seeds no access grants. Stage requires verified session assertions plus current term read/configure grants, locks applicable officer epoch/grants, stores the exact payload bytes and SHA-256, and appends audit in the same transaction. Actor/term/request is unique. Identical retries return the same draft; changed payload conflicts. Drafts expire after 24 hours; expiry does not delete audit or authorize a new import.

The adapter uses an already authorized exclusive pool, transaction-local authenticated role and verified session assertions, fixed parameterized RPC calls, query/lock timeouts and session rechecks before commit. It never creates credentials or expands database access. Responses require expected mode, UUID, expiry, digest and scope. Unknown/mismatched results roll back. A COMMIT attempt failure always discards the checkout, even if rollback succeeds, because outcome may be uncertain. No automatic stage retry occurs. Recover uses the same actor/term/request and returns stored, expired or not_found with automatic retry forbidden; not_found does not prove an earlier request cannot still commit.

Process-local plan issuance is needed only before first staging. Once staged, authenticated recovery returns the stored exact payload after digest/scope verification; this does not reconstitute process-local mutation authority. A future import path must lock and revalidate a durable draft under current grants, revision and exact touched-key checks, and atomically commit identities/memberships/audit/receipt. No consume/import RPC is included here.

## Verification limits and next gate

Tests exercise a synthetic pool and inspect migration source, not actual PostgreSQL syntax, row locking, transaction isolation, restart recovery or concurrency. Those require an authorized real database executor before application. Existing environment-admin revocation remains process-local; production cross-replica activation needs the inherited durable revocation gate resolved. Endpoint origin/rate/body limits, authorized global directory readers, durable evidence-retention policy, actual browser confirmation/expiry/lost-response QA and protected-production authorization remain required.
