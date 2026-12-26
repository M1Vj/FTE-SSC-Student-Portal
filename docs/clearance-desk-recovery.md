# Recover a clearance decision

The [operator release](clearance-operator-release.md) gates setup and the desk separately. Use the [desk guide](desk-guide.md#signing-and-printing) for the sequence on screen. A setup page alone cannot recover a signature.

1. Keep the original student locked under **Unconfirmed saves**, including after switching students or returning to the desk. **Check original save** reads the retained request with its original ID and digest. Never generate a second decision to test the first.
2. A missing receipt, mismatch, failed read or unknown result leaves the decision unresolved. Even a not-found response can precede a delayed commit. Preserve recovery state and ask a primary admin to inspect the request. Avoid recording names, evidence, payment details or identifiers in browser storage or shared notes.
3. If committed, require a fresh authorized read for the same case, term and template at or beyond the committed version. Review the current evidence and sign-offs again. A later revocation or invalidation may have changed them. Recovery itself never signs or advances the queue.
4. For a matching pending reservation, a durable primary administrator with current access may [inspect and explicitly cancel](clearance-request-resolution.md) with a reason. A decision that already committed wins. A successful cancellation blocks the delayed decision. If the cancellation reply drops, inspect again. **Refresh status** and review the case before a new decision. A read failure keeps the case blocked.

Do not edit reservations by hand or rely on a page-exit warning. Verify competing saves, session changes, remount and crash recovery in an authorized isolated rehearsal before operational acceptance.
