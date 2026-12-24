# ATT upgrade 1 backend contract

The `/attend/[code]/excuse` and `/admin/event-attendance/[code]/upgrade` routes implement the public excuse flow and admin upgrade review workspace.

## Event configuration

Use existing `POST /api/admin/event-attendance` with `{action:"save",code?,revision?,event}`. Existing fields and the R4 approved `privacyNotice` contract still apply. Add these fields to `event`:

| Field                     | Values / defaults                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requiredAttendees`       | `{mode:"all"}` (default), or `{mode:"filter",program?,year?,section?}` where each group is a string array (a single string from earlier saves is still accepted and normalized). At least one nonblank value is required. Values within a group are OR; filled groups combine with AND and compare normalized, case-insensitive exact values against the event roster. With a roster, a filter that matches no student is rejected. |
| `authorityReference`      | Free text, max 2,000 characters. Records the sanctioning authority and policy citation. Required (nonblank) when `finePerAbsenceCentavos` is above zero.                                                                                                                                                                                                                                                                                     |
| `excuseDeadline`          | ISO date-time with explicit timezone; default is seven days after the last session ends.                                                                                                                                                                                                                                                                                                                                                     |
| `attachmentRetentionDays` | Integer 1–3,650, default 30, measured from the final decision (latest decision on an excuse that is not waiting). Undecided files never expire.                                                                                                                                                                                                                                                                                              |
| `finePerAbsenceCentavos`  | Integer 0–100,000,000, default zero. Currency is PHP; 2,500 means PHP 25.00.                                                                                                                                                                                                                                                                                                                                                                 |
| `fineCapCentavos`         | Same integer range, or null/omitted for no cap. Zero is a valid cap.                                                                                                                                                                                                                                                                                                                                                                         |

No roster means there is no known required population and therefore no absentee/fine rows. Non-required attendees remain recorded. Approved excuses never manufacture an attendance record.

`GET /api/admin/event-attendance?code=...` adds `excuses`, `summary`, `absentees` keyed by session ID, and `fines`. Summary sessions have `status`: Present, Absent, Excused or Not required. The existing attendee and student-summary views use those statuses. CSV attendance export includes Excused; non-required students have rows only for sessions they actually attended. Unrecorded required rows remain labelled provisional while sessions/devices are unresolved.

## Public excuse API

Hidden, no login, noindex, no-store: `/api/event-attendance/[code]/excuses`.

- `GET`: session titles/IDs, effective `deadline`, `attachmentRetentionDays`, supplemental `notice`. No roster or identities.
- `POST action:"submit"`: `{student:{studentId,name},sessionIds:[uuid,...],reason,noticeVersion,attachmentRetentionDays,consent:true,website:"",attachment?}`. Name must match the roster when present. Uses the approved event privacy notice plus the supplemental excuse/retention notice. The reason is 1–4,000 characters; sessions must be distinct and belong to the event.
- Optional attachment: `{contentType:"application/pdf"|"image/png"|"image/jpeg",base64:"..."}`. Decoded max 3 MiB; strict base64, declared MIME and magic bytes are checked. SVG and other formats are rejected. Original filenames are neither trusted nor stored. With JSON/base64 transport the largest permitted request is about 4.2 MB, under Vercel's 4.5 MB request body limit. The form shows a plain size message if the platform still answers 413.
- Success is HTTP 201: `{reference,status,student:{studentId:"••••xx"},sessionIds,canAppeal,decisions}`. `decisions` is a limited public projection, `[{reason,at,final}]`: the original decision, then the appeal decision when present. An approval is final; a rejection is not final until the appeal is decided. Reference is `FTEEX1:` plus 43 random base64url characters (256 bits). Save it; there is no ID-only recovery. No student name, roster fields, submitted reason, decision actor, appeal statement or attachment is returned.
- `POST action:"status"`: `{reference,studentId,consent:true,website:""}`; returns the same masked receipt. Proofs go in POST bodies, never query strings.
- `POST action:"appeal"`: same proof plus `statement` (1–4,000 characters). Only Rejected can move to Appealed; only once. The configured deadline governs new submissions, not the one allowed appeal.

Statuses: Submitted → Approved or Rejected; Rejected → Appealed → Appeal approved or Appeal rejected. A session cannot be covered by multiple submissions for the same student; use the original reference/appeal or the officer desk. Roster mismatches and unknown IDs share `Excuse could not be completed. Ask an officer at the desk.` Invalid proofs return one generic lookup message. No public response reveals whether another student is on the roster.

Errors are `{error:string}`: HTTP 400 validation/deadline/proof/state errors; 429 with Retry-After 60 for throttling; 503 for unavailable storage. Public rate buckets are event + student + trusted IP with the inherited generous shared-NAT budget. No raw evidence or credentials are logged.

## Officer excuse API

`/api/admin/event-attendance/excuses`: all reads require `event-attendance` section access; writes use existing `guardMutation("admin-event-attendance")` (authentication, permission, same-origin and write-rate protections). Unauthorized writes return 401; forbidden writes return 403.

- `GET ?code=...&status=Submitted&page=0`: `{excuses,total,page,pageSize:100}`. Optional status is one of the six exact plain status strings. Page is zero-based.
- `GET ?code=...&id=<excuse UUID>`: `{excuse}` detail, including submitted reason, selected sessions, attachment metadata, original decision and appeal history.
- `GET ?code=...&attachment=<excuse UUID>`: guarded proxy returns private PDF/image bytes, no signed/public URL. No-store, nosniff, sandbox CSP and no-referrer headers; expired evidence is refused.
- `POST {action:"decide",code,excuseId,revision,approved:boolean,reason}`: `{excuse,warning?}`. Reason is required for approval and rejection. Revision is mandatory; competing/stale decisions are refused. The actor comes from the authenticated server session, never the payload. Every original and appeal decision has an audit entry. Same-officer appeal decisions succeed with a warning to prefer another officer.
- `POST {action:"purge-expired-attachments",code}`: `{removed}`. Removes expired objects and metadata, with audit. Unexpired files and every undecided excuse (Submitted or Appealed) are preserved; the RPC refuses them again. Expiry blocks preview immediately; physical deletion requires this officer cleanup action. There is no deployed background retention scheduler in this lane.

## Fines export

`GET /api/admin/event-attendance?code=...&export=fines` downloads formula-safe UTF-8 CSV. Required students with unexcused absences only; columns include missed session titles, server-computed PHP amount, authority reference, generated time and report status. Amount equals missed sessions × rate, capped per student when configured. Present sessions and Approved/Appeal approved sessions are excluded.

The report stays PROVISIONAL until sessions and the excuse submission window have closed, prepared devices are reconciled and officers have decided every submitted excuse or appeal. FINAL describes the records at the time of export. A rejected excuse can still be appealed. The report warns officers to refresh before collection, and filing an appeal makes the report provisional again. Even an empty export includes the generation time and warnings. Exporting does not create charges in Payments.

## Persistence and security boundaries

Migration `20261025000101_event_excuse_review_fixes.sql` replaces the excuse RPC with the decision-anchored purge guard, the public decision projection and the 3 MiB size guard. Migration `20261025000102_event_attendance_create_audit.sql` adds the service-role-only `create_event_attendance` RPC: event creation and one actor-attributed `create` audit row (without the PIN secret) commit together; the sandbox mirrors that audit. Migration `20261024000205_event_attendance_excuses.sql` adds a private RLS table, service-role-only transition RPC, per-student advisory serialization for overlapping submissions, row/revision-guarded decisions, audit records, session-reference edit guard and private storage bucket. It is not applied. The sandbox mirrors state transitions and attachment storage in memory; it does not prove hosted SQL/storage ACLs or multi-replica behavior. R4 base migrations and privacy evidence are preserved.

A failed upload-to-RPC sequence reconciles the exact candidate UUID before removing evidence. An unavailable reconciliation preserves the uncertain attachment and reports officer review. A process crash between storage and RPC can leave an orphan; there is no orphan sweeper. Attachment magic bytes are not malware scanning.

## Acceptance mapping

All six owner upgrade Gherkin scenarios map to named tests in `tests/e2e/event-attendance-upgrade.spec.ts`, plus domain/HTTP regressions in `tests/event-attendance-upgrade.test.ts` and `tests/event-excuses-api.test.ts`. Fake-transport adapter tests cover private object addressing, pagination and uncertain commit preservation. They do not establish database acceptance. The root owns visual judgment, integration and release.
