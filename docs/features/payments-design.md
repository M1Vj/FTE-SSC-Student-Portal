# Payments design

## Scope and routes

`/pay` lists currently open payables. `/pay/[slug]` shows open or closed entries;
draft/archived entries return not found. `/pay/status` uses a POST lookup so
identifiers do not enter URLs. All three inherit noindex/nofollow metadata and
are linked from Student services on the homepage (owner decision, 2026-10-25)
and stay outside the sitemap. A separate Payments
admin section provides setup, editing, reconciliation, cash entry, fulfilment,
copy-link and CSV export with the existing admin kit.

Money uses integer centavos. The server derives line descriptions, unit prices
and totals from the current payable version. Variant IDs must match its option
groups. Contributions accept a unit amount above a configured minimum. Quantities
and per-payer limits apply across active submissions, including pending claims.
Only verified claims contribute to verified totals; refunds remove that total.

## Persistence and trust boundaries

New RLS-enabled tables hold payable configuration, submissions and append-only
audit events. No anon/authenticated table or RPC access is granted. Native-fetch
server code uses the existing service-role accessor. Atomic service-only RPCs
lock the payable, check configuration versions, dates, stock and payer limits,
and insert a submission with its audit event. Updates compare submission versions
and record the officer and time in the same transaction. Configuration edits
cannot change a payable's identity; existing orders retain their price snapshot.

Private `council-payment-proofs` storage accepts PNG/JPEG/PDF up to 5 MiB.
Payer uploads are limited to 4 MiB; the multipart request cap adds 64 KiB for fields
and framing, leaving headroom below the platform's 4.5 MB request-body limit.
The server bounds multipart bodies before parsing, validates signatures, generates
object paths and removes its upload if the atomic submission fails. Officers
download proofs through an authenticated no-store endpoint. Public responses use
explicit projections; no contact details, receipt numbers, account activity or
proof paths are exposed through status lookup.

The local Supabase-free development sandbox uses an isolated global store like
the existing sandbox, with synthetic payable fixtures and in-memory proofs. It
is forbidden in production or partial Supabase configuration. No migration is
applied by this task. Live RPC/storage behavior requires later isolated database
verification by the root before deployment.

## State and security

Payment transitions: pending → verified/rejected/cancelled; verified →
cancelled/refunded. Reject/cancel/refund require a reason. Refund is bookkeeping,
not a money transfer. Goods fulfilment is verified-only and progresses
not_released → ready → claimed. Audit events preserve actor, timestamp and changes.
Cancelled/refunded orders cannot be fulfilled; claimed goods require external
reconciliation before cancellation/refund.

Public writes and lookups use bounded bodies, exact same-origin checks, trusted
client throttles with global ceilings, and a honeypot. Public submissions require
consent. Admin endpoints independently check session, Payments permission,
same-origin mutation rules and write rate limits. CSV neutralizes formula cells.
Failures return safe messages without reflecting submitted identity or secrets.

New references use `PAY-XXXX-XXXX`: eight Crockford base32 digits encode five
cryptographically random bytes (40 bits). Submission storage retries reference
collisions up to five times, with a database unique constraint as the final
arbiter. Other conflicts and uncertain upstream errors are never replayed.
Lookup accepts lowercase and omitted dashes, still requires the student ID, and
retains support for previously issued long references.

The payable detail uses the kit toolbar, filter menu, key figures and status
chips. Its editor uses form grids, inline checkbox layout, identity/variant
tables and structured option-group rows. Rebuilding variants preserves matching
combinations, including their IDs, prices and stock.

## Acceptance and release evidence

Domain tests cover pricing, tampering, open dates, stock, upload signatures,
identity/extra fields, privacy projection, transitions and duplicate limits.
Route/store tests cover auth, input bounds, sandbox behavior and REST/RPC calls.
`payments.spec.ts` covers every brief scenario on chromium and mobile-393 through
the shared PAY lock, and captures the new public/admin screens for root review.
Run format, lint, typecheck and the full unit suite. Diff registration points are
reviewed against origin/main. No push, merge, deployment or hosted writes.

Operational release dependencies: council privacy contact and retention policy,
real receiving accounts, migration/storage verification, institutional approval
and actual financial reconciliation. This design makes no ISO or RA 10173
compliance claim.
