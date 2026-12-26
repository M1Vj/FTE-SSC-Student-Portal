from model import *

PAGE_SOURCE = "app/(admin)/admin/records/page.tsx"
PAGE_STYLES_SOURCE = "styles/admin-page-records.css"
EXPLORER_SOURCE = "src/components/admin/records/records-explorer.tsx"
LOAD_ERROR_SOURCE = "src/components/admin/records/records-load-error.tsx"
FILTER_SOURCE = "src/components/admin/records/records-explorer.tsx"
FORM_SOURCE = "src/components/admin/records/record-form-dialog.tsx"
DETAIL_SOURCE = "src/components/admin/records/record-detail-dialog.tsx"
HELPERS_SOURCE = "src/components/admin/records/records-helpers.ts"
DIALOGS_SOURCE = "src/components/admin/ui/dialogs.tsx"
RECORD_ACTIONS = "src/server/admin/actions/records.ts"
RECORDS_EVIDENCE = ["tests/admin-records.test.ts", "tests/e2e/admin-records.spec.ts"]


def _feature(
    id: str,
    label: str,
    does: str,
    notes: list[str] | None = None,
    *,
    rev: Mark = Mark.DONE,
    evidence: list[str] | None = None,
) -> Element:
    return Element(
        id=id,
        kind=Kind.FEATURE,
        label=label,
        does=does,
        status=Status(rev=rev, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.TODO),
        source=PAGE_SOURCE,
        notes=notes or [],
        evidence=evidence if evidence is not None else ["tests/e2e/admin-records.spec.ts"],
    )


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
    status: Status | None = None,
) -> Element:
    return Element(
        id=id,
        kind=kind,
        label=label,
        does=does,
        saves=saves,
        status=status or Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.TODO),
        source=source,
        options=options or [],
        notes=notes or [],
        evidence=evidence if evidence is not None else RECORDS_EVIDENCE,
    )


PAGE = Page(
    id="R",
    title="Records",
    route="/admin/records",
    file=PAGE_SOURCE,
    purpose="Organise council documents and choose which records the public can see.",
    notes=[
        "The shared list frame fills the remaining viewport, including when filtering to one record or no results. Only the table or phone list scrolls; short viewports retain a 240 px row region and allow page scrolling.",
        "If a previous attempt appears after reopening, enter the original details to check it. Only a reference survives. Check Records by term, title, type, date and record number if recovery fails. Escalate conflicts and term changes.",
        "Check History and correction availability for locked records. Retry correction settings rechecks a failed read. Never change publication to unlock editing. Check Documents signed out and inspect file links separately.",
        "R-03 describes the current responsive register: record titles open the detail dialog, and the separate file link opens only a safe file URL; there are no row-selection checkboxes.",
        "Add record saves details only. Verify the displayed term. If the response drops keep the form open and use Check save. A match recovers the saved draft.",
        "The rebuilt page uses the shared admin UI kit and responsive Playwright checks.",
    ],
    children=[
        Region(
            id="R-R1",
            title="Page heading and add record",
            does="Introduces the records workspace and opens the form for adding a council document.",
            source=EXPLORER_SOURCE,
            children=[
                _feature(
                    "R-01",
                    "Page header",
                    "Introduces the register. Status totals were removed: there are no stat tiles.",
                ),
                _feature(
                    "R-05",
                    "Add or edit record details",
                    "Open Add record or Edit details to save the title, type and document date.",
                    ["File selection is disabled in both forms. Existing links are separate."],
                ),
                _el("R-101", Kind.HEADING, "Records", "Names the records page.", EXPLORER_SOURCE),
                _el("R-102", Kind.TEXT, "Records page description", "Use Records to organise council documents and control public visibility. The toolbar follows the title without an introductory paragraph.", EXPLORER_SOURCE),
                _el("R-103", Kind.BUTTON, "Add record", "Opens the record form in add mode.", EXPLORER_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
        Region(
            id="R-R2",
            title="Status visibility",
            does="Shows each record status as a chip in its row; choose Filter to narrow the list by status. There are no stat tiles.",
            source=EXPLORER_SOURCE,
            children=[
                _el("R-104", Kind.CHIP, "Record status chips", "Shows the public-facing status label in each row and on the detail dialog.", EXPLORER_SOURCE),
                _el("R-105", Kind.TEXT, "Status", "Open Filter and select one status, or choose All.", EXPLORER_SOURCE),
            ],
        ),
        Region(
            id="R-R3",
            title="Search and filters",
            does="Use the toolbar to search, filter and sort. Filter opens a popover on wider screens and a dialog on phones.",
            source=EXPLORER_SOURCE,
            children=[
                _feature(
                    "R-02",
                    "Record type filters, status and sort filters, search, pages",
                    "Selects any combination of record types through checkboxes in Filter; type counts reflect the current search and status. There is no type-chip row.",
                ),
                _el("R-108", Kind.INPUT_SEARCH, "Search records", "Matches the query against record title, ID, or type after a 300 ms debounce and updates the URL.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, notes=["Placeholder: Title or record number."]),
                _el("R-109", Kind.BUTTON, "Filter", "Opens Status and Type. The badge counts active groups, even if several types are selected.", EXPLORER_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Always rendered in the toolbar."]),
                Dialog(
                    id="R-D1",
                    title="Filter",
                    kind="dialog",
                    opened_by="R-109",
                    does="Shows the status radio group and multi-select type checkboxes on all layouts.",
                    source="src/components/admin/ui/filter-menu.tsx",
                    notes=["Selections update the URL; sort lives in its own menu."],
                    children=[
                        _el("R-110", Kind.TEXT, "Filter options", "On wider screens this heading appears above the choices. On phones the dialog title is Filter. Selections apply immediately. Choose Done to close.", "src/components/admin/ui/filter-menu.tsx"),
                        _el("R-111", Kind.CHIP, "Type", "Selects any combination of record types; each option shows its contextual record count.", FILTER_SOURCE, saves=Saves.NAVIGATES, options=["Executive Order", "Memorandum", "Minutes", "Additional types found in loaded record data"], notes=["Additional existing types remain searchable. Creation and correction offer only server-accepted types. Zero-count filters are hidden unless selected; counts reflect the current search and status."]),
                        _el("R-112", Kind.LIST_ITEM, "Record type option", "Shows one record type label and its contextual count as a checkbox filter option.", FILTER_SOURCE, notes=["One option renders per built-in or loaded record type with a nonzero contextual count, plus any selected type."]),
                        _el("R-113", Kind.SELECT, "Status", "Filters records by publication status and updates the URL.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, options=["All", "Draft", "Waiting for review", "Public", "Archived"]),
                        _el("R-114", Kind.SELECT, "Sort", "Open Sort separately on the toolbar to order by date or title. The URL updates.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, options=["Newest", "Oldest", "Title A–Z"]),
                        _el("R-115", Kind.BUTTON, "Reset", "In Filter, clears Type, restores Status to All and returns to page one. Search and sort stay in place.", "src/components/admin/ui/filter-menu.tsx", saves=Saves.NAVIGATES, notes=["To clear the search too, choose Clear all on the toolbar. This also clears the record selection and keeps the sort order."]),
                        _el("R-116", Kind.ICON_BUTTON, "Close", "Closes the phone Filter dialog. Done works on both layouts.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
                _el("R-117", Kind.TEXT, "Filtered record count", "The list header counts all matching records across pages.", EXPLORER_SOURCE, notes=["The header uses record for one match and records otherwise. The pagination bar shows page numbers only."]),
            ],
        ),
        Region(
            id="R-R4",
            title="Records register and pages",
            does="Displays matching documents in a responsive table, with empty states and URL-backed pagination.",
            source=EXPLORER_SOURCE,
            children=[
                _feature(
                    "R-03",
                    "Responsive records register",
                    "Shows each record in a responsive table; activating its title opens the details dialog, while a separate file link opens a safe attachment.",
                    ["There are no row-selection checkboxes or select-all control."],
                    rev=Mark.DONE,
                ),
                _el("R-118", Kind.HEADING, "Records", "Labels the records table card.", EXPLORER_SOURCE),
                _el("R-119", Kind.TABLE, "Records", "Shows the current page of filtered records and makes each row open the corresponding details dialog.", EXPLORER_SOURCE, notes=["25 records per page on desktop, 10 on phone widths; the responsive ScrollTable changes layout at narrow widths."]),
                _el("R-120", Kind.TABLE_COLUMN, "Title", "Shows the record title and ID.", EXPLORER_SOURCE),
                _el("R-121", Kind.TABLE_COLUMN, "Type", "Shows the record type.", EXPLORER_SOURCE),
                _el("R-122", Kind.TABLE_COLUMN, "Document date", "Shows the formatted document date.", EXPLORER_SOURCE),
                _el("R-123", Kind.TABLE_COLUMN, "Status", "Shows the public-facing status label in a status chip.", EXPLORER_SOURCE),
                _el("R-124", Kind.TABLE_COLUMN, "File", "Shows a PDF text link with an accessible name when a safe file URL exists, or an em dash otherwise.", EXPLORER_SOURCE),
                _el("R-125", Kind.LIST_ITEM, "Record row template", "Renders one record with title, ID, type, date, status, and file columns.", EXPLORER_SOURCE, notes=["Up to 25 rows render on a desktop page and up to 10 on phone widths."]),
                _el("R-126", Kind.ROW_ACTION, "Open details for", "Choose the row to open Record details. The accessible name ends with the title. The URL includes the record number.", EXPLORER_SOURCE, saves=Saves.NAVIGATES),
                _el("R-127", Kind.LINK, "PDF", "In the File column, opens a safe attachment in a new tab. The accessible name starts with Open file and includes the title. On phones, open the row and use Open file in Record details.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, options=["Safe root-relative path", "http:", "https:"], notes=["The link is omitted when the file path is missing or unsafe."]),
                _el("R-128", Kind.EMPTY_STATE, "No records found", "Prompts the officer to add the first council record.", EXPLORER_SOURCE, notes=["Shown when the full record list is empty; the toolbar Add record stays the single primary action."]),
                _el("R-129", Kind.EMPTY_STATE, "No records found", "Suggests trying another search or clearing filters.", EXPLORER_SOURCE, notes=["Shown when records exist but the current filters return none."]),
                _el("R-130", Kind.TEXT, "Single primary Add record", "The toolbar Add record is the only primary add action; the empty state carries no second Add button.", EXPLORER_SOURCE, notes=["The no-matches empty state offers a secondary Clear filters action."]),
                _el("R-131", Kind.BUTTON, "Clear filters", "Clears the search, types, status and record selection, keeps the sort order and returns to page one.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, notes=["Shown under No records found when a search or filter is active."]),
                _el("R-132", Kind.SECTION, "Pagination", "Shows Previous, Page n of m and Next when results span more than one page.", EXPLORER_SOURCE, saves=Saves.NAVIGATES),
                _el("R-133", Kind.BUTTON, "Previous", "Moves to the preceding result page or is disabled on the first page.", "src/components/admin/ui/pagination-bar.tsx", saves=Saves.NAVIGATES),
                _el("R-134", Kind.TEXT, "List pages", "The navigation region appears only when matches span multiple pages.", "src/components/admin/ui/pagination-bar.tsx"),
                _el("R-135", Kind.TEXT, "Page indicator", "Shows the current page as Page n of m with a polite live region.", "src/components/admin/ui/pagination-bar.tsx"),
                _el("R-136", Kind.TEXT, "No numeric page links", "Use Previous and Next. The page number is text.", "src/components/admin/ui/pagination-bar.tsx"),
                _el("R-137", Kind.BUTTON, "Next", "Moves to the following result page or is disabled on the last page.", "src/components/admin/ui/pagination-bar.tsx", saves=Saves.NAVIGATES),
            ],
        ),
        Region(
            id="R-R5",
            title="Record details and status actions",
            does="Shows the selected record, safe file link, available status transitions, and edit action in a centered dialog with one step visible at a time: reason, history, edit, and correction steps replace each other with Back.",
            source=DETAIL_SOURCE,
            children=[
                _feature(
                    "R-04",
                    "Detail dialog",
                    "Opens the selected record's detail dialog; reason, history, edit, and correction steps replace each other inside the same dialog with Back, one modal at a time.",
                ),
                Dialog(
                    id="R-D2",
                    title="Record details",
                    kind="dialog",
                    opened_by="R-126",
                    does="Shows the selected record’s metadata and current status actions in one dialog; exactly one modal and one backdrop stay open.",
                    source=DETAIL_SOURCE,
                    children=[
                        _el("R-138", Kind.ICON_BUTTON, "Close", "From Record details, prompts before discarding unsaved work. Closing removes the selected record ID from the URL.", DIALOGS_SOURCE, saves=Saves.NAVIGATES),
                        _el("R-139", Kind.TEXT, "Record details", "Find the ID under Record number in the details list.", DETAIL_SOURCE),
                        _el("R-140", Kind.TEXT, "Title", "Shows the selected record title.", DETAIL_SOURCE),
                        _el("R-141", Kind.TEXT, "Record number", "Shows the selected record ID.", DETAIL_SOURCE),
                        _el("R-142", Kind.TEXT, "Type", "Shows the selected record type.", DETAIL_SOURCE),
                        _el("R-143", Kind.TEXT, "Document date", "Shows the formatted document date.", DETAIL_SOURCE),
                        _el("R-144", Kind.CHIP, "Status", "Shows Public, Waiting for review, Draft, or Archived with its status tone.", DETAIL_SOURCE, options=["Public", "Waiting for review", "Draft", "Archived"]),
                        _el("R-145", Kind.LINK, "Open file", "Opens a safe record file in a new tab, or shows an em dash when no safe file URL exists.", DETAIL_SOURCE, saves=Saves.NAVIGATES, options=["Safe root-relative path", "http:", "https:"]),
                        _el("R-146", Kind.ERROR_MESSAGE, "Record status errors", "Shows form-level and field-level errors from the status server action.", DETAIL_SOURCE, notes=["Only displayed after a failed status action and while it is not pending; this error path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                        _el("R-147", Kind.BUTTON, "Make public", "From Draft or Waiting for review this opens a confirmation. Send for review and Back to draft take effect immediately and keep the record private. Unpublish returns Public to Draft. Archive is available from Draft or Public. Restore as draft keeps an archived record private.", DETAIL_SOURCE, saves=Saves.SAVES_TO_SITE, options=["Send for review", "Make public", "Unpublish", "Archive", "Back to draft", "Restore as draft"], evidence=[RECORD_ACTIONS], notes=["Unsaved drafts pause status changes. Choose Resume editing or Resume correction to finish your work, or Discard draft to remove it. Archive and Unpublish need a 10–500 character reason. Each change checks the displayed version. If it is missing or stale, choose Reload record and review the saved details."]),
                        _el("R-148", Kind.BUTTON, "Edit details", "Opens the edit step inside the details dialog for Draft and Waiting for review records; hidden for Public and Archived records.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-149", Kind.TOAST, "Saved", "Confirms a live status change. A test change shows Saved in test mode.", DETAIL_SOURCE, notes=["Conditional success toast."]),
                        _el("R-150", Kind.TOAST, "Record status error toast", "Shows the server action error message after a failed status transition.", DETAIL_SOURCE, notes=["Conditional danger toast; this error path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                        _el("R-151", Kind.NOTICE, "Record action success notice", "Shows an inline status notice after a successful transition that supports Undo.", DETAIL_SOURCE, notes=["Shown with a success toast and Undo when the transition has an undo target."]),
                        _el("R-152", Kind.BUTTON, "Undo", "The button includes the action name and immediately submits the previous status. Undo unpublish can make the record public again. Recheck Documents and History after using it.", DETAIL_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[RECORD_ACTIONS], notes=["Only shown after a successful transition with an undo target."]),
                    ],
                ),
                Dialog(
                    id="R-D3",
                    title="Confirm record status change",
                    kind="dialog",
                    opened_by="R-147",
                    does="Confirm publication or give a reason to archive or unpublish. Back preserves the draft.",
                    source=DETAIL_SOURCE,
                    notes=["The title, description, confirm label, and danger styling depend on the selected transition."],
                    children=[
                        _el("R-153", Kind.TEXT, "Status confirmation description", "Public records can appear when the term is visible and Documents is enabled. Unpublishing does not delete attached files or downloaded copies.", DETAIL_SOURCE),
                        _el("R-154", Kind.BUTTON, "Back", "Back and Cancel both return to Record details without saving. Reopen the same action to continue with the typed reason.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-155", Kind.BUTTON, "Confirm publish", "Check the selected record and file before publishing. Confirm archive and Confirm unpublish require a 10–500 character reason. If the reply is lost, check the saved status and History before acting again. If the status changed, review whether the action is still available.", DETAIL_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[RECORD_ACTIONS]),
                        _el("R-156", Kind.ICON_BUTTON, "Close", "Returns to Record details while no status action is pending.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
                Dialog(
                    id="R-D7",
                    title="Correct or delete a record",
                    kind="dialog",
                    opened_by="R-182",
                    does="Correct… opens Correct record when enabled and a version is available. Delete is separate in the detail header. A primary admin confirms Move to Trash. Officers with Records access choose Request deletion, then Submit deletion request.",
                    source=DETAIL_SOURCE,
                    notes=["Correct has edit and review stages; both fields and reason survive Back and rejection. Moving to Trash requires the exact title and a 10–500 character reason. Use Reload record for a correction conflict and compare the saved version. After an uncertain deletion check Records and have a primary admin check Approvals and Trash. Open History in the detail header. Choose Older events for up to ten more changes at a time. If that page fails, use Retry older events. Loaded entries stay visible."],
                    children=[
                        _el("R-182", Kind.BUTTON, "Correct…", "Opens the record correction workflow.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-183", Kind.BUTTON, "Review correction", "Check every change and enter a reason before Save correction. If the version changed, compare the latest record before reviewing again.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-184", Kind.BUTTON, "Reload record", "Keeps drafts while requesting the latest record. Wait for a newer version and compare the fields. For conflicts, Use latest version takes the saved values. Keep my draft on latest version keeps your edits where offered. Review again before saving.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
            ],
        ),
        Region(
            id="R-R6",
            title="Add and edit record form",
            does="Creates or edits the details only. File upload is unavailable.",
            source=FORM_SOURCE,
            children=[
                Dialog(
                    id="R-D4",
                    title="Add record or Edit record details",
                    kind="dialog",
                    opened_by="R-103",
                    does="Saves details without adding or replacing a file.",
                    source=FORM_SOURCE,
                    notes=["Opened from the toolbar Add record (R-103); editing an existing record happens in the Edit details step inside the details dialog (R-146).", "The panel clips horizontal overflow while its body remains vertically scrollable at short heights; covered at 320 x 480 by tests/e2e/admin-records.spec.ts."],
                    children=[
                        _el("R-157", Kind.ERROR_MESSAGE, "Record form error summary", "Shows client-side or server-side validation errors and focuses the first invalid field.", FORM_SOURCE, notes=["Conditional summary; field errors also render with their controls."]),
                        _el("R-158", Kind.INPUT_TEXT, "Title", "Accepts the required council record title and reports title validation errors.", FORM_SOURCE, notes=["3–160 characters; hint says Use 3 to 160 characters."]),
                        _el("R-159", Kind.SELECT, "Type", "Selects one of the record types accepted by the records data layer.", FORM_SOURCE, options=["Executive Order", "Memorandum", "Minutes"], notes=["Required. Choices depend on the configured document types. Add record starts with Minutes when available, otherwise the first option. Filters also include types from existing records."]),
                        _el("R-160", Kind.INPUT_DATE, "Document date", "Sets the required record date, initially today in the Asia/Manila time zone for a new record.", FORM_SOURCE, notes=["Uses the selected record date when editing."]),
                        _el("R-161", Kind.FEATURE, "uploadsSupported", "File selection is disabled. Save record cannot attach a file.", FORM_SOURCE),
                        _el("R-162", Kind.NOTICE, "Chosen file", "Hidden with the file picker. No file is staged.", FORM_SOURCE),
                        _el("R-163", Kind.NOTICE, "A file is already attached.", "Edit details keeps the current attachment. This form cannot replace it.", DETAIL_SOURCE, notes=["Only shown when editing a record that already has a file path; no such record was present in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                        _el("R-164", Kind.NOTICE, "Unsaved changes", "Shown on an unlocked Add record form when the title, type or date changes.", FORM_SOURCE, notes=["Conditional status message."]),
                        _el("R-165", Kind.BUTTON, "Cancel", "Closes an unchanged Add record form or asks whether to discard changes. In Edit record details, Cancel returns to the record with unsaved edits retained.", FORM_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-166", Kind.BUTTON, "Save record", "In Add record, creates a private draft. In Edit details, saves the existing record’s metadata. Neither action attaches a file.", FORM_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[RECORD_ACTIONS, "tests/e2e/admin-records.spec.ts"], notes=["Primary action; disabled with a loading state while the save is pending.", "For an unconfirmed new record, keep the draft open and choose Check save. Use Retry save only after a confirmed miss."]),
                        _el("R-167", Kind.ICON_BUTTON, "Close", "Closes an unchanged Add record form or opens the discard step. In Edit record details, returns to the record first.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-168", Kind.TOAST, "Saved", "Confirms a live save or recovery of an existing draft. A test save shows Saved in test mode.", FORM_SOURCE, notes=["Conditional success toast."]),
                _el("R-169", Kind.TOAST, "Record save error toast", "Shows the server action error message after a failed create or update.", FORM_SOURCE, notes=["Conditional danger toast; the server error path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                    ],
                ),
                Dialog(
                    id="R-D5",
                    title="Discard changes?",
                    kind="dialog",
                    opened_by="R-167",
                    does="Asks whether to keep editing or discard when closing a dirty record form through the dialog close behavior.",
                    source=FORM_SOURCE,
                    children=[
                        _el("R-170", Kind.TEXT, "Close discard description", "Says changes will be lost if the form is closed and explains Keep editing or Discard.", FORM_SOURCE),
                        _el("R-171", Kind.BUTTON, "Keep editing", "Closes the confirmation and leaves the form open.", FORM_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-172", Kind.BUTTON, "Discard", "Forgets local edits and the attempt reference. A saved record may already exist. Check before starting a new draft.", FORM_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-173", Kind.ICON_BUTTON, "Close", "Returns to the form without discarding the draft.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
            ],
        ),
        Region(
            id="R-R7",
            title="Loading and data error states",
            does="Shows the records loading skeleton or the page error state when records cannot be loaded.",
            source=PAGE_SOURCE,
            children=[
                _el("R-178", Kind.LOADING_STATE, "Loading records…", "Shows loading bars with a screen-reader message while the records are read.", LOAD_ERROR_SOURCE),
                _el("R-179", Kind.ERROR_MESSAGE, "Could not load records", "Shows the shared load-error message with a Retry action that refreshes the route; the Records title stays in place.", LOAD_ERROR_SOURCE, notes=["The reader failure path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                _el("R-180", Kind.BUTTON, "Retry", "Refreshes the records route after a load failure.", LOAD_ERROR_SOURCE, saves=Saves.NAVIGATES, options=["/admin/records"], notes=["The reader failure path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                _el("R-181", Kind.ERROR_MESSAGE, "Selected record unavailable", "If the record number in a link has no match, the list stays open and the page clears the selection from the URL. Check the number and search again.", EXPLORER_SOURCE, notes=["No separate alert is rendered for this case. The stale-ID path was not exercised."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
            ],
        ),
        Region(
            id="R-R8",
            title="Records page layout",
            does="Provides responsive spacing and visual presentation for the records workspace.",
            source=PAGE_STYLES_SOURCE,
        ),
        Region(
            id="R-R9",
            title="Records list helpers",
            does="Builds page-size, status, type and sort options, URL-state parsing, reason validation, compare-and-swap payloads, and the safe file-link rule for the records explorer and dialogs.",
            source=HELPERS_SOURCE,
        ),
        Region(
            id="R-R10",
            title="Records help content",
            does="Explains each field, status, action and menu in plain English, including what the public sees.",
            source="src/components/admin/help/content/records.ts",
        ),
        Region(
            id="R-R11",
            title="Records tour",
            does="Replays the guided tour of the records toolbar, register and detail dialog.",
            source="src/components/admin/help/tours/records.ts",
        ),
        _el("R-document-list-layout", Kind.FEATURE, "Document list layout", "Sets the shared upload list's rows, hints and drag states.", "src/components/admin/shared/document-list.module.css"),
        _el("R-report-catalog", Kind.FEATURE, "Reports", "Choose Show entries and verify the term and report ID. Primary admins use Delete entry and confirm Move to Trash with the exact title and a reason. Officers use Request deletion and wait for approval.", "src/components/admin/shared/legacy-document-list.tsx", saves=Saves.SAVES_TO_SITE, notes=["Deletion also removes project links that identify the same entry. The file URL is unchanged."], evidence=["src/server/admin/actions/legacy-documents.ts"]),
        Region(
            id="R-R12", title="Unconfirmed creation", source=FORM_SOURCE,
            does="Reconcile the original attempt before starting a new record.",
            children=[
                _el("R-check", Kind.BUTTON, "Check save", "Looks up the original attempt without saving again. Stop if the result is unavailable.", FORM_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("R-retry", Kind.BUTTON, "Retry save", "Only after a confirmed miss, sends the same draft again.", FORM_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[RECORD_ACTIONS]),
                _el("R-settings", Kind.BUTTON, "Retry correction settings", "Rechecks correction availability without changing the record.", LOAD_ERROR_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
    ],
)
