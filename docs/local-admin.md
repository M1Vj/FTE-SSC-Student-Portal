# Local administrator access

This login is for the local app on port 3002. It is not a production identity system.

Run `node scripts/setup-local-admin.mjs --email admin@example.edu` once from the project. Omit `--email` to retain username-only configuration. The script creates an ignored `.env` with owner-only permissions and refuses to overwrite an existing file or proceed when environment override files exist. It prints no credentials. If writing fails, inspect the exact `.env` locally before retrying; a partial file is preserved.

The owner can look up `LOCAL_ADMIN_USERNAME`, optional `LOCAL_ADMIN_EMAIL`, and `LOCAL_ADMIN_PASSWORD` in that local file. Authorized future agents may use them locally without displaying them, putting them in process arguments, saving browser traces, or copying them into reports. The application reads only the salted password hash, identifier, session secret, and origin. It never reads the recoverable plaintext password. Do not commit or share `.env`. A configured email is trimmed, NFC-normalized, and compared without case; the legacy username remains valid. The optional loopback-only account can set `LOCAL_ADMIN_UNIVERSAL_EMAIL` alongside its existing username and hash.

Start the server bound to loopback: `pnpm exec next dev --hostname 127.0.0.1 --port 3002`. Open `http://localhost:3002/access` or `http://127.0.0.1:3002/access`. Restart the server after configuration changes. Environment files use escaped dollar signs in the scrypt hash so Next's environment expansion preserves them.

All admin pages require a valid session. New sessions expire after 30 minutes of inactivity or one hour absolutely. Cookies are HttpOnly, SameSite Strict, and host-only. HTTPS uses a Secure `__Host-` cookie; HTTP remains limited to configured loopback origins. Host checks do not replace a loopback server bind.

Each successful sign-in issues a new random session token and revokes the browser's previous valid token in the current server process. Sign out expires the current browser cookie and revokes its token in that process. Other replicas cannot see in-memory revocation or idle activity; a durable session store is required before multi-replica deployment. Changing the username, password hash, origin, session secret, or optional `LOCAL_ADMIN_SESSION_EPOCH` invalidates sessions after server configuration reload. Increment the epoch to sign out every session. Changing the recoverable plaintext field alone does not change the login password.

Login allows five attempts per minute in the current process, plus per-account exponential backoff after five failures. On Vercel (`VERCEL=1`), overwritten client-forwarded address headers enable separate per-address buckets by default; set `LOCAL_ADMIN_TRUST_PROXY=false` to opt out. Other hosts use one shared request bucket unless `LOCAL_ADMIN_TRUST_PROXY=true` is set after verifying ingress overwrites those headers. Buckets reset on restart and are not distributed brute-force protection. Missing or malformed authentication configuration fails closed. No authentication provider or new package is required.

Signing in opens the existing admin interface. Preview-only edits still do not persist. This setup does not implement durable council data storage.

For verification, run the unit tests and browser tests with disposable test credentials. Disable traces, screenshots, and videos for credential-entry tests. Never substitute the owner's password into test source or logs.
