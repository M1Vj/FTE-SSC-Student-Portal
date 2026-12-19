# Inactive roster confirmation coordinator

`createRosterConfirmation` composes the existing authenticated preview, immutable import plan, durable draft store and atomic apply transport. It is not mounted in an application route and does not connect a database, grant permissions, apply migrations or import students.

1. A verified officer session supplies the actor. Read the authorized term directory and a trusted global identity/membership snapshot. Corrections and exclusions retain their existing evidence requirements.
2. Provide one explicit exact-ID attestation for each retained **original source row number**. The coordinator converts source row numbers to the retained plan positions. Names never establish identity. Unresolved rows cannot be staged.
3. Stage the server-issued plan. Return the reviewed names/IDs, source positions, insertion counts and expiry. Do not expose evidence references, excluded names, raw snapshots or private plan contents.
4. A separate officer action must confirm both exact-ID review and import. The coordinator forwards only its own stored plan receipt and generated application request ID. Database import grants and exact snapshot preconditions remain mandatory; configure access alone is not import authority.
5. An uncertain result locks the handle. Recovery uses the original stage/application request ID and never retries a mutation. An applied receipt is historical evidence, not proof that a current directory refresh succeeded.

The coordinator is session-local and unmounted. It is bounded to twenty prepared handles per instance; retain pending handles rather than evicting an unresolved operation. A future deployment must supply same-origin, bounded-body, rate and durable session-instance handling. Restart destroys confirmable local entries. The required private recovery journal records minimal actor/session-scoped IDs before staging and atomically claims the original application request before import. A restarted coordinator lists opaque recovery handles and reads historical status without restoring confirmation or replaying a mutation. The storage interface is a contract, not an installed production journal; transactional persistence and restart/multireplica acceptance remain required before operational use. Never replace an uncertain operation with a new request merely because a local handle was lost. Real PostgreSQL, browser and restart acceptance are not represented by synthetic unit tests.

No additional attendance, payment or clearance eligibility conclusions are created by roster membership.

## Durable recovery integration contract

`RosterRecoveryJournal` stores only opaque handle, actor, nonsecret server-derived session scope, epoch, term and original stage/application identifiers, plus the exact application plan reference when claimed. Never store rows, names or ID evidence in this journal. The session scope must come from the verified server session and survive process restart; it is not a browser-supplied field. Database read policies must enforce actor and session scope even though the coordinator also checks returned rows.

Insertion must commit before staging; application claiming must atomically compare the immutable initial record and store the exact request once. If either operation fails or has an uncertain result, no corresponding mutation is sent. `recoveryHandles` returns at most twenty opaque handles; the storage provider must prioritize unresolved entries without evicting them. `recoverDurable` only calls existing recovery RPCs, omits raw draft payloads and returns `confirmationAllowed: false`. An expired or missing draft remains unknown. A newly verified user session cannot silently adopt an old session's work; any future handoff requires a separately reviewed contract.

Synthetic tests simulate process replacement using a shared journal fixture. They prove coordinator ordering and no-replay behavior, not durable database persistence, real crash survival or multi-replica atomicity.

## Inactive transactional journal implementation

`roster-journal-store.ts` and migration `20261110000003_roster_recovery_journal.sql` implement the contract without wiring it into a route. The table has RLS and all table/RPC permissions revoked. An authorized existing pool supplies an exclusive transaction connection; the adapter sets authenticated role and transaction-local verified session claims, validates scoped responses, rechecks the session and discards uncertain COMMIT connections. It never retries a write.

Pending lookup uses ascending UUID keyset pagination. Pass the last handle from the preceding page as `after`; an empty page ends that scan. Inserts behind a cursor may appear only in a new scan, so pages are not a snapshot or proof that all work is finished. A record leaves pending lookup only when an exact actor/term/request/plan/digest committed import receipt exists. It remains readable by handle. Unresolved or expired drafts are never silently deleted. Revoked term grants hide their rows and reject direct reads; account/session revocation rejects lookup. The same session identifier must remain server-derived and stable across process restarts.

The disposable `scripts/roster-recovery-journal-probe.mjs` accepts a synthetic database and ordered foundation/plan/apply/journal migration texts. It verifies 23 entries across 20+3 pages, scope/epoch isolation, single claim, receipt-backed pending exclusion, retained readback, grant/account revocation and revoked caller permissions. Single-connection embedded SQL is not a real restart, lock-contention or multi-replica test. Those checks and authorized deployment remain required before activation.
