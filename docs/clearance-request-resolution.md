# Explicit resolution of abandoned clearance requests

This local candidate repair does not activate clearance, create logins, seed permissions or apply a live migration. Native PostgreSQL concurrent-ordering/crash tests and actual browser acceptance remain required before production use.

## Why this exists

Admission commits before the decision transaction. If a connection or process stops between them, a pending reservation can correctly survive with no decision receipt. Read-only `not_found` cannot prove a delayed save will never arrive. The original implementation therefore left that student's case locked indefinitely and had no supported administrative resolution path.

Migration `20261110000015_clearance_request_resolution.sql` adds an explicit terminal cancellation. It never releases a reservation merely because time passed, erases an original request, retries a decision, issues clearance or revokes an already committed decision.

## Permission and workflow

- The current verified officer needs both `read` and `resolve_request` for the case's term. Only durable primary administrators derive resolution authority; regular Clearance officers, signing, manual verification, policy configuration and environment-only super administrator access do not. No grant is seeded by this repair, and the migration deactivates historical clearance grant rows.
- An authorized resolver may inspect another officer's abandoned request, including after the original officer is deactivated. The view contains only case/request identifiers, creation time and versions, not the original private command or evidence.
- The resolver inspects the exact pending request, gives a brief operational reason and confirms cancellation explicitly. Avoid sensitive personal information in the reason.
- Cancellation records the original actor, resolving officer, reason, expected version and time in immutable resolution history. It marks the original request `cancelled` in the same transaction. It does not alter the case, signoffs, manual verification or decision audit.
- The UI remains locked until a separate current-status refresh succeeds. The officer must review the current student/evidence again and explicitly submit any new decision with a fresh request ID. A lost or malformed cancellation response causes no automatic retry; inspect again to reconcile.
- If the original decision committed first, cancellation reports `committed` and changes nothing. If cancellation wins, every delayed original fails the existing pending-only commit gate. Historical request IDs remain permanently inadmissible.

The resolver UI uses the same approved term/template/roster and private case listing as the officer desk. Invalidated configuration or unavailable roster/source context can still prevent the case from appearing or the UI resolution request from proceeding; restore the approved context first. Do not bypass those gates or edit reservation rows manually.

## Isolation and consistency

The new preview/cancellation functions are fixed operations granted only to the isolated runtime role. Its exact-function ACL assertion is extended for these two functions. Neither the operator role nor ordinary application roles receive access. Private helpers and the resolution audit table remain inaccessible to runtime/application roles.

Every operation rechecks the current officer identity (`sub` must equal the actor), active account epoch, read and dedicated resolution grants. Authorization tables, case row and request fence are locked in that order. The complete case/decision ledger and all existing fences/resolution records must agree; contradictory, missing or damaged history fails closed. Repeated cancellation rechecks authorization and returns the existing terminal result without replacing its reason or audit.

Runtime code must not be activated before the additive migration and exact approved permission setup are applied. Older runtime ACL definitions reject the extra executable functions, so application and migration changes require a coordinated, explicitly approved release. No production setup is implied by these instructions.

## Evidence

`tests/clearance-request-resolution-sql.test.ts` applies the complete migration history to a synthetic provider scaffold, runs operator setup and initialization, interrupts committed admission, cancels explicitly, handles another authorized resolver and a lost cancellation response, then rejects a real delayed original at the SQL commit gate. A fresh reviewed manual verification and signoff succeed afterward. Existing decision history is preserved when cancellation loses the ordering race.

Unit/client tests cover dedicated capability checks, fresh authorization, mutation guards, exact envelopes, repeated clicks, lost responses and explicit refresh/review. Independent sequential PGlite probes cover terminal-ledger contradictions, immutable audit, role/session isolation and delayed execution. These are sequential synthetic tests, not native PostgreSQL concurrency, abrupt crash/WAL or browser acceptance.
