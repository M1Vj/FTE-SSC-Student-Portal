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
    purpose="Preview every shared admin control in one place.",
    notes=[
        "The roster harness requires dashboard access and the non-production E2E sandbox. Production returns notFound().",
    ],
    children=[
        Region(
            id="K-R8", title="Student roster sandbox", source=KIT_PAGE,
            does="Open /admin/ui-kit?rosterHarness=1 to try the roster with 240 invented students. Add sample=5000 or sample=empty to change the size, or readOnly=1 to hide edits.",
            children=[
                _el("K-801", Kind.FEATURE, "RosterHarness", "Runs the sample directory in memory. Reload resets changes. Enter DEMO-OLD with a different name to try the earlier-term conflict check.", "src/components/admin/settings/roster/harness.tsx", saves=Saves.ON_SCREEN_ONLY, evidence=["tests/e2e/admin-settings-roster.spec.ts"]),
                _el("K-802", Kind.FEATURE, "StudentRosterSection", "The transport=http option mounts the connected client for browser tests that intercept roster requests.", KIT_PAGE, evidence=["tests/e2e/admin-settings-roster.spec.ts"]),
            ],
        ),
        Element(id="KIT-STATUS-REGISTRY", kind=Kind.FEATURE, label="lookupStatus", does="Resolves a registered domain and state to its shared label and tone. Unknown states use the caller's fallback.", source="src/components/admin/ui/status-registry.ts"),
        Region(
            id="K-R1",
            title="List toolbar demo",
            does="Demonstrates the v2 list-page toolbar: search, filter popover, sort menu, actions, and active-filter tokens.",
            source=KIT_SOURCE,
            children=[
                _el("K-101", Kind.INPUT_SEARCH, "Search projects", "Filters the demo tables by project name as you type.", TOOLBAR_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-102", Kind.BUTTON, "Filter", "Opens the filter popover on desktop and a centered Filter dialog on phones; the badge counts groups differing from defaults. Filter/sort help lives in the popover header via helpId, never as a loose toolbar icon.", FILTER_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Status", "Updated after", "Reset filters", "Close"], evidence=[KIT_SPEC]),
                _el("K-103", Kind.BUTTON, "Sort", "Opens the sort menu; the button reads Sort plus the active label, or just Sort when narrow. Optional helpId renders in the menu header.", SORT_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Sort: Newest", "Sort: Oldest", "Sort: Name"], evidence=[KIT_SPEC]),
                _el("K-104", Kind.BUTTON, "Add project", "Demo primary action for the toolbar; below 720px it uses a named compact Plus icon beside Filter and Sort.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-105", Kind.BUTTON, "Download CSV", "Demo secondary action; moves into the More actions menu below 720px.", BUTTONS_SOURCE, saves=Saves.DOWNLOAD, evidence=[KIT_SPEC]),
                _el("K-106", Kind.BUTTON, "Status token", "One removable token per non-default group; Clear all resets filters and search.", TOOLBAR_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Status: 1 selected", "Clear all"], evidence=[KIT_SPEC]),
                _el("K-128", Kind.INPUT_DATE, "Updated after", "Date filter group: a calendar on desktop, a date input on phones.", FILTER_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-129", Kind.CALENDAR, "Filter calendar", "Desktop month grid with 40px targets and arrow, Home, End, and type-ahead keys.", FILTER_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-127", Kind.MENU, "Popover", "Anchored popover with no backdrop used by FilterMenu, SortMenu, HelpTip, and shell menus; Escape and outside click close it and return focus.", POPOVER_SOURCE, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R2",
            title="Tables demo",
            does="Demonstrates the scrolling table on desktop and the divided button list on phones, with key figures and pagination.",
            source=KIT_SOURCE,
            children=[
                _el("K-107", Kind.TABLE, "Showcase projects", "Paged demo table with 25 rows per page and an 80-row geometry table that scrolls inside its surface.", TABLE_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-108", Kind.TEXT, "80 projects", "Result count in the surface header.", SURFACE_SOURCE, evidence=[KIT_SPEC]),
                _el("K-109", Kind.TEXT, "Balance, Spent, Semestral Budget", "Stacked key figures in the surface header: 12/16 label with inline help, 20/28 value below; separators never orphan on phones.", FIGURES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-110", Kind.BUTTON, "Previous and Next", "Moves between pages; the bar reads Showing a-b of n and Page x of y in 14/20 muted text with 40/44 controls.", PAGINATION_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["Showing 1-25 of 80", "Page 1 of 4"], evidence=[KIT_SPEC]),
                _el("K-111", Kind.CHIP, "Status chip", "One 24px tone chip per status; the only status component.", CORE_SOURCE, options=["Published", "Proposed", "Voided", "Draft"], evidence=[KIT_SPEC]),
                _el("K-112", Kind.LIST_ITEM, "Phone row", "One link, button, or static row per item on phones with a primary line, a distinct meta line, and an exposed trailing slot; rows with no opener render no button.", TABLE_SOURCE, evidence=[KIT_SPEC]),
                _el("K-113", Kind.EMPTY_STATE, "No matching projects", "No-matches state rendered once inside the stable list region.", TABLE_SOURCE, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R3",
            title="Dialogs demo",
            does="Demonstrates the centered dialog, the one-modal view stack, the correction flow, the reason dialog, and the history dialog.",
            source=KIT_SOURCE,
            children=[
                _el("K-114", Kind.BUTTON, "Open dialog", "Opens the centered Add project demo dialog.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-130", Kind.BUTTON, "Open detail dialog", "Opens a detail view that pushes History onto the same modal with Back.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-131", Kind.BUTTON, "Correct a project", "Enters the correction flow: edit, Review correction, reason, one save.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-132", Kind.NOTICE, "Correcting a locked item", "Banner shown while a locked item is being corrected, with Cancel.", CORRECTION_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-137", Kind.BUTTON, "Save correction", "Validates a 10–500 character reason before passing the reason to the caller; the caller owns persistence and pending state.", CORRECTION_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-115", Kind.BUTTON, "Correct a record", "Opens the Correct this expense reason dialog; confirm keeps its label with a spinner and no dimming, guarded against double submit.", REASON_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-116", Kind.TEXTAREA, "Reason", "Required reason of at least 10 characters; shorter text shows an error and never confirms.", REASON_SOURCE, evidence=[KIT_SPEC, UNIT_SPEC]),
                _el("K-117", Kind.BUTTON, "History", "Opens the history dialog with the latest critical events and reasons.", HISTORY_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R4",
            title="Help and tour demo",
            does="Demonstrates help tips and the guided tour on the showcase page.",
            source=KIT_SOURCE,
            children=[
                _el("K-118", Kind.ICON_BUTTON, "Help tip", "Opens the What it is, What it changes, What the public sees popover.", HELP_SOURCE, options=["What it is", "What it changes", "What the public sees"], evidence=[KIT_SPEC]),
                _el("K-119", Kind.BUTTON, "Showcase tour", "Offers a quiet invitation once per account and page, then runs the 4-step ui-kit tour; replays from the Help menu.", TOUR_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=["New to the UI kit?", "Start", "Dismiss", "Step 1 of 4", "Skip tour"], evidence=[KIT_SPEC, UNIT_SPEC]),
                _el("K-138", Kind.FEATURE, "Per-account tour identity", "Supplies the signed-in account subject to consumers and derives a shortened SHA-256 storage key without using email or display name. Officer ids and environment usernames occupy separate account realms; missing identity or secure hashing disables automatic persistence.", IDENTITY_SOURCE, notes=["Unit tests cover stable identity through email changes and account separation. Browser tour persistence passed before identity wiring; browser account switching remains unverified."], evidence=[UNIT_SPEC, "tests/admin-account-identity.test.ts"]),
            ],
        ),
        Region(
            id="K-R5",
            title="Shared states demo",
            does="Demonstrates the shared loading, empty, failure, access, pending, conflict, and announcement states.",
            source=STATES_SOURCE,
            children=[
                _el("K-140", Kind.LOADING_STATE, "Loading projects", "Initial loading inside the stable list region with aria-busy.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-141", Kind.EMPTY_STATE, "No projects yet", "True-empty variant for data that does not exist.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-142", Kind.EMPTY_STATE, "No matches", "Filtered-empty variant with an optional caller-supplied reset action.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-143", Kind.ERROR_MESSAGE, "Could not load projects", "Load failure with a Retry action only when a retry handler exists; never rendered as zero rows.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-144", Kind.NOTICE, "Access denied", "Permission-denied explanation with a safe next step.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-145", Kind.NOTICE, "Version conflict", "Stale-version notice asking for reload instead of overwrite.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-146", Kind.BUTTON, "Save project", "Pending button with an operation-specific progress label; the label stays as the accessible name with a spinner, no dimming, and safety props that callers cannot override.", STATES_SOURCE, evidence=[KIT_SPEC]),
                _el("K-147", Kind.FEATURE, "FormGrid and FieldGroup", "Groups form controls in a responsive grid and semantic fieldsets with legends and optional hints.", FORM_GRID_SOURCE, notes=["Layout behavior requires browser verification."], evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R7",
            title="Navigation guard demo",
            does="Demonstrates the leave-without-saving prompt on dirty forms.",
            source=KIT_SOURCE,
            children=[
                _el("K-120", Kind.SWITCH, "Unsaved edit", "Makes the demo form dirty so leaving asks for confirmation.", KIT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[KIT_SPEC]),
                _el("K-121", Kind.LINK, "Guarded link", "Navigates only after the leave prompt when the form is dirty.", GUARD_SOURCE, saves=Saves.NAVIGATES, evidence=[KIT_SPEC]),
            ],
        ),
        Region(
            id="K-R6",
            title="Deprecated shelf",
            does="Keeps the pre-v2 kit exports rendering until the page lanes migrate; the FINAL lane deletes them.",
            source=KIT_SOURCE,
            children=[
                _el("K-122", Kind.TEXT, "PageHeader", "Deprecated page hero; the title now lives in the top bar.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-123", Kind.TEXT, "StatStrip", "Deprecated summary tiles; Finances uses KeyFigures instead.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-124", Kind.TEXT, "FilterChips", "Deprecated chip filter row; FilterMenu replaces it.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-125", Kind.TEXT, "Sheet", "Deprecated side sheet; forms use the centered Dialog, menus use variant menu.", KIT_SOURCE, evidence=[KIT_SPEC]),
                _el("K-126", Kind.TEXT, "TestModeNotice", "Deprecated banner; test mode lives in the account menu first row plus the avatar dot, never the top bar.", KIT_SOURCE, evidence=[SHELL_KIT_SPEC]),
            ],
        ),
    ],
)
