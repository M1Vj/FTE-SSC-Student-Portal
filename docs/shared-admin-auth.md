# Shared administrator authentication

Primary administrator identity comes from the service-role-only hosted
`admin_primary_accounts` table. Active rows are read without caching for
each request. The existing shared-primary migration defines the table and
atomic session-epoch revocation RPC; this recovery adds no migration or
bootstrap operation.

The validated serving Host selects the origin. Production uses HTTPS;
development permits HTTP on loopback. Primary session signatures bind the
account password hash, epoch and serving origin. Changing the password,
disabling the row or increasing the epoch rejects existing sessions on
their next request. Cookies use HttpOnly, SameSite=strict and Path=/, with
Secure and the `__Host-` prefix on HTTPS, without a Domain attribute.
Officer cookie issuance and readback use the same serving-origin policy;
two competing cookie names are rejected.

Disabled primary usernames and emails remain reserved. An unavailable or
malformed ownership lookup stops officer invitations before any write.
Ordinary development and production never substitute env-only primary
credentials or an in-memory officer store when hosted data is unavailable.
Env accounts and fixtures require unit-test isolation or explicit
`FTE_DATA_MODE=sandbox` in development with no Supabase configuration. The
browser sandbox launcher sets that flag after scrubbing inherited service
settings.

Logout clears both cookie names. A primary epoch RPC failure or an
unconfirmed primary lookup retains the partial-sign-out warning. Officer
logout preserves the distinction between invalid durable state and an
unavailable account lookup. A confirmed logout returns to `/`.

With JavaScript, `/access` forwards to the homepage's `login=admin` intent.
The one existing dialog opens, retains `term` and `signout=partial`, and
consumes the intent on the visible URL, including publication rewrites.
Repeated effects cannot open it twice; a later fresh identical intent can
open it again. Other login values are ignored. Without JavaScript,
`/access` keeps its server-action form and partial-sign-out notice.
Authenticated primary and officer sessions visiting `/access` redirect to
`/admin`. Invitation setup routes retain their existing form.

Synthetic unit coverage lives in `shared-admin-auth`, `primary-login`,
`primary-logout`, `login-route`, `login-route-bridge`,
`officer-cookie-policy` and `officer-logout-lookup` tests. These checks use
fake transport and cookie stores; they do not establish hosted database or
real multi-domain sign-in acceptance. Popup, fresh-intent, authenticated
redirect, clean logout and no-JavaScript browser scenarios are defined in
`tests/e2e/admin-login-dialog.spec.ts`; execution belongs to the root's
managed sandbox verification.
