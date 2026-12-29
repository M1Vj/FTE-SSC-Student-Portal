# Concept-note requirements traceability

The three-page FTE SSC Student Portal Concept Note is the requirements
source of truth. Figma Make Version 18 is the approved visual and interaction
reference. All production work must satisfy the concept note first and preserve
the approved design unless a requirement, accessibility rule, or verified user
need requires a documented change.

See the [21 handover journeys](handover-acceptance.md) for route and service checks, [student tasks](student-guide.md), [shift handover](stakeholder-handoff.md) and [desk procedures](desk-guide.md).

## Concept-note mapping

The table identifies implemented routes and existing evidence to inspect. It is
not a record of freshly executed acceptance tests. Legacy public paths such as
`/funds` and `/records` redirect to the corresponding section on `/`, retaining
the selected term. `/projects` is a dedicated project index.

| Concept-note requirement                                                                                            | Current route or section                                              | Existing implementation/evidence                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current council balance, exact expenses, financial reports, liquidation documents, official receipts                | `/#funds` (legacy `/funds`), `/admin/finances`                        | Integer-centavo reconciliation and term-owned evidence in `tests/public-board.test.ts`; live public adapter in `src/domain/live-public-board.ts`                                                                    |
| Completed projects open a narrative; ongoing and proposed projects are gray and inaccessible                        | `/#projects`, `/projects`, `/projects/[slug]`, `/admin/projects`      | Current publication behavior differs from the original status-only rule; see the qualification below                                                                                                                |
| Narrative includes description, objectives, budget, timeline, SDGs, status, photos/documents, accomplishment report | `/projects/[slug]`                                                    | `tests/project-details-public.test.ts`, `tests/project-story-route.test.ts`; published details and document references are separate from file uploads                                                               |
| Officer accountability: meetings attended, present, excused, unexcused, attendance percentage                       | `/#officers`, `/#records`, `/admin/meetings`, `/admin/officers`       | `tests/public-officer-meeting-attendance.test.ts`, `tests/officer-aggregate-attendance.test.ts`                                                                                                                     |
| Approved resolutions, executive orders, and meeting minutes                                                         | `/#records` (legacy `/records`), `/admin/records`                     | `tests/admin-records.test.ts`, `tests/admin-records-round3.test.ts`; guarded record lifecycle, with file uploads deferred                                                                                           |
| Suggestions, concerns, anonymous feedback, and project ideas                                                        | `/feedback` → **Share feedback**, `/api/feedback`, `/admin/messages` | Submission transport in `app/api/feedback/route.ts`; `tests/api-feedback.test.ts`; hosted privacy/anonymity acceptance remains separate                                                                             |
| Officer directory: names, positions, committees, official emails, office hours                                      | `/#officers` (legacy `/board-team`), `/admin/officers`                | Live public officer projection and `tests/admin-officers-page.test.ts`; fixture entries are examples                                                                                                                |
| Annual accomplishment, financial, strategic-plan, and year-end reports                                              | `/#reports` (legacy `/reports`), `/admin/records`                     | Publication record/report coverage in `tests/public-board.test.ts`; existing-file references do not imply upload support                                                                                            |
| Mobile-friendly design                                                                                              | Public and admin routes                                               | Local browser tests cover responsive hit targets and semester/theme independence; integration and hosted acceptance remain separate release gates                                                                    |
| Motto: “Transparency Creates Trust. Accountability Builds Leadership.”                                              | Public footer/about context                                           | Public copy assertions; rendered acceptance belongs to the browser gate                                                                                                                                             |

The current project-story contract uses published details, not completion status
alone: `tests/public-board.test.ts` explicitly covers ready stories for every
current-term project status when details are published. This audit preserves that
behavior under the owner's instruction to use the current public pages as the
reference. The original status-only rule remains a documented difference; this
repair does not introduce a new project-status restriction or claim full
concept-note conformance.

## Implemented supporting capabilities

- Authentication, section permissions, origin checks, and mutation throttling are implemented in `src/server/admin/permissions.ts` and `src/server/admin/guard.ts`. This is source evidence, not validated production identity assurance.
- Supabase public/admin adapters and committed migrations implement persistence, RLS, RPCs, audit, and publishing paths. Check the entire [migration inventory](../supabase/migrations/) against the intended database using [current release verification](DEPLOYMENT.md#current-release-verification); authored SQL does not establish applied state.
- Event administration is implemented at `/admin/events` through guarded [event actions](../src/server/admin/actions/events.ts). Public event pages remain term-scoped.
- Payments and event attendance are adopted extensions described in [Student services scenarios](features/student-services.feature), [payments design](features/payments-design.md), and [attendance design](features/event-attendance-design.md). They include public submission/status or pass flows and guarded administration; their presence is not an additional missing-feature requirement.
- Storage adapters exist for officer portraits, payment proofs, and attendance excuse attachments. Official-record file upload remains explicitly deferred in [the admin data contract](ADMIN-DATA.md#not-yet-supported): record dialogs set `uploadsSupported = false`, and actions reference existing `/documents/` or `/images/` paths without persisting bytes.

## Council clearance setup and shared student roster

Council clearance setup and the clearance desk remain release-gated and off by default (`CLEARANCE_SETUP_ENABLED`, `CLEARANCE_RELEASE_ENABLED`). See [clearance setup](clearance-setup.feature) and [operator release](clearance-operator-release.md) for policy approval, initialization recovery and printing.

- **Access.** Council admins and officers with Clearance open `/admin/roster` from **Student roster** in the menu. `/admin/settings/roster` and `/admin/settings?tab=roster` redirect there. Other requests fail closed. `getRosterAccess` checks the configured term, operator session and current read and configure authority. An active durable primary account or an active officer with Clearance can qualify. Settings access alone grants no student data. Import uses the planning access check.
- **Separation.** `/admin/clearance` offers **Manage student roster** during setup. `/admin/clearance/setup` offers **Open student roster** to eligible operators and **Officer accounts** to super admins. `POST /api/admin/clearance/setup` rejects retired `*_roster` actions with HTTP 400. The setup bootstrap exposes only revision and verified student count for the roster. Approval requires at least one verified student. The desk link depends on officer access and release availability. When the term uses the all-payables policy, approval requires exact coverage of the applicable catalog. Other terms can allow attendance and manual requirements.
- **Editing.** `student-roster-section.tsx` and `settings/roster/` provide a keyboard grid and a paged touch list. Search, filtering, sorting, copy and CSV export operate on the local view. Officers can add students, paste cells or match a file by ID, undo changes and review the differences. [Preview](clearance-roster-preview.md) checks the whole retained batch. A stale revision keeps the draft and requires a new comparison.
- **Saving.** `POST /api/admin/settings/roster` checks origin, rate, bounded JSON, session and term. Other explicitly handled methods return 405 with operator response headers. `roster-settings-http.ts`, `roster-settings-runtime.ts` and `roster-setup.ts` coordinate [staging](clearance-roster-plan-storage.md), [confirmation and recovery](clearance-roster-confirmation.md) and [atomic application](clearance-roster-atomic-apply.md). The officer supplies evidence and approves the exact IDs before Save. An uncertain result blocks further writes until inspection.
- **Rollout.** The previous schema supports additions. Migration `20261223010000_roster_term_profiles.sql` adds term names, programs, years and reversible archives. Clearance retains the verified identity and membership. Apply `20261223020000_settings_roster_details.sql` next for program and year in new attendance and payment lists. Existing records and history stay intact. Migration and release approval remain separate.

### Roster verification

- `tests/roster-grid.test.ts` covers editing, paste, validation, history and save requests. `tests/student-roster-settings-ui.test.ts` covers the mounted workspace, file batches, review, storage and recovery.
- `tests/roster-settings-http-sql.test.ts` exercises the HTTP boundary and includes opt-in PGlite and JSDOM checks for access, scoped conflicts, upgrade compatibility, exact receipts and recovery. `tests/term-hard-delete-sql.test.ts` covers term cleanup and restoration.
- `tests/e2e/admin-settings-roster.spec.ts` targets the disconnected state at `/admin/ui-kit?rosterHarness=1&transport=off`, the sandbox sample at `/admin/roster` and the synthetic connected workspace at `/admin/ui-kit?rosterHarness=1`. The harness supports `sample=empty`, `sample=5000`, `readOnly=1` and intercepted HTTP tests with `transport=http`. It is unavailable in production.
- These fixtures cannot establish deployed grants, PostgreSQL concurrency, crash recovery or production readiness. Verify those separately before activation.

## Acceptance boundary

Fixture and sandbox data are development/test evidence, not verified council
publications. Live implementations do not establish hosted authentication,
migration/RLS correctness, writes, storage permissions, email delivery, privacy,
backup/restore, or real-time behavior. Verify live releases against the
[deployment runbook](DEPLOYMENT.md#current-release-verification) before
production sign-off.

Portrait writes now check that the previous portrait path still matches before
updating the officer. Local tests cover concurrent uploads and removals. Hosted
storage verification remains open.

Dashboard activity filtering still follows a bounded raw audit window (#102).
Proposal #107 concerns population-basis information in section-report CSV.
That proposal and deferred uploads remain outside the current repair scope.
