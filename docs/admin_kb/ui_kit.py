"""Admin UI kit showcase (dev only): every shared v2 component in one place."""

from model import *

KIT_SOURCE = "src/components/admin/ui/kit-showcase.tsx"
KIT_PAGE = "app/(admin)/admin/ui-kit/page.tsx"
KIT_SPEC = "tests/e2e/admin-kit.spec.ts"
SHELL_KIT_SPEC = "tests/e2e/admin-shell-kit.spec.ts"
UNIT_SPEC = "tests/admin-kit-v2.test.ts"
TOOLBAR_SOURCE = "src/components/admin/ui/page-toolbar.tsx"
FILTER_SOURCE = "src/components/admin/ui/filter-menu.tsx"
SORT_SOURCE = "src/components/admin/ui/sort-menu.tsx"
POPOVER_SOURCE = "src/components/admin/ui/popover.tsx"
SURFACE_SOURCE = "src/components/admin/ui/surface.tsx"
TABLE_SOURCE = "src/components/admin/ui/scroll-table.tsx"
PAGINATION_SOURCE = "src/components/admin/ui/pagination-bar.tsx"
DIALOGS_SOURCE = "src/components/admin/ui/dialogs.tsx"
REASON_SOURCE = "src/components/admin/ui/reason-dialog.tsx"
HISTORY_SOURCE = "src/components/admin/ui/history.tsx"
FIGURES_SOURCE = "src/components/admin/ui/key-figures.tsx"
HELP_SOURCE = "src/components/admin/help/help-tip.tsx"
TOUR_SOURCE = "src/components/admin/help/tour.tsx"
CORE_SOURCE = "src/components/admin/ui/core.tsx"
BUTTONS_SOURCE = "src/components/admin/ui/buttons.tsx"
TOOLBAR_LEGACY_SOURCE = "src/components/admin/ui/toolbar.tsx"
GUARD_SOURCE = "src/components/admin/ui/guarded-link.tsx"
IDENTITY_SOURCE = "src/components/admin/ui/admin-identity.tsx"
CORRECTION_SOURCE = "src/components/admin/ui/correction.tsx"
FORM_GRID_SOURCE = "src/components/admin/ui/form-grid.tsx"
STATES_SOURCE = "src/components/admin/ui/states.tsx"


def _el(
    id: str,
    kind: Kind,
    label: str,
    does: str,
    source: str,
    *,
    saves: Saves = Saves.NONE,
    options: list[str] | None = None,
    notes: list[str] | None = None,
    evidence: list[str] | None = None,
) -> Element:
    return Element(
        id=id,
        kind=kind,
        label=label,
        does=does,
        saves=saves,
        status=Status(),
        source=source,
        options=[] if options is None else options,
        notes=[] if notes is None else notes,
        evidence=[] if evidence is None else evidence,
    )


PAGE = Page(
    id="K",
    title="UI kit",
    route="/admin/ui-kit",
    file=KIT_PAGE,
    purpose="Preview shared controls in development with Dashboard access. Production returns Page not found.",
    notes=[
        "The roster and clearance harnesses require Dashboard access and the non-production E2E sandbox. Production returns notFound().",
    ],
    children=[
        Region(
            id="K-R8", title="Student roster sandbox", source=KIT_PAGE,
            does="Open /admin/ui-kit?rosterHarness=1 to try the roster with 240 invented students. Add sample=5000 or sample=empty to change the size, or readOnly=1 to hide edits.",
            children=[
                _el("K-801", Kind.FEATURE, "RosterHarness", "Runs the sample directory in memory. Reload resets changes. Use fictional details only. A practice save cannot confirm a live change.", "src/components/admin/settings/roster/harness.tsx", saves=Saves.ON_SCREEN_ONLY, evidence=["tests/e2e/admin-settings-roster.spec.ts"]),
                _el("K-802", Kind.FEATURE, "StudentRosterSection", "The transport=http option mounts the connected client for browser tests that intercept roster requests.", KIT_PAGE, evidence=["tests/e2e/admin-settings-roster.spec.ts"]),
            ],
        ),
        Region(
            id="K-R9", title="Clearance sandbox harness", source=KIT_PAGE,
            does="Open /admin/ui-kit?clearanceHarness=setup|desk|print (with caseId=<uuid> for print) in the non-production E2E sandbox with Dashboard access. Production and non-sandbox dev return notFound(). Only Playwright tests with route interception are isolated mocks; manual navigation sends requests to the configured /api/admin/clearance/* endpoints.",
            children=[
                _el("K-803", Kind.FEATURE, "ClearanceHarness", "Mounts real connected ClearanceOperatorSetup, InstalledClearanceDesk, or InstalledClearancePrint components. Browser tests intercept /api/admin/clearance/* for mock coverage; manual navigation without interception calls configured clearance endpoints (returning 503 when disconnected, or reaching CLEARANCE_OPERATOR_DATABASE_URL / CLEARANCE_OFFICER_DATABASE_URL if set).", "src/components/admin/clearance/harness.tsx", evidence=["tests/e2e/clearance-access-isolation.spec.ts"]),
            ],
        ),
        Element(id="KIT-STATUS-REGISTRY", kind=Kind.FEATURE, label="lookupStatus", does="Resolves a registered domain and state to its shared label and tone. Unknown states use the caller's fallback.", source="src/components/admin/ui/status-registry.ts"),
        Region(
            id="K-R1",
            title="List toolbar demo",
            does="Demonstrates the v2 list-page toolbar: search, filter popover, sort menu, actions, and active-filter tokens.",
            source=KIT_SOURCE,
            children=[
                _el("K-101", Kind.INPUT_SEARCH, "Search projects", "Searches the paged list and the tall table by project name. The separate Data table stays unchanged.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-102", Kind.BUTTON, "Filter", "Opens the filter popover on desktop and a centered Filter dialog on phones; the badge counts groups differing from defaults. Reset clears both groups and keeps the search. Done closes the panel.", FILTER_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Status", "Updated after", "Reset", "Done"], evidence=[KIT_SPEC]),
                _el("K-103", Kind.BUTTON, "Sort", "Orders the paged list and tall table by Newest, Oldest or Name. A compact button can show only the active choice.", SORT_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Sort: Newest", "Sort: Oldest", "Sort: Name"], evidence=[KIT_SPEC]),
                _el("K-104", Kind.BUTTON, "Add project", "Opens Add project. Save project and Cancel both close the demo without creating a project.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-105", Kind.BUTTON, "Download CSV", "Look under More actions on narrow screens. This demo only shows Saved. It produces no file. Use Finances for an actual expense export.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-106", Kind.BUTTON, "Remove filter", "The button name includes the filter and its current value. Status shows how many choices are selected. Remove it to clear just that group. Reset in Filter clears Status and Updated after. Clear all on the toolbar also clears the search.", TOOLBAR_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Status: 1 selected", "Clear all"], evidence=[KIT_SPEC]),
                _el("K-128", Kind.INPUT_DATE, "Updated after", "Choose a date on the desktop calendar or in the phone date field. The example shows a removable date and returns to page one. The date does not narrow the sample rows.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-129", Kind.CALENDAR, "Filter calendar", "Use arrows for days and weeks, Home or End for the week boundaries and Page Up or Page Down for months. Enter or Space selects the focused day.", FILTER_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-127", Kind.MENU, "Popover", "Anchored popover with no backdrop used by FilterMenu, SortMenu, HelpTip, and shell menus; Escape and outside click close it and return focus.", POPOVER_SOURCE, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R2",
            title="Tables demo",
            does="Demonstrates the scrolling table on desktop and the divided button list on phones, with key figures and pagination.",
            source=KIT_SOURCE,
            children=[
                _el("K-107", Kind.TABLE, "Showcase projects", "Shows up to 25 matches per page. Choosing a row displays an Opening notification only. The tall table shows all matches from the same 80 projects.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-108", Kind.TEXT, "80 projects", "The list header counts matches for the search and status choices. Updated after leaves the count unchanged.", SURFACE_SOURCE, evidence=[KIT_SOURCE, KIT_SPEC]),
                _el("K-109", Kind.TEXT, "Balance, Spent, Semestral budget", "The header shows fixed sample figures of ₱145,000.00, ₱89,400.00 and ₱21,300.00 respectively. Filtering leaves them unchanged.", FIGURES_SOURCE, evidence=[KIT_SOURCE, KIT_SPEC]),
                _el("K-110", Kind.BUTTON, "Previous", "Previous and Next surround Page x of y. The bar disappears when one page is enough. The result count is in the list header.", PAGINATION_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Previous", "Page 1 of 4", "Next"], evidence=[KIT_SPEC]),
                _el("K-111", Kind.CHIP, "Status chips", "Shows sample work, publication and visibility states. The last two describe project page visibility.", KIT_SOURCE, options=["Published", "Proposed", "Voided", "Draft", "Ongoing", "Shown", "Hidden"], evidence=[CORE_SOURCE, KIT_SPEC]),
                _el("K-112", Kind.LIST_ITEM, "Phone row", "One link, button, or static row per item on phones with a primary line, a distinct meta line, and an exposed trailing slot; rows with no opener render no button.", TABLE_SOURCE, evidence=[KIT_SPEC]),
                _el("K-113", Kind.EMPTY_STATE, "No matching projects", "Shown inside the paged list when nothing matches.", KIT_SOURCE, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R3",
            title="Dialogs demo",
            does="Demonstrates the centered dialog, the one-modal view stack, the correction flow, the reason dialog, and the history dialog.",
            source=KIT_SOURCE,
            children=[
                _el("K-114", Kind.BUTTON, "Open dialog", "Opens the centered Add project demo dialog.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-130", Kind.BUTTON, "Open detail dialog", "Opens a detail view. Choose History, then Back to return within the same dialog.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-131", Kind.BUTTON, "Correct a project", "Enters the correction flow: edit, Review correction, reason, one save.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-132", Kind.NOTICE, "Correcting a locked item", "Banner shown while a locked item is being corrected, with Cancel.", CORRECTION_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-137", Kind.BUTTON, "Save correction", "Validates a 10–500 character reason before passing the reason to the caller; the caller owns persistence and pending state.", CORRECTION_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-115", Kind.BUTTON, "Correct a record", "Opens Correct this expense. The separate Correct a record (save refuses) example opens Correct a locked record and deliberately rejects the save.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-116", Kind.TEXTAREA, "Reason", "Required reason of at least 10 characters; shorter text shows an error and never confirms.", REASON_SOURCE, evidence=[KIT_SPEC, UNIT_SPEC]),
                _el("K-117", Kind.BUTTON, "History", "Shows sample events and reasons. Open older history retry demonstrates Retry older events. In Open initial history retry, choose Restore history availability before Retry.", HISTORY_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R4",
            title="Help and tour demo",
            does="Reviews help availability and the guided tour on the showcase page.",
            source=KIT_SOURCE,
            children=[
                _el("K-118", Kind.ICON_BUTTON, "Help tip", "Only entries with concise help show a question mark. The showcase’s Status chips example has no matching short text, so it displays no tip.", HELP_SOURCE, options=["About followed by the help title"], evidence=[KIT_SPEC]),
                _el("K-119", Kind.BUTTON, "Take a tour", "Replay from the account menu. The tour defines four steps and skips unavailable targets. Use Close to leave early.", TOUR_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Back", "Next", "Done", "Close"], evidence=[KIT_SPEC, UNIT_SPEC]),
                _el("K-138", Kind.FEATURE, "Per-account tour identity", "Supplies the signed-in account subject to consumers and derives a shortened SHA-256 storage key without using email or display name. Officer ids and environment usernames occupy separate account realms; missing identity or secure hashing disables automatic persistence.", IDENTITY_SOURCE, notes=["Unit tests cover stable identity through email changes and account separation. Browser tour persistence passed before identity wiring; browser account switching remains unverified."], evidence=[UNIT_SPEC, "tests/admin-account-identity.test.ts"]),
            ],
        ),
        Region(
            id="K-R5",
            title="Shared states demo",
            does="Demonstrates the shared loading, empty, failure, access, pending, conflict, and announcement states.",
            source=STATES_SOURCE,
            children=[
                _el("K-140", Kind.LOADING_STATE, "Loading projects", "Accessible name on the example loading bars under Loading and refresh.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-141", Kind.EMPTY_STATE, "No projects yet", "Choose Add sample project to open the Add project demo.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-142", Kind.EMPTY_STATE, "No matches", "Choose Reset filters to clear the demo search, status and date.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-143", Kind.ERROR_MESSAGE, "Could not load projects", "In the example Retry displays Retrying… without loading data.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-144", Kind.NOTICE, "Access denied", "Permission-denied explanation with a safe next step.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-145", Kind.NOTICE, "Someone else changed this first", "The example asks for Reload before trying again. Reload only displays a notification here.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-146", Kind.BUTTON, "Save project", "Compare the two Save project buttons. The busy one keeps its name, shows a spinner and ignores clicks. Neither example saves a project.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-147", Kind.FEATURE, "FormGrid and FieldGroup", "Groups form controls in a responsive grid and semantic fieldsets with legends and optional hints.", FORM_GRID_SOURCE, notes=["Layout behavior requires browser verification."], evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R7",
            title="Navigation guard demo",
            does="Demonstrates the leave-without-saving prompt on dirty forms.",
            source=KIT_SOURCE,
            children=[
                _el("K-120", Kind.BUTTON, "Mark dirty", "Turns on the leave warning. The same button then reads Mark saved.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-121", Kind.LINK, "Leave this page", "After Mark dirty, this link asks before leaving the example.", KIT_SOURCE, saves=Saves.NAVIGATES, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R6",
            title="Deprecated shelf",
            does="These former examples are absent from the showcase. The rows below identify their replacements.",
            source=KIT_SOURCE,
            children=[
                _el("K-122", Kind.TEXT, "PageHeader", "Deprecated page hero; the title now lives in the top bar.", CORE_SOURCE, evidence=[KIT_SPEC]),
                _el("K-123", Kind.TEXT, "StatStrip", "Deprecated summary tiles; Finances uses KeyFigures instead.", CORE_SOURCE, evidence=[KIT_SPEC]),
                _el("K-124", Kind.TEXT, "FilterChips", "Deprecated chip filter row; FilterMenu replaces it.", TOOLBAR_LEGACY_SOURCE, evidence=[KIT_SPEC]),
                _el("K-125", Kind.TEXT, "Sheet", "Deprecated side sheet; forms use the centered Dialog, menus use variant menu.", DIALOGS_SOURCE, evidence=[KIT_SPEC]),
                _el("K-126", Kind.TEXT, "TestModeNotice", "Deprecated banner; test mode lives in the account menu first row plus the avatar dot, never the top bar.", CORE_SOURCE, evidence=[SHELL_KIT_SPEC]),
            ],
        ),
    ],
)
