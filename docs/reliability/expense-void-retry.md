# Expense void confirmation outcomes

The shared reason dialog treats an undefined confirmation result as success. Previously, the expense void callback returned undefined after both server refusal and an unconfirmed network outcome. That cleared the officer's typed reason even while the error message said it was kept.

The callback now returns an explicit failure result for refused actions, network exceptions, oversized reasons and overlapping confirmations. The real reason dialog retains the entered text and focuses the field on failure. Only a confirmed successful action returns success and clears the reason. This does not change the expense mutation, authorization, optimistic version checks, public balance calculation or audit recording.

This is a manual retry workflow, not automatic replay. After an uncertain network outcome, the officer must reload and review the current expense status before trying again. The existing close behavior still applies: leaving an expense dialog can discard its local draft when the parent unmounts it. Reasons are not persisted in browser storage by this repair.

## Validation

The retained callback regressions cover conflict and permission refusal, field-error precedence, network failure, overlapping requests, oversized input and a subsequent explicitly invoked confirmation. Mounted React/JSDOM tests exercise the actual expense and reason dialog together. These are synthetic component tests, not native browser visual, focus-trap, mobile or production-mutation acceptance.

The repair is composed on the current clearance and email reliability candidate. The earlier branch's deployment configuration is deliberately excluded. No migration, database privilege, live expense operation, deployment setting or production activation is required or performed by this patch.
