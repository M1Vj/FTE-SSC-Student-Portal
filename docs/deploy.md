# Deploy runbook — FTE SSC Student Portal

Target: any Node 22 host or container that can run `next start` (Vercel, VPS, Docker).
No remote calls in this lane; all values below are placeholders the owner fills.

## 1. Environment

The [validator](../scripts/validate-env.mjs) reads process variables without loading Next environment files. It checks presence and the site URL protocol. Hosted sign-in uses [durable accounts](shared-admin-auth.md). The required build inputs below do not provision them.

- `NEXT_PUBLIC_SITE_URL` — canonical public origin, e.g. `https://board.example.edu`.
  Feeds `metadataBase`, canonical URLs, robots, sitemap, and the manifest.
- `LOCAL_ADMIN_USERNAME` — `^[A-Za-z0-9._-]{1,64}$`.
- `LOCAL_ADMIN_EMAIL` — optional address, at most 254 characters. Email and legacy username both work; comparison is trimmed, NFC-normalized, and case-insensitive for email.
- `LOCAL_ADMIN_PASSWORD_HASH` — `scrypt$<salt-hex>$<hash-hex>`. Keep the [local setup script](local-admin.md) confined to disposable development.
- `LOCAL_ADMIN_SESSION_SECRET` — 64 lowercase hex chars.
- `LOCAL_ADMIN_SESSION_EPOCH` — optional local account epoch. For hosted revocation use the appropriate durable account epoch.
- `LOCAL_ADMIN_ORIGIN` — exact admin origin. Loopback dev uses
  `http://localhost:3002` (or `http://127.0.0.1:3002`); on a deploy it must
  **exactly equal** `NEXT_PUBLIC_SITE_URL`. Anything else is rejected.

Additional settings depend on the target. Strict validation requires all three Supabase slots. Supply the server-only `CRON_SECRET` for scheduled Trash maintenance and whenever validating with `--strict` or `VERCEL_ENV=production`.

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY` — live project settings. For public records,
  live mode requires both a URL (`SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL`)
  and an anonymous key (`SUPABASE_ANON_KEY` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
  The server-side name takes precedence for each setting; the URL and key may
  use different prefixes. The service-role key does not replace the anonymous
  key. Fictional records are available only outside production with no Supabase
  settings. Missing settings in production, or incomplete settings in any
  environment, do not fall back to fictional public records. Separately, `GET /api/admin/site-settings`
  requires a verified primary session (401 otherwise). Authorized reads can return live
  settings or fixture defaults. A successful settings `PUT` returns `saved: true`
  for a live save or `preview: true` in sandbox. An upstream failure can return
  HTTP 503.
- `LOG_LEVEL` — `debug|info|warn|error`, default `info`. Logs are single JSON
  lines on stderr; secret-looking values are redacted.
- `LOCAL_ADMIN_UNIVERSAL_EMAIL` — optional email for the loopback-only secondary account.
- `LOCAL_ADMIN_TRUST_PROXY` — Vercel (`VERCEL=1`) trusts its overwritten forwarded client address headers by default; set `false` to opt out. On other hosts, set `true` only after verifying ingress overwrites those headers; otherwise one shared rate-limit bucket applies.

Validate before build: `node scripts/validate-env.mjs` (warnings for Supabase),
`node scripts/validate-env.mjs --strict` (requires Supabase and `CRON_SECRET`).

## 2. Build and verify (headless)

For the unconfigured build and health checks below, use a disposable checkout
and a shell with no Supabase configuration. In the checkout root, run this
preflight in the same shell you will use to build and launch. If it exits
nonzero, stop; do not move or delete files in a shared checkout. It checks
standard Next.js environment filenames and inherited Supabase settings
without printing their values. Keep configured live checks separate: a
loopback listener does not prevent outbound reads.

```sh
node <<'NODE'
const fs = require("node:fs");
const names = [".env", ".env.local"];
for (const mode of ["development", "production", "test"]) {
  names.push(`.env.${mode}`, `.env.${mode}.local`);
}
const file = names.some((name) => fs.lstatSync(name, { throwIfNoEntry: false }));
const setting = Object.entries(process.env).some(([name, value]) =>
  /^(NEXT_PUBLIC_)?SUPABASE_/.test(name) && value.trim() !== ""
);
if (file || setting) {
  console.error("Stop: a Next environment file or Supabase setting is present.");
  process.exitCode = 1;
}
NODE
```

After preflight export the five synthetic build inputs from the `static-checks` job in [CI](../.github/workflows/ci.yml) into this isolated shell. Leave Supabase and outbound integrations unset and use a non-Vercel test environment. CI placeholders satisfy this quick build check only. Never use them for login or a deployment.

`pnpm test` can skip isolated SQL and mounted React tests.
For the full test gate and prerequisites, follow
[Verification](../README.md#verification).

```sh
pnpm install --frozen-lockfile
node scripts/validate-env.mjs
pnpm lint && pnpm typecheck && pnpm test
pnpm build
```

Start the foreground server in one terminal and bind it to loopback for this
local check:

```sh
pnpm start --hostname 127.0.0.1 --port 3002
```

After the server reports it is ready, run this in a second terminal:

```sh
curl -i http://127.0.0.1:3002/api/health
```

Check the HTTP status and `publicDataMode`. The `pnpm start` procedure above
runs Next.js in production mode: without a complete Supabase URL/key pair,
expect `unavailable` and HTTP 503.

For fictional public records, start a separate local sandbox with no Supabase
settings on an unused loopback port:

```sh
pnpm dev --hostname 127.0.0.1 --port 3000
```

After that server reports it is ready on port 3000, run
`curl -i http://127.0.0.1:3000/api/health` and expect `sandbox` and HTTP 200.
This is a public health probe, not an admin write test. Do not use the
production-mode listener on port 3002 for this check.

Configured `live` mode can return HTTP 200 even if the database is unreachable
or migrations have not run. `settingsSource: "fixture"` reports settings
defaults, not the source of public records. See the
[deployment health check](DEPLOYMENT.md#3-health-check).

## 3. Content-Security-Policy note

The baseline CSP is defined in `next.config.ts`:

- `default-src 'self'`; `img-src 'self' https: data:` permits HTTPS image
  sources, not just the VSU host. Next.js image optimizer sources are configured
  separately in `images.remotePatterns`. Fonts allow `self` and `data:`. Styles and
  scripts allow `self` and `unsafe-inline`; `unsafe-eval` is development-only
  (see `tests/handoff-csp.test.ts`).
- For supported HTTP(S) Supabase URLs, `connect-src 'self'` also includes the
  origin of the first nonblank value: `SUPABASE_URL`,
  then `NEXT_PUBLIC_SUPABASE_URL`. If neither is set or the selected value cannot
  be parsed as a URL, no additional origin is added. An invalid nonblank
  `SUPABASE_URL` does not fall back to the public value.
- `frame-ancestors 'self'`, `base-uri 'self'`, `form-action 'self'`,
  `object-src 'self'`, and `X-Frame-Options: SAMEORIGIN`.

The admin payments routes also allow `blob:` for images. The attendance
scanner route allows `blob:` for workers. These are route-specific exceptions,
not part of the baseline.

Changing any directive requires updating `tests/handoff-csp.test.ts` and this
note together. Do not add inline HTML event-handler attributes. This is
contributor guidance, not a restriction enforced by the current CSP.

## 4. Known constraints (deploy with eyes open)

- Hosted primary and officer sessions recheck durable accounts. Confirm revocation on each replica and test a partial sign-out. Idle activity and in-process throttles have per-instance limits. See [authentication](shared-admin-auth.md) and the [deployment constraint](DEPLOYMENT.md#4-single-instance-throttle-note).
- The [settings endpoint](../app/api/admin/site-settings/route.ts) guards PUT with Settings access, origin and rate checks. The editor uses separate versioned actions. A GET can return defaults. Check the saved version and public result after a change. For a lost reply follow [Settings recovery](stakeholder-handoff.md#settings-and-terms).
- Admin preview writes need explicit sandbox mode in development without Supabase. Live writes need the complete connection and service-role configuration. A health response can say `adminMode: "sandbox"` even when the preview store is disabled. Verify access and persistence independently.
- `GET /api/health` reports liveness and the selected data mode. Follow the
  [deployment health check](DEPLOYMENT.md#3-health-check) for what to alert on
  and what must still be verified before accepting a release.

## 5. Rollback

For a bad application deploy, identify a known-good prior deployment or Git
revision. Before starting a compatibility rehearsal, verify that the app and
its database and Storage targets are all isolated and non-production. An app
labeled "staging" is not enough. If any target is production or its identity
is uncertain, do not connect; stop and escalate to the owner. Use synthetic
fixtures only, with outbound integrations disabled or simulated. Do not use a
copy of production data for this compatibility check.

Check the prior app against the intended project's current schema, applied
migration history, and Storage expectations using those isolated targets.
Consult the [current release verification](DEPLOYMENT.md#current-release-verification), including [close and term protections](DEPLOYMENT.md#checked-close-and-current-term-creation).
If compatibility is unknown or the check fails, stop and escalate to the owner.

An application rollback does not undo database migrations, restore database
rows, or restore Storage objects. Handle data or schema recovery separately
under the owner's direction using the
[backup and restore procedure](backup-restore.md#restore-drill).

## 6. HTTPS and HSTS

Production is served over HTTPS only (Vercel-managed TLS). `next.config.ts`
sends `Strict-Transport-Security: max-age=63072000; includeSubDomains` (no
`preload`) alongside `X-Content-Type-Options: nosniff` and
`Referrer-Policy: strict-origin-when-cross-origin` on `/(.*)`. Do not submit
the domain for HSTS preloading without an explicit owner decision.
