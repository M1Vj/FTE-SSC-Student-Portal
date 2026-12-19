# Supabase — clean-account transfer plan

Goal: production Supabase under the clean account **`<council-owner-email>`**,
transferable later. Local files are already remote-agnostic; nothing here
contains secrets. Do not paste keys, tokens, or passwords into docs or git.

## 1. Create the clean account

1. Sign up / sign in at https://supabase.com/dashboard with
   **`<council-owner-email>`** (browser login; no CLI secrets in repo).
2. Verify the inbox for that address if prompted.

## 2. Create the organization

1. Dashboard → Organizations → New organization.
2. Name: **`fte-ssc-prod`** (owner: the clean account).
3. Keep the Free plan until launch genuinely needs more.

## 3. Create the project

1. Inside `fte-ssc-prod` → New project.
2. Note the project ref + region; Postgres password stays in the dashboard
   / your password manager — never in git.
3. Wait until the project status is healthy.

## 4. Link + push (from a dev machine, after explicit owner go-ahead)

```bash
# Log in (browser flow, interactive only)
supabase login

# Link this repo to the clean-account project (uses stored access token, not .env)
supabase link --project-ref <project-ref>

# Review exactly which migrations are pending
supabase db push --dry-run

# Push only after a staging run and fresh database plus Storage backups
supabase db push

# Optional: verify remote schema
supabase db diff --linked
```

Never commit the output of `supabase link` credentials or connection strings.
`.env` files are git-ignored; keep `SUPABASE_SERVICE_ROLE_KEY` server-side only.
The dry run does not test SQL execution or effective privileges. Follow the
staging, verification-query, and restore-drill steps in
[`SUPABASE.md`](SUPABASE.md#applying-new-migrations-to-a-linked-project)
before a production push. Do not use `--include-seed` in production.

## 5. Transfer ownership later

- Organization transfer: Dashboard → Organization Settings → Members →
  **Transfer organization** to the incoming owner (they must accept).
- Project transfer: move the project into the recipient's organization via
  Dashboard → Project Settings → Transfer project (or transfer the whole
  `fte-ssc-prod` org, which carries all its projects).
- After transfer, the previous owner loses access unless re-invited as member.

## 6. Re-link after transfer / on a new machine

```bash
supabase unlink
supabase login
supabase link --project-ref <project-ref>
```

Stop after re-linking. Before applying any pending migration or wiring the app, follow [current release verification](DEPLOYMENT.md#current-release-verification): compare the reviewed release's full migration inventory with the intended project's applied history, rehearse in staging, and compare expected objects with remote catalog and security checks, with RLS enabled as required by the migrations. Retain the backup, dry-run and explicit owner authorization gates above. `supabase status` reports local-stack status, not remote schema verification; use the intended project's Dashboard/SQL catalog checks for remote evidence.

### Historical table inventory (2026-09-28; non-exhaustive)

(`councils`, `academic_terms`, `projects`, `events`, `officers`,
`meetings`, `expenses`, `finance_documents`, `official_records`, `reports`,
`messages`, `site_settings`, `admin_audit_log`, `meeting_attendance`)

This baseline is retained as historical evidence, not the current release's complete table set or a sign-off checklist.
