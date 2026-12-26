# Local administrator access

Use a disposable development copy with project dependencies installed. Keep Supabase, mail and other service settings out of the shell and project. Use fictional data only. For hosted access see [shared administrator authentication](shared-admin-auth.md) and [account handover](stakeholder-handoff.md#accounts-and-recovery).

1. In the disposable copy run `node scripts/setup-local-admin.mjs` once. The optional `--email` argument accepts a test address. The script writes an ignored owner-only `.env` and prints no credentials. It refuses to overwrite an existing file or proceed with conflicting overrides. Stop on failure and have the owner check for a partial file. Never replace an existing setup to get past the check.
2. The file includes a recoverable local password. Keep it private, out of arguments, traces, screenshots and reports. The application checks the hash. Changing the plaintext field alone cannot change the password. This script creates no hosted account and sets neither the public site URL nor sandbox mode.
3. Start the loopback server with the explicit development flag.

```sh
FTE_DATA_MODE=sandbox pnpm exec next dev --hostname 127.0.0.1 --port 3002
```

Open `http://127.0.0.1:3002/access` and use the disposable account. Restart after configuration changes. If access fails, check the port, development mode, sandbox flag and absence of service configuration. A public demo or a healthy status endpoint alone cannot confirm admin access.

Sandbox edits can live in process memory and disappear on restart. They cannot validate hosted permissions, durable recovery or operational clearance. Use the separate [build procedure](deploy.md#2-build-and-verify-headless) in a clean copy for production-mode checks.
