# FTE SSC Student Portal

The FTE SSC Student Portal serves Visayas State University — Baybay Campus. Students can browse council publications, send feedback and use student services without an officer account.

- **Students** · [Find a semester, event pass, excuse or receipt](docs/student-guide.md). Already sent money? [Check the original payment](docs/student-guide.md#check-a-payment) before sending anything else.
- **Officers** · [Start a shift, manage access or publish records](docs/stakeholder-handoff.md). For a queue at the desk, use the [roster, attendance, payments and clearance guide](docs/desk-guide.md).
- **Reviewers** · Use the [21 handover journeys](docs/handover-acceptance.md), [requirements traceability](docs/requirements-traceability.md) and [deployment checks](docs/DEPLOYMENT.md#current-release-verification). Implementation and fictional test data establish neither council publication nor production acceptance.

## Run locally

Use Node.js 22.24.0 and pnpm 11.9.0 as in CI. For a public demo, use an isolated development checkout without service settings or environment files.

```bash
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1 --port 3000
```

Open `http://127.0.0.1:3000`. Public routes include `/`, `/events`, `/events/[slug]`, `/projects`, `/projects/[slug]`, `/pay`, `/pay/status`, `/attendance`, `/attend/[code]`, and `/feedback`. The legacy `/funds`, `/records`, `/board-team`, and `/reports` routes redirect to the corresponding board section. Administration lives under `/admin`; sign-in starts at `/access`. For isolated admin work, follow the [local access guide](docs/local-admin.md) on port 3002. Environment accounts need explicit sandbox mode. A working public demo alone does not enable admin writes.

## Architecture

- `app/` contains Next.js App Router route groups and route-level loading/error/not-found states.
- `src/domain/fixture.ts`, `src/domain/public-board-fixture.ts`, and `src/domain/events-fixture.ts` supply development/test examples. Monetary values use integer centavos.
- `src/domain/supabase-board-repository.ts` selects live public reads when Supabase is configured, fixture reads only in wholly unconfigured nonproduction sandboxes, and an explicit unavailable state otherwise; `src/domain/live-public-board.ts` implements the live board adapter.
- `src/server/admin/` contains readers, guarded Server Actions, and sandbox/Supabase stores. Admin reads and writes enforce account section access; mutation guards also check origin and write limits. Sandbox admin state is process memory, not durable council data.
- `app/api/feedback/`, `src/server/payments/`, and `src/server/event-attendance/` implement submission, review, receipt/pass, and reporting paths. Their live behavior depends on the corresponding database, storage, and email configuration.
- `supabase/migrations/` contains the committed schema, RLS, RPC, and audit migrations. Verify the complete reviewed inventory against the intended database; committed SQL does not prove it has been applied.
- `src/components/` separates page composition from client interactions for public and admin workflows.

Authentication and persistence have implemented paths; fixture/demo behavior does not validate production authentication or anonymity. Storage adapters cover portraits, media, payment proofs, excuse attachments and uploads under Projects, Meetings and Finances. **Official-record file uploads remain deferred**: record dialogs set `uploadsSupported = false`, and record actions can reference existing files but do not upload bytes. See the [admin data contract](docs/ADMIN-DATA.md#not-yet-supported). Hosted authentication, permissions, migrations, privacy controls, and operational recovery still require verification for the intended deployment.

## Events

When multiple events are featured, the banner can rotate every 7.2 seconds.
Use Pause or Resume and the previous or next controls. Keyboard focus,
pointer hover, a hidden tab and reduced motion can suspend automatic rotation.

Development fixtures exercise populated, archived, and empty event layouts.
Check the semester shown on an article, especially after a selection warning.
Fixture photographs are illustrative.

Manage events through `/admin/events` with the required section access. The
[event actions](src/server/admin/actions/events.ts) support guarded writes through
the selected admin store; live persistence requires the corresponding database
setup. Fixture-only changes belong in `src/domain/events-fixture.ts` and
`src/domain/public-board-fixture.ts`. The applied design rules live in
`src/design-system/README.md`.

## Verification

Use a complete isolated checkout. Before the build, supply the [build environment](docs/deploy.md#1-environment) in the process running the commands. The validation script does not load Next.js environment files. Keep the browser sandbox port free.

```bash
pnpm format:check
pnpm lint
pnpm typecheck
npm ci --prefix tests/tooling --ignore-scripts --no-bin-links
pnpm test:ci
pnpm build
pnpm test:e2e
```

`pnpm test:ci` runs every unit, isolated SQL, mounted React/JSDOM, and Node
regression test. The test-only PGlite and JSDOM versions live in
`tests/tooling/package-lock.json`; install them with the command above. Install scripts
and unused CLI links are disabled so test dependencies remain compatible with the
source/artifact guard. The runner
checks both modules before execution and sets all three test module variables,
so missing dependencies fail rather than silently skipping coverage. Machine-readable
Vitest and Node reports must show all collected tests passed, with no skipped or
unimplemented tests; missing or incomplete reports also fail. Vitest defaults to
two to four workers based on available CPUs. Set `FTE_UNIT_WORKERS` to a positive
integer to override that count. In CI (`.github/workflows/ci.yml`), `unit-integration`,
`static-checks`, and the 4 `e2e` Chromium shards run in parallel (45-minute timeout
each), and the final `verify` job requires all of them to succeed. No live database or credentials are
required. `pnpm test` remains the quick local suite; SQL and mounted tests are
optional there unless their module variables are supplied.

The Playwright suite includes route reachability, mobile overflow, skip-link focus, money/project/feedback behaviors, and a critical-impact axe check. For local `pnpm test:e2e` with `CI` unset, install Google Chrome. The `pnpm exec playwright install chromium` command installs Playwright-managed Chromium for CI; it does not install or replace local Google Chrome.

The isolated browser-test server defaults to a 3072 MiB Node old-space heap cap.
On a smaller runner, set `FTE_E2E_HEAP_MIB=640` when you launch Playwright. The
sandbox accepts whole numbers from 512 to 3072 MiB and does not forward the
parent’s `NODE_OPTIONS`. This caps one part of Node’s memory, not the browser or
the whole machine. Start a fresh sandbox: an existing test server keeps its
original cap. This does not change test timeouts or the production server.

`test:e2e:ci` selects cases; the script name does not set `CI`. With `CI` unset,
Playwright uses local Google Chrome and can reuse an existing sandbox. For a
focused check with managed Chromium, first confirm that the authorized isolated
checkout has the sandbox lease and that `localhost:3002` is free. Do not stop
or reuse another run's server.

```sh
# Replace the path with the agreed spec in the pinned checkout.
CI=1 pnpm exec playwright test --project=chromium --retries=0 tests/e2e/legacy-public-redirects.spec.ts
```

`CI=1` selects managed Chromium and disables server reuse. It also defaults to
two retries unless overridden. `--retries=0` is for first-attempt proof when
required. This focused check does not replace Quality.

For browser handoffs, label the run as a focused diagnostic, `pnpm test:e2e:ci`
(critical Chromium paths), or `pnpm test:e2e` (the full project matrix). Link the
receipt and record the tested merge tree, actual browser binary, command and
filters, exit code, and final passed, failed, skipped, and retried counts.
A subset or a different browser does not clear another gate. If no browser step
ran, record **not run**. If the runner was killed before the final summary, record
**incomplete**, even if individual cases printed as passed.
See the [local browser release guide](docs/local-browser-release.md) for pinned
checkouts and how to reconcile split reports.

Without public database configuration, a production build renders an unavailable state and `/api/health` returns 503 with `publicDataMode: "unavailable"`. No fixture ledger, event list, or publication links are used. `publicDataMode: "live"` signals selection of the live adapter, not database reachability or production acceptance. The data-mode guard does not control static files. Separately, the 90 reviewed fixture PDFs are absent from this candidate's source, guarded before and after builds, and unavailable through document-viewer actions. See [preview document exclusion](docs/PREVIEW-DOCUMENT-EXCLUSION.md) for the exact scope and deployment limits.

Local checks, a synthetic-config build, deployment status, and read-only HTTP responses establish different evidence. None alone verifies hosted database writes, email delivery, storage permissions, browser interactions, or operational acceptance. The dated [2026-09-29 production-readiness report](docs/PRODUCTION-READINESS.md) is historical; use [deployment verification](docs/DEPLOYMENT.md#current-release-verification) for release checks.

### Keep the first error from a local browser check

If you are already running an approved focused check in the local sandbox with
fictional data, save its output before cleanup. The end of a long report may
only list tests that did not run. This is not a reason to rerun CI or a
substitute for release checks.

```sh
(
  umask 077
  log_dir=$(mktemp -d /tmp/fte-browser.XXXXXXXX) || exit 1
  printf 'Private log: %s/run.log\n' "$log_dir"
  test_exit=0
  # Replace this example with the focused command you already planned to run.
  pnpm exec playwright test --project=chromium tests/e2e/events.spec.ts >"$log_dir/run.log" 2>&1 || test_exit=$?
  exit "$test_exit"
)
```

Read the private log locally. In the PR, name the first failing test or setup
step and summarize the error without personal data, secrets, or machine paths.
If a separate local server log is available from the same run, include only the
relevant redacted error, not the whole log.
If the log does not show it, record **first error unavailable**. A test that did
not run is not a test failure, and the first error is not necessarily the cause.
Do not upload the raw log. Delete the temporary directory once the handoff is
complete.

## Contributing & Security

- Read [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, verification commands, and pull request guidelines.
- Report vulnerabilities privately per [SECURITY.md](SECURITY.md); architecture security notes live in [docs/SECURITY.md](docs/SECURITY.md).

## License

Released under the [MIT License](LICENSE).
