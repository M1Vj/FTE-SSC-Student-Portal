from model import *


CHECKLIST = "docs/ADMIN-CHECKLIST.md"
ADMIN_PROJECTS_API = "app/api/admin/projects/route.ts"
SITE_SETTINGS_API = "app/api/admin/site-settings/route.ts"
MESSAGE_ACTION = "src/server/admin/actions/messages.ts"
ACCESS_ACTIONS = "app/(site)/(public)/access/actions.ts"
AUTH_MODULE = "src/lib/auth/local-auth.ts"
ADMIN_SESSION = "src/lib/auth/require-admin.ts"
ADMIN_GUARD = "src/server/admin/guard.ts"
ADMIN_ACTOR = "src/server/admin/actor.ts"
API_INPUT = "src/lib/auth/api-input.ts"
ADMIN_STORE = "src/server/admin/store.ts"
STORE_DISPATCH = "src/server/admin/get-store.ts"
SANDBOX_STORE = "src/server/admin/sandbox-store.ts"
SUPABASE_STORE = "src/server/admin/supabase-store.ts"
STORE_RESULT = "src/server/admin/result.ts"
STORE_VALIDATION = "src/server/admin/validation.ts"
ADMIN_READER = "src/server/admin/reader.ts"
FIXTURE_REPO = "src/domain/repository.ts"
FIXTURES = "src/domain/fixture.ts"
SETTINGS_DOMAIN = "src/domain/site-settings.ts"
BOARD_READER = "src/domain/supabase-board-repository.ts"
SUPABASE_ENV = "src/lib/supabase/env.ts"
SUPABASE_CLIENT = "src/lib/supabase/server.ts"
SERVICE_ROLE = "src/lib/supabase/service-role.ts"
MIGRATIONS_DIR = "supabase/migrations"
GRANTS_MIGRATION = "supabase/migrations/20260928000001_explicit_table_grants.sql"
AUDIT_MIGRATION = "supabase/migrations/20260928000002_admin_audit_log.sql"
MEETINGS_MIGRATION = "supabase/migrations/20260928000003_meeting_management_fields.sql"
AUDIT_TRIGGERS_MIGRATION = "supabase/migrations/20260928000004_admin_audit_triggers.sql"
ADMIN_WRITE_MIGRATION = "supabase/migrations/20260928000005_admin_write_support.sql"
PROJECT_ACTIONS = "src/server/admin/actions/projects.ts"
TERMS_DOMAIN = "src/domain/terms.ts"
PERMISSIONS_MODULE = "src/server/admin/permissions.ts"
HISTORY_MODULE = "src/server/admin/history.ts"
TERM_ACTIONS = "src/server/admin/actions/terms.ts"
ADMIN_SETTINGS_ACTIONS = "src/server/admin/actions/admin-settings.ts"
CORRECTION_ACTIONS = "src/server/admin/actions/corrections.ts"
HISTORY_ACTIONS = "src/server/admin/actions/history.ts"
TERM_MIGRATION = "supabase/migrations/20260929000001_term_current_opening.sql"
SETTINGS_MIGRATION = "supabase/migrations/20260929000002_admin_settings.sql"
REASON_MIGRATION = "supabase/migrations/20260929000003_audit_reason.sql"
ACCOUNTS_MIGRATION = "supabase/migrations/20260929000004_admin_accounts.sql"
EMAIL_MIGRATION = "supabase/migrations/20260929000005_admin_email.sql"
SENDER_MIGRATION = "supabase/migrations/20260929000006_messages_sender_email.sql"
OFFICER_SESSION = "src/lib/auth/officer-session.ts"
OFFICER_ACCOUNTS = "src/server/admin/admin-accounts.ts"
ACCOUNT_CRYPTO = "src/server/admin/account-crypto.ts"
ADMIN_ACCOUNTS = "src/server/admin/admin-accounts.ts"
ACCESS_MANAGE_ACTIONS = "src/server/admin/actions/access.ts"
EMAIL_MODULE = "src/server/admin/email.ts"
EMAIL_ACTIONS = "src/server/admin/actions/email.ts"
FEEDBACK_MODULE = "src/server/admin/feedback.ts"
FEEDBACK_CONTACTS = "src/server/admin/feedback-contacts.ts"
FEEDBACK_ROUTE = "app/api/feedback/route.ts"
SETUP_PAGE = "app/(site)/(public)/access/setup/page.tsx"
SETUP_FORM = "src/components/public/access-setup-form.tsx"
FINANCE_MODULE = "src/server/admin/finance.ts"
DASHBOARD_MODULE = "src/server/admin/dashboard.ts"
DELETE_POLICY = "src/server/admin/delete-policy.ts"
EMAIL_TEST_MIGRATION = "supabase/migrations/20260929000007_admin_email_test_status.sql"
DAL3C_TESTS = "tests/admin-dal3c.test.ts"
EXPENSE_ACTIONS = "src/server/admin/actions/expenses.ts"
RECORD_ACTIONS = "src/server/admin/actions/records.ts"
MEETING_ACTIONS = "src/server/admin/actions/meetings.ts"
OFFICER_ACTIONS = "src/server/admin/actions/officers.ts"


def _source(path: str) -> str:
    return path


def _feature(
    id: str,
    label: str,
    does: str,
    rev: Mark,
    fix: Mark,
    easy: Mark,
    ver: Mark,
    notes: list[str] | None = None,
    *,
    source: str | None = None,
) -> Element:
    return Element(
        id=id,
        kind=Kind.FEATURE,
        label=label,
        does=does,
        status=Status(rev, fix, easy, ver),
        source=source or _source(CHECKLIST),
        notes=notes or [],
    )


def _resource(id: str, label: str, does: str, source: str, *, notes: list[str] | None = None) -> Element:
    return Element(
        id=id,
        kind=Kind.LIST_ITEM,
        label=label,
        does=does,
        source=source,
        notes=notes or [],
    )


PAGE = Page(
    id="X",
    title="Admin implementation map",
    route="Behind the scenes",
    file=CHECKLIST,
    purpose="Find the routes, sign-in, data stores, migrations, and checks that support the admin workspace.",
    notes=[
        "This map records source paths and current code contracts; it does not confirm deployment or migration application state.",
        "Only source and test files were inspected for this page. No credentials or environment values were read, and no screenshots were interpreted.",
    ],
    children=[
        Region(
            id="X-R1",
            title="Admin APIs and server actions",
            does="Maps the current admin write endpoints and the message status server action.",
            source=_source(ADMIN_PROJECTS_API),
            children=[
                _resource(
                    "X-191",
                    "documentScope",
                    "Rechecks the term after finding a project or meeting and rejects a changed project address. Public downloads recheck publication. Unpublish blocks fresh portal requests. Existing signed links can remain usable for 90 seconds from issue. Downloaded copies remain.",
                    "src/server/admin/document-uploads.ts",
                ),
                _resource(
                    "X-193",
                    "Document link lifetime",
                    "Signs an eligible download for 90 seconds and rechecks publication before issuing it. Withdrawal blocks new requests while earlier signed links can remain usable until they expire.",
                    "src/server/admin/document-storage.ts",
                ),
                _feature(
                    "X-01",
                    "Admin code split into per-page modules",
                    "Tracks the split of admin routes and page modules.",
                    Mark.DONE,
                    Mark.DONE,
                    Mark.NA,
                    Mark.DONE,
                    ["5a32a65."],
                    source=_source(CHECKLIST),
                ),
                Element(
                    id="X-101",
                    kind=Kind.LIST,
                    label="Admin HTTP route inventory",
                    does="Covers admin endpoints including projects (PATCH), documents (GET/POST), site-settings (GET/PUT), media (POST), settings/smtp (GET/POST), settings/roster (POST), payments/* (route, proof, upgrade), event-attendance/* (route, excuses, scanner), clearance/setup (POST), clearance/desk (POST), and clearance/print (POST), alongside public API routes such as POST /api/feedback. The retired clearance/setup/offices endpoint is gone.",
                    source=_source(ADMIN_PROJECTS_API),
                    options=[
                        "PATCH /api/admin/projects",
                        "GET, POST /api/admin/documents",
                        "GET, PUT /api/admin/site-settings",
                        "POST /api/admin/media",
                        "GET, POST /api/admin/settings/smtp",
                        "POST /api/admin/settings/roster",
                        "GET, POST /api/admin/payments (+ /proof GET, /upgrade GET/POST)",
                        "GET, POST /api/admin/event-attendance (+ /excuses, /scanner)",
                        "POST /api/admin/clearance/setup",
                        "POST /api/admin/clearance/desk",
                        "POST /api/admin/clearance/print",
                    ],
                    notes=[
                        "Officers, messages, records, expenses, meetings, terms, and account access continue using guarded Next.js server actions rather than app/api/admin HTTP routes.",
                        "POST /api/admin/clearance/setup rejects retired *_roster actions with HTTP 400; student roster operations live exclusively at POST /api/admin/settings/roster.",
                        "The Student roster page and the Settings Email (SMTP) tab use the existing Settings HTTP endpoints. Officer account management uses guarded server actions; selecting the Clearance section enables desk, sign-off and setup without a separate clearance access grant, and term rollover clears that section for departing officers. Environment-only super administrators cannot open operational Clearance; the direct page explains that a hosted officer or primary administrator account is required.",
                        "The clearance_office_administration function was removed, including its execute grants. Historical office assignment and grant tables remain for audit. The migration deactivates every active legacy Clearance grant. The old setup URL remains as a compatibility redirect.",
                    ],
                ),
                _resource(
                    "X-102",
                    "Project visibility PATCH",
                    "Checks a guarded admin mutation, reads a bounded JSON body, strips and forwards an optional reason in MutationCtx (hiding public details needs at least 10 characters in the store), validates project visibility, and delegates to AdminStore; live mode returns saved project visibility and sandbox mode returns preview=true.",
                    ADMIN_PROJECTS_API,
                    notes=["Reason forwarding added in DAL3b; covered by tests/api-admin-errors.test.ts."],
                ),
                _resource(
                    "X-103",
                    "Site settings GET and PUT",
                    "GET requires an admin session and reads site settings. PUT guards and validates the request, calls AdminStore, then reports either a live save or a sandbox preview.",
                    SITE_SETTINGS_API,
                    notes=["The Settings form calls saveSiteSettingsAction in app/(admin)/admin/settings/actions.ts. The PUT endpoint is a separate interface."],
                ),
                _resource(
                    "X-104",
                    "Message status server action",
                    "Validates a message ID and status, guards the mutation, calls AdminStore.setMessageStatus, and revalidates /admin/messages and /admin on success.",
                    MESSAGE_ACTION,
                    notes=["message-detail.tsx calls setMessageStatusAction; the result uses the configured sandbox or live admin store."],
                ),
                _resource(
                    "X-105",
                    "Officer create and edit actions",
                    "The Officers page reads through adminReader.for(access). The form calls createOfficerAction with a creation key or updateOfficerAction with the saved version. Both actions check permission and use the configured admin store. A test save stays in the sandbox.",
                    "app/(admin)/admin/officers/page.tsx",
                    notes=["See src/components/admin/officers/officer-editor-form.tsx for form submission and src/server/admin/actions/officers.ts for the writes."],
                ),
            ],
        ),
        Region(
            id="X-R2",
            title="Authentication and request guard",
            does="Documents sign-in, session checks, origin checks, mutation throttling, actor identity, and bounded request parsing.",
            source=_source(ACCESS_ACTIONS),
            children=[
                _resource(
                    "X-106",
                    "Access login and logout server actions",
                    "Checks request origin and sign-in limits, verifies the account and sets the session cookie. If sign-out clears local cookies but cannot confirm that other sessions ended, /access?signout=partial asks the officer to sign in and sign out again or contact a council admin.",
                    ACCESS_ACTIONS,
                ),
                _resource(
                    "X-107",
                    "Local admin account and session implementation",
                    "Validates configured account shapes; verifies credentials with scrypt and timing-safe comparison; signs sessions; checks expiry, origin binding, and per-process login/write throttles.",
                    AUTH_MODULE,
                    notes=["Session lifetime is one hour with a 30-minute idle window for version-2 account sessions."],
                ),
                _resource(
                    "X-108",
                    "Page session guard",
                    "Checks the account session and request host; redirects unauthenticated page requests to /access.",
                    ADMIN_SESSION,
                ),
                _resource(
                    "X-109",
                    "Mutation guard and actor context",
                    "Requires an admin actor (env super admin or officer session), checks same-origin, enforces the single namespace-to-section table with unknown namespaces failing closed, applies a namespaced write throttle, and returns actor and request ID context.",
                    ADMIN_GUARD,
                    notes=["Guard namespaces: admin-expenses, admin-records, admin-meetings, admin-messages, admin-projects, admin-officers map to their sections; admin-settings and site-settings require Settings. admin-terms and admin-access require a primary admin."],
                ),
                _resource(
                    "X-110",
                    "Bounded JSON reader",
                    "Rejects missing, malformed, or oversized JSON request bodies; default maximum is 65,536 bytes.",
                    API_INPUT,
                ),
            ],
        ),
        Region(
            id="X-R3",
            title="Admin data layer and repositories",
            does="Maps the shared store interface, sandbox and Supabase adapters, and fixture-backed page data.",
            source=_source(ADMIN_STORE),
            children=[
                _resource(
                    "X-111",
                    "AdminStore contract and result types",
                    "Defines message notes/status, public feedback submission, audit appends, project create/update/visibility, expense, record, meeting/attendance and officer commands, site settings, audit reads, terms, private admin settings, corrections, deletes, entity history, and typed live/sandbox results. MutationCtx carries an optional reason saved on sandbox audit entries and sent as x-admin-reason-b64 to Supabase.",
                    ADMIN_STORE,
                    notes=["HistoryKind includes account for the officer-access ledger."],
                ),
                _resource(
                    "X-112",
                    "Store mode selection",
                    "getAdminStore() returns SupabaseAdminStore when Supabase configuration and the service-role key are present; otherwise it returns SandboxAdminStore only when the explicit sandbox gate permits it (NODE_ENV=test, or NODE_ENV=development with FTE_DATA_MODE=sandbox and no Supabase configuration), and fails closed by throwing database unavailable on missing or partial configuration.",
                    STORE_DISPATCH,
                ),
                _resource(
                    "X-113",
                    "Sandbox admin store",
                    "Seeds cloned messages, projects, expenses, records, meetings, officers, settings, and audit state in process memory; command writes update this sandbox state and append before/after audit entries.",
                    SANDBOX_STORE,
                    notes=["Process-memory sandbox data is not the live site database."],
                ),
                _resource(
                    "X-114",
                    "Supabase admin store",
                    "Uses server-side service-role REST requests for projects, expenses, records, meetings, attendance, officers, messages, settings and audit reads; mutation requests include actor and request IDs for the database audit triggers.",
                    SUPABASE_STORE,
                ),
                _resource(
                    "X-115",
                    "Admin reader",
                    "Exposes messages, projects with merged detail data, expenses and funds, records, meetings with derived status and attendance, officers with attendance counts, settings, and audit reads.",
                    ADMIN_READER,
                ),
                _resource(
                    "X-116",
                    "Fixture repository and page data",
                    "The fixture repository supplies sample data. Officers and Messages read through the access-scoped admin reader. The Officers page requests meetings only with Meetings access.",
                    FIXTURE_REPO,
                    notes=["src/domain/supabase-board-repository.ts selects live, sandbox or unavailable public data. A live read failure does not authorize a fallback to sample records."],
                ),
                Element(
                    id="X-07",
                    kind=Kind.FEATURE,
                    label="Project admin commands",
                    does="Validates project create and partial update input, generates sequential IDs using current-year lookup and unique slugs scoped to the current term, validates SDGs, atomically merges live detail JSON, and records guarded sandbox or trigger-backed live writes.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=PROJECT_ACTIONS,
                    notes=["Includes slug and ID generation plus SDG validation. Live ID lookup is limited to the current year; slug collision checks follow the database's current-term uniqueness."],
                    evidence=["tests/admin-dal-commands.test.ts", PROJECT_ACTIONS, "src/server/admin/sandbox-store.ts", SUPABASE_STORE],
                    commit="",
                ),
                Element(
                    id="X-08",
                    kind=Kind.FEATURE,
                    label="Expense and funds commands",
                    does="Creates and edits Approved expenses, publishes or voids entries, parses peso values at the action boundary, and excludes voided entries from funds spent totals.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=EXPENSE_ACTIONS,
                    notes=["Ordinary edits are limited to Approved expenses. When enabled, Correct… allows a reviewed correction to a Published expense. Voiding requires a 10–200 character reason. Check the current term’s opening funds."],
                    evidence=["tests/admin-dal-commands.test.ts", EXPENSE_ACTIONS, "src/server/admin/reader.ts", SUPABASE_STORE],
                    commit="",
                ),
                Element(
                    id="X-09",
                    kind=Kind.FEATURE,
                    label="Official record commands",
                    does="Creates Draft records, edits record metadata, and enforces the allowed status transition graph.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=RECORD_ACTIONS,
                    notes=["File bytes are not uploaded; filePath is optional metadata."],
                    evidence=["tests/admin-dal-commands.test.ts", RECORD_ACTIONS, "src/server/admin/sandbox-store.ts", SUPABASE_STORE],
                    commit="",
                ),
                Element(
                    id="X-10",
                    kind=Kind.FEATURE,
                    label="Meeting and attendance commands",
                    does="Creates and updates meetings and derives Upcoming, Today or Held from the Manila date. Attendance saves cover explicitly marked active officers. The panel sends at most 100 changes per batch. Earlier batches can succeed before a later one fails.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=MEETING_ACTIONS,
                    notes=["Unmarked officers display as Not recorded; inactive officers are not attendance options. A saved live change with an unreadable representation or failed roster refresh is marked mutationApplied and revalidated."],
                    evidence=["tests/admin-dal-commands.test.ts", MEETING_ACTIONS, "src/server/admin/reader.ts", SUPABASE_STORE, "src/components/admin/meetings/meeting-attendance-panel.tsx", "src/components/admin/meetings/attendance-saves.ts"],
                    commit="",
                ),
                Element(
                    id="X-11",
                    kind=Kind.FEATURE,
                    label="Officer admin commands",
                    does="Creates and edits officers, retains their meeting history when deactivated, and excludes inactive officers from new attendance options.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=OFFICER_ACTIONS,
                    notes=["Email is optional and validated when provided."],
                    evidence=["tests/admin-dal-commands.test.ts", OFFICER_ACTIONS, "src/server/admin/sandbox-store.ts", SUPABASE_STORE],
                    commit="",
                ),
                Element(
                    id="X-12",
                    kind=Kind.FEATURE,
                    label="Internal message notes",
                    does="Adds validated internal notes through a guarded action, returns them in admin message reads, and appends them atomically in the trigger-audited live store.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=MESSAGE_ACTION,
                    notes=["Notes are internal and are not included in public messages. Live appends use the service-role-only admin_add_message_note RPC to avoid lost concurrent updates; it locks the message and rejects malformed stored note arrays before appending. Malformed arrays also make reads unavailable. Retries after an ambiguous network failure may append a duplicate because the RPC has no idempotency key."],
                    evidence=["tests/admin-dal-commands.test.ts", MESSAGE_ACTION, "src/server/admin/supabase-store.ts", ADMIN_WRITE_MIGRATION],
                    commit="",
                ),
                Element(
                    id="X-155",
                    kind=Kind.FEATURE,
                    label="Academic term commands",
                    does="Lists terms, resolves the current term from the stored flag with a date-rule fallback, creates terms with year and overlap checks, edits dates and opening funds, and swaps the current flag with an audit entry. Only super admins can change terms. Creation, editing, publication, setting the current term, archiving and restoring an archive use admin-terms. Moving a non-current term to Trash uses admin-hard-delete. The server also protects a term selected by today’s Manila date when no published term is marked current.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=TERMS_DOMAIN,
                    notes=["The sandbox seeds fixture terms with the fixture current term flagged. The finances opening comes from the current term. Term ids and slugs follow the fixture pattern. Covered by tests/admin-dal3c.test.ts (officer with settings is denied admin-terms)."],
                    evidence=["tests/admin-terms.test.ts", DAL3C_TESTS, TERM_ACTIONS, "src/server/admin/sandbox-store.ts", SUPABASE_STORE],
                    commit="",
                ),
                Element(
                    id="X-156",
                    kind=Kind.FEATURE,
                    label="Admin section permissions",
                    does="Primary admins have all sections. Officers receive their assigned sections. Page and action guards enforce access separately.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=PERMISSIONS_MODULE,
                    notes=["The shell uses the verified identity and sections. Clearance and roster data also require an authorized operator session and enabled scope."],
                    evidence=["src/server/admin/permissions.ts", "app/(admin)/admin/layout.tsx"],
                    commit="",
                ),
                Element(
                    id="X-157",
                    kind=Kind.FEATURE,
                    label="Correction and deletion commands",
                    does="Applies a correction patch, reason, and history event in one operation. Super admins can move supported items to Trash for 7 days. Officers with the relevant section use Request deletion on the item. Only super admins can open the Approvals queue.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=CORRECTION_ACTIONS,
                    notes=["Corrections are off by default. The shared deletion form requires the displayed name and a one-line reason of 10–500 characters for moves and requests. The approval decision checks the captured version, scope, and confirmation."],
                    evidence=[DAL3C_TESTS, "tests/admin-corrections.test.ts", CORRECTION_ACTIONS, "src/server/admin/actions/deletion-approvals.ts", "src/server/admin/actions/hard-delete.ts", "tests/deletion-approvals.test.ts"],
                    commit="",
                ),
                Element(
                    id="X-158",
                    kind=Kind.FEATURE,
                    label="Entity history",
                    does="Maps audit entries to the latest critical events per item, hides routine edits, and serves them through a read-only action that needs a session and section permission. listEntityHistoryPage returns newest-first pages of 10 with a before cursor and hasOlder; events carry actorDisplayName (Unknown admin fallback) and ISO time for Asia/Manila formatting; the settings kind records coalesced public-site text saves and current-term changes.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=HISTORY_MODULE,
                    notes=["Shows created, published, unpublished, status changes, voids, corrections, deletes and deactivations with the saved reason. Audit entries also carry the reason. Covered by tests/admin-dal3c.test.ts (23-event paging)."],
                    evidence=[DAL3C_TESTS, "tests/admin-history.test.ts", HISTORY_ACTIONS, "src/server/admin/history.ts"],
                    commit="",
                ),
                Element(
                    id="X-159",
                    kind=Kind.FEATURE,
                    label="Private admin settings and corrections switch",
                    does="Reads and saves the private admin settings row through a super-admin-only action; the corrections switch stays off by default.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=ADMIN_SETTINGS_ACTIONS,
                    notes=["The admin_settings table has no public policies and is service-role only. Sandbox defaults to corrections off."],
                    evidence=["tests/admin-corrections.test.ts", ADMIN_SETTINGS_ACTIONS, SETTINGS_MIGRATION],
                    commit="",
                ),
                Element(
                    id="X-166",
                    kind=Kind.FEATURE,
                    label="Correction conflicts and deletion versions",
                    does="Corrections and moves to Trash compare the expected version with the current item. An approval keeps its captured version and term when it runs the deletion.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=DELETE_POLICY,
                    notes=["Versions are per-item ISO stamps bumped on every write; the UI passes the rendered version back."],
                    evidence=[DAL3C_TESTS, DELETE_POLICY, SANDBOX_STORE],
                    commit="",
                ),
                Element(
                    id="X-167",
                    kind=Kind.FEATURE,
                    label="Term finance and public finance readers",
                    does="Internal spending includes Approved and Published expenses. Public Spent uses Published expenses in Automatic mode or the saved manual amount. Reconcile payments separately.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=FINANCE_MODULE,
                    notes=["Spent sums non-voided expenses (Approved counts); voided never counts; committed is disjoint from spent."],
                    evidence=[DAL3C_TESTS, FINANCE_MODULE, ADMIN_READER],
                    commit="",
                ),
                Element(
                    id="X-168",
                    kind=Kind.FEATURE,
                    label="Permission-filtered dashboard data",
                    does="The dashboard route checks section access for messages, review records, expenses, meetings, pending payments and event excuses. Activity is filtered by role across terms.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=DASHBOARD_MODULE,
                    notes=["Activity entries map to sections by action and entity type; unmapped entries are super-admin-only."],
                    evidence=[DAL3C_TESTS, DASHBOARD_MODULE],
                    commit="",
                ),
                Element(
                    id="X-169",
                    kind=Kind.FEATURE,
                    label="Access lifecycle states and invite expiry",
                    does="Disabled accounts are off. An enabled account with a valid setup link is invited. Links expire after 72 hours. Without a valid link, an enabled account is setup_required if it has no password or active if a password already exists. A duplicate invitation leaves the account unchanged.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=OFFICER_ACCOUNTS,
                    notes=["Officer email edits warn when a login account uses a different email."],
                    evidence=[DAL3C_TESTS, OFFICER_ACCOUNTS, EMAIL_MODULE],
                    commit="",
                ),
                Element(
                    id="X-170",
                    kind=Kind.FEATURE,
                    label="Email test status and saved-key removal",
                    does="Tracks not configured, configured but not tested, last test succeeded and last test failed with time and detail; test sends use saved values with an explicit recipient; removing the saved key needs confirmation.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=EMAIL_MODULE,
                    notes=["Test mode never calls the provider for tests, invites, replies or notifications."],
                    evidence=[DAL3C_TESTS, EMAIL_MODULE, EMAIL_ACTIONS, EMAIL_TEST_MIGRATION],
                    commit="",
                ),
                Element(
                    id="X-171",
                    kind=Kind.FEATURE,
                    label="Paged history with display names and settings events",
                    does="Lists the newest history first, 10 per page with a before cursor and an older-events flag; resolves actor display names with an Unknown admin fallback; records public-site text saves and current-term changes.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.NA, Mark.TODO),
                    source=HISTORY_MODULE,
                    notes=["Times stay ISO; the UI formats them in Asia/Manila."],
                    evidence=[DAL3C_TESTS, HISTORY_MODULE],
                    commit="",
                ),
                _resource(
                    "X-117",
                    "Canonical site settings contract",
                    "Defines the council ID, defaults, allowed sections, field limits, parsing, validation, and database row mapping.",
                    SETTINGS_DOMAIN,
                    notes=["Settings page values are constrained to the fte-ssc council contract."],
                ),
                _resource(
                    "X-118",
                    "Public site settings reader",
                    "Reads the public site_settings row through the anon REST client and falls back to built-in defaults when unavailable or invalid.",
                    BOARD_READER,
                ),
                _resource(
                    "X-119",
                    "Supabase credentials boundary",
                    "Separates public anon REST client setup from the server-only service-role key reader used for admin writes.",
                    SUPABASE_ENV,
                ),
            ],
        ),
        Region(
            id="X-R4",
            title="Database migrations and audit records",
            does="Tracks the listed 20260928 table grants, audit schema and triggers, and meeting-management fields.",
            source=_source(GRANTS_MIGRATION),
            children=[
                _feature(
                    "X-02",
                    "Database migrations 20260928000001–5",
                    "Tracks the admin-related database migrations for table grants, audit records, meeting fields and DAL-2 write support.",
                    Mark.PARTIAL,
                    Mark.TODO,
                    Mark.NA,
                    Mark.TODO,
                    ["00001–00003 are authored, not applied; 00004 application state is unknown; 00005 is authored, not applied."],
                    source=_source(CHECKLIST),
                ),
                _feature(
                    "X-03",
                    "Audit log of admin changes",
                    "Tracks the append-only admin audit table and its mutation writers.",
                    Mark.PARTIAL,
                    Mark.TODO,
                    Mark.NA,
                    Mark.TODO,
                    ["The database trigger audits DAL-1 and DAL-2 writes in the same transaction; migration application state remains separate from code state."],
                    source=_source(CHECKLIST),
                ),
                _resource(
                    "X-120",
                    "Explicit table grants",
                    "Revokes broad table privileges, leaves public read grants on selected tables, and grants server service_role DML; messages are not granted to anon or authenticated roles.",
                    GRANTS_MIGRATION,
                ),
                _resource(
                    "X-121",
                    "Append-only admin audit table",
                    "Creates admin_audit_log, enables row-level security, grants server service_role select/insert, and rejects update/delete operations.",
                    AUDIT_MIGRATION,
                ),
                _resource(
                    "X-122",
                    "Meeting fields and attendance table",
                    "Adds meeting title, time, location, type, agenda, and minutes path fields plus term-scoped meeting_attendance rows and service-role grants.",
                    MEETINGS_MIGRATION,
                ),
                _resource(
                    "X-123",
                    "Audit triggers",
                    "Adds triggers for covered admin tables; each trigger records actor, action, entity, before/after values, and request ID from PostgREST request headers.",
                    AUDIT_TRIGGERS_MIGRATION,
                ),
                _resource(
                    "X-141",
                    "DAL-2 write support migration",
                    "Dynamically replaces expense, record and attendance status checks; adds expense void metadata, officer active state and service-role-only RPCs for atomic project-detail merges, active attendance writes and internal note appends.",
                    ADMIN_WRITE_MIGRATION,
                    notes=["The source cannot confirm migration application. Check that public reads exclude voided expenses and inactive officers."],
                ),
                _resource(
                    "X-160",
                    "Term current-flag and opening-funds migration",
                    "Adds the current-term flag with one-current-per-council enforcement and the term opening funds column; backfills the flag from the date rule only when no term is flagged.",
                    TERM_MIGRATION,
                    notes=["Authored but not applied. The unique partial index keeps exactly one current term per council."],
                ),
                _resource(
                    "X-161",
                    "Private admin settings migration",
                    "Creates the service-role-only admin settings table holding the corrections switch.",
                    SETTINGS_MIGRATION,
                    notes=["Authored but not applied. No public policies; anon and authenticated roles have no grants."],
                ),
                _resource(
                    "X-162",
                    "Audit reason migration",
                    "Adds the audit reason column and teaches the audit trigger to decode the base64 reason header; adds the academic-terms audit trigger.",
                    REASON_MIGRATION,
                    notes=["Authored but not applied. The reason header is trimmed and stored as null when empty."],
                ),
                _resource(
                    "X-172",
                    "Officer accounts migration",
                    "Creates the service-role-only admin_accounts table for officer logins, setup token hashes and session epochs.",
                    ACCOUNTS_MIGRATION,
                    notes=["Authored but not applied."],
                ),
                _resource(
                    "X-173",
                    "Council email settings migration",
                    "Adds council email columns to admin_settings plus the encrypted provider-key vault in admin_secrets.",
                    EMAIL_MIGRATION,
                    notes=["Authored but not applied."],
                ),
                _resource(
                    "X-174",
                    "Message sender email migration",
                    "Adds the sender email column to messages for council replies.",
                    SENDER_MIGRATION,
                    notes=["Authored but not applied."],
                ),
                _resource(
                    "X-175",
                    "Email test-status migration (DAL3c #17)",
                    "Adds the email delivery test state, timestamp and detail columns to admin_settings.",
                    EMAIL_TEST_MIGRATION,
                    notes=["Authored but not applied. Service role only."],
                ),
            ],
        ),
        Region(
            id="X-R5",
            title="Checks and public visual lock",
            does="Maps the listed behavior, security, migration, end-to-end, and public-interface regression checks.",
            source=_source(CHECKLIST),
            children=[
                _feature(
                    "X-04",
                    "End-to-end tests run only against the safe sandbox",
                    "Tracks the sandbox boundary for authenticated admin review tests.",
                    Mark.DONE,
                    Mark.DONE,
                    Mark.NA,
                    Mark.DONE,
                    ["2deed40."],
                    source=_source(CHECKLIST),
                ),
                _feature(
                    "X-05",
                    "Per-page performance budget",
                    "Tracks the per-page performance budget requirement.",
                    Mark.TODO,
                    Mark.TODO,
                    Mark.NA,
                    Mark.TODO,
                    source=_source(CHECKLIST),
                ),
                _feature(
                    "X-06",
                    "Public site unchanged (pixel lock on 13 pages)",
                    "Tracks public-page visual regression coverage across the 13 public route templates.",
                    Mark.DONE,
                    Mark.NA,
                    Mark.NA,
                    Mark.PARTIAL,
                    ["Re-run after every wave."],
                    source=_source(CHECKLIST),
                ),
                _resource(
                    "X-124",
                    "Officer and message behavior checks",
                    "Covers unrecorded attendance, attendance counts, long names, empty directory states, message status-cycle behavior, empty states, date values, focus return, and error retry.",
                    "tests/admin-officers-page.test.ts",
                ),
                _resource(
                    "X-125",
                    "Auth and request security checks",
                    "Contains focused coverage for local authentication, request security, migration policies, and security boundaries.",
                    "tests/local-auth.test.ts",
                ),
                _resource(
                    "X-126",
                    "DAL commands and site-settings checks",
                    "Covers DAL-2 sandbox/live commands and actor/request headers, guarded action checks in tests/admin-dal-actions.test.ts, API behavior, validated setting writes, and settings round trips.",
                    "tests/admin-dal-commands.test.ts",
                ),
                _resource(
                    "X-127",
                    "Authenticated admin review E2E",
                    "Reviews authenticated admin routes at 1440px and 390px, captures screenshots, and checks page overflow; screenshot capture is disabled when the injected test credentials are unavailable.",
                    "tests/e2e/local-admin-review.spec.ts",
                ),
                Element(
                    id="X-128",
                    kind=Kind.LIST,
                    label="Public route templates in the 13-page lock",
                    does="Lists the public route templates named by the visual-lock checklist.",
                    source=_source("app/(site)/(public)/page.tsx"),
                    options=[
                        "/",
                        "/board-team",
                        "/contact",
                        "/events",
                        "/events/[slug]",
                        "/feedback",
                        "/funds",
                        "/privacy",
                        "/projects",
                        "/projects/[slug]",
                        "/records",
                        "/reports",
                        "/terms",
                    ],
                ),
                _resource(
                    "X-129",
                    "Public visual and theme checks",
                    "Provides reference-shell CSS assertions, theme parity coverage, and public experience route/viewports checks as existing non-regression sources.",
                    "docs/public-ui-design-contract.md",
                    notes=["This source inventory does not verify rendered pixel equality or execute a screenshot comparison."],
                ),
            ],
        ),
        Region(
            id="X-R6",
            title="Reusable admin UI modules",
            does="Documents shared UI component modules present under the admin component tree, including their direct or UI-barrel usage.",
            source="src/components/admin/admin-dismissible.tsx",
            notes=["The admin UI barrel is src/components/admin/ui/index.tsx; entries distinguish direct imports from use through that barrel."],
            children=[
                Element(
                    id="X-130",
                    kind=Kind.FEATURE,
                    label="Dismissible admin surface module",
                    does="Keeps a surface mounted through its exit transition, supports a keyed active item, and calls the close callback after unmounting.",
                    source="src/components/admin/admin-dismissible.tsx#AdminDismissible",
                    notes=["No current admin route or component imports useDismissible from this module."],
                ),
                Element(
                    id="X-131",
                    kind=Kind.FEATURE,
                    label="Interactive primitives module",
                    does="Exports keyboard-navigable tabs, a confirmation dialog, a sheet, and a toast button.",
                    source="src/components/admin/ui/interactive.tsx",
                    notes=["Re-exported from src/components/admin/ui/index.tsx and used by the /admin/ui-kit showcase."],
                ),
                Element(
                    id="X-132",
                    kind=Kind.FEATURE,
                    label="Button components module",
                    does="Exports Button, ButtonLink and IconButton. Button has five variants including danger-ghost, two sizes, a loading state and a full-width option.",
                    source="src/components/admin/ui/buttons.tsx",
                    notes=["Re-exported from src/components/admin/ui/index.tsx and used by admin routes and the /admin/ui-kit showcase."],
                ),
                Element(
                    id="X-133",
                    kind=Kind.FEATURE,
                    label="Shared display components module",
                    does="Exports page headers, cards, sections, stat displays, badges, a basic table, empty state, skeleton, preview banner, test notice, and error summary.",
                    source="src/components/admin/ui/core.tsx",
                    notes=["Re-exported from src/components/admin/ui/index.tsx and used by admin routes and the /admin/ui-kit showcase."],
                ),
                Element(
                    id="X-134",
                    kind=Kind.FEATURE,
                    label="Responsive data table module",
                    does="Defines a sortable desktop table and a mobile card-list renderer with optional row links and an empty state.",
                    source="src/components/admin/ui/data-table.tsx",
                    notes=["The UI kit uses DataTable for Sample projects. Records uses ScrollTable from src/components/admin/ui/scroll-table.tsx."],
                ),
                Element(
                    id="X-135",
                    kind=Kind.FEATURE,
                    label="Dialog and sheet module",
                    does="Defines native modal dialogs, sheets, and a confirmation dialog with cancel and confirm controls, backdrop closing, and focus restoration.",
                    source="src/components/admin/ui/dialogs.tsx",
                    notes=["Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, forms, and /admin/ui-kit showcase; imports Button and IconButton from ui/buttons.tsx."],
                ),
                Element(
                    id="X-136",
                    kind=Kind.FEATURE,
                    label="Unsaved changes link guard module",
                    does="Defines a link guard and a beforeunload prompt for navigation while edits are dirty.",
                    source="src/components/admin/ui/guarded-link.tsx",
                    notes=["Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, project editor, and /admin/ui-kit showcase."],
                ),
                Element(
                    id="X-137",
                    kind=Kind.FEATURE,
                    label="Toast wrapper module",
                    does="Defines the admin ToastProvider and useToast. The hook falls back to the shared toast hook outside the admin provider. Danger messages are alerts. Other messages use status.",
                    source="src/components/admin/ui/toast.tsx",
                    notes=["Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, forms, and /admin/ui-kit showcase; the shell also wraps it with the shared provider from src/components/ui/toast.tsx."],
                ),
                Element(
                    id="X-138",
                    kind=Kind.FEATURE,
                    label="Toolbar and pagination module",
                    does="Defines list search, filter chips, a responsive mobile filters sheet, result text, and pagination controls.",
                    source="src/components/admin/ui/toolbar.tsx",
                    notes=["This is the legacy toolbar. Records and the paged showcase list use PageToolbar, FilterMenu and PaginationBar."],
                ),
                Element(
                    id="X-139",
                    kind=Kind.FEATURE,
                    label="Field primitives module",
                    does="Exports labeled text, textarea, select, number, date, file, money, checkbox, switch, and radio fields with optional hints, errors, and character counts.",
                    source="src/components/admin/ui/fields.tsx",
                    notes=["Re-exported from src/components/admin/ui/index.tsx and used by admin forms and the /admin/ui-kit showcase."],
                ),
                Element(
                    id="X-140",
                    kind=Kind.FEATURE,
                    label="Form action controls module",
                    does="Defines cancel and submit controls, optional unsaved-change status, and confirmation before cancelling dirty form changes.",
                    source="src/components/admin/ui/form-actions.tsx",
                    notes=["Settings and the UI kit use FormActions. New project uses discardConfirmationView from this module."],
                ),
                Element(
                    id="X-CSV-IMPORT-GUIDE",
                    kind=Kind.BUTTON,
                    label="Download template",
                    does="Downloads the displayed header and two example rows for class cash and Student roster imports.",
                    saves=Saves.DOWNLOAD,
                    source="src/components/admin/shared/csv-import-guide.tsx",
                    evidence=["tests/e2e/csv-templates.spec.ts"],
                ),
                Element(
                    id="X-ROSTER-CSV-FALLBACK",
                    kind=Kind.FEATURE,
                    label="Paste or upload a CSV instead",
                    does="Opens the attendance and payable CSV fields with a copyable header, one example row, field rules, and a downloadable template.",
                    source="src/components/admin/shared/roster-csv-fallback.tsx",
                    evidence=["tests/e2e/csv-templates.spec.ts", "tests/e2e/roster-reuse.spec.ts"],
                ),
            ],
        ),
        Region(
            id="X-R7",
            title="Meetings route and retained modules",
            does="Maps the active Meetings route and lists shared-component source files retained from earlier admin UI work but not currently imported.",
            source="app/(admin)/admin/meetings/page.tsx",
            children=[
                _resource(
                    "X-142",
                    "(source) Meetings server route",
                    "Requires an admin session, reads meetings and attendance options, derives the current Manila date, and mounts the Meetings page client.",
                    "app/(admin)/admin/meetings/page.tsx",
                    notes=["The page-specific data loader and error state are also mapped in the Meetings page."],
                ),
                _resource(
                    "X-145",
                    "(source module) Admin drawer",
                    "Wraps the shared responsive dialog with admin drawer styling and an optional footer.",
                    "src/components/admin/shared/drawer.tsx",
                    notes=["No current admin component imports this module."],
                ),
            ],
        ),
        Region(
            id="X-R8",
            title="Officer access, email, and public feedback",
            does="Maps the DAL3b officer accounts, per-section permissions, council email, and real feedback submission.",
            source=_source(ADMIN_ACCOUNTS),
            children=[
                _resource(
                    "X-147",
                    "Officer session tokens and cookie policy",
                    "Signs and verifies officer sessions carrying account id and session epoch under the shared session secret; the cookie name follows the primary env account policy (Secure __Host- on HTTPS, plain only for loopback dev), and sign-in, setup, and logout set and clear the same name.",
                    OFFICER_SESSION,
                    notes=["Covered by tests/admin-dal3c.test.ts (B1 cookie names, B3 setup clearing)."],
                ),
                _resource(
                    "X-148",
                    "Officer account store and access lifecycle",
                    "Invites, re-invites, updates access, completes password setup, and verifies officer credentials with scrypt and per-email lockout. Duplicate invites leave the account unchanged. Use Regenerate setup link to replace a setup link. You cannot turn off your own access. Turning off another account requires a reason and clears its setup link. If another admin saves new sections while you turn access off, the server can retry the revocation alone and keep the newer sections. Review them before restoring access. Invitation delivery reports sent, failed, not_configured or test_mode.",
                    ADMIN_ACCOUNTS,
                    notes=["Covered by tests/admin-officer-access.test.ts, tests/admin-officer-guard.test.ts, and tests/admin-dal3c.test.ts (#16 lifecycle)."],
                ),
                _resource(
                    "X-149",
                    "Access management and setup actions",
                    "Super-admin-only invite, access update, and re-invite actions plus the rate-limited public password-setup completion.",
                    ACCESS_MANAGE_ACTIONS,
                ),
                _resource(
                    "X-150",
                    "Password setup page and form",
                    "Serves /access/setup with password fields reusing the sign-in card, or the expired-link message for bad tokens.",
                    SETUP_PAGE,
                    notes=["Covered by tests/e2e/admin-access-setup.spec.ts."],
                ),
                _resource(
                    "X-151",
                    "Council email settings, test status, and outbox",
                    "Separate from payment receipt SMTP. Stores council email settings and the encrypted provider key, tracks the delivery test status (not_configured, configured_untested, test_succeeded, test_failed with time and detail), sends test mail through saved settings to an explicit recipient, removes the saved key only with confirmation, sends through Resend, and records sandbox mail in memory. Sandbox and test mode never call the provider.",
                    EMAIL_MODULE,
                    notes=["Covered by tests/admin-email-settings.test.ts and tests/admin-dal3c.test.ts (#17)."],
                ),
                _resource(
                    "X-152",
                    "Email management, test, key-removal, and reply actions",
                    "Super-admin-only settings save, saved-settings test send to an explicit recipient, key removal with confirmation, and message reply actions with reply history entries.",
                    EMAIL_ACTIONS,
                ),
                _resource(
                    "X-192",
                    "getMessageContact",
                    "Only super admins with Messages access can retrieve a validated reply address for one message. The inbox can distinguish an unavailable lookup from an anonymous sender without exposing upstream errors.",
                    "src/server/admin/message-contacts.ts",
                ),
                _resource(
                    "X-153",
                    "Public feedback submission",
                    "Validates public feedback with a honeypot and per-address throttles, stores it as New, and notifies the council.",
                    FEEDBACK_ROUTE,
                    notes=["Covered by tests/api-feedback.test.ts. The public dialog keeps one request pending across close/reopen, preserves a newer edited draft when an earlier request completes, and reports sent versus unconfirmed status without automatic retry. Client lifecycle coverage is in tests/feedback-double-submit.test.ts and tests/feedback-mounted-lifecycle.test.ts; native-browser acceptance is separate."],
                ),
                _resource(
                    "X-190",
                    "Admin input validation",
                    "Parses inputs for projects, expenses, records, meetings, officers, messages and settings. Other workflows have their own validators.",
                    STORE_VALIDATION,
                ),
                _resource(
                    "X-154",
                    "DAL3b migrations",
                    "Adds admin accounts, council email settings and secrets, and the message sender email column with service-role-only access.",
                    ACCOUNTS_MIGRATION,
                ),
            ],
        ),
    ],
)
