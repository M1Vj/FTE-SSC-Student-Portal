from model import Element, Kind, Page, Saves

VIEW = "src/components/admin/event-attendance/event-attendance-admin.tsx"
ROUTE = "app/(admin)/admin/event-attendance/page.tsx"
PAGE = Page(
    id="ATT", title="Event attendance", route="/admin/event-attendance", file=ROUTE,
    purpose="Run student event check-ins and review attendance privately.",
    notes=[
        "Uses the independent Event attendance permission; officer meeting attendance stays separate.",
    "Open registrations can appear in Student services and associated public event pages. Links stay noindex; draft links return not found.",
        "Registration issues a private QR pass, never attendance. Officer scans record attendance.",
        "Optional PIN self check-in is lower assurance and off by default.",
        "Prepared identities expire 24 hours after the last session; unresolved attempts remain for reconciliation. Sync batches contain at most 50.",
        "Rosters, exports and attendance records require administrator access.",
        "Required roster filters and approved excuses determine absence reports and configurable fines exports. No payment is collected; migrations remain unapplied.",
    ],
    children=[
        Element(id="ATT-101", kind=Kind.FEATURE, label="EventAttendancePage", does="Guards the new page with the independent Event attendance permission.", source=ROUTE),
        Element(id="ATT-102", kind=Kind.BUTTON, label="New attendance event", does="Edits draft/open/closed events, required fields, sessions and an optional roster from the student roster or CSV. The CSV accepts the student roster download and its heading names.", source=VIEW, saves=Saves.ON_SCREEN_ONLY),
        Element(id="ATT-settings-roster", kind=Kind.BUTTON, label="Use student roster", does="Previews changes to the event roster, with program and year, and lists IDs skipped for names over 120 characters. A student with no program or year in the student roster keeps the one already in this list. IDs match with or without dashes. Applying fills the editor until Save event is used.", source="src/components/admin/shared/settings-roster-choice.tsx", saves=Saves.ON_SCREEN_ONLY, evidence=["src/server/admin/actions/attendance-settings-roster.ts", "tests/e2e/roster-reuse.spec.ts"]),
        Element(id="ATT-103", kind=Kind.BUTTON, label="Save event", does="Creates or saves a versioned event configuration.", source=VIEW, saves=Saves.SAVES_TO_SITE, evidence=["app/api/admin/event-attendance/route.ts"]),
        Element(id="ATT-104", kind=Kind.BUTTON, label="Display PIN", does="Shows the current session PIN in a projector-friendly view.", source=VIEW),
        Element(id="ATT-105", kind=Kind.LINK, label="Open officer scanner", does="Opens the dedicated camera scanner and typed exception desk.", source=VIEW),
        Element(id="ATT-905", kind=Kind.FEATURE, label="readOfflineScope", does="Reads the officer's event snapshot and queued attempts together. A replay check also reads the recorded marker for the session and registration because a missing queue entry alone cannot confirm attendance.", source="src/components/admin/event-attendance/offline-store.ts"),
        Element(id="ATT-106", kind=Kind.BUTTON, label="Student summary", does="Lists each student's attendance across all sessions.", source=VIEW),
        Element(id="ATT-107", kind=Kind.BUTTON, label="Manual correction", does="Adds or removes attendance with an audited reason.", source=VIEW, saves=Saves.SAVES_TO_SITE, evidence=["app/api/admin/event-attendance/route.ts"]),
        Element(id="ATT-108", kind=Kind.LINK, label="Download CSV", does="Exports attendance and roster absentees with spreadsheet-safe cells.", source=VIEW, saves=Saves.DOWNLOAD),
        Element(id="ATT-109", kind=Kind.FEATURE, label="ScannerPage", does="Requires Event attendance permission and binds the scanner to the signed-in account.", source="app/(admin)/admin/event-attendance/[code]/scan/page.tsx"),
        Element(id="ATT-904", kind=Kind.FEATURE, label="EVENT_STATUS_LABELS", does="Names the Draft, Open and Closed event statuses the same way in the list, event page and event form.", source="src/components/admin/event-attendance/event-status-labels.ts"),
        Element(id="ATT-902", kind=Kind.FEATURE, label=".ea-connectivity", does="Differentiates online and offline scanner status in light and dark themes. Camera retry stays in the page flow when access is denied.", source="styles/admin-event-attendance.css"),
        Element(id="ATT-111", kind=Kind.FEATURE, label="Approved attendance privacy notice", does="Configures approved controller/contact, purposes, retention, recipients and processing basis before opening.", source="src/components/admin/event-attendance/privacy-editor.tsx"),
        Element(id="ATT-110", kind=Kind.BUTTON, label="Start camera", does="Starts one rear camera and shows identity and immediate attendance with ten-second undo. The active phone preview leaves room for the result card below the scanner controls.", source="src/components/admin/event-attendance/event-scanner.tsx", saves=Saves.SAVES_TO_SITE, evidence=["app/api/admin/event-attendance/scanner/route.ts"]),
        Element(id="ATT-903", kind=Kind.BUTTON, label="Retry camera", does="Retries camera access after a refusal. The scanner points to the browser site controls to allow camera access.", source="src/components/admin/event-attendance/event-scanner.tsx", saves=Saves.ON_SCREEN_ONLY),
        Element(id="ATT-121", kind=Kind.FEATURE, label="AttendanceUpgradePage", does="Guards the excuses, rules, fines and devices tabs with Event attendance permission.", source="app/(admin)/admin/event-attendance/[code]/upgrade/page.tsx"),
        Element(id="ATT-112", kind=Kind.BUTTON, label="Save policy", does="Saves required-roster filters, policy authority, deadline, attachment retention and fine amounts in integer centavos.", source="src/components/admin/event-attendance/required-attendees.tsx", saves=Saves.SAVES_TO_SITE, evidence=["app/api/admin/event-attendance/route.ts"]),
        Element(id="ATT-113", kind=Kind.BUTTON, label="Approve excuse", does="Audits excuse and one-time appeal decisions; rejections need a reason; warns when the original decider resolves the appeal.", source="src/components/admin/event-attendance/excuse-detail.tsx", saves=Saves.SAVES_TO_SITE, evidence=["app/api/admin/event-attendance/excuses/route.ts"]),
        Element(id="ATT-114", kind=Kind.LINK, label="Download fines CSV", does="Exports formula-safe required-student fines with provisional/final status and generation time.", source="src/components/admin/event-attendance/fines-tab.tsx", saves=Saves.DOWNLOAD),
        Element(id="ATT-122", kind=Kind.BUTTON, label="Review next", does="Opens the oldest excuse needing a decision in the current view and advances after each decision or skip.", source="src/components/admin/event-attendance/excuses-tab.tsx"),
        Element(id="ATT-123", kind=Kind.BUTTON, label="Remove expired files", does="Removes excuse attachments past the retention period; decisions and history stay.", source="src/components/admin/event-attendance/attendance-upgrade.tsx", saves=Saves.SAVES_TO_SITE, evidence=["app/api/admin/event-attendance/excuses/route.ts"]),
        Element(id="ATT-901", kind=Kind.NOTICE, label="Captured locally.", does="Distinguishes a local scan capture from pending and reconciliation totals; it does not promise a later upload.", source="src/components/admin/event-attendance/event-scanner.tsx"),
    ],
)
