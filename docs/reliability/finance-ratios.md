# Truthful public fund percentages

Public fund percentages use the existing source pool, opening balance plus inflow, as the denominator. The earlier projection clamped every displayed percentage to 0–100. That represented a negative available balance as 0% and expenditure above the source pool as 100%, concealing the size of deficits or overspending.

The projection now preserves signed and greater-than-100 percentages, rounded to the existing one-decimal precision. Missing numerators and non-positive or unavailable source pools still produce an unavailable percentage. The displayed figures and ratio metadata use the same value. Only the decorative popover fill width is clamped to 0–100 so it cannot overflow the track or acquire a negative width.

This does not correct ledger values, change the denominator, reconcile accounting records or infer whether an expenditure was approved. It changes the representation of the reported figures. The existing amount-masking modes remain unchanged: masked projections omit raw cents while ratios remain intentionally public. Masking is not a guarantee against deductions from ratios and other independently known figures.

## Validation and scope

Projection tests cover signed deficits, overspending, unknown and non-positive source pools, one-decimal rounding and all four amount-masking modes. Component-level regression checks exercise actual metric handlers and compare visible percentage text with bounded bar width. Synthetic DOM checks are not proof of browser layout, animation or assistive-technology acceptance.

The original branch's deployment configuration is excluded. No ledger, migration, permission, dependency, production setting or external financial transaction is changed by this repair.
