"""Inventory the current admin dashboard route and its rendered states."""

from itertools import count

from model import *


_element_ids = count(101)
PAGE_PREFIX = "D"


def _element(
    kind: Kind,
    label: str,
    does: str,
    source: str,
    *,
    saves: Saves = Saves.NONE,
    options: list[str] | None = None,
    notes: list[str] | None = None,
    evidence: list[str] | None = None,
    status: Status | None = None,
) -> Element:
    return Element(
        id=f"{PAGE_PREFIX}-{next(_element_ids)}",
        kind=kind,
        label=label,
        does=does,
        saves=saves,
        status=Status(Mark.DONE, Mark.TODO, Mark.TODO, Mark.TODO) if status is None else status,
        source=source,
        options=[] if options is None else options,
        notes=[] if notes is None else notes,
        evidence=[] if evidence is None else evidence,
    )


def _feature(
    checklist_id: str,
    label: str,
    marks: tuple[Mark, Mark, Mark, Mark],
    note: str,
    evidence: list[str] | None = None,
) -> Element:
    return Element(
        id=checklist_id,
        kind=Kind.FEATURE,
        label=label,
        does="Tracks the existing review status for this dashboard feature.",
        status=Status(rev=marks[0], fix=marks[1], easy=marks[2], ver=marks[3]),
        source="app/(admin)/admin/page.tsx#AdminDashboardPage",
        notes=[note] if note else [],
        evidence=[] if evidence is None else evidence,
    )


_PAGE = "app/(admin)/admin/page.tsx#AdminDashboardPage"
_PAGE_COMPONENT = "app/(admin)/admin/page.tsx#AdminDashboardPage"
_TITLE = "src/components/admin/dashboard/dashboard-title.tsx#DashboardTitle"
_SURFACE = "src/components/admin/ui/surface.tsx#Surface"
_ATTENTION = "src/components/admin/dashboard/attention-list.tsx#AttentionList"
_RECENT_CHANGES = "src/components/admin/dashboard/recent-changes.tsx#RecentChanges"
_SPENDING_BARS = "src/components/admin/dashboard/spending-bars.tsx#SpendingBars"
_UPCOMING_MEETINGS = "src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings"
_DASHBOARD_DATA = "src/components/admin/dashboard/dashboard-data.ts"
_SCROLL_REGION = "src/components/admin/dashboard/scroll-region.tsx#ScrollRegion"
_BARREL = "src/components/admin/dashboard/index.ts"
_ADMIN_LOADING = "app/(admin)/admin/loading.tsx#AdminLoading"
_ADMIN_ERROR = "app/(admin)/admin/error.tsx#AdminError"
_E2E_SPEC = "tests/e2e/admin-dashboard.spec.ts"
_UNIT_SPEC = "tests/admin-dashboard-helpers.test.ts"


_page_title = _element(
    Kind.HEADING,
    "Dashboard",
    "Names the /admin page in the shell top bar.",
    _TITLE,
    status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE),
    options=["h1"],
    notes=[
        "DashboardTitle calls usePageTitle so the shell top bar shows the single h1; the page body carries no duplicate title or introduction.",
    ],
    evidence=[_E2E_SPEC + ":dashboard shows one top-bar title and no in-page duplicate"],
)
_greeting_line = _element(
    Kind.TEXT,
    "Time-aware greeting with the signed-in name",
    "Greets the signed-in officer above the grid, outside any surface.",
    _PAGE,
    notes=[f"Rendered by {_PAGE} from dashboard-data#greetingLine using the Asia/Manila time of day and the first name from requireAdminSection displayName."],
    evidence=[_UNIT_SPEC + ":formats the greeting line for morning, afternoon and evening"],
)
_greeting_date = _element(
    Kind.TEXT,
    "Manila date and current term line",
    "Shows the weekday, day, month and current term under the greeting.",
    _PAGE,
    notes=[f"Rendered by {_PAGE} from dashboard-data#formatDashboardDateLine and the scoped current term, e.g. Thursday, 1 October · 1st Semester 2026–27. If the term cannot be read or changes during loading, the dashboard hides term-specific tasks, meetings and figures. Permitted messages and activity remain available. Reload dashboard retries the reads."],
)
_welcome_target = _element(
    Kind.NOTICE,
    "dashboard-welcome",
    "Anchors the first-visit guided tour to the greeting paragraph.",
    _PAGE_COMPONENT,
    options=["data-tour=dashboard-welcome", "carries the dash-greeting paragraph"],
    notes=["The six tour steps are configured in src/components/admin/help/tours/dashboard.ts; this anchor is the first stop."],
)

_attention_heading = _element(
    Kind.HEADING,
    "To do",
    "Names the to-do block.",
    _ATTENTION,
    notes=[f"{_SURFACE} renders the block title as an h2 with a HelpTip."],
)
_attention_list = _element(
    Kind.LIST,
    "To do",
    "Shows at most six attention links: new messages, records waiting for review and expenses not public yet.",
    _ATTENTION,
    notes=[
        f"Items come from {_DASHBOARD_DATA}#buildAttention. Schedules and missing contact emails alone do not establish actionable tasks. The reader has no intended-access-grant or due-meeting-action DTO.",
    ],
    evidence=[_UNIT_SPEC + ":orders messages, records, expenses, meetings, then officers without email"],
)
_attention_row = _element(
    Kind.LIST_ITEM,
    "dash-todo-row",
    "Shows a 20px icon, the text with a meta line, and a trailing chevron; the whole 48px row is the link.",
    _ATTENTION,
    options=["row min-height=48px", "icon=20px", "whole row is the link"],
)
_attention_empty = _element(
    Kind.EMPTY_STATE,
    "Nothing needs your attention.",
    "Shown centered and muted when no item needs attention.",
    _ATTENTION,
    options=["role=status"],
)

_meetings_heading = _element(
    Kind.HEADING,
    "Next meetings",
    "Names the next-meetings block.",
    _UPCOMING_MEETINGS,
    notes=[f"{_SURFACE} renders the block title as an h2 with a HelpTip."],
)
_meetings_all = _element(
    Kind.LINK,
    "All meetings",
    "Opens the meetings register.",
    _UPCOMING_MEETINGS,
    saves=Saves.NAVIGATES,
    options=["/admin/meetings"],
)
_meetings_list = _element(
    Kind.LIST,
    "Next meetings",
    "Shows the next three upcoming meetings ordered by date.",
    _UPCOMING_MEETINGS,
    notes=[f"Upcoming meetings are selected by {_DASHBOARD_DATA}#selectUpcomingMeetings on the Asia/Manila calendar day."],
    evidence=[_UNIT_SPEC + ":keeps the next three meetings ordered by date"],
)
_meeting_row = _element(
    Kind.LIST_ITEM,
    "dash-meeting-item",
    "Shows a 40px date badge with the month over the day, the meeting title, and only the time and venue parts that are set.",
    _UPCOMING_MEETINGS,
    options=["badge=40x40", "meta example=4:00 PM, SSC Conference Hall"],
)
_meetings_empty = _element(
    Kind.EMPTY_STATE,
    "No meetings scheduled.",
    "Shown as a status message when no meeting is upcoming.",
    _UPCOMING_MEETINGS,
    options=["role=status"],
)

_recent_heading = _element(
    Kind.HEADING,
    "Recent activity",
    "Names the recent-activity block.",
    _RECENT_CHANGES,
    notes=[f"{_SURFACE} renders the block title as an h2 with a HelpTip."],
)
_recent_list = _element(
    Kind.LIST,
    "Recent activity",
    "Shows up to four recent readable activity groups with relative times; View all shows up to 50 readable entries from the newest 200 audit entries, with consecutive repeats grouped.",
    _RECENT_CHANGES,
    notes=[
        f"Rows are resolved by {_DASHBOARD_DATA}#resolveRecentRows: entity ids map to names through reader data, unknown references fall back to a plain noun, and consecutive identical rows collapse with xN.",
    ],
    evidence=[_UNIT_SPEC + ":collapses consecutive identical activity and never shows raw ids"],
)
_recent_row = _element(
    Kind.LIST_ITEM,
    "dash-activity-row",
    "Shows the actor, a readable action and the entity name, with a relative-time meta line; rows are not links.",
    _RECENT_CHANGES,
    notes=[f"Action, entity and time formatting use {_DASHBOARD_DATA}."],
    evidence=[_E2E_SPEC + ":recent activity shows names, never raw ids"],
)
_recent_empty = _element(
    Kind.EMPTY_STATE,
    "No recent activity to show you.",
    "Shown when no entries in the dashboard’s recent window are readable for this officer; older entries may exist.",
    _RECENT_CHANGES,
    options=["role=status; initial rendering is not proof of a live announcement"],
)
_recent_scroll = _element(
    Kind.LIST,
    "dash-scroll",
    "Wraps the recent-activity rows and becomes a labelled, keyboard-focusable region only while it really scrolls.",
    _SCROLL_REGION,
    options=["tabindex and role=region are added after measurement"],
    notes=["Satisfies scrollable-region-focusable without adding a phantom tab stop when the list fits. In the activity dialog, dash-dialog-content measures the shared dialog body and becomes its keyboard target without adding another scroller."],
)
_recent_view_all = _element(
    Kind.BUTTON,
    "View all",
    "Opens the recent-activity dialog for up to 50 readable entries from the newest 200 audit entries.",
    _RECENT_CHANGES,
    options=["dialog size=md", "keyboard: focuses the dialog title on open"],
    evidence=[_E2E_SPEC + ":view-all dialog lists the latest fifty entries"],
)

_spending_heading = _element(
    Kind.HEADING,
    "Spending this term",
    "Names the term-spending block.",
    _SPENDING_BARS,
    notes=[f"{_SURFACE} renders the block title as an h2 with a HelpTip."],
)
_spending_balance = _element(
    Kind.TEXT,
    "Available balance",
    "Shows the term balance once, as the Spending block header figure; it is the only balance on the page.",
    _SPENDING_BARS,
    status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE),
    options=["figure=20/28/600 tabular", "label=12/16 muted Available balance"],
    notes=["Balance is funds.availableCents formatted as money. Admin balance includes Approved unpublished expenses; public balance includes Published expenses only. Negative balance means spending and commitments exceed funds."],
    evidence=[_E2E_SPEC + ":balance appears exactly once on the page"],
)
_spending_finances = _element(
    Kind.LINK,
    "Open finances",
    "Opens the finances register.",
    _SPENDING_BARS,
    status=Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE),
    saves=Saves.NAVIGATES,
    options=["/admin/finances"],
)
_spending_list = _element(
    Kind.LIST,
    "dash-spend-list",
    "Shows the top five categories ordered by amount, followed by an Other aggregate of the remainder.",
    _SPENDING_BARS,
    notes=[f"Categories are calculated by {_DASHBOARD_DATA}#spendingByCategory with exact integer-cent sums; voided expenses are excluded."],
    evidence=[_UNIT_SPEC + ":keeps the top five categories plus Other"],
)
_spending_row = _element(
    Kind.LIST_ITEM,
    "dash-spend-row",
    "Shows the category label, an 8px primary bar on a sunken track, the right-aligned amount and the muted percent; columns align across rows.",
    _SPENDING_BARS,
    options=[f"amount uses {_DASHBOARD_DATA}#formatCategoryMoney", "bar width uses row.share", "percentage uses row.percent"],
    notes=["Bars grow from zero in 400ms with a 40ms stagger; static under reduced motion. Bar width matches the printed percentage; percentages sum to 100."],
    evidence=[_E2E_SPEC + ":spending columns line up"],
)
_spending_empty = _element(
    Kind.EMPTY_STATE,
    "No spending recorded yet.",
    "Shown as a status message when nothing is logged. Logged zero or negative amounts instead say No positive spending to chart and direct the officer to Finances.",
    _SPENDING_BARS,
    options=["role=status"],
)

_loading_state = _element(
    Kind.LOADING_STATE,
    "Loading council workspace",
    "Shows a heading skeleton, three card skeletons, one panel skeleton, and the screen-reader status Council workspace is loading.",
    _ADMIN_LOADING,
    options=["aria-busy=true", "aria-label=Loading council workspace", "role=status"],
)

_error_label = _element(
    Kind.ERROR_MESSAGE,
    "Something went wrong",
    "Shows the label above the admin route error heading inside a role=alert section.",
    _ADMIN_ERROR,
    options=["role=alert"],
)
_error_heading = _element(
    Kind.HEADING,
    "This page could not load",
    "Names the admin route error state.",
    _ADMIN_ERROR,
)
_error_retry = _element(
    Kind.BUTTON,
    "Try again",
    "Retries rendering the dashboard route.",
    _ADMIN_ERROR,
)
_error_back = _element(
    Kind.LINK,
    "Back to dashboard",
    "Returns to the dashboard route.",
    _ADMIN_ERROR,
    saves=Saves.NAVIGATES,
    options=["/admin"],
)


def _d_features() -> list[Element]:
    return [
        _feature("D-01", "Page title", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.DONE), "The shell top bar names the page Dashboard with no duplicate title in the body."),
        _feature("D-02", "To do", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "At most six attention links cover actionable messages, review records and unpublished expenses; overflow opens the relevant list. Schedule-only meetings and officers with no intended grant are excluded. Records links use the supported Waiting for review alias."),
        _feature("D-03", "Balance figure", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.DONE), "The term balance appears exactly once, as the Spending block header figure."),
        _feature("D-04", "Next meetings", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.DONE), "The next three meetings show month-over-day badges with time and venue."),
        _feature("D-05", "Spending this term", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.DONE), "The top five categories plus Other render with aligned columns and animated bars."),
        _feature("D-06", "Welcome tour", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.DONE), "The desktop tour walks Welcome, To do, Spending, Recent activity, Menu and Help in six steps. On phones the hidden Menu target is safely skipped, leaving five steps."),
        _feature("D-07", "Responsive grid", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.DONE), "Row pairs keep equal heights with 24px gaps at desktop and stack below 768px."),
        _feature("D-08", "Keyboard and contrast", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "Rows are links and the activity content measures the shared dialog-body scroller for keyboard access. Escape precedence for help inside the dialog remains a reproduced shared-kit verification gap."),
        _feature("D-09", "Legacy sections removed", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.DONE), "Stat tiles, Getting started and duplicate headings are gone."),
    ]


_FEATURES: list[Element] = _d_features()


def _place_dashboard_features(page: Page) -> None:
    regions = [node for node in page.children if isinstance(node, Region)]
    placements = {
        "D-01": ("D-R1", "Names the page in the top bar and greets the signed-in officer."),
        "D-02": ("D-R2", "Lists actionable work without inventing meeting or access tasks."),
        "D-03": ("D-R4", "Shows the term balance once, in the Spending block header."),
        "D-04": ("D-R3", "Shows the next three meetings with date badges."),
        "D-05": ("D-R4", "Shows the top five spending categories plus Other."),
        "D-06": ("D-R1", "Welcomes first-time officers with the six-step guided tour."),
        "D-07": ("D-R4", "Keeps row pairs at equal heights with 24px gaps."),
        "D-08": ("D-R2", "Keeps to-do rows and the dialog usable by keyboard."),
        "D-09": ("D-R1", "Keeps removed legacy sections out of the page."),
    }
    by_id = {region.id: region for region in regions}
    for feature in _FEATURES:
        placement = placements.get(feature.id)
        assert placement is not None, f"dashboard feature {feature.id} has no placement"
        region_id, note = placement
        assert region_id in by_id, f"dashboard feature {feature.id} targets missing region {region_id}"
        target = by_id[region_id]
        target.children.append(feature)
        feature.notes.append(note)


PAGE = Page(
    id="D",
    title="Dashboard",
    route="/admin",
    file=_PAGE,
    purpose="Shows what needs attention, the next meetings, term spending and recent activity in one responsive grid.",
    notes=[
        "The shell top bar carries the only page title; the body starts with the greeting line.",
        "Every block is a kit Surface with equal heights per row and 24px gaps.",
        "The page has no search, filter, sort or pagination state of its own.",
    ],
    children=[
        Region(
            id="D-R1",
            title="Dashboard greeting",
            does="Names the page in the top bar and greets the signed-in officer.",
            source=_PAGE,
            children=[_page_title, _greeting_line, _greeting_date, _welcome_target],
        ),
        Region(
            id="D-R2",
            title="To do",
            does="Shows attention links or the empty state.",
            source=_ATTENTION,
            children=[
                _attention_heading,
                _attention_list,
                _attention_row,
                _attention_empty,
            ],
        ),
        Region(
            id="D-R3",
            title="Next meetings",
            does="Shows the next meetings and a link to the meetings register.",
            source=_UPCOMING_MEETINGS,
            children=[_meetings_heading, _meetings_all, _meetings_list, _meeting_row, _meetings_empty],
        ),
        Region(
            id="D-R4",
            title="Spending and recent activity",
            does="Shows term spending beside readable audit entries.",
            source=_PAGE,
            children=[
                Region(
                    id="D-R9",
                    title="Spending this term",
                    does="Shows the balance figure and the category rows.",
                    source=_SPENDING_BARS,
                    children=[_spending_heading, _spending_balance, _spending_finances, _spending_list, _spending_row, _spending_empty],
                ),
                Region(
                    id="D-R10",
                    title="Recent activity",
                    does="Shows audit entries with names, plus the View-all dialog.",
                    source=_RECENT_CHANGES,
                    children=[_recent_heading, _recent_list, _recent_scroll, _recent_row, _recent_empty, _recent_view_all],
                ),
            ],
        ),
        Region(
            id="D-R7",
            title="Loading state",
            does="Shows the admin route skeleton while the page loads.",
            source=_ADMIN_LOADING,
            children=[_loading_state],
        ),
        Region(
            id="D-R8",
            title="Error state",
            does="Shows an alert and recovery controls if the admin route fails.",
            source=_ADMIN_ERROR,
            children=[
                _error_label,
                _error_heading,
                _error_retry,
                _error_back,
            ],
        ),
        Region(
            id="D-R11",
            title="Dashboard page styles",
            does="Sets the greeting, the 12-column grid, block rows, badges, bars and dialog trigger from tokens only.",
            source="styles/admin-page-dashboard.css",
        ),
        Region(
            id="D-R12",
            title="Dashboard data helpers",
            does="Builds the attention items, upcoming meetings, spending rows, recent activity and the greeting and date lines.",
            source=_DASHBOARD_DATA,
        ),
        Region(
            id="D-R14",
            title="Dashboard scroll region",
            does="Makes overflowing block lists keyboard reachable. In the activity dialog it measures the existing body scroller, preserving one scroll area.",
            source=_SCROLL_REGION,
        ),
        Region(
            id="D-R13",
            title="Dashboard component barrel",
            does="Re-exports the dashboard components and helpers that the route and the app shell import.",
            source=_BARREL,
        ),
        Region(
            id="D-R15",
            title="Dashboard help content",
            does="Explains attention items, meetings, term spending, balance rules and the private activity feed.",
            source="src/components/admin/help/content/dashboard.ts#content",
        ),
        Region(
            id="D-R16",
            title="Dashboard tour",
            does="Guides first-time officers through visible permitted blocks, then the menu and Help button.",
            source="src/components/admin/help/tours/dashboard.ts#tour",
        ),
    ],
)


def _assign_on_screen_ids(page: Page) -> None:
    elements: list[Element] = []

    def visit(node: Element | Region) -> None:
        if isinstance(node, Element):
            elements.append(node)
        elif isinstance(node, Region):
            for child in node.children:
                if isinstance(child, (Element, Region)):
                    visit(child)

    for child in page.children:
        if isinstance(child, (Element, Region)):
            visit(child)
    seen: set[str] = set()
    for element in elements:
        assert element.id not in seen, f"duplicate on-screen id {element.id}"
        seen.add(element.id)


_place_dashboard_features(PAGE)
_assign_on_screen_ids(PAGE)
