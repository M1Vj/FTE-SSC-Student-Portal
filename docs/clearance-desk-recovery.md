# Clearance desk uncertain-save fencing

The workspace retains an isolated snapshot of each in-flight signoff or manual verification request. A failed or mismatched acknowledgement keeps that student locked against further decisions, including after switching away and back. Callback mutation cannot change the retained request.

`onRecover` is a read-only session-bound adapter for the exact original request. The caller must map this to the existing reviewed recovery endpoint contract using the same command digest and request ID, never create a second command. `not_found`, `unknown`, unavailable recovery, mismatched receipts and failed fresh reads keep the lock. A delayed request may still commit after a not-found observation, so no automatic retry is permitted.

Only a committed receipt for that exact operation followed by a fresh authorized student/case/term/template projection at or beyond the committed version clears the in-memory lock. This does not restore historical approvals, increment a session success counter, sign, or advance the student queue. The officer must review current evidence again. Current signoff might have been invalidated or revoked after the original save.

No live route or persistence transport is activated by this patch. `/admin/clearance` remains setup-only. An inactive account-keyed remount wrapper now restores private registry fences before enabling each case; see [remount integration](clearance-remount-integration.md). Production mounting and trusted session transport remain unconnected. An inactive SQL admission registry and server adapters now exist; see [durable fencing](clearance-durable-fencing.md). They are connected through the inactive remount wrapper contract, but no live route or transport is installed. A before-unload warning is a convenience, not durable fencing. Do not store names, evidence descriptions or payment details in URLs/browser persistent storage as a workaround.

Validation: focused pure tests and independent DOM checks, plus final full-project checks are recorded with publication. Actual browser/mobile tests and live authenticated end-to-end acceptance remain separate gates.
