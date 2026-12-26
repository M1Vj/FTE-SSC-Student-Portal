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
        "Check the term and search Former officers before adding anyone. Mark as former officer preserves meeting history. Profile changes and deletion leave login rights unchanged. Manage sign-in access in Settings under Accounts (Officer accounts).",
        "Save an approved portrait separately with Upload photo or Replace photo → Save photo. Check the directory, portrait and public order signed out. Reload stale edits and order changes before deciding again.",
        "The shared list frame keeps the page static and extends the directory surface to the bottom padding. The desktop table and phone list scroll inside it; short viewports allow page scrolling with at least 240 px of rows.",
        "The page reads officers through adminReader. Meeting history and the attendance link require Meetings access. Creates, edits, photos and active-status changes use the officer server actions. The Photo field shows a 96px circular preview or initials, with Upload photo or Replace photo and Remove photo. Choose a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. In Crop photo, move and zoom the image, then choose Save photo to upload the square crop separately from the officer draft. The server checks file bytes, dimensions and officer-edit permission. Uploaded photos appear in the admin list and public officer cards after revalidation.",
        "The shell supplies the top-bar title. Check Test mode in the account menu. This page renders no second heading and no stat row, so the only page title is the topbar h1 written by usePageTitle.",
        "The page is one list surface: the kit PageToolbar (search, Filter, Sort, Add officer) sits directly above the single Surface that holds the ScrollTable, the phone list and the PaginationBar.",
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
                _feature("O-01", "Page title and primary action", "Shows the Officers title in the top bar and one Add officer action above the list.", EXPLORER_SOURCE),
                _el("O-101", Kind.HEADING, "Officers", "Names the /admin/officers page as its single h1, written by usePageTitle so the topbar owns it.", EXPLORER_SOURCE, options=["h1"], evidence=[PAGE_TEST]),
                _el("O-102", Kind.TEXT, "Officer directory help", "The help entry explains the directory and public changes. For on-screen guidance, open the account menu and choose Take a tour.", HELP_SOURCE, notes=["The officers.page entry is registered, but the top bar has no page help button."], evidence=[E2E]),
                _el("O-103", Kind.BUTTON, "Add officer", "Opens the Add officer dialog with an empty draft; it is the only primary action on the page.", EDITOR_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[E2E]),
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
                _el("O-107", Kind.INPUT_SEARCH, "Search officers", "Filters by name, position, committee or email as you type. The query lives in the q URL key, so reloading keeps it.", EXPLORER_SOURCE, evidence=[E2E]),
                _el("O-108", Kind.MENU, "Filter", "Opens the shared filter panel. On a wide screen it is a popover anchored under the button; on a phone it is a dialog with the same groups.", UI_FILTER_MENU, notes=["The badge counts each checked committee and adds one for Former officers. The panel supplies officers.filters, which currently has no visible help tip."], evidence=[E2E]),
                _el("O-109", Kind.CHECKBOX, "Former officers", "In Filter, check Former officers under Include to see them alongside active officers. This choice is stored in the former URL key.", EXPLORER_SOURCE, evidence=[E2E]),
                _el("O-110", Kind.MENU, "Sort", "Shows Public order by default. The menu also offers Name A–Z, Name Z–A, Position, Attendance high to low and Attendance low to high. Alternate sorts are stored in the sort URL key.", UI_SORT_MENU, notes=["The menu supplies officers.sort, which currently has no visible help tip."], evidence=[E2E]),
                Dialog(
                    id="O-D1",
                    title="Filter",
                    kind="popover",
                    opened_by="O-108",
                    does="Groups the committee choices and the former-officer toggle, with contextual counts and a reset.",
                    source=UI_FILTER_MENU,
                    status=_status(),
                    notes=["Phone widths render the same panel inside a modal dialog so the choices are not trapped in a narrow popover."],
                    children=[
                        _el("O-113", Kind.TEXT, "Filter options", "Titles the popover on wider screens. The phone dialog is titled Filter.", UI_FILTER_MENU),
                        _el("O-114", Kind.CHECKBOX, "Committee", "One checkbox per committee. Choosing several shows officers in any of them, and each count reflects the other active groups and the search.", EXPLORER_SOURCE, evidence=[E2E]),
                        _el("O-115", Kind.CHECKBOX, "Former officers", "The Include checkbox described in O-108.", EXPLORER_SOURCE),
                        _el("O-112", Kind.BUTTON, "Reset", "Clears committee choices and hides former officers. Search and sort stay in place. Use Clear all on the toolbar to clear the search too.", UI_FILTER_MENU, evidence=[E2E]),
                        _el("O-116", Kind.BUTTON, "Done", "Closes the filter panel and keeps every choice.", UI_FILTER_MENU),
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
                _el("O-117", Kind.SECTION, "Officer directory", "Holds the list and, when needed, the page controls.", EXPLORER_SOURCE),
                _el("O-118", Kind.TABLE, "Officers", "Shows the current page of matching officers in a table or a phone list.", TABLE_SOURCE, notes=["Phone rows show the name, position and status. The committee, attendance percentage and email appear when available."], evidence=[E2E]),
                _el("O-119", Kind.TABLE_COLUMN, "Officer", "Choose the row to open officer details. The table shows a portrait or initials beside the name, with the address or No email underneath.", TABLE_SOURCE, saves=Saves.NAVIGATES, evidence=[PAGE_TEST]),
                _el("O-120", Kind.TABLE_COLUMN, "Position", "Shows the officer's position.", TABLE_SOURCE),
                _el("O-121", Kind.TABLE_COLUMN, "Committee", "Shows the officer's committee.", TABLE_SOURCE),
                _el("O-122", Kind.TABLE_COLUMN, "Attendance", "Shows Present and Late as a share of recorded meetings with a thin track bar, or an em dash when nothing is recorded.", TABLE_SOURCE, notes=["The calculation excludes unrecorded meetings. The progress bar is named for the officer. Without Meetings access, a dash does not establish that the officer has no recorded attendance."], evidence=[UNIT]),
                _el("O-123", Kind.TABLE_COLUMN, "Status", "Shows Active or Former as a shared status chip.", TABLE_SOURCE),
                _el("O-127", Kind.BUTTON, "Previous", "Use Previous and Next to move through results, 25 at a time from 768px and 10 on phones. Both disappear when one page is enough.", UI_PAGINATION, notes=["The page number lives in the page URL key, so a reload or Back keeps the position."], evidence=[E2E]),
                _el("O-111", Kind.TEXT, "Result count", "There is no separate match total. When results span several pages, look for Page n of m between Previous and Next.", EXPLORER_SOURCE),
            ],
        ),
        Region(
            id="O-R4",
            title="Loading and error states",
            does="Explains what is happening while the directory loads and what to do when it cannot.",
            source=PAGE_LOADING_SOURCE,
            status=_status(),
            children=[
                _feature("O-04", "Loading and error states", "Shows loading bars while officers load and a retryable error card when the read fails.", STATES_SOURCE),
                _el("O-130", Kind.LOADING_STATE, "Loading officers", "The route shows loading bars with this accessible name while the reader runs.", STATES_SOURCE, evidence=[PAGE_LOADING_SOURCE]),
                _el("O-131", Kind.LOADING_STATE, "Loading officers", "The directory shows the same loading bars while it measures the screen.", EXPLORER_SOURCE),
                _el("O-132", Kind.ERROR_MESSAGE, "Could not load The officer list", "Retry refreshes the page to read the directory again. This error replaces the list.", STATES_SOURCE, evidence=[PAGE_TEST]),
                _el("O-133", Kind.BUTTON, "Retry", "Re-runs the officers read after a failure.", UI_STATES, evidence=[PAGE_TEST]),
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
                _el("O-134", Kind.EMPTY_STATE, "No officers match these filters", "Check the search and filters. An empty directory says No officers yet and invites you to add an officer.", EXPLORER_SOURCE, evidence=[PAGE_TEST]),
                _el("O-135", Kind.BUTTON, "Clear filters", "Clears the search and committees and hides former officers. If only former officers remain hidden, choose Include former officers to see them.", EXPLORER_SOURCE, evidence=[PAGE_TEST]),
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
                _el("O-106", Kind.BUTTON, "Save order", "Saves a changed ranking for the Officers page and the public directory. After an unconfirmed save, choose Reload and check the order before trying again.", ORDER_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, ORDER_E2E]),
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
                _el("O-140", Kind.LINK, "Email", "Choose the address to open your mail app. If the officer has no address, the field reads Not added.", SHEET_SOURCE, saves=Saves.NAVIGATES),
                _el("O-174", Kind.FEATURE, "Photo", "Shows a 96px portrait or initials. Upload photo and Replace photo open Crop photo for a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. Save photo uploads the crop. Remove photo takes effect immediately. Photo changes save separately from officer details.", PHOTO_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, "tests/e2e/officer-photos.spec.ts", "tests/officer-photo-actions.test.ts"]),
                _el("OFF-PHOTO-CROP", Kind.FEATURE, "Save photo", "In Crop photo, adjust the square crop or choose Reset. Save photo uploads it separately. Cancel returns to officer details. Check the portrait before repeating a failed upload.", "src/components/admin/officers/officer-photo-cropper.tsx", saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, "tests/e2e/officer-photo-crop.spec.ts"]),
                _el("OFF-PHOTO-CROP-AREA", Kind.FEATURE, "Photo crop area", "Move the photo by dragging or using the arrow keys. Zoom by pinching, scrolling or pressing plus and minus.", "src/components/admin/officers/officer-photo-crop-stage.tsx", saves=Saves.ON_SCREEN_ONLY, evidence=["tests/e2e/officer-photo-crop.spec.ts", "tests/officer-photo-crop-math.test.ts"]),
                _el("O-141", Kind.LINK, "Take attendance in Meetings", "Opens Meetings to take attendance. The link appears only with Meetings access.", SHEET_SOURCE, saves=Saves.NAVIGATES),
                _el("O-142", Kind.LIST, "Attendance history", "Shows up to ten recent recorded meetings, newest first, with dates and attendance. Unexcused appears as Absent. Check Meetings access before interpreting an empty history. The list percentage uses all recorded meetings.", SHEET_SOURCE),
                _el("O-145", Kind.BUTTON, "Edit", "Opens the form in the same dialog. The heading reads Edit followed by the officer’s name.", SHEET_SOURCE),
                _el("O-146", Kind.BUTTON, "Mark as former officer", "Pushes the Mark as former officer? confirmation, where a reason is required.", STATUS_SOURCE),
                _el("O-147", Kind.BUTTON, "Restore as active", "Immediately restores a former officer’s profile without asking for a reason. Check the term and identity first. Sign-in access is separate.", STATUS_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, E2E]),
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
                _el("O-150", Kind.TEXT, "They’ll be hidden from new attendance lists. Their history stays.", "Says what the change does to attendance lists and to the kept history before anything is saved.", STATUS_SOURCE),
                _el("O-151", Kind.TEXTAREA, "Reason", "Why the officer is stepping down. Between 10 and 500 characters, saved with your name in the history.", STATUS_SOURCE),
                _el("O-152", Kind.BUTTON, "Mark as former officer", "Saves the reason and the change together. The button shows a pending state and refuses a second submit.", STATUS_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, E2E]),
                _el("O-153", Kind.BUTTON, "Cancel", "Asks before discarding a typed reason. Choose Keep editing to return to it.", SHEET_SOURCE),
                _el("O-154", Kind.BUTTON, "Back", "Returns to officer details without saving and retains the reason in the open dialog.", UI_DIALOG),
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
            notes=["A new entry uses a creation key. An edit checks the version you opened. If someone else has saved changes, copy your draft and compare it with the latest details before trying again."],
            children=[
                _el("O-160", Kind.INPUT_TEXT, "Full name", "The officer's name, 2 to 80 characters. Required.", FORM_SOURCE),
                _el("O-161", Kind.INPUT_TEXT, "Position", "The officer's role, 2 to 80 characters. Required.", FORM_SOURCE),
                _el("O-162", Kind.SELECT, "Committee (optional)", "Leave No committee selected, pick an existing committee or choose New committee… and enter 2 to 120 characters in New committee name.", FORM_SOURCE, options=["No committee", "<each existing committee>", "New committee…"]),
                _el("O-163", Kind.INPUT_EMAIL, "Email", "The officer's email, up to 254 characters. Optional.", FORM_SOURCE),
                _el("O-164", Kind.INPUT_TEXT, "Office hours", "Optionally enter when the officer is available, up to 80 characters.", FORM_SOURCE, notes=["This is the only field that is not paired, so it uses the full dialog width."]),
                _el("O-165", Kind.BUTTON, "Add officer", "Submits a new profile. When editing, choose Save changes. If the save is uncertain, use “Check the officer directory in a new tab” before closing the form. For a missing new entry, choose “I checked. Allow retry” if offered and retry the same draft.", EDITOR_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[OFFICER_ACTIONS, E2E]),
                _el("O-166", Kind.BUTTON, "Cancel", "Asks before discarding a changed draft. Choose Keep editing to retain it. Copy any changes you need before closing.", EDITOR_SOURCE),
                _el("O-167", Kind.ERROR_MESSAGE, "There is a problem", "Review the errors above the form and beside the fields. A server error can replace this heading.", "src/components/admin/ui/core.tsx#ErrorSummary", evidence=[FORM_SOURCE]),
                _el("O-168", Kind.BUTTON, "Back", "Returns to officer details. If you changed the draft, choose Keep editing or Discard changes first.", UI_DIALOG),
            ],
        ),
        Dialog(
            id="O-D5",
            title="Officer history",
            kind="dialog",
            opened_by="O-205",
            does="The title combines the officer’s name with history. Review the recorded actions, who made them and when.",
            source=SHEET_SOURCE,
            status=_status(),
            notes=["A failure to load the history shows an unavailable state with Retry, never an empty history."],
            children=[
                _el("O-200", Kind.LIST, "History entries", "Each event shows an action, the actor or a fallback name, Manila time and any recorded reason. A field-by-field comparison may be unavailable.", "src/components/admin/ui/history.tsx", evidence=[E2E]),
                _el("O-201", Kind.LIST, "History is unavailable right now.", "Choose Retry if the first page fails. If older events fail, the loaded events stay visible. Choose Retry older events.", "src/components/admin/ui/history.tsx", evidence=[E2E]),
                _el("O-202", Kind.BUTTON, "Retry", "Re-runs the history read.", "src/components/admin/ui/history.tsx"),
                _el("O-203", Kind.BUTTON, "Older events", "Loads the next page when more history is available.", "src/components/admin/ui/history.tsx", evidence=[E2E]),
                _el("O-204", Kind.BUTTON, "Close", "Closes the officer dialog, with a discard prompt if a reason is pending. Choose Back to return to officer details.", UI_DIALOG),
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
                _el("O-170", Kind.TEXT, "The officer details you changed will be lost.", "Discard changes removes local edits. If a save was uncertain, check the directory before starting another entry.", EDITOR_SOURCE),
                _el("O-171", Kind.BUTTON, "Keep editing", "Closes the warning and returns to the draft with every field intact.", EDITOR_SOURCE),
                _el("O-172", Kind.BUTTON, "Discard changes", "Discards the draft. A new entry closes. An edit returns to officer details.", EDITOR_SOURCE),
                _el("O-173", Kind.BUTTON, "Back", "Returns to the draft from the warning.", UI_DIALOG),
            ],
        ),
    ],
)

APP = App(title="Admin", pages=[PAGE])
