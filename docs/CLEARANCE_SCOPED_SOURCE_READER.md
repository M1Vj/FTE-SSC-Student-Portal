# Inactive scoped clearance source RPC

Migration `20261109000003_clearance_scoped_source_read.sql` adds one read-only function, `clearance_read_scoped_source(case, actor, term, requirement, source)`. It is **unapplied and unmounted**. PUBLIC, anon, authenticated and service_role have no EXECUTE privilege. Existing migrations, tables, TypeScript reader factories, credentials and live records are unchanged.

## Scope and authorization

The function requires a trusted authenticated JWT subject, an issuer-controlled `clearance_subject` matching the actor, the exact requested case and term, and an active read grant. Officer actors additionally require an active FTE-SSC account and a matching string `clearance_session_epoch`. Its immutable template must contain an approved source plan matching template ID, revision and term, a reviewed canonical institutional ID, and exactly one selected requirement/binding with the requested source and kind. Payment bindings require a safe nonnegative integer policy amount. IDs are never joined by name.

JWT verification is **not implemented by SQL**. `request.jwt.claims` is a trust boundary: PostgREST must verify the token, and only a reviewed issuer can set the private clearance claims. User-editable metadata, browser payloads, arbitrary SQL GUCs, or a supplied actor string are not proof of authentication. The existing generic service-role token has no such authenticated identity and fails deliberately. No claim issuer, token generator, persistent access or session adapter is introduced. Env accounts still require current-session validation by a future trusted adapter; database read grants alone cannot validate their existing app cookies.

The RPC authorizes the selected binding and verifies plan approval metadata/reviewed-ID invariants. Full template/domain validation still belongs in the trusted mapper. No browser is allowed to submit or approve a source plan. Configuration changes require the existing configure-permission and new-template-revision workflow.

## Database predicate parity

Selection uses the exact predicates from migration `20261109000002_clearance_atomic_commit.sql`:

- Payments: same payable and either normalized flattened ID equals the case ID, flattened ID is null/space-only, or normalized embedded identity equals the case ID.
- Attendance records and registrations: same event and normalized JSON student ID equals the case ID, or extracted identity is null/space-only.
- Excuses: same event and normalized **flattened** ID equals the case ID, or flattened identity is null/space-only. An embedded-only match does not change this predicate.
- Event configuration, roster and prepared-device count remain shared event inputs.

Normalization is PostgreSQL `upper(btrim(...))` with the database's actual collation. There is no JavaScript uppercase approximation. An unrelated Unicode source row no longer blocks a target solely because the legacy reader cannot normalize it. Target/unknown contradictions remain visible: the downstream reader must reject mismatched flattened/embedded identity, source IDs, versions, statuses and amounts. Selected malformed or non-ASCII institutional IDs still fail closed. SQL scoping does not legitimize malformed evidence.

The return envelope identifies case/version, template/revision, term, student, requirement, source and kind. Source projections exclude receipt proof/contact data, event PINs, roster names/emails, registration pass/recovery hashes, excuse references/reasons/attachments, device identifiers and audit contents. Nested objects under expected scalar fields are rejected. Null or malformed scalar values remain untrusted inputs for validation, not clearance verdicts. A missing payable/event returns null in its source slot and must be treated as unavailable, regardless of the transport-level `complete` marker.

Registrations are projected because they are fingerprint inputs, but the existing mapper does not use them to create attendance evidence. No new inference from registrations is authorized. Full raw source rows remain covered by the existing fingerprint even when their private fields are omitted from the response.

## Bounds and consistency

Each selected source relation and device count is capped at 10,000 rows. Queries inspect a 10,001st row and reject overflow, never silently truncate a `complete` response. Roster length is capped at 10,000, sessions at 16, and the serialized result at 4 MiB. The output-byte check occurs after projection/aggregation: it is a response bound, not a database CPU/memory guarantee. Large-table query plans, appropriate indexes and server statement/resource limits remain deployment-review work.

The STABLE function reads one statement snapshot. It neither obtains the atomic commit's write-protection locks nor returns an authorization to commit. The surrounding before/after source-token and case-version contract is still mandatory. All existing source fingerprints remain unchanged. Real PostgreSQL multi-connection races, authorization revocation during requests, table-lock performance and deployment side effects remain independent activation gates.

## Synthetic verification

`tests/clearance-scoped-source-migration.test.ts` checks the inactive boundary and source predicates structurally. `scripts/clearance-sql-scoped-source-probe.mjs` exports a probe against a caller-owned disposable database. `scripts/clearance-sql-scoped-source-local.mjs` creates an in-memory PGlite database, synthetic source tables and roles, and applies exactly the three local clearance migration files. It never connects to Supabase or reads credentials. The synthetic schema deliberately permits null and malformed historical rows to exercise conservative selection; it is not a replica of every production constraint.

Run the normal unit suite, then the optional local probe with an **already installed** PGlite package:

```sh
node scripts/clearance-sql-scoped-source-local.mjs
# Or point CLEARANCE_PGLITE_MODULE to an existing PGlite module file URL.
```

No dependency installation or package manifest change is required by this patch. Local verification used the already available PGlite PostgreSQL 17.5 engine with C collation. That engine reports `upper('ß') = 'ẞ'`, `upper('ı') = 'I'`, and `upper('ſ') = 'S'`, which demonstrates why JavaScript cannot substitute for the database. This proves synthetic predicate behavior and revocations only, not the production database's collation, PostgREST claim issuance, or concurrent transaction safety.

## References and remaining gates

- [PostgreSQL string functions](https://www.postgresql.org/docs/current/functions-string.html): `btrim` defaults to spaces, while `upper` depends on the database locale.
- [PostgREST pagination and counting](https://docs.postgrest.org/en/stable/references/api/pagination_count.html): a server can return fewer rows than requested. The legacy reader's exact-count pagination remains necessary until a reviewed adapter uses this bounded RPC.

These are engineering references, not institutional clearance policy. Activation still requires independent review of exact SQL bytes; the actual database collation and schema; a trusted current-session-to-claims mechanism; projection decoding and mapper parity; real PostgreSQL concurrency/load probes; endpoint and browser acceptance; and a separately approved deployment/access decision. This patch resolves the inactive SQL selection design only.
