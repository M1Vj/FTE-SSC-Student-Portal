# Durable roster drafts

The release-gated Settings endpoint uses `createRosterSetup` in `roster-setup.ts`. The standalone `roster-plan-store.ts` adapter remains a separate implementation. The connected path calls `clearance_roster_setup_stage` through the operator transaction.

## From review to draft

**Review and save** shows the proposed changes and requests a [preview](clearance-roster-preview.md). The officer supplies a source note and checks the exact IDs. Each retained source position needs an attestation. Evidence supplied for an individual row takes precedence. **Save** records a recovery handle in the browser before sending the stage request.

The server repeats preview under current authority, rejects unresolved rows and checks term capacity, directory revision and membership preconditions. It builds the plan from reviewed source rows and attestations. The client cannot submit an arbitrary plan. The private plan and audit include the original source, corrections, exclusions and supporting evidence. Treat those records as sensitive.

The database journals the handle and original request IDs, stages the plan and reads the resulting review in one transaction. The payload is bounded to 2 MiB. It is bound to its SHA-256 digest, actor, term and stage request. A changed payload under the same request conflicts. The plan expires after 24 hours. Expiration preserves audit history. Staging alone changes no student membership.

## Term details

With proposed migration `20261223010000_roster_term_profiles.sql`, the reviewed details travel with the retained rows. An acknowledged cross-term name difference requires a reason and evidence. PostgreSQL binds the verified name to the locked identity comparison and keeps the entered name in the term profile. It recomputes the digest before storage. The officer sees the entered name in the staged review. The generic recovery RPC refuses raw plans containing these acknowledgments because redaction would invalidate the digest.

The client checks the handle, source positions, IDs, names and profiles against the approved review before sending confirmation. Unexpected or uncertain results go to [inspection and recovery](clearance-roster-confirmation.md). Only [atomic application](clearance-roster-atomic-apply.md) changes the shared directory.

## Verification boundary

PGlite exercises the SQL and synthetic sessions. Verify concurrent claims, lock timeouts, transaction failures, restart recovery, evidence retention and access on authorized PostgreSQL before release.
