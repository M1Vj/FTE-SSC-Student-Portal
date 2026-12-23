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
        "The route loads records through adminReader; record metadata and status changes submit through server actions.",
        "R-03 describes the current responsive register: record titles open the detail dialog, and the separate file link opens only a safe file URL; there are no row-selection checkboxes.",
        "R-05 now describes adding or editing record metadata through a server action. The selected file is checked locally but is not uploaded.",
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
                    "Opens a form that saves record metadata through a server action; an attached file is validated locally and is not uploaded.",
                    ["The current file field says upload is coming soon and does not upload the selected file."],
                ),
                _el("R-101", Kind.HEADING, "Records", "Names the records page.", EXPLORER_SOURCE),
                _el("R-102", Kind.TEXT, "Records page description", "Explains that the workspace organises council documents and controls public visibility.", EXPLORER_SOURCE),
                _el("R-103", Kind.BUTTON, "Add record", "Opens the record form in add mode.", EXPLORER_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
        Region(
            id="R-R2",
            title="Status visibility",
            does="Shows each record status as a chip in its row; filtering by status lives in the Filter dialog. There are no stat tiles.",
            source=EXPLORER_SOURCE,
            children=[
                _el("R-104", Kind.CHIP, "Record status chips", "Shows the public-facing status label in each row and on the detail dialog.", EXPLORER_SOURCE),
                _el("R-105", Kind.TEXT, "Status filter", "Filters the list to one status from the Filter dialog.", EXPLORER_SOURCE),
            ],
        ),
        Region(
            id="R-R3",
            title="Search and filters",
            does="Searches and filters the register through the toolbar and the Filter dialog on all widths, with sort in its own menu.",
            source=EXPLORER_SOURCE,
            children=[
                _feature(
                    "R-02",
                    "Record type filters, status and sort filters, search, pages",
                    "Selects any combination of record types through checkboxes in the Filter dialog; type counts reflect the current search and status. There is no type-chip row.",
                ),
                _el("R-108", Kind.INPUT_SEARCH, "Search records", "Matches the query against record title, ID, or type after a 300 ms debounce and updates the URL.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, notes=["Placeholder: Title or record number."]),
                _el("R-109", Kind.BUTTON, "Filters", "Opens the Filter dialog and shows a count when filters are active.", EXPLORER_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Always rendered in the toolbar."]),
                Dialog(
                    id="R-D1",
                    title="Filters",
                    kind="dialog",
                    opened_by="R-109",
                    does="Shows the status radio group and multi-select type checkboxes on all layouts.",
                    source="src/components/admin/ui/filter-menu.tsx",
                    notes=["Selections update the URL; sort lives in its own menu."],
                    children=[
                        _el("R-110", Kind.TEXT, "Filter sheet description", "Asks the officer to refine the results shown below.", "src/components/admin/ui/filter-menu.tsx"),
                        _el("R-111", Kind.CHIP, "Record type filters", "Selects any combination of record types; each option shows its contextual record count.", FILTER_SOURCE, saves=Saves.NAVIGATES, options=["Executive Order", "Memorandum", "Minutes", "Additional types found in loaded record data"], notes=["Additional existing types remain searchable. Creation and correction offer only server-accepted types. Zero-count filters are hidden unless selected; counts reflect the current search and status."]),
                        _el("R-112", Kind.LIST_ITEM, "Record type option", "Shows one record type label and its contextual count as a checkbox filter option.", FILTER_SOURCE, notes=["One option renders per built-in or loaded record type with a nonzero contextual count, plus any selected type."]),
                        _el("R-113", Kind.SELECT, "Status", "Filters records by publication status and updates the URL.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, options=["All", "Public", "Draft", "Waiting for review", "Archived"]),
                        _el("R-114", Kind.SELECT, "Sort", "Orders records by date or title and updates the URL.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, options=["Newest first", "Oldest first", "Title A–Z"]),
                        _el("R-115", Kind.BUTTON, "Clear filters", "Clears query, type, status, sort, page, and selected record values.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, notes=["Shown in the Filter dialog footer."]),
                        _el("R-116", Kind.ICON_BUTTON, "Close filters sheet", "Closes the Filter dialog.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
                _el("R-117", Kind.TEXT, "Filtered result range", "Shows the filtered record count in the list header and the displayed range in the pagination bar.", EXPLORER_SOURCE, notes=["Header text format: N records. Pagination text format: Showing start–end of total."]),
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
                _el("R-122", Kind.TABLE_COLUMN, "Date", "Shows the formatted document date.", EXPLORER_SOURCE),
                _el("R-123", Kind.TABLE_COLUMN, "Status", "Shows the public-facing status label in a status chip.", EXPLORER_SOURCE),
                _el("R-124", Kind.TABLE_COLUMN, "File", "Shows a PDF text link with an accessible name when a safe file URL exists, or an em dash otherwise.", EXPLORER_SOURCE),
                _el("R-125", Kind.LIST_ITEM, "Record row template", "Renders one record with title, ID, type, date, status, and file columns.", EXPLORER_SOURCE, notes=["Up to 25 rows render on a desktop page and up to 10 on phone widths."]),
                _el("R-126", Kind.ROW_ACTION, "Open record details", "Adds the record ID to the URL and opens its details dialog.", EXPLORER_SOURCE, saves=Saves.NAVIGATES),
                _el("R-127", Kind.LINK, "Open record file", "Opens the record file in a new tab when the file path is a safe local path or HTTP(S) URL.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, options=["Safe root-relative path", "http:", "https:"], notes=["The link is omitted when the file path is missing or unsafe."]),
                _el("R-128", Kind.EMPTY_STATE, "No records found", "Prompts the officer to add the first council record.", EXPLORER_SOURCE, notes=["Shown when the full record list is empty; the toolbar Add record stays the single primary action."]),
                _el("R-129", Kind.EMPTY_STATE, "No records found", "Suggests trying another search or clearing filters.", EXPLORER_SOURCE, notes=["Shown when records exist but the current filters return none."]),
                _el("R-130", Kind.TEXT, "Single primary Add record", "The toolbar Add record is the only primary add action; the empty state carries no second Add button.", EXPLORER_SOURCE, notes=["The no-matches empty state offers a secondary Clear filters action."]),
                _el("R-131", Kind.BUTTON, "Clear filters from empty state", "Clears filters when the current query returns no records.", EXPLORER_SOURCE, saves=Saves.NAVIGATES, notes=["Only rendered with the No records match these filters state."]),
                _el("R-132", Kind.SECTION, "Pagination", "Shows Previous, Page n of m, and Next controls with the displayed range.", EXPLORER_SOURCE, saves=Saves.NAVIGATES),
                _el("R-133", Kind.BUTTON, "Previous page", "Moves to the preceding result page or is disabled on the first page.", EXPLORER_SOURCE, saves=Saves.NAVIGATES),
                _el("R-134", Kind.TEXT, "Current page and total", "Announces Page n of total pages.", EXPLORER_SOURCE),
                _el("R-135", Kind.TEXT, "Page indicator", "Shows the current page as Page n of m with a polite live region.", EXPLORER_SOURCE),
                _el("R-136", Kind.TEXT, "No numeric page links", "The pagination bar offers Previous/Next links only; there are no numeric page buttons or ellipses.", EXPLORER_SOURCE),
                _el("R-137", Kind.BUTTON, "Next page", "Moves to the following result page or is disabled on the last page.", EXPLORER_SOURCE, saves=Saves.NAVIGATES),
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
                        _el("R-138", Kind.ICON_BUTTON, "Close record details", "Closes the dialog and removes the selected record ID from the URL.", DIALOGS_SOURCE, saves=Saves.NAVIGATES),
                        _el("R-139", Kind.TEXT, "Record details heading", "The dialog is titled Record details; the record ID appears once in the definition list, not in the dialog description.", DETAIL_SOURCE),
                        _el("R-140", Kind.TEXT, "Record title", "Shows the selected record title.", DETAIL_SOURCE),
                        _el("R-141", Kind.TEXT, "Record ID", "Shows the selected record ID.", DETAIL_SOURCE),
                        _el("R-142", Kind.TEXT, "Record type", "Shows the selected record type.", DETAIL_SOURCE),
                        _el("R-143", Kind.TEXT, "Record date", "Shows the formatted document date.", DETAIL_SOURCE),
                        _el("R-144", Kind.CHIP, "Record status", "Shows Public, Waiting for review, Draft, or Archived with its status tone.", DETAIL_SOURCE, options=["Public", "Waiting for review", "Draft", "Archived"]),
                        _el("R-145", Kind.LINK, "Open file from details", "Opens a safe record file in a new tab, or shows an em dash when no safe file URL exists.", DETAIL_SOURCE, saves=Saves.NAVIGATES, options=["Safe root-relative path", "http:", "https:"]),
                        _el("R-146", Kind.ERROR_MESSAGE, "Record status errors", "Shows form-level and field-level errors from the status server action.", DETAIL_SOURCE, notes=["Only displayed after a failed status action and while it is not pending; this error path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                        _el("R-147", Kind.BUTTON, "Record status transition", "Changes the record status directly or opens a reason step inside the same dialog for Publish, Archive, and Unpublish transitions.", DETAIL_SOURCE, saves=Saves.SAVES_TO_SITE, options=["Send for review", "Publish", "Unpublish", "Archive", "Move back to draft", "Restore as draft"], evidence=[RECORD_ACTIONS], notes=["Available buttons depend on the record’s current status. Published records offer Archive and Unpublish, both needing a 10–500 character reason. Every status change sends the rendered updatedAt version; a missing or stale version keeps the draft and asks for Reload and review."]),
                        _el("R-148", Kind.BUTTON, "Edit details", "Opens the edit step inside the details dialog for Draft and Needs review records; hidden for Public and Archived records.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-149", Kind.TOAST, "Record status saved toast", "Shows Saved or Saved in test mode after a successful status transition.", DETAIL_SOURCE, notes=["Conditional success toast."]),
                        _el("R-150", Kind.TOAST, "Record status error toast", "Shows the server action error message after a failed status transition.", DETAIL_SOURCE, notes=["Conditional danger toast; this error path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                        _el("R-151", Kind.NOTICE, "Record action success notice", "Shows an inline status notice after a successful transition that supports Undo.", DETAIL_SOURCE, notes=["Shown with a success toast and Undo when the transition has an undo target."]),
                        _el("R-152", Kind.BUTTON, "Undo record status change", "Submits the previous status through setRecordStatusAction.", DETAIL_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[RECORD_ACTIONS], notes=["Only shown after a successful transition with an undo target."]),
                    ],
                ),
                Dialog(
                    id="R-D3",
                    title="Confirm record status change",
                    kind="dialog",
                    opened_by="R-147",
                    does="Collects the Publish, Archive, or Unpublish reason inside the same details dialog, with Back preserving the draft and scroll position.",
                    source=DETAIL_SOURCE,
                    notes=["The title, description, confirm label, and danger styling depend on the selected transition."],
                    children=[
                        _el("R-153", Kind.TEXT, "Status confirmation description", "For Publish, says students will see the record in Documents; for Archive, says students will no longer see it, it becomes Archived, and it can be restored as a Draft; for Unpublish, says students will no longer see it and it becomes a Draft again.", DETAIL_SOURCE),
                        _el("R-154", Kind.BUTTON, "Back from status confirmation", "Returns to the record details without changing the record and keeps the typed reason, because it is the dialog stack's own Back and the confirmation shows no second dismiss control.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-155", Kind.BUTTON, "Confirm status change", "Submits the selected status through setRecordStatusAction.", DETAIL_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[RECORD_ACTIONS]),
                        _el("R-156", Kind.ICON_BUTTON, "Close status confirmation", "Closes the confirmation while no status action is pending.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
                Dialog(
                    id="R-D7",
                    title="Correct or delete a record",
                    kind="dialog",
                    opened_by="R-147",
                    does="Shows a correction action when corrections are enabled. A super admin can move a record to Trash for 7 days from its detail header. Officers with Records access can request deletion.",
                    source=DETAIL_SOURCE,
                    notes=["Correct has edit and review stages; both fields and reason survive Back and rejection. Permanent deletion requires the exact title and a 10–500 character reason. Both send the rendered updatedAt version and offer Reload on conflict. History is in the detail header and pages ten events from the authorized snapshot. The server action caps that snapshot at fifty events and exposes no cursor."],
                    children=[
                        _el("R-182", Kind.BUTTON, "Correct…", "Opens the record correction workflow.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-183", Kind.BUTTON, "Review correction", "Moves a correction draft to the review stage after validating the fields.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-184", Kind.BUTTON, "Reload record", "Refreshes the reader data under the open dialog after a version conflict, keeping every draft.", DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                    ],
                ),
            ],
        ),
        Region(
            id="R-R6",
            title="Add and edit record form",
            does="Creates or edits record metadata and validates a selected attachment without uploading it.",
            source=FORM_SOURCE,
            children=[
                Dialog(
                    id="R-D4",
                    title="Add record or Edit record details",
                    kind="dialog",
                    opened_by="R-103",
                    does="Creates or edits a record through a server action; the selected file is not uploaded.",
                    source=FORM_SOURCE,
                    notes=["Opened from the toolbar Add record (R-103); editing an existing record happens in the Edit details step inside the details dialog (R-148).", "The panel clips horizontal overflow while its body remains vertically scrollable at short heights; covered at 320 x 480 by tests/e2e/admin-records.spec.ts."],
                    children=[
                        _el("R-157", Kind.ERROR_MESSAGE, "Record form error summary", "Shows client-side, server-side, or file validation errors and focuses the first invalid field.", FORM_SOURCE, notes=["Conditional summary; field errors also render with their controls."]),
                        _el("R-158", Kind.INPUT_TEXT, "Title", "Accepts the required council record title and reports title validation errors.", FORM_SOURCE, notes=["3–160 characters; hint says Use 3 to 160 characters."]),
                        _el("R-159", Kind.SELECT, "Type", "Selects one of the record types accepted by the records data layer.", FORM_SOURCE, options=["Executive Order", "Memorandum", "Minutes"], notes=["Required; add mode starts at Minutes. Filters also offer types found in authorized reader data."]),
                        _el("R-160", Kind.INPUT_DATE, "Document date", "Sets the required record date, initially today in the Asia/Manila time zone for a new record.", FORM_SOURCE, notes=["Uses the selected record date when editing."]),
                        _el("R-161", Kind.INPUT_FILE, "Attach file (upload coming soon)", "Selects a PDF or photo for local validation; this version does not upload it.", FORM_SOURCE, saves=Saves.ON_SCREEN_ONLY, options=[".pdf", "image/*"], notes=["Maximum 20 MB; the hint says the file is not uploaded yet, and SVG files are refused because they can carry script."]),
                        _el("R-162", Kind.NOTICE, "Chosen file name", "Shows Chosen file and the selected file name after a file is picked.", FORM_SOURCE, notes=["Conditional local status notice."]),
                        _el("R-163", Kind.NOTICE, "Existing attachment notice", "Says an existing file is attached and this form does not upload a replacement yet.", FORM_SOURCE, notes=["Only shown when editing a record that already has a file path; no such record was present in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                        _el("R-164", Kind.NOTICE, "Unsaved changes status", "Shows Unsaved changes while title, type, date, or an attachment selection differs from the initial values.", "src/components/admin/ui/form-actions.tsx", notes=["Conditional status message."]),
                        _el("R-165", Kind.BUTTON, "Cancel record form", "Closes a clean form or opens the FormActions discard confirmation when the form is dirty.", "src/components/admin/ui/form-actions.tsx", saves=Saves.ON_SCREEN_ONLY),
                        _el("R-166", Kind.BUTTON, "Save record", "Submits createRecordAction or updateRecordAction for record metadata.", FORM_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=[RECORD_ACTIONS, "tests/e2e/admin-records.spec.ts"], notes=["Primary action; disabled with a loading state while the save is pending.", "The selected file is not uploaded by this action."]),
                        _el("R-167", Kind.ICON_BUTTON, "Close record form", "Closes a clean form or replaces it with the discard step inside the same modal when dirty.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-168", Kind.TOAST, "Record saved toast", "Shows Saved or Saved in test mode after a successful create or update.", FORM_SOURCE, notes=["Conditional success toast."]),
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
                        _el("R-171", Kind.BUTTON, "Keep editing record", "Closes the confirmation and leaves the form open.", FORM_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-172", Kind.BUTTON, "Discard record changes", "Closes the confirmation and record form, discarding local changes.", FORM_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                        _el("R-173", Kind.ICON_BUTTON, "Close discard changes confirmation", "Closes the dirty-form confirmation.", DIALOGS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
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
                _el("R-178", Kind.LOADING_STATE, "Loading records", "Shows the labeled skeleton matching the list layout while the records load beneath the Suspense boundary.", PAGE_SOURCE),
                _el("R-179", Kind.ERROR_MESSAGE, "Records could not load", "Shows the shared load-error message with a Retry action that refreshes the route; the Records title stays in place.", LOAD_ERROR_SOURCE, notes=["The reader failure path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                _el("R-180", Kind.BUTTON, "Retry", "Refreshes the records route after a load failure.", LOAD_ERROR_SOURCE, saves=Saves.NAVIGATES, options=["/admin/records"], notes=["The reader failure path was not forced in the sandbox."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
                _el("R-181", Kind.ERROR_MESSAGE, "Selected record unavailable", "Announces that the selected record is unavailable when the URL ID has no matching record.", EXPLORER_SOURCE, notes=["Screen-reader live-region message; the stale-ID path was not exercised."], evidence=[], status=Status(rev=Mark.PARTIAL, fix=Mark.DONE, easy=Mark.PARTIAL, ver=Mark.TODO)),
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
        _el("R-report-catalog", Kind.FEATURE, "Reports", "Lists the current term's standalone report entries. A council admin who confirms the exact title and gives a reason moves the entry to Trash for 7 days.", "src/components/admin/shared/legacy-document-list.tsx", saves=Saves.SAVES_TO_SITE, notes=["Deletion also removes project links that identify the same entry. The file URL is unchanged."], evidence=["src/server/admin/actions/legacy-documents.ts"]),
    ],
)
