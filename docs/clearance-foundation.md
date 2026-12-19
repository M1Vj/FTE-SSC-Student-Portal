# Clearance foundation

This change introduces a pure, testable clearance evaluator. It is **not yet a usable clearance workflow**: no routes, database migration, roster importer, officer permissions, evidence adapters, printout or production release are included.

## Behavior

- Templates declare their term, revision, requirements, linked sources and required signing roles. No council amounts, student records or official signatory names are embedded.
- Exact student IDs are canonicalized by case and surrounding whitespace only. Names are not identifiers; punctuation remains significant. Importers must require reviewed identity mapping for records that lack IDs.
- Missing and provisional evidence remain unknown. A blank attendance signature is not an absence. The attendance adapter must retain unresolved appeals, unfinished sessions and unsynchronized devices as provisional, using the existing fines-report rules.
- Payments use integer centavos. Unknown balances remain null, never zero. An overpayment cannot satisfy another requirement.
- Authorized officer waivers and holds need a reason and actor. They are separate from the original evidence, which remains visible. A changed source invalidates the old override and requires review.
- Satisfied requirements only establish eligibility for signoff. All configured roles must explicitly sign the current evaluation before the result is cleared.
- Template, student, term, evidence or override changes invalidate old signatures. Tokens are deterministic stale-data guards, not cryptographic signatures or authorization credentials.

## Integration requirements

The trusted server must authorize each reader, override and signoff, fetch current source evidence itself, and atomically compare versions before saving a decision. Never trust evidence or tokens submitted by a browser. Preserve an append-only decision history and allow authorized revocation; pass only current active records to the evaluator.

Provide a shared roster with explicit collision/identity review. Payment IDs currently have a narrower accepted syntax than attendance IDs; reconcile this deliberately instead of silently stripping characters or joining by name. Keep actual student records, signatures and financial details out of public pages, fixtures and logs.

The official clearance template and approved council policy remain configuration inputs. Automatic evidence checks must not introduce mandatory fees, infer fines or create signatures. Waiving an unknown requirement is an explicit accountable officer decision, not evidence that the original requirement was satisfied.

## Verification

The evaluator has focused unit tests for final/provisional evidence, missing data, balances, identity/scope isolation, waivers, holds, signatures, version changes, duplicate records and malformed values. Run `pnpm exec vitest run tests/clearance.test.ts` after the normal frozen install. Full repository checks and end-to-end acceptance are separate release gates; a pure-domain test pass does not verify database, UI or hosted behavior.

## Evidence adapters

`clearance-evidence.ts` converts a trusted payment snapshot or the existing attendance fines-report shape into evidence for the evaluator. These are typed adapters, **not database loaders or authenticated endpoints**.

Payment snapshots require an explicitly approved obligation amount and an exact payable/term mapping. Only verified orders for the exact student ID contribute; rejected, cancelled and refunded receipts contribute nothing. Pending or unidentified receipts, incomplete reads and unreviewed identity mappings remain provisional. Credit is limited to each verified order total, not its overpayment. Duplicate receipt IDs and unsafe totals are rejected.

Attendance snapshots require a reviewed required roster and the existing report's finality. Open sessions, unresolved excuses/appeals, unreviewed identities and outstanding device synchronization cannot become final clearance evidence. Zero fines do not imply completed attendance. Students absent from the reviewed required roster remain unknown, rather than being silently cleared.

The existing `finesReport` result does not itself contain event/term identity. Therefore the server loader must bind the actual event query, term, reviewed roster and current revision before constructing the snapshot. It must check that a supposedly complete read is genuinely complete and enforce an atomic version check when recording signoffs. A browser-supplied `sourceId`, `complete`, `identityReviewed` or `final` flag is never authority to approve clearance.

## Officer commands and persistence contract

`clearance-commands.ts` implements explicit sign, revoke, waive, hold and remove-override decisions. New templates record one internal FTE SSC sign-off for the authenticated officer; legacy stored roles remain signable. Viewing, overriding and revoking another person's signature are separate capabilities. The server must resolve those capabilities from trusted policy, never from request data. Template configuration is outside this reducer and needs its own authorization.

Each command carries an expected case version, current evaluation token and unique request ID. Stale evidence/case versions and duplicate requests return a conflict requiring refresh. An override change clears active signatures, preventing a temporary hold from resurrecting old approvals when removed. The audit retains original signatures, prior/new overrides, exact before/after evaluation tokens, actor, date, target and reason. Re-signing stale evidence requires a new explicit officer action.

The reducer returns a proposed record. The server must atomically compare-and-swap the case version **and the source/template versions actually read** before saving it. A local successful evaluation is not a persisted decision. A sign-off counts only after the save succeeds; a failed save must keep the current student and surface the conflict. Audit history is private and append-only; never log or publicly expose its student/evidence tokens.

## Off-system completion verified on clearance day

Officers can explicitly record `verify_manual` when a requirement was completed outside the system, including before digital attendance or payment records existed. This means **verified completion**, not a waiver. It requires the dedicated manual-verification capability, a named authenticated actor, an officer reason and a description of the evidence or confirmation reviewed. The result is `manually_verified`; the original online evidence status and any online balance remain unchanged and visible.

Manual verification does not create payment, attendance or signature records. It makes that requirement eligible for the usual explicit signoffs. The evidence description and decision history are private clearance records. Do not copy identity documents or sensitive evidence into a free-text description unnecessarily.

A manual verifier cannot bypass an existing hold or waiver; an authorized officer must remove that decision first. Removal of a manual verification uses the separate `remove_manual_verification` action and requires the same dedicated capability. Adding, changing or removing it invalidates active signatures, with full prior snapshots retained in audit.

The verification is tied to the current evidence token. Changed source data invalidates it and requires review. Trusted aggregate loaders must supply `sourceToken`, a fingerprint of the actual payment/attendance snapshot, so even a same-total change to individual receipts or attendance evidence invalidates prior decisions. Numeric source revisions alone may not capture changes across multiple records. These fingerprint fields are stale-data guards, not authentication or a replacement for atomic database source-version checks.
