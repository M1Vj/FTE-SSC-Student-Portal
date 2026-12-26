# Inactive clearance remount integration

> Historical integration note. For current route availability, access and recovery, use the [operator release](clearance-operator-release.md) and [desk guide](desk-guide.md#signing-and-printing).

`ClearanceRecoveryDesk` wires the reviewed workspace to private fence inspection/admission adapters. It is not mounted by the production route, which remains setup-only. No live session transport, migration, grants or deployment is introduced.

## Restore before enabling

Each account/session epoch and term/template scope has a distinct non-secret `sessionKey`. Changing that key unmounts all prior account state. Every initial authorized case starts locked. Read-only inspection must return `clear`, followed by a fresh same-student/case/term/template projection at or beyond the observed and previously known versions, before that case becomes actionable. Restoration happens independently: one slow or unavailable student does not stop the officer helping another. Unknown, pending, wrong-scope and stale observations stay locked.

The trusted parent must derive `sessionKey` and initial authorized cases from the server; the key is not authorization. Existing-session checks before/after RPC and database authorization remain mandatory. A changed key is required on account, session epoch or scope changes. No browser persistence, URL journal or secret is used. React effect generations and per-case read generations discard stale asynchronous restoration, including StrictMode cleanup/restart.

## One attempt per admission

Before either sign-off or manual verification, the wrapper freezes the original request and obtains server admission. The server adapter must validate CSRF, session and current command policy before calling `prepareClearanceFence`. Only an exact true admission result permits one save invocation. A competing tab, lost response, changed account or denied admission never dispatches a save or retries. The SQL commit entry point independently enforces the durable reservation.

A receipt is validated against the original request. Success leaves that student fenced until another read-only inspection and current projection, while save-and-next can move to another restored student. On remount, the private registry restores uncertainty without retaining a full command on the browser. Current status checks never claim that the original save committed merely because there is no pending reservation. Recovery never increments the success count or automatically advances students.

Manual evidence remains distinct from waiving an obligation, and system absence does not prove nonattendance or nonpayment. The existing workspace manual verification workflow and authority checks are unchanged.

## Acceptance still open

Synthetic React/JSDOM lifecycle checks and unit tests validate this inactive adapter boundary. They do not substitute for real desktop/mobile browser QA, trusted transport acceptance or PostgreSQL multi-connection/restart tests. The component must not be mounted on a live route before those gates and production feature approval are satisfied.

## Source-based design checks

React's [effect lifecycle guidance](https://react.dev/reference/react/useEffect) describes cleanup and StrictMode's extra development setup/cleanup cycle. The wrapper fences asynchronous work by generation rather than assuming a single mount. React's [state reset guidance](https://react.dev/learn/preserving-and-resetting-state) supports changing the subtree key when the authorized identity/scope changes. These sources inform the design; the independent lifecycle tests verify the implementation.
