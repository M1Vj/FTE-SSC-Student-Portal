# Clearance display batching

This repair changes only the server-side display read path. It does not activate clearance, add database grants, apply a migration, or change the authoritative admission/decision/commit adapters.

## Scope and consistency

The HTTP page remains limited to 25 cases. Display work processes sorted case IDs in chunks of at most five, using one exclusive SQL connection per chunk. Single-case refresh uses the same boundary. Each case retains its own coherent view; the page is not an atomic snapshot across chunks.

The display transaction enters the existing `fte_clearance_runtime` role and runs its ACL assertion before setting transaction-local verified claims. Only three fixed read RPCs are allowed: atomic case, officer context, and scoped source. Fence preparation, cancellation, recovery, and command commits cannot use this boundary.

The existing atomic-case RPC verifies the actor, current account epoch and read grant. Its source-token and case-fence functions retain account, grant, template, source, approved-configuration, roster and case locks until transaction end. Those locks, rather than READ COMMITTED alone, permit repeated snapshot callbacks to reuse the same case and exact-case configuration/roster values. Grants and the student's display identity come from those already-authorized responses. Returned retained values are cloned. Source payloads are consumed once and are not retained.

Case/context values are cleared after each case. Neither session nor data values are retained across transactions, requests or accounts. The current signed session and durable account are read freshly before the transaction, before COMMIT and after COMMIT. A changed or expired session suppresses the complete response. A final fresh page/read-access check also suppresses previously gathered cases if read access, active configuration or page membership changes between chunks. Action grants and source/version fences remain authoritative in the unchanged mutation transaction.

## Failure handling and bounds

Case savepoints preserve partial availability when one case is malformed. Source savepoints recover SQL errors that the evidence mapper represents as unknown evidence. Any rollback clears retained values. Failed savepoint recovery poisons the whole display operation. An uncertain COMMIT is never retried, its connection is discarded, and no projection is returned.

The maximum five-case scope and actual processing order are enforced. A five-second display work budget is checked between operations, in addition to the existing five-second statement and one-second lock timeouts. This is not a promise of hard five-second wall-clock cancellation: an in-flight query, account lookup or cleanup can finish later. Chunking limits the duration of the existing broad SHARE locks relative to one whole-page transaction.

## Acceptance

`tests/clearance-display-snapshot.test.ts` covers isolated retention, fresh session boundaries, scope/actor/case denial, actual lock ordering, rollback failures, lost COMMIT, connection disposal and the work budget.

`tests/clearance-display-scaling-sql.test.ts` runs the full migration history, operator configuration/roster/initialization, then the installed desk route with a signed synthetic officer cookie and durable synthetic account. It covers 25 manual-only cases, 25 cases with payment and attendance sources at 20ms artificial SQL/REST round-trip latency, source-query failure recovery, account/read-grant revocation, removal of an already-projected roster member, and configuration deactivation between chunks. Optional `CLEARANCE_DISPLAY_REPORT_DIR` writes synthetic measurement JSON to an existing local evidence directory.

The synthetic 25-case manual-only baseline required 1,608 SQL statements and 960 durable-account REST reads. This candidate requires 151 and 52 respectively. The two-source 25-case fixture requires 301 SQL statements and 52 account reads, completing in about 7.9 seconds with 20ms artificial delay per SQL/REST call. These are round-trip and synthetic-latency measurements, not a production benchmark.

Enable the SQL fixture with `CLEARANCE_PGLITE_MODULE`. It uses local synthetic data and mocked transport, not production data or deployed latency. Native PostgreSQL multi-connection lock contention, concurrent revocation/commit ordering and deployment latency remain separate release gates. PGlite cannot prove those properties.
