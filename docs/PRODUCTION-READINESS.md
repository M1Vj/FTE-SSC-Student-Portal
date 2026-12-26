# Production readiness — historical evidence register (2026-09-29)

> **Historical snapshot from September 29, 2026.** For a new release, check [package versions](../package.json) and compare the [ordered migration files](../supabase/migrations/) with the target project's history. Follow [current release verification](DEPLOYMENT.md#current-release-verification) for backup, rehearsal and live checks.

> The complete isolated unit suite passed 1057 tests across 112 files on 2026-09-29T21:56Z. Full ESLint and TypeScript pass. All 13 officer/motion browser cases pass after repairing the missing officer audit reason, nested Escape handling and reduced-motion Undo focus. All ten dashboard cases, ten shell cases and twelve expense cases subsequently pass. Eight fresh dashboard captures cover four widths in both themes without page errors or horizontal overflow. The earlier combined shared-kit/motion/shell run passed all 44 cases. Remaining workflow checks are still under investigation. The isolated production build compiled and typechecked, then failed prerendering a public project page because a public `useSearchParams` consumer lacks a Suspense boundary. At that snapshot, the uncommitted tree was not ready for release; the public-source lock and untested database migrations remained explicit blockers.

At the time of this 2026-09-29 snapshot, the repository documentation described a fixture-first application with optional Supabase persistence (Next 16.3.6 + React 19.2.8) while officer accounts and admin writes were under active development. This historical register links those early release goals to their observed evidence, gaps, and next checks; historical documentation is not proof of current runtime behavior.

Historical boundaries for that 2026-09-29 round: substantial work was uncommitted, 17 security findings were under active repair, the admin UI was unfinished, the public UI followed `docs/public-ui-design-contract.md`, and sandbox verification ran on isolated loopback port 3002.

## Standards note

These are lenses for judging quality, not certificates this repo holds. No full licensed-standards audit has been performed.

- ISO/IEC/IEEE 90003:2018 (<https://www.iso.org/standard/74348.html>) guides applying ISO 9001:2015 to software development, operation, and maintenance. It adds no extra requirements and does not by itself establish certification.
- ISO/IEC 25010:2023 (<https://www.iso.org/standard/78176.html>) is the current product-quality model with nine characteristics, used to define measurable requirements and evaluations.
- ISO/IEC 5055:2021 (<https://www.iso.org/standard/80623.html>) covers automated source-code quality measures from architectural and coding weaknesses. Ordinary lint and tests are useful evidence, not an ISO 5055 conformance measurement.
- ISO/IEC 27001:2022 (<https://www.iso.org/standard/27001>) sets organization-level ISMS requirements. Application hardening alone cannot establish conformity.

Related project docs: `docs/ISO-COMPLIANCE.md`, `docs/BACKUP-RECOVERY.md`, `docs/deploy.md`, `docs/ADMIN-DATA.md`, `docs/local-admin.md`.

## Evidence register

Status key: verified means file or config presence checked 2026-09-29; partial means described in docs but behavior not exercised in this takeover; not tested means no fresh run; owner required means only the owner or their authority can complete it.

| Goal | Project evidence | Status | Missing / next action |
|---|---|---|---|
| Authorization and data exposure | Guarded history readers restrict Settings officers to public site-text events before fetching rows; private admin-settings reads require a council admin. Five remaining server pages now use access-scoped readers. Eighteen focused history/page boundary tests pass, including mixed live responses and ordinary section denials. An independent history review returned; the unused unscoped history export was subsequently removed | partial | Continue other read paths and obtain fresh independent review of later changes |
| Transactional setup, revocation, concurrency | Setup uses `admin_complete_setup`; new migration `20260929000008_admin_complete_setup.sql` locks/rechecks the account and writes a sanitized audit in the same transaction. Sandbox races and mocked transport tests pass | partial | Migration remains unapplied and PostgreSQL execution untested; setup independent review timed out after one provider retry. Other account mutations still need concurrency/audit review |
| Audit integrity | Audit and admin-data docs exist (`docs/ADMIN-DATA.md`); corrections flow under repair | not tested | Confirm append-only trail survives edit, reject, and concurrency cases |
| Accessible and responsive flows | Latest combined Chromium batch: 44 passing kit, motion and both shell suites, including axe, contrast, 320px/200% text reflow, phone document scrolling, account-menu names, keyboard focus, dialog/popover exit and reopening, outside-click focus and reduced motion. Earlier 52-scenario authentication/setup/route run predates later history/motion changes | partial | This is sandbox evidence; continue remaining admin workflows and keyboard coverage without touching the public lock |
| Failure states | Route-level loading, error, and not-found states described in `README.md`; env fail-closed script `scripts/validate-env.mjs` | partial | Force bad env, failed fetch, and empty-semester states on 3002 and record screens |
| Unit, integration, and browser checks | Latest complete isolated unit suite: 1057 passing tests in 112 files, in 21.45s. Full ESLint and TypeScript pass before the latest test-only corrections. Officer/motion passes 13 scenarios; earlier shared-kit/motion/shell coverage passed 44. Dashboard passes ten, shell coverage passes ten and expenses pass twelve. Refreshed admin knowledge-base check reports 1298 nodes, 1140 elements, 36 dialogs and zero missing source files; generated checklist and whitespace checks pass | partial | Complete remaining workflow checks and rerun static checks after test repairs. Record the exact working diff; distinguish local checks from release evidence. A contaminated unit run inherited service settings from a browser launcher and failed 27 tests; startup isolation now prevents this. Read-only reconciliation returned HTTP 401 for all four affected service tables; no successful remote mutation verified |
| Dashboard layout | Tablet summary cards form two balanced rows from 640 through 1023px. Expanded navigation labels fit from 1024px; collapsed navigation remains 72px. Regression coverage passes in browser-dashboard-and-core-workflows.log and browser-dashboard-shell-balanced.log. Eight fresh captures cover 390/768/1024/1440px in light and dark themes; root inspected the repaired tablet and desktop layouts | verified in sandbox | Continue production performance and device coverage; these development captures do not establish every-device performance |
| Officer status changes | The confirmation now collects the required trimmed 10–500 Unicode-character reason and preserves it while saving. Browser cases verify short-reason focus and no request, a valid single request, disabled fields/close controls while pending, nested Escape isolation, successful status change and focused Undo in both motion modes. Undo restores the original sandbox status with its own audit reason | partial | Evidence: browser-officer-action-lifecycle.log (13/13, 57.2s) and unit-officer-final.log (1057/112). This does not verify live audit retention, database atomicity or provider delivery |
| Shared email validation | Thirteen new regression cases cover raw header controls before trimming, DEL/C1 controls, malformed runtime fields, invalid stored live senders and valid sandbox previews. Twelve cases failed before repair; all 13 and the existing settings/DAL3c flows pass afterward. Provider delivery is mocked with fake credentials | partial | Actual provider delivery, verified sender-domain configuration and live database behavior remain untested. These tests verify rejection before delivery, not an email-provider certification or proof of SMTP injection |
| Admin motion performance | Installed Chrome headless, local Next development UI showcase, CPU throttling 4x: desktop 1440px and phone 390px, normal/reduced motion. Dialog-state isolation removed six phone long tasks per three-cycle mode. The later popover profile recorded zero long tasks and page errors across all four modes, p95/max frame intervals of 16.8ms, focus restored every cycle, and inert closing controls. Normal dismissal measured 195–200ms including automation overhead; reduced motion measured 9.5–17.3ms with animation disabled | partial | These bounded development measurements do not establish production Core Web Vitals or performance on every device. Measure actual admin workflows against a production build once its public prerender blocker is resolved |
| Dependency and security scanning | Fresh `pnpm audit --prod --audit-level high --json` returned zero known advisories across 99 dependencies on 2026-09-29 | partial | Close the application-security findings separately; the dependency audit does not verify application logic or certify absence of vulnerabilities |
| Production build | Isolated disposable environment passed non-strict env validation, compilation and TypeScript, then failed prerendering `/projects/project-basa` with missing Suspense around public `useSearchParams` | failed | Public source is locked. Resolve that boundary before repairing the build. No strict live-env verification performed; task-owned failed build cache removed after retaining its log |
| Migration rehearsal and rollback | Filename-ordered migrations named in `docs/DEPLOYMENT.md`; Supabase CLI path documented | owner required | Rehearse apply and rollback against a disposable project, record exact commands and output |
| Backup, restore | `docs/BACKUP-RECOVERY.md` and `docs/backup-restore.md` exist | owner required | Take a backup, restore it somewhere disposable, confirm data and media come back |
| Operational monitoring | No production monitoring claimed; preview versus production distinction required | owner required | Owner picks uptime, error, and log routing before serving real data |
| Incident and change management | CI on `main` and PRs exists; no incident or change process claimed | owner required | Owner defines who approves releases, who responds, and where decisions are logged |

## Runnable now versus needs authority

Local checks include lint, type checking and unit tests. Unit startup clears inherited Supabase, local-admin and browser-login settings before application imports; tests supply their own fake values and mocked transports. Environment validation and production builds require an explicitly sanitized environment; do not inherit live credentials or reuse an active development build directory. The root coordinates builds and the sandbox lifecycle. Browser checks require a healthy port-3002 sandbox whose health endpoint confirms Supabase is disabled. Owner-authorized local login verification uses the existing ignored `.env` credentials in memory only; no trace, video, cookie-state recording or credentials in source/logs. The existing login was verified without changing `.env`. Preserve the public-UI lock. A configured CI chain is not a verified CI pass.

Remote migration application, production configuration, monitoring deployment and release require appropriate authorization. Prepare local migration and restore plans now; do not apply them to a remote target without its explicit scope. Organizational ISMS ownership and risk acceptance require the responsible people.

## Priority sequence

1. Preserve existing edits, reconcile file ownership, and record the revision plus working diff used for each check.
2. Repair the rendering recursion and KB mapping failures, then close the application-security findings and review dependencies separately.
3. Finish admin UI without altering locked public routes.
4. Run the full local gate chain on 3002 and record outputs.
5. Rehearse migrations plus backup and restore on disposable targets.
6. Put monitoring, incident, and release approval in writing with the owner.

## Acceptance sketches (not tested)

```gherkin
Scenario: Signed-out visitor cannot reach admin mutations
  Given I have no admin session
  When I call an admin mutation
  Then the request is rejected and nothing is written

Scenario: Revoked session loses access promptly
  Given an active admin session
  When the session epoch is rotated
  Then further requests with the old session are rejected

Scenario: Failed build blocks release
  Given broken env or failing tests
  When the CI verify job runs
  Then the pipeline fails before any deploy step
```
