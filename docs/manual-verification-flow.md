# Quick off-system requirement verification

## Purpose
An authorized officer can verify an attendance/payment requirement fulfilled outside the system or omitted from records, based on reviewed evidence or a permitted confirmation. This is not a waiver and does not modify imported attendance/payment history.

## Workflow
1. Show “Verify off-system” beside an unknown/outstanding requirement only when the authenticated server grants that action for the current term and requirement.
2. Expand a short inline form without losing the student's position or other requirements.
3. Choose basis: evidence reviewed or confirmation received. Require a concise reference/reason, without requesting sensitive receipt images or unnecessary personal information.
4. Explicitly confirm this student's identity and fulfillment of this requirement. Display the actor through authenticated server data, not an editable officer-name field.
5. “Save verification” stays on this student. Disable duplicate actions, and await a version/token-checked acknowledgement. Do not automatically sign clearance or move to the next student.
6. Show “Manually verified” separately from “Verified in system”; retain underlying unknown/outstanding system status and original displayed balance. Show reviewer, basis, reason and time from the saved record, with a correction/review path.
7. Warn that updated evidence or manual verification may require fresh signoffs. Saved overrides, waivers and manual verification must never silently hide each other.

## Failure and safety
Permission denied or conflict: keep current student and entered explanation, request refresh. Uncertain writes: lock subsequent decisions until authoritative reconciliation. Cancel writes nothing. Switching students with unsaved form content requires discard confirmation. Server verifies role/scope, complete requirement identity, evidence version and expected case revision; client checks are presentation only. No real student data in tests or logs.

## Pending contract
Coordinate the domain's distinct verification record/action and server policy before implementing network wiring. Do not implement this as an existing `waive` command or grant it from generic admin or payment permissions.

## Implemented UI contract

`verify_manual` carries case ID, requirement ID, reason, evidenceDescription, expectedVersion, expectedEvaluationToken and requestId. Server-issued `canVerifyManual` controls presentation independently of signing/waiver permission. The callback returns requestId, previousVersion, previousEvaluationToken, requirementId and the updated case only after durable commit. The UI checks identity/term/template/revision, distinct manual status, matching evidence and reason, reviewer attribution and unchanged underlying evidence/balance before acknowledging. It never advances the queue for this action.

The reusable component's onUnsavedChange must be connected to the existing admin UnsavedChangesProvider guard by its authenticated integration wrapper. It independently protects browser unload and asks before discarding explanations while switching students. No actual route mounts private data yet. Removing a saved manual verification is supported by the domain/backend but still needs an authorized correction UI; this stage adds creation only.

## Validation

Independent source/DOM review scored 93/100 with 46 distinct implementation/adversarial cases. The composed domain/UI source passed all 3,140 project unit tests and full TypeScript checks. Production build used synthetic configuration only. Actual browser visual QA, signed-in permission/transaction integration, timestamp display and saved-verification correction remain outstanding; this is a review-stage component, not operational clearance.
