from model import *

PAGE_SOURCE = "app/(admin)/admin/officers/page.tsx"
PAGE_STYLES_SOURCE = "styles/admin-page-officers.css"
EXPLORER_SOURCE = "src/components/admin/officers/officers-explorer.tsx"
TABLE_SOURCE = "src/components/admin/officers/officers-table.tsx"
SHEET_SOURCE = "src/components/admin/officers/officer-sheet.tsx"
PHOTO_SOURCE = "src/components/admin/officers/officer-photo.tsx"
STATUS_SOURCE = "src/components/admin/officers/officer-status-controls.tsx"
EDITOR_SOURCE = "src/components/admin/officers/officer-editor-dialog.tsx"
ORDER_SOURCE = "src/components/admin/officers/officer-order-dialog.tsx"
ORDER_E2E = "tests/e2e/officer-public-ranking.spec.ts"
FORM_SOURCE = "src/components/admin/officers/officer-editor-form.tsx"
HELPERS_SOURCE = "src/components/admin/officers/officers-helpers.ts"
STATES_SOURCE = "src/components/admin/officers/officers-page-states.tsx"
PAGE_LOADING_SOURCE = "app/(admin)/admin/officers/loading.tsx"
HELP_SOURCE = "src/components/admin/help/content/officers.ts"
UI_PAGE_TOOLBAR = "src/components/admin/ui/page-toolbar.tsx"
UI_FILTER_MENU = "src/components/admin/ui/filter-menu.tsx"
UI_SORT_MENU = "src/components/admin/ui/sort-menu.tsx"
UI_SCROLL_TABLE = "src/components/admin/ui/scroll-table.tsx"
UI_PAGINATION = "src/components/admin/ui/pagination-bar.tsx"
UI_SURFACE = "src/components/admin/ui/surface.tsx"
UI_STATES = "src/components/admin/ui/states.tsx"
UI_DIALOG = "src/components/admin/ui/dialogs.tsx"
OFFICER_ACTIONS = "src/server/admin/actions/officers.ts"
E2E = "tests/e2e/admin-officers.spec.ts"
UNIT = "tests/admin-officers-v3.test.ts"
HELPERS_TEST = "tests/admin-officers-helpers.test.ts"
PAGE_TEST = "tests/admin-officers-page.test.ts"
SHOT_LIST_1440 = "tmp/admin-loop/shots-OFF/officers-list-1440-light.png"
SHOT_LIST_390 = "tmp/admin-loop/shots-OFF/officers-list-390-dark.png"
SHOT_LIST_320 = "tmp/admin-loop/shots-OFF/officers-list-320-light.png"
SHOT_FILTER_1440 = "tmp/admin-loop/shots-OFF/officers-filter-1440-light.png"
SHOT_FILTER_390 = "tmp/admin-loop/shots-OFF/officers-filter-390-light.png"
SHOT_SORT_1440 = "tmp/admin-loop/shots-OFF/officers-sort-1440-light.png"
SHOT_DETAIL_1440 = "tmp/admin-loop/shots-OFF/officers-detail-1440-light.png"
SHOT_DETAIL_390 = "tmp/admin-loop/shots-OFF/officers-detail-390-light.png"
SHOT_DETAIL_320 = "tmp/admin-loop/shots-OFF/officers-detail-320-dark.png"
SHOT_STATUS_1440 = "tmp/admin-loop/shots-OFF/officers-status-1440-light.png"
SHOT_STATUS_320 = "tmp/admin-loop/shots-OFF/officers-status-320-dark.png"
SHOT_EDIT_1440 = "tmp/admin-loop/shots-OFF/officers-edit-1440-light.png"
SHOT_EDIT_390 = "tmp/admin-loop/shots-OFF/officers-edit-390-dark.png"
SHOT_ADD_1440 = "tmp/admin-loop/shots-OFF/officers-add-error-1440-light.png"
SHOT_ADD_320 = "tmp/admin-loop/shots-OFF/officers-add-error-320-light.png"


def _status() -> Status:
    return Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)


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
        status=_status(),
        source=source,
        options=options or [],
        notes=notes or [],
        evidence=evidence or [],
    )


def _feature(id: str, label: str, does: str, source: str, notes: list[str] | None = None) -> Element:
    element = _el(id, Kind.FEATURE, label, does, source, notes=notes)
    return element


PAGE = Page(
    id="O",
    title="Officers",
    route="/admin/officers",
    file=PAGE_SOURCE,
    purpose="Keep the council's officer list, photos and contact details up to date.",
    status=_status(),
    notes=[
        "The shared list frame keeps the page static and extends the directory surface to the bottom padding. The desktop table and phone list scroll inside it; short viewports allow page scrolling with at least 240 px of rows.",
        "The page reads officers and meetings through adminReader. Creates, edits, photos and active-status changes use the officer server actions. The Photo field shows a 96px circular preview or initials, with Upload photo or Replace photo and Remove photo. Choose a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. In Crop photo, move and zoom the image, then choose Save photo to upload the square crop separately from the officer draft. The server checks file bytes, dimensions and officer-edit permission. Uploaded photos appear in the admin list and public officer cards after revalidation.",
        "The shell supplies the topbar title and Test mode notice. This page renders no second heading and no stat row, so the only page title is the topbar h1 written by usePageTitle.",
        "The page is one list surface: the kit PageToolbar (search, Filter, Sort, Add officer) sits directly above the single Surface that holds the ScrollTable, the phone list and the PaginationBar.",
        "Current screenshots in tmp/admin-loop/shots-OFF cover 1440, 834, 390 and 320 in light and dark with the entrance animation disabled.",
    ],
    children=[
        Element(id="OFF-MOBILE-EMAIL", kind=Kind.FEATURE, label=".admin-officers-mobile-email", does="Wraps the officer table's authorized email text within the mobile row.", source=PAGE_STYLES_SOURCE),
        Region(
            id="O-R1",
            title="Page title and primary action",
            does="Names the page once and offers the one action that adds an officer.",
            source=EXPLORER_SOURCE,
            status=_status(),
            children=[
                _feature("O-01", "Page title and primary action", "Shows the topbar title, the page help, and one Add officer action above the list.", EXPLORER_SOURCE),
                _el("O-101", Kind.HEADING, "Officers", "Names the /admin/officers page as its single h1, written by usePageTitle so the topbar owns it.", EXPLORER_SOURCE, options=["h1"], evidence=[PAGE_TEST]),
                _el("O-102", Kind.TEXT, "Officer directory help", "Explains what the directory is, what changing an officer changes, and what the public sees, from the page help tip beside the title.", HELP_SOURCE, notes=["Registry id officers.page. Filter and sort help lives inside its own popover, never as a loose toolbar icon."], evidence=[E2E]),
                _el("O-103", Kind.BUTTON, "Add officer", "Opens the Add officer dialog with an empty draft; it is the only primary action on the page.", EDITOR_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[SHOT_ADD_1440, SHOT_ADD_320, E2E]),
                _el("O-104", Kind.BUTTON, "Arrange public order", "Opens the current term's full ranking, including former officers.", ORDER_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[ORDER_E2E]),
            ],
        ),
        Region(
            id="O-R2",
            title="Search, committee filter and sort",
            does="Narrows the directory with a search box, a multi-select committee filter and a former-officer toggle, and orders it with the shared sort menu.",
            source=EXPLORER_SOURCE,
            status=_status(),
            children=[
                _feature("O-02", "Search, committee filter and sort", "Puts search, the Filter popover and the Sort menu in one row before the list surface.", UI_PAGE_TOOLBAR),
                _el("O-107", Kind.INPUT_SEARCH, "Search officers", "Filters by name, position, committee or email as you type. The query lives in the q URL key, so a reload or Back keeps it.", UI_PAGE_TOOLBAR, evidence=[SHOT_LIST_1440, E2E]),
                _el("O-108", Kind.MENU, "Filter officers", "Opens the shared filter panel. On a wide screen it is a popover anchored under the button; on a phone it is a dialog with the same groups.", UI_FILTER_MENU, notes=["The trigger label shows the number of active filters. The panel help tip is registry id officers.filters."], evidence=[SHOT_FILTER_1440, SHOT_FILTER_390, E2E]),
                _el("O-109", Kind.SWITCH, "Former officers", "A toggle inside the filter panel. Off hides former officers; on includes them. It shares the former URL key with the table toggle.", EXPLORER_SOURCE, evidence=[E2E]),
                _el("O-110", Kind.MENU, "Sort officers", "Shows Public order by default. The menu also offers Name A–Z, Name Z–A, Position, and both directions of Attendance. Alternate sorts are stored in the sort URL key.", UI_SORT_MENU, notes=["The menu help tip is registry id officers.sort."], evidence=[SHOT_SORT_1440, E2E]),
                Dialog(
                    id="O-D1",
                    title="Filter officers",
                    kind="popover",
                    opened_by="O-108",
                    does="Groups the committee choices and the former-officer toggle, with contextual counts and a reset.",
                    source=UI_FILTER_MENU,
                    status=_status(),
                    notes=["Phone widths render the same panel inside a modal dialog so the choices are not trapped in a narrow popover."],
                    children=[
                        _el("O-113", Kind.TEXT, "Filter options", "Titles the panel and carries the filter help tip.", UI_FILTER_MENU),
                        _el("O-114", Kind.CHECKBOX, "Committee", "One checkbox per committee. Choosing several shows officers in any of them, and each count reflects the other active groups and the search.", EXPLORER_SOURCE, evidence=[E2E]),
                        _el("O-115", Kind.SWITCH, "Former officers", "The former-officer toggle inside the panel, described in O-109.", EXPLORER_SOURCE),
                        _el("O-112", Kind.BUTTON, "Reset filters", "Clears the committee choices and the former-officer toggle, leaving the search and sort untouched.", UI_FILTER_MENU, evidence=[E2E]),
                        _el("O-116", Kind.BUTTON, "Close", "Closes the filter panel and keeps every choice.", UI_FILTER_MENU),
                    ],
                ),
            ],
        ),
        Region(
            id="O-R3",
            title="Officer directory and attendance",
            does="Shows the matching officers with their recorded attendance and whether they are active or former.",
            source=TABLE_SOURCE,
            status=_status(),
            children=[
                _feature("O-03", "Officer directory and attendance", "Shows officer details, recorded attendance, and active or former status in one scrollable list.", TABLE_SOURCE),
                _el("O-117", Kind.SECTION, "Officer list", "The single surface card that holds the result summary, the list and the pagination bar.", UI_SURFACE, evidence=[SHOT_LIST_1440, SHOT_LIST_390]),
                _el("O-118", Kind.TABLE, "Officers", "Renders the current page of matching officers as a ScrollTable from 768px and a complete list below 768px.", UI_SCROLL_TABLE, notes=["Phone rows keep every column: name and email, position, committee, attendance and status."], evidence=[SHOT_LIST_1440, SHOT_LIST_390, SHOT_LIST_320, E2E]),
                _el("O-119", Kind.TABLE_COLUMN, "Officer", "Shows a 40px initials avatar, the officer name and the email below it; the name opens the detail dialog.", TABLE_SOURCE, saves=Saves.NAVIGATES, evidence=[PAGE_TEST]),
                _el("O-120", Kind.TABLE_COLUMN, "Position", "Shows the officer's position.", TABLE_SOURCE),
                _el("O-121", Kind.TABLE_COLUMN, "Committee", "Shows the officer's committee.", TABLE_SOURCE),
                _el("O-122", Kind.TABLE_COLUMN, "Attendance", "Shows Present and Late as a share of recorded meetings with a thin track bar, or an em dash when nothing is recorded.", TABLE_SOURCE, notes=["Not recorded meetings do not increase the denominator. The bar is decorative; the percentage carries the value for assistive technology."], evidence=[SHOT_LIST_1440, UNIT]),
                _el("O-123", Kind.TABLE_COLUMN, "Status", "Shows Active or Former as a shared status chip.", TABLE_SOURCE, evidence=[SHOT_DETAIL_390]),
                _el("O-127", Kind.BUTTON, "Previous page / Next page", "Moves through results 25 at a time from 768px and 10 at a time on phones, and is hidden when everything fits on one page.", UI_PAGINATION, notes=["The page number lives in the page URL key, so a reload or Back keeps the position."], evidence=[SHOT_LIST_1440, E2E]),
                _el("O-111", Kind.TEXT, "Result count", "Says how many officers the current filters match, for example 4 officers active.", EXPLORER_SOURCE, evidence=[SHOT_LIST_1440, SHOT_LIST_390]),
            ],
        ),
        Region(
            id="O-R4",
            title="Loading and error states",
            does="Explains what is happening while the directory loads and what to do when it cannot.",
            source=STATES_SOURCE,
            status=_status(),
            children=[
                _feature("O-04", "Loading and error states", "Shows a loading line while officers load and a retryable error card when the read fails.", STATES_SOURCE),
                _el("O-130", Kind.LOADING_STATE, "Loading officers", "A titled loading line shown by the route while the reader runs.", PAGE_LOADING_SOURCE),
                _el("O-131", Kind.LOADING_STATE, "Loading officers", "The same titled loading line shown inside the page when officers are read on the client.", STATES_SOURCE),
                _el("O-132", Kind.ERROR_MESSAGE, "We could not load the officers", "Says what failed and offers Retry, which re-runs the read. It replaces the list rather than showing an empty directory.", PAGE_SOURCE, evidence=[PAGE_TEST]),
                _el("O-133", Kind.BUTTON, "Retry", "Re-runs the officers read after a failure.", PAGE_SOURCE, evidence=[PAGE_TEST]),
            ],
        ),
        Region(
            id="O-R5",
            title="Empty directory",
            does="Explains an empty result and offers the way out.",
            source=HELPERS_SOURCE,
            status=_status(),
            children=[
                _feature("O-05", "Empty directory", "Explains why no officers match and points at the way to widen the search.", HELPERS_SOURCE),
                _el("O-134", Kind.EMPTY_STATE, "No officers found", "Says that no officer matches the current search and filters.", HELPERS_SOURCE, evidence=[PAGE_TEST]),
                _el("O-135", Kind.BUTTON, "Clear search and filters", "A secondary action that resets the search, the committee choices and the former-officer toggle so the full list returns.", HELPERS_SOURCE, evidence=[PAGE_TEST]),
            ],
        ),
        Dialog(
            id="O-D7",
            title="Arrange public order",
            kind="dialog",
            opened_by="O-104",
            does="Sets the order of the current term's public officer list. The active officer nearest the top appears first. New officers start at the bottom.",
            source=ORDER_SOURCE,
            status=_status(),
            notes=[
                "Former officers keep their place and carry the Hidden from public tag.",
                "Drag a handle or use the Move up and Move down buttons. With a handle focused, press Space or Enter to pick up or drop and use the arrow keys to move. Escape cancels the pickup.",
                "Cancel asks before discarding a changed order. If another officer saved first, Reload fetches the latest order.",
            ],
            children=[
                _el("O-105", Kind.LIST, "Public officer order", "Lists all current-term officers, with rank, name, position, drag handle, and move buttons.", ORDER_SOURCE, evidence=[ORDER_E2E]),
                _el("O-106", Kind.BUTTON, "Save order", "Saves a changed ranking for the Officers page and the public directory.", ORDER_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, ORDER_E2E]),
            ],
        ),
        Dialog(
            id="O-D2",
            title="Officer details",
            kind="dialog",
            opened_by="O-119",
            does="Shows one officer's contact details and attendance history, and is the parent view for the other officer dialogs.",
            source=SHEET_SOURCE,
            status=_status(),
            notes=[
                "Only one dialog is open at a time. History, Edit, Mark as former and the discard warning replace this view through the shared stack, so a draft and the scroll position survive.",
                "On phones the same dialog fills the width from 320px up.",
            ],
            children=[
                _el("O-140", Kind.LINK, "mara.calder@fte-ssc.example", "Opens the officer's email address in the mail app.", SHEET_SOURCE, saves=Saves.NAVIGATES),
                _el("O-174", Kind.FEATURE, "Photo", "Shows a 96px portrait or initials. Upload photo and Replace photo open Crop photo for a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. Save photo uploads the crop. Remove photo takes effect immediately. Photo changes save separately from officer details.", PHOTO_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, "tests/e2e/officer-photos.spec.ts", "tests/officer-photo-actions.test.ts"]),
                _el("OFF-PHOTO-CROP", Kind.FEATURE, "Crop photo", "Zoom or reset the square crop. Save photo uploads it and Cancel returns to the officer details.", "src/components/admin/officers/officer-photo-cropper.tsx", saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, "tests/e2e/officer-photo-crop.spec.ts"]),
                _el("OFF-PHOTO-CROP-AREA", Kind.FEATURE, "Photo crop area", "Move the photo by dragging or using the arrow keys. Zoom by pinching, scrolling or pressing plus and minus.", "src/components/admin/officers/officer-photo-crop-stage.tsx", saves=Saves.ON_SCREEN_ONLY, evidence=["tests/e2e/officer-photo-crop.spec.ts", "tests/officer-photo-crop-math.test.ts"]),
                _el("O-141", Kind.LINK, "Take attendance in Meetings", "Opens Meetings for the attendance record.", SHEET_SOURCE, saves=Saves.NAVIGATES),
                _el("O-142", Kind.LIST, "Attendance history", "Lists the officer's recorded meetings newest first with a Present, Late or Absent chip and the meeting date.", SHEET_SOURCE, evidence=[SHOT_DETAIL_1440, SHOT_DETAIL_390, SHOT_DETAIL_320]),
                _el("O-145", Kind.BUTTON, "Edit", "Pushes the Edit officer view onto the same dialog.", SHEET_SOURCE, evidence=[SHOT_DETAIL_390]),
                _el("O-146", Kind.BUTTON, "Mark as former officer", "Pushes the Mark as former officer? confirmation, where a reason is required.", STATUS_SOURCE, evidence=[SHOT_STATUS_1440]),
                _el("O-147", Kind.BUTTON, "Restore as active", "Returns a former officer to active without a reason. Only shown for a former officer.", STATUS_SOURCE, evidence=[E2E]),
                _el("O-148", Kind.CHIP, "Present", "The attendance outcome chip for a recorded meeting.", SHEET_SOURCE),
            ],
        ),
        Dialog(
            id="O-D3",
            title="Mark as former officer?",
            kind="dialog",
            opened_by="O-146",
            does="Asks for the reason before an officer leaves the active list, then keeps the history.",
            source=STATUS_SOURCE,
            status=_status(),
            notes=[
                "Focus moves to the dialog's first cancel control, so pressing Enter cannot submit the change by accident.",
                "A rejected save keeps every typed character, moves focus to the reason field and shows the message inline.",
            ],
            children=[
                _el("O-150", Kind.TEXT, "They'll be hidden from new attendance lists. Their history stays.", "Says what the change does to attendance lists and to the kept history before anything is saved.", STATUS_SOURCE),
                _el("O-151", Kind.TEXTAREA, "Reason", "Why the officer is stepping down. Between 10 and 500 characters, saved with the officer's name in the history.", STATUS_SOURCE, evidence=[SHOT_STATUS_1440, SHOT_STATUS_320]),
                _el("O-152", Kind.BUTTON, "Mark as former officer", "Saves the reason and the change together. The button shows a pending state and refuses a second submit.", STATUS_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, E2E]),
                _el("O-153", Kind.BUTTON, "Cancel", "Leaves the officer active and keeps the typed reason.", STATUS_SOURCE),
                _el("O-154", Kind.BUTTON, "Back", "Returns to the officer details view without saving.", UI_DIALOG),
            ],
        ),
        Dialog(
            id="O-D4",
            title="Add officer / Edit officer",
            kind="dialog",
            opened_by="O-103",
            does="Adds an officer or edits an existing one, with a committee choice that can create a new committee.",
            source=FORM_SOURCE,
            status=_status(),
            notes=["Every write sends the officer version the reader supplied, so a stale edit is refused with a message instead of overwriting someone else's change."],
            children=[
                _el("O-160", Kind.INPUT_TEXT, "Full name", "The officer's name, 2 to 80 characters. Required.", FORM_SOURCE, evidence=[SHOT_EDIT_1440]),
                _el("O-161", Kind.INPUT_TEXT, "Position", "The officer's role, 2 to 80 characters. Required.", FORM_SOURCE, evidence=[SHOT_EDIT_1440]),
                _el("O-162", Kind.SELECT, "Committee", "Chooses an existing committee or a new committee name, up to 80 characters. Required.", FORM_SOURCE, options=["New committee\u2026", "<each existing committee>"], evidence=[SHOT_EDIT_1440, SHOT_EDIT_390]),
                _el("O-163", Kind.INPUT_EMAIL, "Email", "The officer's email, up to 254 characters. Optional.", FORM_SOURCE, evidence=[SHOT_EDIT_1440]),
                _el("O-164", Kind.INPUT_TEXT, "Office hours", "When the officer can be found, up to 80 characters, with an example hint. Optional.", FORM_SOURCE, notes=["This is the only field that is not paired, so it uses the full dialog width."], evidence=[SHOT_EDIT_1440]),
                _el("O-165", Kind.BUTTON, "Add officer / Save changes", "Saves the officer. The button shows a pending state and refuses a second submit.", EDITOR_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, SHOT_ADD_1440, E2E]),
                _el("O-166", Kind.BUTTON, "Cancel", "Closes the dialog and keeps the typed values for the next visit.", EDITOR_SOURCE),
                _el("O-167", Kind.ERROR_MESSAGE, "Check the highlighted fields", "Lists what needs fixing above the form; each message is repeated under its own field.", FORM_SOURCE, evidence=[SHOT_ADD_1440, SHOT_ADD_320]),
                _el("O-168", Kind.BUTTON, "Back", "Returns from Edit officer to the officer details view.", UI_DIALOG),
            ],
        ),
        Dialog(
            id="O-D5",
            title="Mara Calder history",
            kind="dialog",
            opened_by="O-205",
            does="Lists every recorded change to one officer with its field, previous and new value, author and time.",
            source=SHEET_SOURCE,
            status=_status(),
            notes=["A failure to load the history shows an unavailable state with Retry, never an empty history."],
            children=[
                _el("O-200", Kind.LIST, "History entries", "One row per recorded change, newest first, with the field name, the old and new value, who made it and when.", SHEET_SOURCE, evidence=[SHOT_DETAIL_390, E2E]),
                _el("O-201", Kind.LIST, "History unavailable", "Shown with Retry when the history read fails.", SHEET_SOURCE, evidence=[E2E]),
                _el("O-202", Kind.BUTTON, "Retry", "Re-runs the history read.", SHEET_SOURCE),
                _el("O-203", Kind.BUTTON, "Older changes", "Loads the next page of history entries.", SHEET_SOURCE, evidence=[E2E]),
                _el("O-204", Kind.BUTTON, "Close", "Closes the history and returns focus to the row that opened it.", UI_DIALOG),
                _el("O-205", Kind.BUTTON, "History", "Opens the history view from the officer details dialog.", SHEET_SOURCE, evidence=[E2E]),
            ],
        ),
        Dialog(
            id="O-D6",
            title="Discard unsaved changes?",
            kind="dialog",
            opened_by="O-166",
            does="Asks before a dirty officer draft is thrown away.",
            source=EDITOR_SOURCE,
            status=_status(),
            children=[
                _el("O-170", Kind.TEXT, "You'll lose the changes you made", "Says what will be lost and that nothing was saved yet.", EDITOR_SOURCE),
                _el("O-171", Kind.BUTTON, "Keep editing", "Closes the warning and returns to the draft with every field intact.", EDITOR_SOURCE),
                _el("O-172", Kind.BUTTON, "Discard changes", "Closes the dialog and throws the draft away.", EDITOR_SOURCE),
                _el("O-173", Kind.BUTTON, "Back", "Returns to the draft from the warning.", UI_DIALOG),
            ],
        ),
    ],
)

APP = App(title="Admin", pages=[PAGE])
