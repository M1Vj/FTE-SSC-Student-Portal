# Deployment runbook — FTE SSC Student Portal

This application uses Next 16.5.3 and React 19.3.1, with fixture and Supabase-backed operation. A successful fixture build does not establish production configuration or acceptance. This runbook records the release gates separately.

Companion docs: `docs/deploy.md` (existing headless build/verify detail), `docs/SECURITY.md`, `docs/BACKUP-RECOVERY.md`, `docs/ISO-COMPLIANCE.md`, `docs/ADMIN-DATA.md`.

## 1. Environment gate (fail closed)

Validate before every build. Warnings mode for prototype work, strict mode for anything production-shaped:

```sh
node scripts/validate-env.mjs
node scripts/validate-env.mjs --strict
```

Strict mode requires the Supabase trio (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) plus the full local-admin set. Set the server-only `CRON_SECRET` for scheduled Trash maintenance; it is required for `--strict` and Vercel production, including ordinary production builds. Required variables and their formats are listed in `docs/deploy.md` section 1 and `.env.example`. Never commit `.env`; only `.env.example` is tracked.

Additional production gates (all must hold before serving real data):

- `NEXT_PUBLIC_SITE_URL` equals the canonical public origin, and `LOCAL_ADMIN_ORIGIN` exactly equals it.
- `LOCAL_ADMIN_TRUST_PROXY=true` only after verifying ingress overwrites forwarded client address headers; otherwise one shared rate-limit bucket applies.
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

#### Checked payment close-out and term-scoped creation

Deploy the database changes first. Verify the inventory through `20261223020000` and rehearse both transactions with synthetic data before an authorized rollout. Neither migration rewrites existing rows. Both use plain `CREATE`, so verify migration history before retrying a failed release.

1. Apply [`20261224010000_payment_close_checked.sql`](../supabase/migrations/20261224010000_payment_close_checked.sql). The new invoker RPC calls the existing collection function under its payable lock. A stale version or mismatched verified, remitted or variance amount rolls back the close and audit writes. Confirm that only the service role among API roles can execute the new signature.
2. Apply [`20261224020000_guard_current_term_creates.sql`](../supabase/migrations/20261224020000_guard_current_term_creates.sql). Confirm both insert triggers are enabled on `expenses` and `official_records`. Trigger creation takes write-conflicting locks. Use a short session lock timeout and a quiet window. If lock acquisition times out, roll back that transaction and retry later. A zero-interruption rollout cannot be guaranteed.
3. Refresh the PostgREST schema cache and confirm the checked RPC is discoverable. In rehearsal, verify the gateway forwards `x-admin-current-term` into `request.headers` on both creates. A changed term must return `PT409` with no insert or audit entry. Headerless historical imports and Trash restores remain supported.
4. Cut traffic to the updated application and drain old servers before relying on either guard. Keep close-out and these two creates paused during mixed-version traffic if the guards must hold throughout. Old servers can still close through the legacy function or insert without the header. Stale browser tabs must reload and review again. Never retry a checked close through the old RPC.

For rollback, leave the additive SQL installed, revert the application, and keep affected writes paused until the safeguards are restored or an authorized operator accepts the older behavior. Reconcile uncertain outcomes from the stored result before resubmitting anything.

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
