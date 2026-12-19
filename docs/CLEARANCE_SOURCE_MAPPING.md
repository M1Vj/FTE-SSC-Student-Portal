# Explicit clearance source mapping

The source plan belongs inside the immutable template definition JSON, not in browser input or mutable global settings. It carries template/term/revision, approved policy reference, authorizing officer, exact payable/event bindings, explicit charge centavos and reviewed institutional IDs. Existing source fingerprints include the whole template JSON, so configuration changes invalidate stale reviews. Publishing an approved plan still requires authenticated configure permission and a new template revision; this patch does not implement approval or deployment.

The server-only loader uses raw receipt and event/record/excuse snapshots from trusted uncached readers. It computes attendance finality through the existing fines report, preserves pending receipts, open events, unsynced devices and pending appeals as unknown, and never joins names. Missing sources/configuration/identity review yield practical per-requirement explanations. Authorized off-system verification remains available separately; a source outage is not proof of nonpayment or absence.

Both source callbacks must run within the surrounding before/after token read contract and actual commit must atomically recheck sources, grants and case version. No SQL RPC was enabled, live data loaded, policy amount invented or authenticated route mounted. The actual persistence readers and operational end-to-end acceptance remain unfinished.

## Research basis

- [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): least privilege, per-request checks and safe failure. The mapping loader itself does not grant access.
- [PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html): separate reads may encounter nonrepeatable/phantom changes. Optimistic snapshot checks do not replace atomic write validation or real concurrent testing.
- [GOV.UK check-answers pattern](https://design-system.service.gov.uk/patterns/check-answers/): staff should review what will be submitted and be able to correct it. This informs a future configuration preview; it does not establish council policy.

These sources were read for engineering/design guidance. Institutional fees, applicable events, signatory powers and retention rules still come from authorized council policy, not those websites.

## Concrete reader requirements

Readers receive the canonical target student ID and must paginate all target and unknown-identity rows without a silent result limit. Match the SQL fingerprint's predicate exactly, including payment rows whose flattened student ID and JSON identity disagree; such inconsistent rows must be rejected or represented as unresolved, never silently attributed to either student. Validate/normalize stored JSON before returning typed objects. No database reader is mounted by this patch.

Known unrelated records/excuses/receipts are filtered before per-row validation; they cannot block another student because of a pending appeal or malformed unrelated session. Unknown identity rows remain conservative failures/pending review. Event configuration and prepared-device state remain shared event-level sources. This scoping matches the intended source fingerprint and reduces unnecessary queue blocking.

## Inactive concrete database reader

`database-source-reader.ts` now decodes the existing payable, receipt, event, attendance, excuse and prepared-device tables. The live factory uses the application's existing service-role configuration only after the caller's per-source authorizer succeeds. It sends uncached GETs with exact counts and rejects redirects. It is not mounted to a route and has not fetched live student records.

Pagination continues to the exact total even if the server caps a page below the requested size. Changing totals, repeated keys, premature empty pages, unknown counts and more than 100,000 source rows fail closed. The outer before/after snapshot token remains required because equal row counts do not prove a consistent snapshot.

The initial implementation reads paginated source-scoped rows internally, then applies the SQL fingerprint's canonical target/unknown predicate. It does not expose unrelated rows to the mapper or client. This avoids pretending a simple equality PostgREST filter reproduces `upper(btrim(...))`; a future scoped SQL reader may improve efficiency only after equivalent predicates and permissions are verified. Mismatched flattened and JSON identities, amounts/status or source identifiers cause an unavailable result. Prepared-device state remains shared. Returned receipt projections exclude proof data, excuse projections exclude attachments/reasons, and event projections remove the PIN secret.

Acceptance still requires an authenticated case/term/mapping-bound authorizer, source-token RPC availability after approved database validation, actual PostgREST schema/count checks in a permitted test environment, durable request recovery and full endpoint/browser tests. Synthetic reader tests are not live database or operational clearance acceptance.

Non-ASCII identity values currently fail closed as source-unavailable. JavaScript and PostgreSQL collation can uppercase some Unicode characters differently, so this reader does not claim exact predicate equivalence for malformed non-ASCII IDs. This is a known availability limitation: even an unrelated malformed Unicode row may block the source. A production SQL-scoped reader, validated against the actual database collation, is required to remove this limitation safely. Numeric/boolean JSON IDs use JSON text extraction for selection; a selected malformed identity still cannot pass the evidence mapper's strict institutional-ID validation.

## Inactive SQL-scoped bridge

`scoped-source-reader.ts` binds a frozen server-owned case, template, approved plan and subject to the separately reviewed SQL reader. It authorizes each read before invoking the supplied trusted RPC transport, checks every envelope identity/version field, and decodes only the SQL-selected rows. Unexpected unrelated rows are rejected rather than silently filtered. SQL-selected malformed Unicode identities remain conservative failures. The shared prepared-device aggregate is validated directly; no fabricated device records are created. Repeated reads invoke the RPC again instead of caching prior evidence.

The bridge does not create or sign JWTs, mount an endpoint, grant database permissions or replace source-token/atomic-write checks. The current generic service-role JWT cannot satisfy the SQL reader's trusted subject/session claims. The concrete live JWT/session adapter is intentionally absent until reviewed and authorized. The source-wide legacy reader remains inactive; its documented Unicode limitation is not an activated fallback.

Pagination design follows [PostgREST's exact-count and range guidance](https://docs.postgrest.org/en/stable/references/api/pagination_count.html). SQL selection uses [PostgreSQL string operations](https://www.postgresql.org/docs/current/functions-string.html) rather than assuming JavaScript and database collation are identical.
