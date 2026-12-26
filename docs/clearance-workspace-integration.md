# Clearance workspace integration

> Historical integration note. For current route availability, access and recovery, use the [operator release](clearance-operator-release.md) and [desk guide](desk-guide.md#signing-and-printing).

The dedicated route currently exposes only a super-admin setup state. It does not grant signing authority, show student data or mount demonstration records. The reusable ClearanceWorkspace component is ready for integration testing, not release acceptance.

## Officer flow

Search verified student ID or name in an authorized roster; select a student; inspect current requirements; confirm identity and requirement review; Sign off. Save must receive a matching server acknowledgement before treating the sign-off as recorded. The queue remains operable by normal Tab/Enter without dangerous global approval shortcuts. Outstanding/unknown cases stay reviewable without a signing action. Skip does not mark anything complete. Filters never silently change the selected student.

## Server boundary still required

- Durable primary accounts and accounts with the Clearance section receive derived read, configure and sign-off authority. Only durable primary accounts also derive override, another person's revocation, manual verification and abandoned-case resolution; regular Clearance officers revoke only their own recorded sign-off. Historical grant rows are deactivated. Do not reuse payment permission to sign.
- Load only authorized council/term cases. Bind real evidence to source queries, student IDs, term, template and source revisions.
- Server re-authorizes every sign request, recomputes eligibility and atomically checks expected revision/evaluation token. Client eligibility is presentation only.
- Persist request IDs for idempotency. Never accept an actor identity or authorization from browser fields. Record only the internal FTE SSC sign-off for new templates; legacy stored roles remain signable, and do not automatically sign for the Dean, USSC or another organization.
- Return exact requestId, previousRevision, signedEvaluationToken, signedRole and updated case. Unconfirmed saves must be reconciled by refresh; do not silently retry.
- Prop changes require the workspace to remount keyed by authenticated account + term + template. Signout must remove private data; use no-store responses, no shared-cache snapshots, no PII logging/localStorage.
- Wire request authentication, CSRF controls, rate limits and audit logging. Mutation failures must not be converted to defaults or stale success.
- Mount the workspace using authoritative cases. No demonstration data is imported into this route.

## Template

Use the current approved term and requirements. Each newly saved checklist uses one internal sign-off. Published legacy configurations keep the stored sign-offs and their approval history.

## Acceptance still open

Full app integration, authenticated end-to-end operations, desktop/mobile visual QA, keyboard/screen-reader behavior and actual concurrent-save tests remain. Isolated browser launch failed before loading a page because Chromium socket creation was not permitted. Do not claim DOM unit tests establish visual acceptance.

## Review evidence

Bounded independent source/DOM audit: 91/100, 33 combined implementation/adversarial tests passed on Vitest 4.1.11. Full-project typecheck and changed-file lint passed in an isolated source overlay. Actual browser/UI acceptance remains open because local browser launch was blocked before loading the page. This is not an operational or release-ready clearance feature. The dedicated route remains setup-only.
