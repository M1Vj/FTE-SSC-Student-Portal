# Council payments research

Researched 23 October 2026. This feature records claims of payment for officer
verification; it does not transfer funds or integrate a payment gateway.

## Primary sources

- [FEU Cavite payment options](https://feucavite.edu.ph/payment-options/): the
  published GCash workflow asks for proof of payment, student number, student
  name, program/year/section, and payment purpose. It also offers a cashier and
  bank payment options. This supports configurable university identity fields
  and separate payment instructions, rather than one universal student-ID format.
- [UP Diliman CSWCD payment instructions](https://cswcd.upd.edu.ph/wp-content/uploads/2023/06/payment_steps_using_gcash_non-crs.pdf):
  its slip collects student number, full name, college, academic period, purpose,
  quantity, payment date and transaction reference. Proof is sent for processing.
- [University of the East registration](https://www.ue.edu.ph/cal/online-registration/):
  asks for a transaction-receipt screenshot and identifying payment details for
  validation. A confirmation text is insufficient. Accordingly an upload is
  evidence, never automatic confirmation that money arrived.
- [NPC right to be informed](https://privacy.gov.ph/the-right-to-be-informed/):
  identifies the processing purpose, recipients, controller/contact, retention
  and data-subject rights as privacy-notice information.
- [NPC Data Privacy Act implementing rules](https://privacy.gov.ph/implementing-rules%20regulations-data-privacy-act-2012/):
  processing should be proportionate to its purpose. Optional mobile/email fields
  should stay disabled unless needed. A consent checkbox alone does not establish
  institutional compliance.

These are university workflows, not proof of a uniform Philippine student-council
policy. No VSU-wide required collection schema or council bank/e-wallet details
were verified. Accounts, retention policy and privacy contact must be supplied by
the council. GCash, Maya, bank transfer and office cash are configurable choices,
not claims that a particular council already supports them.

## Decisions and pitfalls

Student ID and full name identify a payer; college, program, year, section, email
and mobile can be enabled per payable. Extra fields support text, select and
checkbox responses. Avoid birth dates, passwords, government IDs and unnecessary
PII. Collect explicit consent before accepting a public submission and show the
controller/contact, retention and purpose configured by an officer.

Store proof privately, validate both MIME type and file signatures, cap it at
5 MiB, and restrict access to authorized Payments officers. Never show proof or
unmasked identity on reference lookup. Ask payers to crop unrelated balances and
transactions. A reference plus student ID is a limited status lookup, not strong
authentication; throttle it and return identical missing-record messages.

Pending claims reserve stock and payer limits until rejected/cancelled/refunded.
An officer compares actual account activity to the receipt before verification.
Duplicate transaction references are refused and need officer reconciliation;
never reuse a receipt to double-count collections. Cash requires an officer and
receipt number. Refund/cancel flags are records only; refunds happen outside this
application. Collections never feed public transparency totals automatically.

Research transport: agent-reach Exa returned `Unknown MCP server 'exa'`; built-in
web search retrieved the primary sources above. No new tools were installed.
