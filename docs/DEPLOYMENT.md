# Deployment runbook — FTE SSC Student Portal

This application uses Next 16.4.6 and React 19.3.1, with fixture and Supabase-backed operation. A successful fixture build does not establish production configuration or acceptance. This runbook records the release gates separately.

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

Before an authorized production apply, take fresh database and Storage backups, rehearse the complete release in a non-production project, and inspect `supabase db push --dry-run`. A dry run does not execute SQL or establish effective privileges. Compare expected tables, functions, triggers and policies from the reviewed migrations with the resulting catalog and security checks in [`SUPABASE.md`](SUPABASE.md#applying-new-migrations-to-a-linked-project). Record the release commit, project identity, applied/pending history and verification results. After the authorized apply, repeat those checks against the intended project. `supabase status` reports local-stack status, not remote schema verification.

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
