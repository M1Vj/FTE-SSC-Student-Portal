# Explicit clearance initialization

This inactive operator procedure materializes the exact already-published approved template and its reviewed students into operational clearance tables. It does not approve a policy, import students, infer payment or attendance, sign clearance, mount a route, grant access or deploy anything.

1. An authorized existing session with term read/configure grants requests a plan. The server returns the exact active configuration generation, revision and digest, current roster revision, approved definition and reviewed student IDs. Every ID must already have verified identity and membership in that term. At most 1,000 students are supported per plan; larger plans fail closed rather than silently truncate.
2. The officer reviews the exact student IDs and explicitly confirms initialization of empty cases, supplying the original plan and an original request ID. The database recomputes the plan while locking policy/roster state and rejects any difference.
3. A matching immutable template may be reused. A conflicting existing template aborts. Missing cases are inserted at version zero with empty overrides, signoffs and audit. Existing cases are never overwritten or moved to another template revision.
4. An original receipt records actor, term, template, request, exact plan and insertion counts. A lost response is unknown, not a failure to commit. The adapter never retries; use `recover` with the original request ID. Recovery is read-only, requires current access and returns either a historical receipt or unknown. Unknown does not authorize replay or creation of a replacement request.

The SQL serializes same-scope initialization with an advisory transaction lock, locks the active configuration head and roster revision, and holds roster table SHARE locks through insertion. Actual PostgreSQL multi-connection/deadlock/load behavior remains unverified; disposable embedded SQL tests are single-connection only.

## Activation prerequisites

Migration 20261110000007 requires the existing clearance foundation, roster plan/access helpers, roster identity/membership ledger and configuration history migrations. It creates a private RLS receipt table and three explicitly revoked RPCs: plan, initialize and recover. No caller receives new table or EXECUTE permissions. Before production use, an authorized administrator must approve the exact deployment/access change and install a dedicated trusted SQL runtime; grant only the reviewed RPCs needed by the operator workflow, not general table access. The current app's anon/service-role REST clients are not substitutes.

Actual inputs must include the approved term/template/version and authentic existing operator account grants, a reviewed published configuration and verified student-ID memberships. No sample data, arbitrary policy amounts or inferred student matching may be promoted to production. The real operator confirmation UI, approved runtime connection, browser acceptance and multi-connection PostgreSQL acceptance remain release gates.
