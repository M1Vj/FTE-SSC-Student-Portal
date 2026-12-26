# Supabase — local development

Use this guide for local Supabase development. Use the [deployment runbook](DEPLOYMENT.md#current-release-verification) for the full migration inventory and effective-role checks on a specific release.

## Prereqs

- Supabase CLI installed (`supabase --version`).
- Docker running (required by `supabase start`).
- Keep credentials in local or hosted secret configuration. Track placeholders only.
- Preserve expense visibility on import. Approved expenses count internally and remain private. Publishing is a separate decision. Never convert Approved rows to Published just to populate the public view.
- Confirm the target is a disposable local stack before reset. It destroys local data. Keep status output private.

## Commands (run from repo root)

```bash
# Start local stack (Postgres + Auth + Storage + Studio)
supabase start

# Apply migrations + supabase/seed.sql to a fresh local DB
supabase db reset

# Check local status / connection info
supabase status

# Generate TypeScript types after schema changes
supabase gen types typescript --local > src/lib/supabase/database.types.ts

# Create a new migration (edit the generated file, do not hand-number)
supabase migration new <name>

# Stop local stack (keeps data)
supabase stop
```

## Current account and database access

- **Hosted primary accounts.** The application signs in against `admin_primary_accounts` in Supabase Postgres. The account table and epoch revocation function are restricted to `service_role` among the API roles. See the [primary account lookup](../src/server/admin/primary-accounts.ts) and [primary account migration](../supabase/migrations/20261005000001_shared_primary_admin.sql).
- **Officer accounts.** The server stores invitations and section grants in `admin_accounts` and checks the active account and session epoch during session validation. See the [officer account store](../src/server/admin/admin-accounts.ts) and [section authorization](../src/server/admin/permissions.ts).
- **Isolated local sandbox.** Isolated tests or explicit sandbox development without Supabase configuration can use local environment accounts and an in-memory admin store. Ordinary admin development uses the hosted account path and fails closed when required database configuration or access is unavailable. See the [sandbox gate](../src/server/admin/data-mode.ts) and [store selection](../src/server/admin/get-store.ts).
- **Scoped clearance roles.** Setup and roster use `fte_clearance_operator`. The officer desk uses `fte_clearance_runtime`. Each enters its own database role, checks its effective grants and verifies the applicable term and operation permissions. See the [operator transaction](../src/server/clearance/operator-transaction.ts), [runtime privilege check](../src/server/clearance/runtime-acl.ts) and [clearance release contract](clearance-operator-release.md).

## Historical local baseline (2026-09-28)

This partial inventory describes the early local schema and seed. Use the
[current release verification](DEPLOYMENT.md#current-release-verification) to
check the complete inventory, the intended project's applied history and its
effective privileges.

- `supabase/config.toml` — minimal local config (no linked project).
- `supabase/migrations/20260926000001_core.sql` — councils, academic_terms,
  projects, events, officers, meetings, expenses, finance_documents,
  official_records, reports, messages, site_settings.
- `supabase/migrations/20260926000002_rls.sql` — RLS: public SELECT on
  published AND archived content (archived terms are public history served
  with a historical banner); writes service-role only (no anon/
  authenticated write policies; `service_role` bypasses RLS). `messages`
  has no public policy at all.
- `20260928000001_explicit_table_grants.sql` — removes inherited API-role
  privileges and grants only public reads plus service-role data writes.
- `20260928000002_admin_audit_log.sql` — private, append-only audit history.
  Writes are audited by database triggers (migration 20260928000004) once applied.
- `20260928000003_meeting_management_fields.sql` — meeting editor fields and
  term-checked meeting attendance records.
- `20260928000004_admin_audit_triggers.sql` — captures inserts, updates, and
  deletes on the covered admin tables in the same transaction as each write.
- `supabase/seed.sql` — council `fte-ssc` + 3 terms
  (`TERM-2026-2027-FIRST` published, `TERM-2025-2026-SECOND` +
  `TERM-2025-2026-MIDYEAR` archived) + 1 `site_settings` row.

## Applying new migrations to a linked project

- [`20261130000001_officer_ranking.sql`](../supabase/migrations/20261130000001_officer_ranking.sql) adds the service-role-only RPC for saving an officer ranking for one term. Apply it to production with owner authorization to enable saving from **Arrange public order**.

The owner or authorized deployment operator should follow the
[release verification procedure](DEPLOYMENT.md#current-release-verification).
Confirm the exact project reference and reviewed migration inventory before
using the [linked-project workflow](SUPABASE-TRANSFER.md).

1. Take a restorable database backup and a separate export of every Storage
   object. Record the snapshot time, object manifest and hashes. Follow
   [backup-restore.md](backup-restore.md) for a restore drill.
2. Apply to a non-production staging project first. Confirm its schema version,
   review each new migration, and run `supabase db push --dry-run` against that
   staging link. The dry run previews pending migrations; it does not prove the
   resulting grants, RLS behavior, or Storage state.
3. Apply with `supabase db push` to staging, run the queries below, and test
   anon/public reads, denied anon/authenticated writes, private messages,
   service-role writes, and audit-log insert and mutation denial. Test actual
   app save paths separately. Do not include the local seed in production.
4. Schedule the production change after staging passes. Confirm the linked
   project reference again, take fresh database and Storage backups, preview
   with `supabase db push --dry-run`, apply, and repeat verification. Keep the
   pre-change snapshot until the restore path is tested and the owner accepts
   the result.

These read-only queries spot-check the public schema and API roles. Every
application table should show `rls_enabled = true`, and `anon` and
`authenticated` should have no write privileges. The `service_role` row for
`admin_audit_log` should show SELECT and INSERT only. Compare the remaining
results with the reviewed release's expected grants, policies and functions.
Check the clearance roles separately with the effective-role assertions in the
[clearance schema ACL migration](../supabase/migrations/20261116000002_clearance_effective_schema_acl.sql).
Verify application behavior after the catalog checks.

The audit triggers read `request.headers`, which PostgREST exposes to SQL.
Every server-side admin write should send `x-admin-actor` (the admin's
email/username) and `x-request-id` (a UUID). Missing or invalid header JSON is
treated as empty; the actor then falls back to `session_user` and the request ID
is null.

```sql
select c.relname as table_name, c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') as anon_can_write,
  has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') as authenticated_can_write,
  has_table_privilege('service_role', c.oid, 'SELECT') as service_can_read,
  has_table_privilege('service_role', c.oid, 'INSERT') as service_can_insert,
  has_table_privilege('service_role', c.oid, 'UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as service_has_other_privileges
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
order by c.relname;

select schemaname, tablename, policyname, roles, cmd
from pg_policies where schemaname = 'public'
order by tablename, policyname;

select c.relname as view_name, c.reloptions
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v';

select p.proname as function_name, p.prosecdef as security_definer, p.proconfig
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef;
```

Review any unexpected table or view separately. A view exposed to API roles
must use `security_invoker=true` or have its client grants revoked. Any
security-definer function needs a trusted, pinned `search_path`. The SQL in
this repository cannot establish remote drift or privileges inherited through
uninspected roles.
