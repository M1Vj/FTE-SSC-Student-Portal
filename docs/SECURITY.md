# Security notes — FTE SSC Student Portal

The application manages primary and officer sign-in with its own cookies and account tables in Supabase Postgres. Use the [deployment runbook](DEPLOYMENT.md#current-release-verification) to verify a specific release.

## 1. Authentication (authN)

- **Hosted primary accounts.** The server reads active `admin_primary_accounts` rows without caching. Primary sessions bind to the validated serving origin, the account's password hash and its session epoch. Disabling the account, changing its password or advancing the epoch invalidates its current sessions. See [primary account lookup](../src/server/admin/primary-accounts.ts), [session validation](../src/lib/auth/local-auth.ts) and [shared administrator authentication](shared-admin-auth.md).
- **Officer accounts.** A primary admin invites an officer and assigns sections. Sign-in and session validation use the officer's `admin_accounts` row. Disabled accounts and stale session epochs lose access. See [officer accounts](../src/server/admin/admin-accounts.ts) and [section access](../src/server/admin/permissions.ts).
- **Isolated local sandbox.** Environment-based primary accounts and process-memory officer state are available for isolated tests or development with `FTE_DATA_MODE=sandbox` and no Supabase configuration. Hosted lookup failure blocks sign-in. See the [sandbox gate](../src/server/admin/data-mode.ts), [admin store selection](../src/server/admin/get-store.ts) and [local access guide](local-admin.md).
- **Cookies and origin.** Production uses HTTPS. Development permits HTTP on loopback. Cookies are host-only, HttpOnly and SameSite Strict. HTTPS cookies add `Secure` and the `__Host-` prefix. See [request origin validation](../src/lib/auth/request-origin.ts) and [officer cookie handling](../src/lib/auth/officer-session.ts).

## 2. Authorization and RLS

- Admin actions that use [`guardMutation`](../src/server/admin/guard.ts) check the session, request origin, required section or primary-admin access, and the per-namespace write limit.
- The board's public tables use row-level security and table grants for public reads. The early grants give the server's `service_role` write access and keep `messages` private. See the [baseline RLS policies](../supabase/migrations/20260926000002_rls.sql) and [table grants](../supabase/migrations/20260928000001_explicit_table_grants.sql).
- Clearance uses dedicated database connections and checks effective privileges inside each transaction. Setup and roster use `fte_clearance_operator` with explicit term grants. The officer desk uses `fte_clearance_runtime` with scoped officer grants for the term and, where required, the signing office and operation. A primary account can receive setup access. Desk decisions require an officer session. See the [setup transaction](../src/server/clearance/operator-transaction.ts), [desk access](../src/server/clearance/installed-runtime.ts), [runtime privilege check](../src/server/clearance/runtime-acl.ts) and [clearance release contract](clearance-operator-release.md).
- Use the [full release inventory and effective-role checks](DEPLOYMENT.md#current-release-verification) to establish privileges on the intended database.

## 3. Security headers

Configured in [`next.config.ts`](../next.config.ts) via `headers()`, with route-specific exceptions, `poweredByHeader: false`, and `reactStrictMode: true`:

- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security` (2-year, includeSubDomains), `X-Frame-Options: SAMEORIGIN`.
- `Permissions-Policy`: camera, microphone, and geolocation are disabled by default. The attendance scanner at `/admin/event-attendance/:code/scan` allows camera access for its own origin (`camera=(self)`), subject to browser permission. Microphone and geolocation remain disabled there.
- `Content-Security-Policy`: `default-src 'self'`; images `self` + `https://www.vsu.edu.ph` + `data:`; fonts `self` + `data:`; styles `self` + `unsafe-inline`; scripts `self` + `unsafe-inline` with **no `unsafe-eval` in production** (dev only); `connect-src self` plus the Supabase origin when configured; `frame-ancestors self`, `form-action self`, `object-src self`. Inline event handlers stay forbidden. Changing any directive requires updating `tests/handoff-csp.test.ts` and `docs/deploy.md` section 3 together.

## 4. Logging and audit

- App logs are single JSON lines on stderr; secret-looking values are redacted. Level via `LOG_LEVEL` (`debug|info|warn|error`, default `info`).
- Live audit entries are written by database triggers (`20260928000004_admin_audit_triggers.sql`) in the same transaction as each covered row change, keyed off `x-admin-actor` and `x-request-id` request headers. A failed data write cannot leave a separate audit row behind.
- `listAudit(limit)` reads `admin_audit_log` ordered by `occurred_at` descending (limit clamped 1–200); read failures log a redacted warning (status only) and throw a safe unavailable error so a failure can never look like a verified empty history.
- Sandbox audit stays in memory and resets on restart. Verify live audit tables, triggers and behavior against the [reviewed release](DEPLOYMENT.md#current-release-verification).

## 5. Historical security review (2026-09-29)

The September 29 record (`65b76d4`) reports a `SECURE` result with four minor notes. It records placeholders for the findings. Each remains open pending a verifiable closure receipt or written owner risk acceptance.

- **SEC-01 — TBD.** Open minor from the security review; close with the fix commit or an explicit owner risk-acceptance note.
- **SEC-02 — TBD.** Open minor from the security review; close with the fix commit or an explicit owner risk-acceptance note.
- **SEC-03 — TBD.** Open minor from the security review; close with the fix commit or an explicit owner risk-acceptance note.
- **SEC-04 — TBD.** Open minor from the security review; close with the fix commit or an explicit owner risk-acceptance note.

Before serving production data with an open SEC item, record written owner risk acceptance. For a fix, record the commit and verification output before closing the item.

## 6. Secret handling

- Keep hosted secrets in the authorized deployment configuration. Keep local sandbox values in an owner-only, git-ignored environment file. Track placeholders only.
- Primary account records store salted password hashes. The local setup script prints no credentials.
- Pre-commit secret scans and repository push hygiene apply to every committer. Rotate affected credentials after suspected exposure and invalidate affected sessions.

## 7. Health endpoint disclosure

- `GET /api/health` is public and tells `no_supabase` apart from `no_service_role` in its `adminWriteReason` field — an accepted trade-off so deploy probes can detect the sandbox gap.

## 8. Admin write hardening (lane SECFIX, 2026-10-01)

These notes record the October 1 implementation. Verify today's effective behavior for the intended release before relying on the controls.

- Account concurrency: every `admin_accounts` row carries a monotonic `version` (migration `20260929000009`). Live writes predicate on it inside row-locked RPCs, so same-millisecond writers cannot both win; live mode keeps no process-local queue. The sandbox serializes setup, invite, access, resend and revoke for the same account through ONE per-account mutation queue, and each unit builds an unpublished candidate that is published only after its audit lands — a failed audit publishes nothing and can never roll back a concurrent winner. Turning access off retries past conflicts; a resend never retries and refuses Off accounts, so a resend can never reactivate a turned-off account or leave a claimable invite behind. Duplicate invites to an Off account are refused.
- Revocation fails closed on durable state only (fix round 2, no process-local markers): logout and officer revocation bump the durable session epoch (all sessions) and report success only after the bump plus its audit are confirmed, retrying past version conflicts. When the bump cannot be confirmed the action returns an error; session validation rejects on the durable epoch/active state alone. When logout's durable revoke fails, local cookies are still cleared and the access page reports the partial sign-out (`/access?signout=partial`, "Couldn't sign out everywhere. Try again.") with a logged warning (lane DAL2, item S1).
- Atomic audit: invites, access changes, resends, revocations, email-settings saves and key removals commit together with their audit row in one database transaction (`rpc/admin_save_officer_account`, `rpc/admin_save_email_settings`, migrations `20260929000010`/`20260929000011`). A key removal preserves the saved configuration and only deletes the secret. The sandbox publishes nothing when the audit append fails. Email test-status writes still use the separate audited upsert.
- Project corrections pass the stale `expectedUpdatedAt` into `rpc/admin_update_project`, whose fourth argument is mandatory: NULL is rejected and a moved version returns an empty set (surfaced as `conflict`). Direct project/meeting edits carry the version they loaded and never fall back to a freshly re-read stamp: a missing version (including `""`) is `invalid_input` (lane DAL2, item V4). Record and expense writes carry the same mandatory version in both stores: ordinary `updateRecord` additionally rejects metadata edits on Published/Archived records outside the authorized correction flow, and Published records unpublish to Draft with a reasoned, audited status change. Meeting corrections validate details and attendance before any write, then apply both in `rpc/admin_correct_meeting`, which upserts only the supplied attendance rows — omitted rows are never deleted. Every attendance writer locks the parent meeting row first, then officer rows sorted by id, and bumps the meeting generation; the canonical status set is Present/Late/Excused/Unexcused (legacy Absent reads as Unexcused). Project deletion is atomic in `rpc/admin_delete_project`, which re-checks public state, linked expenses and the version under the row lock.
- Public feedback is throttled per trusted client address (5/min, 30/hour, via the same `trustedClientThrottleKey` derivation as login) under a site-wide ceiling (300/min, 2000/hour). The per-client limit is checked FIRST and rejected attempts never touch the global quota, so one client can no longer deny anyone else. Limiter state is per server instance (acceptable for this deployment: a restart resets windows, fail-open risk is a flood, not a bypass).
- Delete policy treats a project as public when the canonical `resolveProjectDetailsPublic` says so (explicit flag wins, otherwise the Completed default — NULL can no longer smuggle a public project through) or when an explicit published flag is set. Public projects are never physically deleted.

## 9. Development-only corrections e2e control (lane INFRA, 2026-10-02)

These notes describe the October 2 browser test control in a local development sandbox.

- The hidden control is rendered on the authenticated Settings page only for a super admin when `NODE_ENV=development`, the write capability is the Supabase-free sandbox (`no_supabase`), no non-empty `SUPABASE_*` or `NEXT_PUBLIC_SUPABASE_*` setting exists, and the e2e login limit is valid. It is absent in production and Supabase-configured environments.
- Its server action repeats those checks on every request, validates the setting and a 10–500 character reason, and delegates to `saveAdminSettingsAction`. That action still requires a super-admin session, validates origin and write rate, and writes through the selected admin store. No route or guard bypass was added.
- Browser tests should use `tests/e2e/helpers/withCorrections(page, fn)` to preserve and restore the exact previous value. The public health response reports the effective login limit in a non-production Supabase-free sandbox (5 by default, 200 in the e2e sandbox) and omits it in production.
