# Private clearance slip printing

The release-gated officer desk links each currently reviewed case to `/admin/clearance/print/[caseId]`. The separate print route group does not render the admin shell, navigation or other students. Its initial page requires a current authorized Clearance session and an enabled clearance release. Student data is loaded only through the guarded, read-only POST `/api/admin/clearance/print` with the selected case ID and bounded page cursor. Neither identifiers nor cursors grant access.

The print reader reuses the configured term/template, approved configuration, exact roster membership, current account/epoch/read grant and evidence evaluation. It requires a clear pending-save fence before and after reading, rechecks source/configuration/roster/grant tokens after the canonical student identity, and compares the case version. A pending or uncertain save, unavailable identity, changed snapshot, unauthorized case or stale session produces no slip. Printing never calls command admission, save, sign, manual verification, cancellation or issuance.

## What appears on the slip

`ClearancePrint` retains the 8.5 × 13-inch portrait form, identity fields and collectibles/balance/fines. It shows the current system status, requirement statuses, and the internal FTE SSC sign-off (or legacy stored roles) with each recorded signer name and time, or Awaiting sign-off / Needs fresh review. The stored signing name is immutable and is not re-derived from a later account rename; legacy sign-offs without a stored name display as “Clearance officer.” The explicit configured term label is used once. Legacy stored signoff lists and digests are unchanged and every legacy role remains signable; no signer or signature image is invented. Unknown program/year values display “Not recorded.” The faculty label is institutional form context, not an inferred student classification.

Financial totals are displayed only when every payment requirement has final confirmed payment evidence. Missing or provisional components make both totals “Not recorded”; no payment requirements also means unknown, not zero. Outstanding balances are summed per obligation, so overpayment on one payable cannot pay another. Manual verification or waiver does not erase a ledger balance. The clearance evidence model supplies no authoritative fines amount, so fines remain “Not recorded,” not a charge inferred from missed attendance.

Every copy remains **DRAFT — NOT AN ISSUED CLEARANCE**, including a case whose system sign-offs are all complete. The snapshot shows clearance at the stated check time. Private actor identifiers, override reasons, evidence descriptions, source tokens and session keys are not rendered on the slip.

## Explicit printing and privacy

The preview requires no browser persistence. “Refresh and print” obtains a new authorized snapshot before requesting the native print dialog. Initial loading, refreshing, remounting and retrying a failed read never print automatically. Repeated clicks are locked while a request or print is outstanding. Failed requests, changed sessions, navigation and page-cache restoration clear stale private data. Timeout handling also invalidates a transport that ignores cancellation.

The print CSS displays the slip only during the explicit fresh-print operation; otherwise it displays an instruction to use “Refresh and print.” Browser shortcuts are not the supported workflow. This is an application guard, not a security guarantee against a person who already saw authorized information taking a screenshot or changing their own browser. Responses are private/no-store, no-referrer and noindex. Nothing is shared, downloaded or emailed automatically.

Choose **8.5 × 13 inches, portrait**, custom paper size if needed, and **100% scale** in the browser/printer dialog. The named CSS page uses half-inch margins and does not alter other site pages. Long fields, many requirements or many signers may continue onto additional sheets; no configured content is truncated or dropped. Inspect all pages before printing. Browsers and printer drivers may override CSS paper size or margins.

## Validation and remaining gates

Tests cover projection/status/amount rules; the mounted page and API wiring; input, access and snapshot failures; read-only full-schema operator/officer journeys; real React/JSDOM lifecycle/race/timeout handling; named page dimensions; and preservation of normal, long and maximum-bound synthetic content.

Offline CSS rendering is used to inspect paper geometry and pagination. It is not a browser print preview, mobile visual acceptance, native PostgreSQL concurrency test or physical-printer proof. Real browser print dialogs, device-specific pagination, supported paper trays, printer margins and institutional issuance acceptance remain separate release gates. No real student data is used in fixtures, and no live release flag, database privilege or migration is changed by this feature.
