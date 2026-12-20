# Admin data layer

The admin data access layer keeps authentication, validation, and persistence on the server. Live audit entries are written by database triggers in the same transaction as each covered row change. Pages can read through `adminReader`; entity Server Actions and the existing project/settings API handlers write through the same `AdminStore`.

```text
Admin page ──read──> adminReader ──> getAdminStore()
                                      ├── full Supabase capability ──> SupabaseAdminStore ──> PostgREST
                                      │                                  └── row trigger ──> admin_audit_log
                                      ├── explicit sandbox allowed ──> SandboxAdminStore ──> process memory
                                      └── otherwise ─────────────────> database unavailable

Admin form ──POST──> Server Action ──> validate ──> guardMutation ──> AdminStore
Admin API ───PATCH/PUT───────────────> guardMutation ──> validate ──> AdminStore
```

Live writes add `x-admin-actor` and `x-request-id` headers. The database trigger reads those values and writes the audit row within the data mutation transaction. The app does not send a separate audit insert request.

Account, email-settings, meeting-correction and project-deletion writes are the exception: they carry their audit inside dedicated atomic RPCs (`rpc/admin_save_officer_account`, `rpc/admin_save_email_settings`, `rpc/admin_correct_meeting`, `rpc/admin_delete_project`, migrations `20260929000009`–`20260929000011`) instead of the header trigger, so the change and its audit can never commit apart. The sandbox mirrors the atomicity by publishing nothing when the audit append fails. Meeting corrections upsert only the supplied attendance rows; project and meeting writes carry a mandatory version (corrections reject a missing version, direct edits send the loaded stamp). Lane DAL2 extends the mandatory version to record and expense writes: their DTOs expose `updatedAt`, a missing stamp (including `""`) is `invalid_input`, a stale stamp is `conflict`, and edit actions never re-read a fresh stamp to fill a missing one. Ordinary `updateRecord` rejects metadata edits on Published/Archived records outside the authorized correction flow (reason plus the corrections switch plus the version); Published records unpublish to Draft with a 10–500 character reason recorded in history (migration `20260930000001` adds `updated_at` to `expenses` and `official_records`).

## Live and sandbox behavior

- Live writes require a Supabase URL, anon key, and service-role key. The service-role key is read only by server modules and is sent in headers to the configured Supabase REST endpoint.
- Development previews require `FTE_DATA_MODE=sandbox` and no Supabase configuration. The explicit sandbox is also available in isolated tests. Missing or partial configuration otherwise leaves the admin store unavailable. The health endpoint can report `adminMode: "sandbox"` and `adminWriteReason: "no_supabase"` or `"no_service_role"` even when the in-memory store is not enabled.
- Sandbox state is seeded from cloned fixtures and default site settings on first use. It survives development hot reload through `globalThis.__fteAdminSandbox`, but it is process memory and resets when the process restarts. Imported public fixtures are never changed.
- Sandbox mode keeps an in-memory audit log for testing.
- Existing project and settings API writes keep their `{ preview: true, ... }` response in sandbox mode. Their live success and error JSON shapes remain unchanged.
- Project and settings API guards return their own error codes. The routes preserve their route-specific validation, not-found, and conflict codes. Both map a store result of `upstream_error` to HTTP 503 with `{ "error": "upstream_error" }`. That mapping does not cover an exception thrown before the store returns a result. In production, the guard also returns HTTP 503 `upstream_error` when write capability is missing.
- Each live `PATCH`, `POST`, or `DELETE` carries `x-admin-actor` and `x-request-id`. The actor header strips control characters and is capped at 254 characters. The request ID is a server-generated UUID unless the caller supplies an `Idempotency-Key` header, in which case the normalized client key (trimmed, at most 128 characters) is echoed as the request ID; the future idempotency ledger must treat that key as untrusted client input.
- Migration `20260928000004_admin_audit_triggers.sql` installs triggers on covered tables. Each trigger records the table operation and before/after row values in `admin_audit_log` within the same transaction as the data change. A failed data write cannot leave a separate audit row behind. The migration must be applied before live audit logging can be relied on; application state is managed outside this data layer.
- `listAudit(limit)` reads `admin_audit_log` ordered by `occurred_at` descending, with the requested limit clamped to 1–200. A read failure writes a redacted warning with only the response status and throws a safe unavailable error so it cannot look like a verified empty history.
- The actor is the verified admin account email when configured, otherwise its username. Each accepted mutation receives a server-generated UUID request ID unless the caller supplies an `Idempotency-Key` (see above).

## DAL-2 commands and reads

The project, expense, record, meeting, officer, and message actions live in `src/server/admin/actions/`. Each action rejects unknown or repeated form keys, trims text, validates its fields, calls `guardMutation` for its entity, writes through `AdminStore`, and revalidates the entity route plus `/admin` after success. Settings saves call `revalidateAfterAdminChange("settings")`, which refreshes `/admin/settings`, `/admin`, and every public page through `revalidatePath("/", "layout")` — including `/events` — so there is no separate `/events` call. If a live meeting write succeeds but its representation or full attendance roster cannot be confirmed, the action returns `upstream_error` with `mutationApplied: true`, explains that the meeting was saved, and still revalidates the route; it does not return a partial roster as complete. The sandbox store mirrors these writes in process memory and appends before/after audit entries. Live mutations send `x-admin-actor` and `x-request-id`; the audit trigger writes the audit row in the same transaction.

`adminReader` exposes current-term projects with their full merged details, expenses, records, meetings, officers, attendance options, messages with internal notes, and a funds summary. Record, expense, meeting, and project DTOs expose the `updatedAt` version that publish, void, edit, status, correction, and delete writes must send back unchanged (`expectedUpdatedAt` on actions, `version` on the meeting/project edit forms). The live store resolves the current published term from the Manila date range and filters project, expense, record, meeting, and officer reads to that term. Admin expense reads include voided rows by default and accept `includeVoided: false` to filter them. Funds spent totals exclude voided expenses; opening funds, inflow, and committed amounts come from the fixture. Meeting status is derived from the date in the `Asia/Manila` time zone. Unmarked attendance is rendered as “Not recorded” without creating a database attendance row, and inactive officers are omitted from new attendance options while their existing attendance history remains readable. Live read failures throw safe unavailable errors rather than presenting missing expenses, records, or attendance as valid empty data.

Project IDs use the next number after the highest project ID for the current year because the database ID is globally unique. Slug collision checks follow the database's `(term_id, slug)` uniqueness.

Live message reads and status writes are scoped to the FTE-SSC council. Malformed internal note arrays make the message read unavailable instead of silently hiding invalid entries, and the live note function locks the message and rejects malformed stored note arrays before appending. Live notes append through the service-role-only `admin_add_message_note` database function, which is also council-scoped. Its single-row JSONB append is atomic, so simultaneous notes are retained, and the normal message audit trigger records each write. Live and sandbox messages accept up to 100 internal notes per message. The live function checks this limit while holding the message lock, before updating the row. Existing notes remain readable, including on messages already at or above the cap. The append has no idempotency key, so a retry after an ambiguous network failure may add the same note again. Project detail patches merge into the current JSONB row inside one database function; attendance writes lock and check the officer row in the same transaction that upserts attendance.

The [public board repository](../src/domain/supabase-board-repository.ts) uses Supabase when both a URL and an anonymous key are configured. Only a wholly unconfigured nonproduction environment can serve fixture records. Otherwise, when configuration is incomplete, public records are unavailable. Live public reads select `Published` expenses and officers with `active = true`, keeping voided expenses and inactive officers out of public output.

## Not yet supported

Accepted limitation (#82, PR #108 S2): if an external refresh reaches an open meeting dialog while Details is dirty, the clean Agenda can adopt and save that newer version. Its successful save then lifts the version into the dirty Details draft, whose later save can overwrite the unseen external Details change. The modal has no automatic refresh, and a sibling save against the original version would conflict first. This rare sequence is accepted under the owner's small-fix rule; avoid refreshing an open dialog with unsaved drafts. Tracking each sibling save's submitted base version is deferred.

Real file uploads to Supabase Storage are not implemented. Actions accept an optional `filePath` under `/documents/` or `/images/`; the admin UI should label this control “Attach later.” This data layer does not upload, copy, or persist file bytes.

## Connect a form with `useActionState`

This 15-line client example uses the message status action. Server Actions are public POST entry points, so each action validates its form and checks the session, origin, and write limit before it reaches the store.

```tsx
"use client";
import { useActionState } from "react";
import type { Message } from "@/domain/fixture";
import { setMessageStatusAction } from "@/server/admin/actions/messages";
export function MessageStatusForm({ message }: { message: Message }) {
  const [state, formAction, pending] = useActionState(setMessageStatusAction, null);
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={message.id} />
      <select name="status" defaultValue={message.status}>
        <option>New</option>
        <option>In review</option>
        <option>Resolved</option>
      </select>
      <button disabled={pending}>Save</button>
      {state?.ok === false && <p>{state.error.message}</p>}
    </form>
  );
}
```

## Add an admin command

1. Add a boundary validator in `src/server/admin/validation.ts` or reuse an existing domain validator.
2. Add the typed method to `AdminStore` in `src/server/admin/store.ts`.
3. Implement validation, before/after capture, and in-memory audit append in `SandboxAdminStore`.
4. Map the real migration columns and send `x-admin-actor` plus `x-request-id` on live mutations; the database trigger writes the audit row.
5. Add a thin guarded Server Action or refactor the existing API handler without changing its JSON contract.
6. Add focused tests for validation, sandbox persistence/audit, live mutation headers, trigger-backed audit reads, and failure behavior.

## Migration apply order

For current releases, follow [current release verification](DEPLOYMENT.md#current-release-verification), using the reviewed release's entire checked-in migration inventory and the intended project's history and catalog checks.

### Historical baseline (2026-09-28)

This non-exhaustive inventory and its applied-state notes are historical evidence, not current completion criteria:

1. `supabase/migrations/20260926000001_core.sql`
2. `supabase/migrations/20260926000002_rls.sql`
3. `supabase/migrations/20260926000003_site_settings_canonical.sql`
4. `supabase/migrations/20260926000004_site_settings_show_events.sql`
5. `supabase/migrations/20260927000001_site_settings_public_copy.sql`
6. `supabase/migrations/20260927000002_project_details_public.sql`
7. `supabase/migrations/20260927000003_project_card_meta_public.sql`
8. `supabase/migrations/20260928000001_explicit_table_grants.sql`
9. `supabase/migrations/20260928000002_admin_audit_log.sql`
10. `supabase/migrations/20260928000003_meeting_management_fields.sql`
11. `supabase/migrations/20260928000004_admin_audit_triggers.sql`
12. `supabase/migrations/20260928000005_admin_write_support.sql`

Migrations `20260928000001` through `20260928000003` are authored but **not applied**. The applied state of `20260928000004` is unknown. Migration `20260928000005` is authored but **not applied**. This task does not connect to a database or apply migrations.

## Prototype caveats (production-readiness lane D, 2026-09-28)

Honest status notes. Nothing below changes runtime behavior.

- **Sandbox is process memory.** `SandboxAdminStore` state lives in `globalThis.__fteAdminSandbox` and resets on process restart. Sandbox audit entries are in-memory test doubles, not tamper-evident records. Do not treat sandbox audit output as compliance evidence.
- **Live audit depends on unapplied migrations.** Trigger-backed audit rows require migrations `20260928000002` (audit table) and `20260928000004` (triggers) to be applied to the live database. Until an operator confirms the applied state, live audit logging cannot be relied on. See `docs/DEPLOYMENT.md` for the apply order and `docs/BACKUP-RECOVERY.md` for the pre-apply backup requirement.
- **Migration `20260928000005` is authored but unapplied.** Live write support for the admin store is code-complete but has no applied database backing; live mutations against a database without it will fail. Verify applied state with `supabase migration list` before promising live writes.
- **Single-instance throttle.** The write throttle in `guardMutation` (`src/server/admin/guard.ts`) is in-process memory. Under multi-instance or multi-replica deploys each instance keeps its own bucket, so rate limiting is best-effort, not a global guarantee. Deploy single-instance until a shared throttle lands, or accept the gap explicitly.
- **Prototype identity, September 2026.** The prototype used only a local administrator account. The current application supports hosted primary accounts and section-scoped officer accounts through application-managed sign-in. The local administrator fallback is for isolated sandbox use only. See the [current authentication guide](SECURITY.md#1-authentication-authn). This note does not verify the deployed configuration or establish a password-rotation or recovery policy.
- **September 28 backup baseline (historical).** No verified backup, restore drill, or agreed RPO/RTO was recorded at that checkpoint. See [Recovery evidence and remaining limits](DEPLOYMENT.md#5-recovery-evidence-and-remaining-limits) for the November 16 non-production rehearsal and [Required owner decisions](BACKUP-RECOVERY.md#required-owner-decisions) for the recurring schedule and RPO/RTO.
- **Audit headers are attribution, not authentication.** `x-admin-actor` and `x-request-id` are set by server-side mutation paths only (`src/server/admin/supabase-store.ts`); the trigger reads them as metadata. Never accept them from client input — the one exception is the caller-supplied `Idempotency-Key` header, which is normalized and echoed as `x-request-id` (see above) and must be treated as untrusted by the future idempotency ledger. Authentication is the session check in `guardMutation`, independent of these headers.
