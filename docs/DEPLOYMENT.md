# Deployment runbook — FTE SSC Student Portal

This application uses Next 16.5.3 and React 19.3.1, with fixture and Supabase-backed operation. A successful build with synthetic inputs cannot establish production configuration or acceptance. This runbook records the release gates separately.

Companion docs: `docs/deploy.md` (existing headless build/verify detail), `docs/SECURITY.md`, `docs/BACKUP-RECOVERY.md`, `docs/ISO-COMPLIANCE.md`, `docs/ADMIN-DATA.md`.

## 1. Environment gate (fail closed)

Validate before every build. Warnings mode for prototype work, strict mode for anything production-shaped:

```sh
node scripts/validate-env.mjs
node scripts/validate-env.mjs --strict
```

The script reads process variables. Both modes require `NEXT_PUBLIC_SITE_URL`, `LOCAL_ADMIN_USERNAME`, `LOCAL_ADMIN_PASSWORD_HASH`, `LOCAL_ADMIN_SESSION_SECRET` and `LOCAL_ADMIN_ORIGIN`. Supply the Supabase URL and anonymous key (either alias per [environment](deploy.md#1-environment)) plus `SUPABASE_SERVICE_ROLE_KEY` for strict mode. Missing Supabase slots produce warnings otherwise. Scheduled Trash maintenance needs the server-only `CRON_SECRET`. Validation requires it with `--strict` or `VERCEL_ENV=production`. A pass cannot confirm the hosted accounts, mail, database or scheduled service. Keep secrets outside version control.

Additional production gates (all must hold before serving real data):

- `NEXT_PUBLIC_SITE_URL` equals the canonical public origin, and `LOCAL_ADMIN_ORIGIN` exactly equals it.
- Verify that ingress overwrites forwarded client address headers before trusting them. Vercel defaults to trust when `VERCEL=1`. Set `LOCAL_ADMIN_TRUST_PROXY=false` to opt out. Other hosts use a shared bucket unless explicitly enabled.
- Session secret is 64 lowercase hex chars; session epoch rotation procedure is understood by the operator.

## 2. Migration order

### Current release verification

Use the reviewed release's complete, filename-ordered `supabase/migrations/` inventory as the expected migration set. Compare it with the intended project's migration history (`supabase migration list --linked` after confirming the project identity). Do not use the historical list below as current completion criteria.

Officer ranking requires [`20261130000001_officer_ranking.sql`](../supabase/migrations/20261130000001_officer_ranking.sql). Include it in the owner-authorized production apply before verifying that staff can save a ranking.

The Finances public funds editor requires [`20261130000601_public_funds_editor.sql`](../supabase/migrations/20261130000601_public_funds_editor.sql). This migration adds the optional Spent override and public note, and grants the editor RPCs to `service_role` only. Apply it before deploying the editor and verify that anonymous reads still exclude unpublished terms.

Bounded student roster draft discovery requires [`20261216130527_bound_roster_draft_discovery.sql`](../supabase/migrations/20261216130527_bound_roster_draft_discovery.sql). Apply it before deploying the updated app: `rosterSettingsRuntime` calls `public.clearance_roster_setup_read(..., NULL::uuid, ...)` during roster `bootstrap` and `reload`, which fails closed with HTTP `503` against the prior function. Because `CREATE INDEX IF NOT EXISTS clearance_roster_recovery_discovery_scope` runs inside a transaction (`begin`/`commit`), PostgreSQL takes a `SHARE` lock on `public.clearance_roster_recovery_journal` that blocks concurrent `stage_roster` and `confirm_roster` writes until commit; apply in a quiet operator window after verifying `clearance_assert_operator_acl()` and `clearance_assert_runtime_acl()` in staging. Roll back app-first and retain the upgraded SQL (`public.clearance_roster_setup_read` and `clearance_roster_recovery_discovery_scope`) only after passing an explicit compatibility gate: quiesce roster traffic and verify across all `(actor, session_scope, epoch, term_id)` scopes that no historical `clearance_roster_recovery_journal` rows contain divergent or malformed claims (including receipts matching a divergent `application` payload that legacy `20261130000501` `clearance_roster_journal(..., 'list', ...)` excludes before per-handle `clearance_roster_setup_read` can reject them against the saved plan) and that the legacy `20261130000501` `list` flow returns fewer than 5,000 rows per `(actor, session_scope, epoch)` across accessible terms (failing closed with HTTP `503` at 5,000 rows under its 250 × 20 pagination limit when page 249 returns 20 rows) without incompatible results. If any check fails or cannot be proven, withhold legacy roster access and recover a compatible build while retaining the upgraded SQL. After a gated rollback or compatible recovery, recheck `clearance_assert_operator_acl()` and `clearance_assert_runtime_acl()`. Do not restore the prior `20261110000011` `public.clearance_roster_setup_read` definition on a database with historical states: it ignores exact saved-plan receipts when `application` is SQL `NULL` (reverting active matching receipts from `applied` to `review` and expired matching receipts to `expired`) and drops fail-closed guards for corrupt claims and contradictory plan consumption.

Atomic receipt-email claim protection requires [`20261216150000_payment_email_claim_stale_guard.sql`](../supabase/migrations/20261216150000_payment_email_claim_stale_guard.sql). Apply it before deploying the updated payment receipt card and `/api/admin/payments/upgrade` route: it replaces `public.council_payment_email_claim` with a single 7-argument signature (preserving 3-argument defaults and `service_role`-only `EXECUTE` grants on both `council_payment_email_claim` and `council_payment_email_finish`), serializes claim and finish on the `council-payment-email:` advisory lock plus `FOR UPDATE`, and notifies PostgREST to reload its schema cache. Promote the app cutover atomically with zero stale-replica fallback; the updated card sends `action: "resend_receipt_checked"` so any un-updated replica fails closed with HTTP `400`, and the updated route rejects legacy `action: "resend_receipt"` with HTTP `400`.

Before an authorized production apply, take fresh database and Storage backups, rehearse the complete release in a non-production project, and inspect `supabase db push --dry-run`. A dry run does not execute SQL or establish effective privileges. Compare expected tables, functions, triggers and policies from the reviewed migrations with the resulting catalog and security checks in [`SUPABASE.md`](SUPABASE.md#applying-new-migrations-to-a-linked-project). Record the release commit, project identity, applied/pending history and verification results. After the authorized apply, repeat those checks against the intended project. `supabase status` reports local-stack status, not remote schema verification.

Student roster details (program, year, archived, corrected names) require [`20261223010000_roster_term_profiles.sql`](../supabase/migrations/20261223010000_roster_term_profiles.sql). Apply it before deploying the updated app. The earlier app keeps working on the new schema. The updated app on the old schema can only add students.

1. Before applying: take a backup, confirm the project reference, and confirm every migration through `20261218000001` is applied. Record the OIDs of `clearance_roster_setup_read`, `clearance_roster_setup_stage` and `clearance_recover_roster_plan`, and the count returned by `admin_read_settings_roster`. The migration waits at most five seconds for a lock, then rolls back. Run it again at a quieter moment.
2. Count older ID styles with `select count(*) filter (where student_id ~ '^[0-9]{8}$') as no_dashes, count(*) filter (where student_id !~ '^[0-9]{2}-[0-9]-[0-9]{5}$') as other from clearance_roster_identities;`. These students stay valid. A `no_dashes` student added to another term should be entered exactly as saved, because the roster would add the dashes and create a second identity.
3. After applying: the three OIDs and the roster count must be unchanged, `clearance_assert_operator_acl()` must return true through the operator login, and `anon`, `authenticated` and `service_role` must have no execute right on `clearance_roster_read_base`. Then open the roster in the deployed app.
4. If the app is rolled back later, leave this migration in place.

Program and year in payment and attendance lists come from [`20261223020000_settings_roster_details.sql`](../supabase/migrations/20261223020000_settings_roster_details.sql). It needs `20261223010000` first and only replaces `admin_read_settings_roster`, keeping its signature, owner, OID and `service_role`-only execute right. It can run while the current app is in use, because that app ignores the two new fields. The updated app also works before it is applied and treats both fields as blank. It waits at most five seconds for a lock, then rolls back. After applying, confirm the OID and roster count are unchanged and that `anon` and `authenticated` still have no execute right.

### Checked close and current-term creation

After the backup, isolated rehearsal, dry run and owner authorization above, verify the full migration history through `20261223010000_roster_term_profiles.sql` and `20261223020000_settings_roster_details.sql`. **Pause and drain affected writes.** Stop remittances, remittance corrections, collection close-out, expense creation and publication, official-record and document publication, and creation of official records, projects, meetings and officers. Pause document uploads and retries in Finances, Projects and Meetings too. Apply all five migrations in filename order **before** switching the app.

1. [20261224010000_payment_close_checked.sql](../supabase/migrations/20261224010000_payment_close_checked.sql) wraps `public.council_payment_collection_change` (including reconciliation in `20261025000112`). Verify the invoker function `public.council_payment_close_checked(uuid,integer,text,text,integer,bigint,bigint)` is executable by `service_role` alone among API roles. The existing close locks the payable, checks the records version and rejects pending proofs. The wrapper checks the reviewed payable version plus one and the last close audit’s verified, remitted and variance amounts. A mismatch rolls back the payable, collection records and audit together.
2. [20261224020000_guard_current_term_creates.sql](../supabase/migrations/20261224020000_guard_current_term_creates.sql) creates `public.guard_current_term_create()` and two BEFORE INSERT triggers, `expenses_guard_current_term_create` and `official_records_guard_current_term_create`.
3. [20261224030000_guard_term_commits.sql](../supabase/migrations/20261224030000_guard_term_commits.sql) replaces that function in place, preserving its grants and both triggers. The BEFORE UPDATE OF status trigger `expenses_guard_current_term_publish` fires only on the transition from `Approved` to `Published`. Two BEFORE INSERT triggers guard upload metadata. `finance_documents_guard_current_term_upload` checks `finance_documents` with non-null `upload_bytes`. `attachments_guard_current_term_upload` checks `council_document_attachments` for projects and meetings. Attachments lack `council_id` and use composite foreign keys to bind the parent to the checked term.
4. [20261224040000_guard_creation_roll.sql](../supabase/migrations/20261224040000_guard_creation_roll.sql) uses the same function for three more BEFORE INSERT triggers, `projects_guard_current_term_create`, `meetings_guard_current_term_create` and `officers_guard_current_term_create`.
5. [20261230010000_guard_record_doc_publishes.sql](../supabase/migrations/20261230010000_guard_record_doc_publishes.sql) adds three BEFORE UPDATE publication-transition triggers using the same function: `official_records_guard_current_term_publish` (`Draft` or `Needs review` to `Published`), `finance_documents_guard_current_term_publish` (`Draft` to `Published`), and `attachments_guard_current_term_publish` (`is_public` changing from false to true).

Each file commits independently. None sets a lock timeout. Use a quiet window and a short session lock timeout because trigger creation conflicts with writes until commit. On failure, roll back the failed transaction and check history and the catalog before resuming at the first unapplied file. Earlier commits stand. Replaying a committed file can collide with existing objects.

**Verify before reopening writes.** Refresh the PostgREST schema cache explicitly and verify the checked RPC is visible. Inspect all eleven enabled row triggers, their tables, predicates and final function definition. Confirm no direct EXECUTE on `public.guard_current_term_create()` for PUBLIC, `anon`, `authenticated`, `service_role`, `fte_clearance_runtime` or `fte_clearance_operator`. Recheck `clearance_assert_operator_acl()` and `clearance_assert_runtime_acl()`.

In the isolated rehearsal, exercise the app through PostgREST with synthetic records.

- [Close-out](../tests/handover-r2close.test.ts) must use `close_checked` on `/api/admin/payments/upgrade`. Reject legacy `close`, incomplete reviews, pending proofs and a stale review after a refund even at the same records version. Check unchanged records and audits on refusal and one close event on success. Never fall back to the unchecked RPC. For a missing acknowledgment, [reconcile the original collection](desk-guide.md#collection-close-out).
- [Remittances](../tests/handover-collections.test.ts) from the updated app send `remittance_checked` on `/api/admin/payments/upgrade` with the client key and scope, while legacy unchecked `remittance` remains accepted on the route. Recovery markers are scoped to the same officer account, browser profile and collection; browsers without Web Locks block new remittance writes while keeping read-only recovery available. Pause remittances and remittance corrections during rollout, reconcile uncertain writes without clearing browser storage, and retire stale tabs and old replicas with no fallback to unchecked writes. Before resuming, verify lost-reply and competing-tab controls in the isolated rehearsal, and confirm that queued unmount leaves no new marker (zero POST) and that unsupported browsers without Web Locks keep read-only recovery reachable across an unchanged read followed by a late matching commit (two GETs, zero POSTs) while blocking new remittance writes.
- For [expense and record inserts](../tests/handover-r2term.test.ts), [expense publication, official-record publication, uploads and uploaded-document publication](../tests/term-commit-guards.test.ts) and [project, meeting and officer creation](../tests/creation-roll.test.ts), verify the server sends `x-admin-current-term` with the reviewed term on the actual PostgREST POST or PATCH. Check Draft-to-Published transitions for records and Finance documents, and private-to-public transitions for both attachment parents. The header supplies context only. Existing permissions still apply. Missing headers bypass the guard, including on older writers and meeting or officer requests without a review term.
- Test a matching write and a term switch between review and commit. Include a wait on the `admin_manage_term` advisory lock across Manila midnight. The function resolves the date after acquiring the lock and prefers an explicitly current published FTE-SSC term over a date match. A missing current term, mismatch between header, row and current term, or wrong council where present must raise `PT409 creation_term_changed`. Inspect the database error because duplicate keys (`23505`) can also return HTTP 409. Verify no stale insert, status change or audit, then reload and review the new term.
- Check historical imports and Trash restores without the header, unpublishing, archiving, historical expense corrections outside the publication transition, and legacy Finance inserts with null `upload_bytes`. These remain outside the term check. For uploads, Storage precedes metadata. On a confirmed term rejection verify cleanup of only the newly reserved object. If the response is lost, reconcile the original term, request key, row and object before retrying or deleting anything.

Drain and retire old replicas, prevent fallback, and reconcile uncertain writes before resuming. Do not clear browser storage while a remittance is unconfirmed. Run read-only recovery in the original officer account, browser profile and collection (never switch browsers mid-recovery); if the original marker is unavailable, stop and reconcile against collection audit history with the treasurer before recording any new write. Use a supported secure browser with Web Locks before recording new remittances, and have officers reload or retire stale open tabs and review fresh values before resuming. Keep affected writes paused during version overlap or if any migration, cache, privilege, header, recovery or behavior check is missing or fails.

**Rollback.** Retain all applied SQL. These files supply no down migrations. Follow the [compatibility rehearsal](deploy.md#5-rollback) and earlier roster rollback gate before reverting the app. Keep affected writes paused if an older build could bypass any guard or compatibility is uncertain. Escalate to the owner, recover a compatible build and repeat verification before resuming. An app rollback cannot resolve a lost reply or reverse committed data, audits or Storage changes.

### Historical baseline (2026-09-28)

This inventory and the applied-state notes below describe September 28, 2026 only. For any current review or apply, use [Current release verification](#current-release-verification) above.

1. `supabase/migrations/20260926000001_core.sql`
2. `supabase/migrations/20260926000002_rls.sql`
3. `supabase/migrations/20260926000003_site_settings_canonical.sql`
4. `supabase/migrations/20260926000004_site_settings_show_events.sql`
5. `supabase/migrations/20260927000001_site_settings_public_copy.sql`
6. `supabase/migrations/20260927000002_project_details_public.sql`
7. `supabase/migrations/20260927000003_project_card_meta_public.sql`
8. `supabase/migrations/20260928000001_explicit_table_grants.sql`
9. `supabase/migrations/20260928000002_admin_audit_log.sql`
10. `supabase/migrations/20260928000003_meeting_management_fields.sql`
11. `supabase/migrations/20260928000004_admin_audit_triggers.sql`
12. `supabase/migrations/20260928000005_admin_write_support.sql`

Recorded on September 28, 2026: migrations `20260928000001` through `20260928000003` are authored but **not applied**; the applied state of `20260928000004` is **unknown**; migration `20260928000005` is authored but **not applied**. This is not the current migration state.

## 3. Health check

`GET /api/health` reports liveness and which data source the app selected. It does not return credentials or record contents.

```sh
curl -i http://127.0.0.1:3002/api/health
```

- `publicDataMode: "sandbox"` returns HTTP 200. Fictional public records are available only outside production, with no Supabase settings present.
- `publicDataMode: "unavailable"` returns HTTP 503 with `ok: false`. Missing or incomplete public Supabase connection settings in production do not cause a fallback to fictional public records.
- `publicDataMode: "live"` returns HTTP 200 when the public connection settings are present. This does not prove the database is reachable or migrations are applied. `settingsSource: "fixture"` means site settings used built-in defaults; it does not mean public records came from fixtures.

Alert on non-200 or `ok: false`. Before treating a production rollout as healthy, verify the expected signed-out public page and the migration history for the intended database. A green health response alone is not release acceptance.

## 4. Single-instance throttle note

The admin write throttle (`consumeWriteAttempt` in `guardMutation`, `src/server/admin/guard.ts`) is in-process memory. Under a single instance it behaves as documented. Under multi-instance or multi-replica deploys each instance keeps its own bucket, so rate limiting degrades to best-effort per instance.

Rule: deploy **single-instance** until a shared (database- or cache-backed) throttle lands. If horizontal scaling is required before that, record the explicit owner acceptance that write rate limiting is per-instance, and add it to `docs/ISO-COMPLIANCE.md` as a known gap.

## 5. Recovery evidence and remaining limits

The 2026-11-16 clearance release rehearsal restored an encrypted logical recovery point into a separate Free Supabase project. Read-only checks verified the 70-table captured content, schema security, migration history, sequence state and 279 constraint states. The captured Storage object was restored through the Storage API and matched its byte hash; a separate private-object test verified authenticated access and anonymous denial. The application rehearsal then exercised admin setup and controlled synthetic writes on that restored project. Keep the exact encrypted artifacts, integrity manifest and root execution receipts with the release record; this paragraph is not a substitute for them.

The rehearsal deliberately omitted one email-secret row and isolated email delivery. Eight provider-generated values were not captured, and intentionally withheld local documents were not restored as Storage objects. It does not prove a cross-service atomic snapshot, a complete provider-managed role backup, or physical-printer acceptance. Before a production apply, refresh the database and Storage recovery point and verify that its schema and restore procedure still match the rehearsed release.

PITR is disabled on the current free project. A recurring backup schedule and agreed RPO/RTO remain owner decisions in `docs/BACKUP-RECOVERY.md`; no automatic recovery or retention promise is established by this one drill. Do not assume a temporary rehearsal project will remain available after task cleanup.
