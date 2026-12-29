# Roster confirmation and recovery

The [Student roster workspace](desk-guide.md#student-roster) uses `use-roster-save.ts`, `recovery.ts` and `confirmation.tsx` with the release-gated roster POST endpoint. The server coordinates operations in `roster-setup.ts`. The older `createRosterConfirmation` example has its own twenty-handle process-local limit. The Settings endpoint discovers work from the database.

## Save and inspect

1. The officer reviews the changes, supplies the source and approves the exact IDs. **Save** requests [staging](clearance-roster-plan-storage.md). Only a matching staged review proceeds to confirmation. A recovered review requires fresh explicit confirmation.
2. The server checks the original handle and digest, claims the original application request and calls [atomic application](clearance-roster-atomic-apply.md). A failed check rolls back the transaction. A lost response leaves the outcome uncertain.
3. **Check save result** inspects the same handle. It never retries a write. A historical receipt remains useful even if refreshing the current directory fails.

| Server result             | Officer action                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Review                    | Inspect the staged rows, check the exact IDs and choose **Save these changes**, or **Go back to editing** if offered. |
| Pending or unconfirmed    | Keep writes locked and check the original operation again. A claimed request with an unknown receipt remains pending. |
| Expired or unknown handle | Dismiss only after the server reports that outcome. Continue to the next outstanding handle.                          |
| Applied                   | Keep the receipt, reload the directory and retain unrelated draft changes.                                            |

With the term-profile migration, **Go back to editing** expires an unapplied review only after matching its digest under the journal lock. A claim that already won stays pending or returns a receipt. On the previous schema dismissal applies only to this tab. Another tab can still explicitly confirm the old review before expiry. On reload only staged rows can be reconstructed. Unsaved local edits need the Stay/Leave guard.

## Discovery and storage

Bootstrap and reload use a single transaction to read the roster and discover up to 4,999 sorted active handles through a null-handle `clearance_roster_setup_read`. Overflow, malformed application claims and conflicting receipts fail closed. Actor, verified session scope, epoch and term constrain access. A legacy client sees a profile-bearing review as pending and cannot confirm unseen changes.

The journal holds opaque identifiers, session scope and the claimed plan reference. It excludes student rows and officer evidence. The browser keeps recovery metadata and up to 50 dismissed handles in session storage. Invalid legacy `fte-clearance-setup:*` records remain untouched and block writes. Valid configuration and initialization entries remain usable. A rejected pre-stage validation or revision check allows correction. A stale review clears outdated decisions and preserves the local rows.

## Separate adapter coverage

`roster-journal-store.ts` and `20261110000004_roster_recovery_journal.sql` implement the earlier journal contract. The disposable `scripts/roster-recovery-journal-probe.mjs` exercises 23 synthetic entries over pages of 20 and 3, session isolation, claim and receipt handling, revocation and retained readback. A keyset scan can miss earlier inserts until the next scan. Real PostgreSQL contention, restart and multi-replica recovery still need separate acceptance.
