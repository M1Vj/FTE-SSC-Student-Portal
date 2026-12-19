# Inactive term-scoped roster review

This increment joins the read-only roster parser to an authenticated server review service. It does not mount a route, connect a live directory, import identities, change attendance/payments, or activate clearance.

## Review contract

`previewScopedRoster` requires fresh term-scoped read and configure grants, reads a complete directory supplied by a trusted server adapter, and checks authentication/grants again before returning. Missing permission or directory availability fails closed. Source and directory bounds are 5,000 rows each.

First submit immutable source rows without decisions. The result contains a SHA-256 review token bound to the actor, exact term, original rows, directory contents and revision. Corrections and exclusions require that token. A different source, directory or actor requires a fresh preview and new decisions.

Each decision identifies the original one-based source row and retains an officer reason and identity-evidence reference. Corrections replace only the preview ID, not the original name. Exclusions retain the original row and explicit explanation. Undo is omission of that decision. Every change re-runs ID validation and duplicate/reference checks for the full retained set, including first occurrences. Name conflicts, ambiguous IDs and incompatible payment IDs remain unresolved. A candidate is not verified identity or authorization to import.

Never resolve names alone, use a blank signature as absence, or manufacture payment/attendance evidence. The service rejects unsupported source fields such as signature or attendance status.

## Synthetic interface

`SyntheticRosterReview` is an unmounted client component with three invented source rows. Its injected preview function must use the synthetic term and synthetic directory only. It supports a fresh preview, correction, explicit exclusion and undo, and clears old results after a failed/stale request. It has no upload/save/import control. Browser visual, keyboard, screen-reader and actual authenticated transport acceptance remain outstanding.

## Activation gates

A future separately reviewed route needs bounded request-body parsing, same-origin/rate checks, existing trusted session binding, a complete authorized directory snapshot, approved term grants and identity evidence handling. Mount the UI keyed to the authenticated session and term. Do not wire live sources into the synthetic harness. Persisted roster decisions/import transactions need a separate design, audit and approval; this module intentionally has no write adapter. Existing inactive clearance transports and SQL grants remain unchanged.
