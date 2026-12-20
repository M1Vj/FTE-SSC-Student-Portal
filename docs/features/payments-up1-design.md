# Payments upgrade 1 backend

This extends the Payments module independently of Finances. It does not create expenses, income, term funds or transparency figures. Officers use the existing Finances flow manually when needed. The existing dedicated private `council-payment-proofs` bucket remains the only payment-proof bucket; receipts are HTML and require no stored assets.

The implemented payment UI provides Submissions, Section report and Remittance / close-out tabs, roster import and review, receipt-email consent and delivery state, printable receipts, and a separate Email settings screen. Collection refresh failures retain the last data with a visible warning and Retry; the warning clears only after a successful refresh. Submission CSV exports honor every selected list filter, including receipt-email state.

## Reports and close-out

An expected-payer roster belongs to one payable. Import replaces it atomically, using a version check, and rejects the entire import if any row is invalid. A JSON array, CSV or tab-separated paste requires student ID, name, program, year and section. Use `studentId,name,program,year,section` as the CSV header. The importer also accepts supported header aliases and headerless lists in the same order. CSV quoting supports embedded commas and escaped quotes. The limit is 3,000 students and 1 MiB of text. Normalized student IDs must be unique. An empty roster clears it.

Reports count distinct students, rather than submissions. Verified takes precedence over pending; remaining students are not paid. Roster dimensions identify roster students; submissions supply dimensions for additional students. Verified value sums saved order values of verified submissions. Without a roster, only observed submitters can be classified; the report explicitly cannot infer absent students. Rejected, cancelled and refunded records do not count as paid. The CSV uses the existing payment CSV quoting helper; identifier cells remain text in Excel.

The report offers a separate JSON metadata download at `export=metadata`. It uses the same payable and report filters as the adjacent CSV. `termId` is the payable's saved term, or `null` for an unassigned payable. `populationBasis` distinguishes `observed-submitters-only` from `expected-payer-roster-plus-additional-submitters`. `expectedPayerRosterCount` is the full payable roster size. The three `included` counts describe the regular report groups, expected payers, and submitters outside the roster in the selected CSV. Empty selections still return metadata, and the download contains no student rows or search text.

Migration `20261024000105` adds service-only `council_payment_report_rows(uuid)`. Ordinary report and CSV reads use three backend requests for the payable, collection records, and one JSON aggregate containing the report identity fields, submission ID, PAY reference, payment status and order value. The aggregate avoids PostgREST row truncation and full submission history downloads. It preserves chronological first-submission identity ordering, and the same reducer handles sandbox and live rows. Transfer size remains linear in submission count, but proof metadata, privacy evidence, contact details and audit histories never enter this report query.

Officers append remittances with source, recipient, positive integer centavos, transfer time with timezone, and optional notes. Remittance history is append-only: a mistake is fixed with a correction (new amount or notes, reason of 10 to 500 characters) that references the original, and a zero amount records a reversal. The collection report returns verified, remitted (with corrections applied) and variance totals, shown on the close-out tab and in the close dialog. Close-out needs a reason of 10 to 1000 characters, refuses while any proof is pending, allows zero remittances, and stores verified, remitted and variance in the close audit plus the closing officer on the payable. A closed collection cannot accept new submissions, payable edits, roster replacements or stale-hold releases; remittances and remittance corrections stay recordable because they are append-only facts. Existing submission state transitions remain available only with an additional `correctionReason`; the audit preserves both the transition and correction event. Reopening and arbitrary financial edits are outside this contract.

Migration `20261024000104` adds private RLS tables and service-only RPCs; `20261025000112` adds reconciliation, corrections and the append-only records guard. The existing payable lock serializes close-out with submissions and corrections. New triggers enforce the lock on the existing live write paths. The migration is deliberately unapplied; static SQL tests do not establish runtime database acceptance.

## Current receipt

`/pay/receipt/<reference>` loads a shared printable HTML view. Public lookup uses POST plus student ID, origin validation, the existing lookup rate budget, no-store/noindex headers, generic not-found errors, and the existing masking level. Student IDs stay out of URLs. Officers use the same projection through their authorized API and screen.

The receipt uses saved line snapshots and order value, a real `verified` or `cash_recorded` event time, and a separate server check time. All displayed times use Asia/Manila. Missing verification evidence, pending/rejected/cancelled/refunded status produce `NOT VALID`. The print action is offered only for a valid record. Printed copies are snapshots; the current online status takes precedence. The document is a council payment acknowledgement, not a new OR or independently confirmed bank-settlement statement. It excludes proofs, full identity, transaction/account details, raw audit actors and private reasons.

## SMTP and receipt delivery

`nodemailer@10.2.1` is pinned, server-only, and installed with lifecycle scripts disabled. Its published metadata declared Node >=20, MIT-0, bundled types, approximately 1.75 MB unpacked and no runtime dependencies. The repository uses Node >=22.14 and pnpm 11.9.0. Rollback is to remove the dependency and this unintegrated lane; no existing shared install or external service was modified.

Settings are restricted to super admins / Settings permission holders. AES-256-GCM encrypts the password using a fresh 12-byte IV and authenticated context. Public settings responses contain config, version and `passwordSaved`; they contain neither ciphertext nor plaintext. Omitting `password` preserves the encrypted value only when host, port, security mode and username are unchanged; providing a valid password replaces it. Changing any of those four fields without a replacement clears the ciphertext, saves the new nonsecret config/version, and returns HTTP 400 with `error: "Re-enter the password because the server or username changed."`. Refresh settings after this response to obtain the new version and `passwordSaved: false`, then save a fresh password. Tests return `status: "failed"` and the same sentence in `reason` until replacement; no decryption, environment fallback or authentication occurs. Migration `20261024000105` permits the empty ciphertext revocation state. Audit rows record actor/version only. Keep the encryption key stable and backed up outside source control. An incompatible key fails closed; replace the saved password after a deliberate key change.

Database settings take precedence. Environment settings apply only when no database row exists; a bad saved row does not silently fall back. Environment names (names only, no values):

| Variable                  | Meaning                                                                   |
| ------------------------- | ------------------------------------------------------------------------- |
| `SETTINGS_ENCRYPTION_KEY` | 32 random bytes encoded as exactly 64 hexadecimal characters; server only |
| `SMTP_HOST`               | SMTP hostname                                                             |
| `SMTP_PORT`               | Port, defaults to 465                                                     |
| `SMTP_SECURITY`           | `tls` for implicit SSL/TLS; `starttls` requires STARTTLS                  |
| `SMTP_USERNAME`           | SMTP login                                                                |
| `SMTP_PASSWORD`           | Fallback password; server only                                            |
| `SMTP_FROM_NAME`          | Sender display name                                                       |
| `SMTP_FROM_ADDRESS`       | Sender email address                                                      |
| `SMTP_REPLY_TO`           | Optional reply address                                                    |
| `NEXT_PUBLIC_SITE_URL`    | HTTPS council origin used for receipt links                               |

No `.env*` file, including an example file, was read or changed under the task's explicit restriction.

Verification schedules sending through Next's `after`, after the saved verification response. Sending failures do not undo verification. Delivery records are linked one-to-one to submissions, with sending/sent/failed status, a sanitized reason, attempt ID and timestamp. Automatic delivery deduplicates the initial send. Officers can resend; active attempts have a one-minute retry guard, and old results cannot overwrite a newer attempt. SMTP cannot guarantee exactly-once acceptance if a process dies after the remote server accepted a message. There is no autonomous queue worker: interrupted post-response jobs require officer retry. If the delivery store itself is unavailable, verification remains saved and delivery may be unavailable until retry.

Email is eligible only when the payable collected email, the payer supplied it and explicitly opted in, and the current payment is verified. Consent is saved with the submission; cash entry uses an officer attestation of the payer's choice. Email includes the PAY code, saved order value, current checked status and receipt link, without proof images. TLS certificate verification is enabled, STARTTLS is required when selected, transport logging is off, and filesystem/URL attachment access is disabled.

The :3002 sandbox always uses an in-memory fake transport before reading SMTP credentials. Its launcher clears inherited SMTP settings and supplies a synthetic encryption key. The Payments-authorized `sandbox_mail` action records messages / injects failure only when the backend is explicitly sandbox mode. It is unavailable against a live backend.

## Accepted limitations

The owner-selected payment fixes retain these decisions (PM-09, PM-10 and L-5/L-6 in the round-1 money review and `BRIEF-FIX-PAYMONEY.md`; reconciled for SVC2-FLOW-03 / SVC2-SEC-02):

- **PM-09 — officer timezone:** the payable editor uses the officer browser's local timezone for datetime inputs; it does not force Manila time. Display formatting remains Asia/Manila. Officers outside that timezone must account for the conversion.
- **PM-10 — rejected lost-response recovery:** an exact retry can recover the original PAY record even after an officer rejected it. Recovery returns that rejected record; it does not create a new submission or reserve the released reference again.
- **L-5 — Email settings location:** Super admins open Email (SMTP) at `/admin/settings?tab=email`. The tab uses its own save controls. The old `/admin/settings/email` URL redirects after the same super-admin check. Missing encryption and unavailable testing have visible explanations.
- **L-6 — SMTP recipient and login:** test email goes only to the signed-in administrator's configured address; no editable recipient field is offered. Username remains required. These retained restrictions limit relay misuse.
- **Closed collections:** there is no reopen control. Append-only remittances/corrections and reasoned submission corrections remain available; pending submissions must be decided before closing.

## Acceptance mapping

| Gherkin scenario                                                         | Evidence                                                          |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| 6-student roster: 3 paid / 1 pending / 2 absent + CSV                    | `payments-up1.test.ts`, `payments-up1.spec.ts`                    |
| Close-out blocks new writes; reasoned correction retained                | `payments-up1-store.test.ts`, `payments-up1.spec.ts`              |
| Valid receipt, refund invalidation, wrong-ID generic result              | domain, route tests and browser spec                              |
| SMTP password never exposed; ciphertext at rest                          | store + route tests and browser spec; actual DB runtime untested  |
| Consented email on verify; failed delivery preserves verification; retry | store + route tests and browser spec                              |
| No automatic public Finances link                                        | browser before/after comparison; SQL/source separation inspection |

## Sources checked 2026-10-23

Existing `payments-research.md`, the owner briefs and the supplied `w4-p-receipt.md` establish the local product contract. Public primary sources inform SMTP implementation:

- [Nodemailer SMTP](https://nodemailer.com/smtp): implicit TLS, required STARTTLS, timeouts and content-access restrictions.
- [Published exact package metadata](https://registry.npmjs.org/nodemailer/10.2.1): version, license, runtime compatibility, size and scripts.
- [Google app passwords](https://support.google.com/accounts/answer/185833): app-password prerequisites and account restrictions; daily limits depend on account/provider policy.
- [Brevo SMTP relay](https://developers.brevo.com/docs/smtp-integration): SMTP keys differ from API keys.
- [Amazon SES SMTP credentials](https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html): region-specific SMTP credentials.
- [Resend SMTP](https://resend.com/docs/send-with-smtp): host, ports, login and verified-domain prerequisite.

Local engineering assurance uses requirement mapping/change control (90003 family), functional/reliability/privacy checks (25010), scenario/results evidence (29119), and access/secret/control tests (27034). Adopted normative editions and organizational evidence are unresolved; formal conformance for all four families is not assessed. No certification or release decision is claimed.
