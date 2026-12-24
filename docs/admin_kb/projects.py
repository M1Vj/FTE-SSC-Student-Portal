from model import *


PAGE_FILE = "app/(admin)/admin/projects/page.tsx"
LOAD_ERROR_FILE = "src/components/admin/projects/projects-load-error.tsx"
EXPLORER_FILE = "src/components/admin/projects/list/projects-explorer.tsx"
NEW_DIALOG_FILE = "src/components/admin/projects/list/new-project-dialog.tsx"
HELPERS_FILE = "src/components/admin/projects/list/projects-helpers.ts"
CSS_FILE = "styles/admin-page-projects.css"
CREATE_ACTION_EVIDENCE = "src/server/admin/actions/projects.ts#createProjectAction"
EDITOR_FILE = "src/components/admin/projects/project-editor-client.tsx"
SHELL_FILE = "src/components/admin/admin-shell.tsx"
RESPONSIVE_DIALOG_FILE = "src/components/ui/responsive-dialog.tsx"
PROJECT_OPTIONS = ["Completed", "Ongoing", "Proposed"]


def _element(
    id: str,
    kind: Kind,
    label: str,
    does: str,
    source: str,
    *,
    saves: Saves = Saves.NONE,
    status: Status | None = None,
    options: list[str] | None = None,
    notes: list[str] | None = None,
    evidence: list[str] | None = None,
) -> Element:
    return Element(
        id=id if id.startswith("P-") else f"P-{id}",
        kind=kind,
        label=label,
        does=does,
        saves=saves,
        status=status or Status(),
        source=source,
        options=options or [],
        notes=notes or [],
        evidence=evidence or [],
    )


def _feature(
    id: str,
    label: str,
    does: str,
    notes: list[str] | None = None,
    status: Status | None = None,
) -> Element:
    return Element(
        id=id,
        kind=Kind.FEATURE,
        label=label,
        does=does,
        status=status or Status(rev=Mark.DONE, fix=Mark.TODO, easy=Mark.TODO, ver=Mark.TODO),
        source=PAGE_FILE,
        notes=notes or [],
    )


PAGE = Page(
    id="P",
    title="Projects",
    route="/admin/projects",
    file=PAGE_FILE,
    purpose="Review council projects and choose which ones appear on the Student Portal.",
    notes=[
        "The shared list frame fills the viewport below the top bar. Only the table or phone list scrolls; short viewports allow page scrolling and retain at least 240 px of rows. Tablet table spacing keeps the Budget column in view beside the collapsed sidebar.",
        "G2 initial capture groups report no horizontal overflow at 390x844 (4 captures per theme), 768x1024 (2 per theme), and 1440x900 (2 per theme).",
    ],
    children=[
        Region(
            id="P-R1",
            title="Administration sidebar",
            does="Council administration links open the dashboard and management pages.",
            source=SHELL_FILE,
            children=[
                _element("101", Kind.LINK, "Skip to main content", "Skip to main content.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("102", Kind.LINK, "FTE SSC Student Portal", "Open the Dashboard.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("103", Kind.HEADING, "Overview", "Group the dashboard and message links.", SHELL_FILE),
                _element("104", Kind.LINK, "Dashboard", "Open the Dashboard.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("105", Kind.LINK, "Messages", "Open Messages.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("106", Kind.HEADING, "Manage", "Group the project, finance, records, and meeting links.", SHELL_FILE),
                _element("107", Kind.LINK, "Projects", "Open Projects.", SHELL_FILE, saves=Saves.NAVIGATES, notes=["Active on this route."]),
                _element("108", Kind.LINK, "Finances", "Open Finances.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("109", Kind.LINK, "Records", "Open Records.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("110", Kind.LINK, "Meetings", "Open Meetings.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("111", Kind.HEADING, "Setup", "Group the officers and settings links.", SHELL_FILE),
                _element("112", Kind.LINK, "Officers", "Open Officers.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("113", Kind.LINK, "Settings", "Open Settings.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("114", Kind.BUTTON, "Expand navigation rail", "Expand or collapse the 72px icon rail; remember the choice in local storage.", SHELL_FILE, options=["Expand navigation rail", "Collapse navigation rail", "fte-admin-rail"]),
            ],
        ),
        Region(
            id="P-R2",
            title="Top bar",
            does="The top bar shows the breadcrumb, academic period, theme control, public-site link, and account controls.",
            source=SHELL_FILE,
            children=[
                _element("115", Kind.LIST, "Breadcrumb", "Show Dashboard and the current Projects page.", "src/components/admin/admin-breadcrumb.tsx#AdminBreadcrumb", saves=Saves.NAVIGATES, options=["Dashboard", "Projects"], notes=["Dashboard links to /admin; Projects is the current page."]),
                _element("116", Kind.CHIP, "AY 2026–2027 · First Semester", "Show the current academic period.", "src/domain/fixture.ts#ORG"),
                _element("117", Kind.BUTTON, "Switch theme", "Switch to the other theme.", SHELL_FILE, saves=Saves.ON_SCREEN_ONLY, options=["light", "dark"], notes=["Accessible name and title are Switch to light theme or Switch to dark theme, based on the resolved theme."]),
                _element("118", Kind.LINK, "View public site", "Open the public site from the desktop top bar.", SHELL_FILE, saves=Saves.NAVIGATES, notes=["The same link is available in the mobile More sheet."]),
                _element("119", Kind.BUTTON, "Council account", "Open the Council account dialog.", SHELL_FILE, notes=["The verified session email is shown when present, otherwise the username."]),
                _element("120", Kind.LINK, "FTE-SSC administration, Dashboard", "Open Dashboard from the mobile brand mark.", SHELL_FILE, saves=Saves.NAVIGATES),
            ],
        ),
        Region(
            id="P-R3",
            title="Test mode notice",
            does="Explains that changes stay on this computer and do not reach the live site.",
            source="src/components/admin/ui/core.tsx#TestModeNotice",
            children=[
                _element("121", Kind.NOTICE, "Test mode: changes stay on this computer and don't reach the live site.", "Shows the exact test-mode message and a disclosure explaining the missing database connection or write key.", "src/components/admin/ui/core.tsx#TestModeNotice", options=["Learn more", "No database connection or write key is configured."]),
            ],
        ),
        Region(
            id="P-R4",
            title="Page title and primary action",
            does="Names the page in the top bar and offers one primary New project action in the toolbar.",
            source=EXPLORER_FILE,
            children=[
                _feature("P-01", "Page title", "Shows the Projects title in the top bar through usePageTitle; the toolbar carries the single New project action.", status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE)),
                _element("122", Kind.HEADING, "Projects", "Show the page title in the top bar.", EXPLORER_FILE),
                _element("124", Kind.BUTTON, "New project", "Open the New project dialog.", NEW_DIALOG_FILE, saves=Saves.ON_SCREEN_ONLY, status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE), evidence=[]),
            ],
        ),
        Region(
            id="P-R5",
            title="Removed: project summary tiles",
            does="The four stat tiles are gone; the result count in the list surface header replaces them.",
            source=EXPLORER_FILE,
            children=[
                _feature("P-02", "Summary tiles (All / Ongoing / Completed / Proposed)", "Four counts used to sit above the list and link to the filtered project list; the v3 rebuild removes every stat tile, so the result count in the list surface header is the only count above the table.", status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE), notes=["The v3 art direction forbids stat-tile rows on list pages; the Filter menu still offers the same status choices, and the result count tells the officer how many projects match."]),
                _element("125", Kind.TEXT, "Removed summary tiles", "No stat tiles render on the projects list.", EXPLORER_FILE, notes=["Removed in the v3 rebuild; see the result count element P-134."]),
            ],
        ),
        Region(
            id="P-R6",
            title="Project list",
            does="Search, filter, sort, and page the projects; each row links once to its editor.",
            source=EXPLORER_FILE,
            children=[
                _element("130", Kind.SECTION, "Projects", "Group the project list controls and table.", EXPLORER_FILE),
                _feature("P-03", "Search, status filter, sort", "Keep project search, status filtering, sorting, and page number in the page address.", status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE)),
                _element("131", Kind.INPUT_SEARCH, "Project name", "Search projects by name or ID.", EXPLORER_FILE, saves=Saves.ON_SCREEN_ONLY, notes=["Debounced 300 ms; kept in ?q=."]),
                _element("132", Kind.MENU, "Status and public-page filters", "Filter the list by project status or public-page visibility through the Filter menu.", EXPLORER_FILE, saves=Saves.ON_SCREEN_ONLY, options=["All", "Proposed", "Ongoing", "Completed", "Any", "Public", "Hidden"], notes=["Kept in ?status= and ?visibility=. Counts are contextual to the search and the other group."]),
                _element("133", Kind.BUTTON, "Sort", "Sort the list by name, newest, or status through the Sort menu.", EXPLORER_FILE, saves=Saves.ON_SCREEN_ONLY, options=["Name A–Z", "Newest", "Status"]),
                _element("134", Kind.TEXT, "{n} projects", "Show how many projects match.", EXPLORER_FILE),
                _feature("P-06", "New project", "Create a project through the DAL and open its editor.", notes=["The sandbox accepts the generated project form, shows the result toast, redirects to its editor, and keeps the project in the list after reload."], status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE)),
                Dialog(
                    id="P-D1",
                    title="New project",
                    kind="dialog",
                    opened_by="P-124",
                    does="Create a project through the DAL, then open its editor.",
                    source=NEW_DIALOG_FILE,
                    status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE),
                    notes=["IDs are generated by the DAL and never typed. The dialog stays mounted closed so its native modal opens reliably in React Strict Mode. Closing remounts the form to clear draft and server errors. If a name has no ASCII slug-safe characters, submission opens a custom web address field. Escape and backdrop dismissal are ignored while the create action is pending. A valid sandbox submission shows the create result toast, opens the new project's editor, and persists in the sandbox store after reload."],
                    children=[
                        _element("136", Kind.INPUT_TEXT, "Project name", "Enter the project name shown on the Student Portal.", NEW_DIALOG_FILE, saves=Saves.SAVES_TO_SITE, notes=["Required, 3–120 characters."], evidence=[CREATE_ACTION_EVIDENCE]),
                        _element("137", Kind.TEXT, "Web address: /projects/{auto-slug}", "Preview the address generated from the name.", NEW_DIALOG_FILE, notes=["If no lowercase letters or numbers remain in the generated address, form validation reveals the custom address field."]),
                        _element("138", Kind.BUTTON, "Change", "Reveal the editable web address field.", NEW_DIALOG_FILE, saves=Saves.ON_SCREEN_ONLY),
                        _element("139", Kind.INPUT_TEXT, "Web address", "Enter a custom address with lowercase letters, numbers, and hyphens.", NEW_DIALOG_FILE, saves=Saves.SAVES_TO_SITE, evidence=[CREATE_ACTION_EVIDENCE]),
                        _element("140", Kind.RADIO, "Status", "Choose the project status.", NEW_DIALOG_FILE, saves=Saves.SAVES_TO_SITE, options=PROJECT_OPTIONS, evidence=[CREATE_ACTION_EVIDENCE]),
                        _element("141", Kind.TEXTAREA, "Summary", "Enter one or two sentences for the project card.", NEW_DIALOG_FILE, saves=Saves.SAVES_TO_SITE, notes=["280 characters max with a counter."], evidence=[CREATE_ACTION_EVIDENCE]),
                        _element("142", Kind.TEXT, "Draft by default", "New projects start as drafts. Review and publish the saved version from the editor.", NEW_DIALOG_FILE, notes=["Creation sends published=false."], evidence=[CREATE_ACTION_EVIDENCE]),
                        _element("143", Kind.BUTTON, "Cancel", "Close the dialog without saving.", NEW_DIALOG_FILE, saves=Saves.ON_SCREEN_ONLY),
                        _element("144", Kind.BUTTON, "Create project", "Submit the new project.", NEW_DIALOG_FILE, saves=Saves.SAVES_TO_SITE, status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE), notes=["Keeps its accessible name while showing loading; it cannot double-submit. The dialog remains open until the result arrives."], evidence=[CREATE_ACTION_EVIDENCE, "tests/e2e/admin-projects-list.spec.ts"]),
                        _element("145", Kind.ERROR_MESSAGE, "Error summary", "List validation problems and move focus to the summary.", NEW_DIALOG_FILE, status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE), evidence=["tests/e2e/admin-projects-list.spec.ts"]),
                    ],
                ),
                _feature("P-04", "Project table", "List the projects with name, status, public page, budget used and updated; rows become compact rows on phones.", status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE)),
                _element("146", Kind.TABLE, "Projects", "List the projects from the admin reader.", EXPLORER_FILE, status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE), notes=["Desktop columns: Name, Status, Public page, Budget used, Updated. Twenty-five rows per page on desktop, ten on phones. The Card details column is removed; the list DTO carries an optional updated stamp that renders the Updated column."], evidence=[]),
                _element("147", Kind.TEXT, "Council projects: status, public page, budget used and updated", "Provide the table caption.", EXPLORER_FILE),
                _element("148", Kind.TABLE_COLUMN, "Name", "Show the project name with its muted /projects/{slug} address; the whole row opens the editor.", EXPLORER_FILE, saves=Saves.NAVIGATES, notes=["Route: /admin/projects/{project.slug}/edit. No underlined links sit inside rows."]),
                _element("149", Kind.TABLE_COLUMN, "Status", "Show the project status chip.", EXPLORER_FILE, options=PROJECT_OPTIONS),
                _element("150", Kind.TABLE_COLUMN, "Public page", "Show Shown or Hidden exactly as the public site resolves it.", EXPLORER_FILE, options=["Shown", "Hidden"]),
                _element("151", Kind.TEXT, "Removed: Card details column", "The bare Card details column is gone.", EXPLORER_FILE, notes=["Removed in the v3 rebuild."]),
                _element("152", Kind.TABLE_COLUMN, "Budget used", "Show the spent and planned peso amounts, right-aligned, with a thin 4px bar underneath.", EXPLORER_FILE, notes=["Projects without a planned budget show No budget set."]),
                _feature("P-05", "One way to edit", "Give each row exactly one link to its editor.", status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE)),
                _element("153", Kind.LIST_ITEM, "Project row", "Show each project with status, visibility, and budget.", EXPLORER_FILE, notes=["Current rows: PROJ-2026-001 Project Basa (Completed); PROJ-2026-002 Teaching Laboratory Revitalization (Ongoing); PROJ-2026-003 Peer Mentoring Hub (Proposed); PROJ-2026-004 Learning Access Toolkit (Completed); PROJ-2026-005 Digital Portfolio Lab (Ongoing); PROJ-2026-006 Community Teaching Clinic (Proposed); PROJ-2026-007 Student Accessibility Wayfinding (Completed); PROJ-2026-008 Practice Teaching Exchange (Ongoing)."]),
                _element("154", Kind.SECTION, "Project pages", "Move between result pages.", EXPLORER_FILE, saves=Saves.ON_SCREEN_ONLY, notes=["Twenty-five rows per page on desktop, ten on phones; page number kept in ?page= and paged with push."]),
                _element("155", Kind.EMPTY_STATE, "No projects yet", "Explain there are no projects; use the toolbar New project action to add one.", EXPLORER_FILE),
                _element("156", Kind.EMPTY_STATE, "No projects match", "Offer to clear the search and filters.", EXPLORER_FILE, evidence=[]),
                _element("157", Kind.TEXT, "Removed: helper footer", "The Open-a-project helper sentence is gone.", EXPLORER_FILE, notes=["Removed in the v3 rebuild."]),
            ],
        ),
        Region(
            id="P-R7",
            title="Project rows on small screens",
            does="Show each project as a labelled card under 768 px through the kit table.",
            source=EXPLORER_FILE,
            children=[
                _element("158", Kind.LIST, "Project cards", "Show one card for each project.", EXPLORER_FILE),
                _element("159", Kind.LIST_ITEM, "Project card", "Show the name, the status and budget meta line, and the public-page chip.", EXPLORER_FILE, status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.DONE), options=["Ongoing · ₱12,000 of ₱20,000"], notes=["Tapping the row opens /admin/projects/{project.slug}/edit."], evidence=[]),
            ],
        ),
        Region(
            id="P-R8",
            title="Mobile navigation",
            does="Open an admin destination from the mobile navigation bar.",
            source=SHELL_FILE,
            children=[
                _element("166", Kind.LINK, "Dashboard", "Open the Dashboard.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("167", Kind.LINK, "Finances", "Open Finances.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("168", Kind.LINK, "Projects", "Open Projects.", SHELL_FILE, saves=Saves.NAVIGATES, notes=["Active on this route."]),
                _element("169", Kind.LINK, "Records", "Open Records.", SHELL_FILE, saves=Saves.NAVIGATES),
                _element("170", Kind.BUTTON, "More navigation", "Open the Admin navigation dialog.", SHELL_FILE),
                Dialog(
                    id="P-D3",
                    title="Admin navigation",
                    kind="dialog",
                    opened_by="P-120",
                    does="Show admin links omitted from the mobile navigation bar.",
                    source=RESPONSIVE_DIALOG_FILE,
                    notes=["The top-bar button and mobile More button open the same dialog. Close label: Close menu."],
                    children=[
                        _element("171", Kind.HEADING, "Overview", "Group the remaining overview link.", SHELL_FILE),
                        _element("172", Kind.LINK, "Messages", "Open Messages.", SHELL_FILE, saves=Saves.NAVIGATES),
                        _element("173", Kind.HEADING, "Manage", "Group the remaining management link.", SHELL_FILE),
                        _element("174", Kind.LINK, "Meetings", "Open Meetings.", SHELL_FILE, saves=Saves.NAVIGATES),
                        _element("175", Kind.HEADING, "Setup", "Group the setup links.", SHELL_FILE),
                        _element("176", Kind.LINK, "Officers", "Open Officers.", SHELL_FILE, saves=Saves.NAVIGATES),
                        _element("177", Kind.LINK, "Settings", "Open Settings.", SHELL_FILE, saves=Saves.NAVIGATES),
                        _element("178", Kind.LINK, "View public site ↗", "Open the public site.", SHELL_FILE, saves=Saves.NAVIGATES),
                        _element("179", Kind.BUTTON, "Sign out", "Sign out of the Council account and open /access.", SHELL_FILE, saves=Saves.NAVIGATES, notes=["The form calls the logout server action, which revokes the session and redirects to /access."], evidence=["app/(site)/(public)/access/actions.ts#logout"]),
                        _element("180", Kind.BUTTON, "Close menu", "Close the Admin navigation dialog.", RESPONSIVE_DIALOG_FILE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
                Dialog(
                    id="P-D4",
                    title="Council account",
                    kind="dialog",
                    opened_by="P-119",
                    does="Show the signed-in account and its actions.",
                    source=RESPONSIVE_DIALOG_FILE,
                    notes=["Close label: Close account menu."],
                    children=[
                        _element("181", Kind.TEXT, "Signed in as {identity}", "Show the current account identity.", SHELL_FILE),
                        _element("182", Kind.LINK, "View public site ↗", "Open the public site.", SHELL_FILE, saves=Saves.NAVIGATES),
                        _element("183", Kind.BUTTON, "Sign out", "Sign out of the Council account and open /access.", SHELL_FILE, saves=Saves.NAVIGATES, notes=["The form calls the logout server action, which revokes the session and redirects to /access."], evidence=["app/(site)/(public)/access/actions.ts#logout"]),
                        _element("184", Kind.BUTTON, "Close account menu", "Close the Council account dialog.", RESPONSIVE_DIALOG_FILE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
            ],
        ),
        Region(
            id="P-R9",
            title="Loading and error states",
            does="Show a skeleton while the council workspace is loading and an error message if the page fails.",
            source="app/(admin)/admin/loading.tsx",
            children=[
                _element("185", Kind.LOADING_STATE, "Loading council workspace", "Council workspace is loading.", "app/(admin)/admin/loading.tsx", notes=["The skeleton has a heading, three summary cards, one panel, and screen-reader status text."]),
                _element("186", Kind.ERROR_MESSAGE, "This page couldn’t load", "Your work elsewhere in the council workspace is unaffected. You can retry or go back to the dashboard.", "app/(admin)/admin/error.tsx"),
                _element("187", Kind.BUTTON, "Try again", "Retry loading the page.", "app/(admin)/admin/error.tsx", saves=Saves.ON_SCREEN_ONLY),
                _element("188", Kind.LINK, "Back to dashboard", "Open the Dashboard.", "app/(admin)/admin/error.tsx", saves=Saves.NAVIGATES),
                _element("189", Kind.TEXT, "Support code: {digest}", "Show the error digest when one is available.", "app/(admin)/admin/error.tsx"),
                _element("190", Kind.ERROR_MESSAGE, "Projects could not load", "When the projects reader fails, ProjectsLoadError renders the shared LoadError state with a Retry that refreshes the route; the top-bar title still reads Projects (Project in the editor).", LOAD_ERROR_FILE),
            ],
        ),
        Region(
            id="P-R10",
            title="Projects page styles",
            does="Provides the list layout (toolbar alignment, table columns, pagination bar) from tokens only; page CSS is layout only.",
            source=CSS_FILE,
        ),
        Region(
            id="P-R11",
            title="Projects list helpers",
            does="Builds page-size, status and visibility filters, sort options, and URL-state parsing for the projects explorer.",
            source=HELPERS_FILE,
        ),
        Region(
            id="P-R12",
            title="Projects help content",
            does="Documents what an officer does on the projects list, what the public sees, and the supported changes.",
            source="src/components/admin/help/content/projects.ts",
        ),
        Region(
            id="P-R13",
            title="Projects tour",
            does="Replays the guided tour of the projects list toolbar, surface, and creation dialog.",
            source="src/components/admin/help/tours/projects.ts",
        ),
    ],
)
