# Public feedback request and draft lifecycle

Closing and reopening the feedback dialog must not reset an in-flight request guard. Previously it did, allowing a second POST while the first was unresolved. A late completion could also dismiss a reopened dialog or clear edits made after submission. The success message incorrectly described real API submission as a prototype.

The client now tracks request identity, draft revision and dialog-view revision separately. A pending request remains locked across close/reopen. A successful response clears only the unchanged submitted draft and closes only its unchanged view. Edited fields remain visible and are explicitly described as unsent. Later edits clear the previous status so a new unsent draft is never labeled with an older success confirmation. Failed or unconfirmed responses retain the current draft and permit an explicit later attempt; no automatic replay is added. A network error does not prove that the server failed to store the message, so users should not assume another attempt cannot duplicate it.

This protection lasts for the mounted component, not a page reload or a new browser tab. It does not add persistent drafts, cross-tab locking, server idempotency or delivery receipts. HTTP success means the existing feedback endpoint accepted the request; the UI does not claim an officer read it or that a notification email arrived. Existing server validation, throttles, honeypot and storage behavior are unchanged.

## Checks and limits

Unit tests cover request/draft/view state and stale completion. Opt-in React/JSDOM tests exercise the actual dialog logic with synthetic fetch responses, including close/reopen, newer edits, failures, explicit retry, unchanged success, focus restoration and late completion after unmount. Native dialog and motion APIs are mocked. Set FTE_JSDOM_MODULE to an existing JSDOM module path to run these tests; no new dependency is installed.

The existing Playwright feedback regression now intercepts the feedback endpoint instead of relying on the obsolete no-network prototype behavior. It verifies one request and the current confirmation text. Preparing this test is not evidence of native-browser execution. Browser animation, focus trap, mobile layout and assistive-technology acceptance remain separate gates.

This repair overlays only its reviewed source, tests and documentation onto the combined candidate. The earlier branch's deployment configuration is excluded. No live feedback was sent and no production, deployment or permission settings were changed.
