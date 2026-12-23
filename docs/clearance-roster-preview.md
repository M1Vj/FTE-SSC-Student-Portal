# Student roster preview

The release-gated Student roster page calls `preview_roster` on `POST /api/admin/settings/roster`. Editing, undo, redo and import comparison stay local. **Review and save** sends the proposed batch for a read-only check. **Save** is the first action that requests durable staging.

## Enter and compare

On a keyboard, use the first row to add a student. Type to replace a cell, press F2 to edit or Escape to cancel. On a phone or other coarse pointer, open a record from the paged list. **Next problem** focuses a flagged field. Saved IDs are fixed. Names and search support accents and Ñ.

An ID column in a pasted list or file matches students by ID. Blank details preserve existing values. A student missing from the file remains on the roster. Pasting other columns into the grid follows visible row order. XLSX, CSV and TSV imports support column mapping and batch selection. Files are limited to 10 MiB and 5,000 rows. A request can contain up to 2,000 rows and 4 MiB of JSON. The term limit is 5,000 memberships including archived students.

Keep IDs as text. The preview retains the supplied input and shows the normalized ID used for storage. Leading zeros survive. The shared payment-compatible format starts with an ASCII letter or digit, permits letters, digits and hyphens, and is limited to 40 characters. The server trims outer whitespace and uppercases ASCII letters. Every occurrence of a duplicate requires review.

## Review contract

`previewScopedRoster` checks term read and configure authority before and after reading the scoped directory. The server binds the source digest to the actor, term, source, directory and revision. Decisions refer to original one-based source positions. Correcting an ID or excluding a row requires the current digest, a reason and an evidence reference. **Check corrections** revalidates the retained set. A stale revision invalidates prior decisions. The officer can compare the draft with the latest directory before reviewing again.

With the term-profile migration, PostgreSQL compares candidate IDs against identities outside the term and returns only conflicting row numbers. Both new and legacy clients see `verified_name_conflict` on those rows. Staging an unresolved row returns 403. Clients without `x-roster-profiles: 1` can correct or exclude it. A `same_student` decision from such a client returns 400. A profile-capable client can choose **Same student, use this name** with a reason and evidence. The review never shows the verified name. On the previous schema an unseen conflict can surface only during application. Only a council admin can acknowledge the same student, because saving it makes the name verified in the other term readable. The server refuses other officers.

A candidate still needs exact-ID review and [audited staging](clearance-roster-plan-storage.md). Names alone never establish identity. The separate `SyntheticRosterReview` example is unmounted. The UI kit harness uses invented data and the actual Settings components.
