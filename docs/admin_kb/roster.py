"""Student roster page."""

from model import Dialog, Element, Kind, Page, Region, Saves

CLIENT = "src/components/admin/settings/student-roster-section.tsx"
ROOT = "src/components/admin/settings/roster/"
DIRECTORY = ROOT + "directory.tsx"
COMPARE = ROOT + "compare-draft.tsx"
GRID = ROOT + "grid.tsx"
PHONE = ROOT + "phone.tsx"
IMPORT = ROOT + "import-file.tsx"
REVIEW = ROOT + "review.tsx"
CONFIRM = ROOT + "confirmation.tsx"
ROUTE = "app/api/admin/settings/roster/route.ts"


def control(number, kind, label, does, source, saves=Saves.ON_SCREEN_ONLY, options=()):
    return Element(
        id=f"RST-{number}", kind=kind, label=label, does=does, source=source,
        saves=saves, options=list(options),
        evidence=[ROUTE] if saves == Saves.SAVES_TO_SITE else [],
    )


PAGE = Page(
    id="RST", title="Student roster", route="/admin/roster",
    file="app/(admin)/admin/roster/page.tsx",
    purpose="Find students, add or correct their term details and review exactly what will change before saving.",
    notes=[
        "Settings access alone does not grant access to student records. The server verifies the setup scope, signed operator session and current term read and configure authority. A durable primary administrator or an active officer with the Clearance section needs no separate import grant.",
        "Old Settings links open Student roster. A visible link can lead to a disconnected or restricted screen. Read-only mode allows search and export. Saves to site applies only to a connected, writable roster.",
        "With term profiles, the name, program, year and archive status apply to this term. Clearance keeps the verified identity. New attendance and payment lists use the active directory. Existing lists and history stay intact. An older database supports additions only.",
        "Check the term and exact IDs before Save. Confirm Changes saved and the refreshed list. If only refresh failed, use Retry refresh or More actions → Refresh list. Never resubmit to refresh.",
    ],
    children=[
        Region(
            id="RST-R1", title="Access and navigation", source=CLIENT,
            does="Shows the access state, any unsaved or unfinished save, and a quiet link to clearance setup below the table.",
            children=[
                control(101, Kind.FEATURE, "StudentRosterPage", "Primary admins and officers with Clearance can open this page. In the development sandbox, /admin/roster can show Practice roster. Use fictional details only. Leaving or reloading clears practice saves.", "app/(admin)/admin/roster/page.tsx"),
                control(102, Kind.FEATURE, "StudentRosterSection", "Only connected, authorized operators receive student data. On a stale revision compare changes and review again.", CLIENT),
                control(103, Kind.LINK, "Officer accounts", "Opens Officer accounts for council admins when the roster is not connected.", CLIENT, Saves.NAVIGATES, ["/admin/settings?tab=accounts"]),
                control(104, Kind.LINK, "Open clearance setup", "Opens policy review and initialization for authorized operators.", CLIENT, Saves.NAVIGATES),
                control(105, Kind.BUTTON, "Refresh list", "In More actions. Refreshes the saved term directory and looks up unresolved operations without discarding local edits.", DIRECTORY),
                control(117, Kind.NOTICE, "Student roster management is not connected yet for this term.", "Explains how to request access to a disconnected roster.", CLIENT, Saves.NONE),
                control(121, Kind.BUTTON, "Compare with latest list", "Reapplies only changed fields to the latest saved students. If a student left, discard that edit first.", CLIENT),
                Dialog(
                    id="RST-D4", title="Compare changes", kind="dialog", opened_by="RST-121", source=COMPARE,
                    does="When two editors changed the same name, program or year differently, shows both values one field at a time. The last choice updates the draft in one undoable step.",
                    children=[
                        control(157, Kind.BUTTON, "Cancel", "Discards all choices and leaves the draft unchanged.", COMPARE),
                        control(158, Kind.BUTTON, "Use latest", "Takes the saved value for this field and preserves unrelated edits.", COMPARE),
                        control(159, Kind.BUTTON, "Keep mine", "Keeps the local value for this field in the draft.", COMPARE),
                    ],
                ),
            ],
        ),
        Region(
            id="RST-R2", title="Find and edit students", source=DIRECTORY,
            does="Keeps one list of saved students and pending changes. A filter or sort stays stable while the officer edits a column.",
            children=[
                control(120, Kind.INPUT_SEARCH, "Search students", "Matches names without case or accents, and IDs with or without dashes.", DIRECTORY),
                control(122, Kind.SELECT, "Filter", "Shows active, unsaved, archived or all students. Adds program and year on rosters with term profiles, and the sort order on phones. The button counts active filters.", DIRECTORY, options=["Active", "Unsaved changes", "Archived", "All students"]),
                control(123, Kind.SELECT, "Sort", "Chooses a field and direction without changing saved order. Column headings sort too and show an arrow.", DIRECTORY, options=["Student ID", "Name", "Program", "Year"]),
                control(124, Kind.TABLE, "Student roster", "The first row starts a student, and Add student opens it. Icons, words and a bar mark added, edited, archived and problem rows. Click a row number or press Shift + Space to select the row. Type to replace a cell, use F2 or double-click to edit, Enter or Tab to move and Escape to cancel. Shift extends a selection. Saved IDs are fixed.", GRID),
                control(125, Kind.BUTTON, "Select all", "In More actions. Selects all filtered students, including those outside the visible window.", DIRECTORY),
                control(126, Kind.BUTTON, "Apply", "Under Edit details. Sets a program or year on the selected students as one undoable change.", DIRECTORY),
                control(127, Kind.BUTTON, "Archive", "Marks saved students for removal from the active directory. Restore reverses an archive without deleting history.", DIRECTORY),
                control(107, Kind.BUTTON, "Discard selected changes", "In the menu for selected students. Drops pending additions and reverts selected edits locally.", DIRECTORY),
                control(128, Kind.BUTTON, "Undo", "Reverses one edit, paste, fill, clear or bulk change.", CLIENT),
                control(129, Kind.BUTTON, "Redo", "Reapplies the last undone change.", CLIENT),
                control(130, Kind.BUTTON, "Next problem", "Shows pending changes and focuses the next flagged field.", DIRECTORY),
                control(131, Kind.BUTTON, "Copy", "In the menu for selected students. Copies selected cells as tab-separated text for a spreadsheet.", DIRECTORY),
                control(132, Kind.BUTTON, "Download saved CSV", "Use the refreshed saved list for handoff. Check filters and protect the export. Draft, selection and unverified snapshot downloads can differ from saved rows.", DIRECTORY, Saves.DOWNLOAD),
                control(160, Kind.BUTTON, "Download draft CSV", "When there are pending changes, exports the visible list including those edits. Both CSV downloads escape formula prefixes.", DIRECTORY, Saves.DOWNLOAD),
                control(156, Kind.FEATURE, "MoreMenu", "Holds less common actions, and supplies the icons and row states shared by the table and the phone list.", ROOT + "parts.tsx"),
                control(133, Kind.FEATURE, "rg-grid", "Styles the windowed grid, focus indicator, problem states and touch controls.", "styles/admin-page-roster.css", Saves.NONE),
            ],
        ),
        Region(
            id="RST-R3", title="Phone and touch list", source=PHONE,
            does="Shows 40 students per page below 768 pixels or with a coarse primary pointer. Tap a name to edit or inspect a read-only record.",
            children=[
                control(106, Kind.BUTTON, "Add student", "Opens a blank student sheet. On a computer it opens the first row of the table.", PHONE),
                control(134, Kind.ROW_ACTION, "Edit student", "Opens the selected record with labeled fields and any problems.", PHONE),
                Dialog(
                    id="RST-D1", title="Add student", kind="sheet", opened_by="RST-106", source=PHONE,
                    does="Collects ID and name, plus program and year where supported. Editing an existing student uses the same sheet.",
                    children=[
                        control(135, Kind.BUTTON, "Add another", "Adds the student to the local draft and opens a fresh sheet.", PHONE),
                        control(136, Kind.BUTTON, "Keep changes", "Returns to the list with the draft updated. New students show Add to list.", PHONE),
                    ],
                ),
            ],
        ),
        Region(
            id="RST-R4", title="Spreadsheet import", source=IMPORT,
            does="Compares pasted or uploaded students with the whole roster by ID before anything is loaded. Students missing from the list stay on the roster, and duplicate IDs need fixing.",
            notes=[
                "Files can contain up to 5,000 students and 10 MB. Choose batches of up to 2,000 rows. The term limit includes archived students.",
                "The preview lists the rows to fix first, then added, edited and unchanged students, 25 at a time. IDs appear as they will be saved. Any column that is not used is named.",
                "Finish a grid edit with Enter before pasting. Load stages changes and may replace unsaved details if you agree. Undo reverses the load.",
                "New students need the school format 23-1-00241. Other shapes are flagged in the cell, in Next problem and in Review. Students saved with an older ID style stay valid and can be re-imported.",
                "A block pasted directly into the grid uses its ID header or the ID starting column to match students. One ID pasted into an unsaved student's ID cell corrects that student. Blank details preserve existing values. Blocks without IDs follow the visible row order.",
            ],
            children=[
                control(118, Kind.INPUT_FILE, "Import Excel (.xlsx) or CSV file", "Reads a chosen or dropped XLSX, CSV or TSV file in the browser, then opens the preview. On older databases, saved students that cannot be changed yet are listed with the rows to fix.", IMPORT),
                control(137, Kind.FEATURE, "Adjust sheet or columns", "Selects a worksheet, header row, and the ID, name, program and year columns. Common headings are recognized. Without them, columns are suggested only when the cells leave one clear choice.", IMPORT),
                control(138, Kind.SELECT, "Batch", "Chooses a range from a file larger than one batch.", IMPORT, options=["Batch 1", "Batch 2", "Batch 3"]),
                control(139, Kind.CHECKBOX, "Replace my unsaved details with this list", "Appears when the list differs from details typed but not saved. Those details are kept unless this is ticked.", IMPORT),
                control(140, Kind.BUTTON, "Download template", "Under Need a template? Downloads example rows with Student ID, Name, Program and Year. Older databases get the student_id, name and source_note version. Files with a source note still work.", "src/components/admin/shared/csv-import-guide.tsx", Saves.DOWNLOAD),
                control(141, Kind.BUTTON, "Import list", "Opens one dialog for a file or a list pasted from a spreadsheet.", DIRECTORY),
                Dialog(
                    id="RST-D2", title="Import list", kind="dialog", opened_by="RST-141", source=IMPORT,
                    does="Finds the columns, compares the rows and shows what will happen to each student before loading.",
                    children=[control(142, Kind.BUTTON, "Load", "Check the count, columns and batch. Load stages added and edited students. Nothing to load means there are no changes to stage.", IMPORT)],
                ),
                control(143, Kind.FEATURE, "reconcile", "Matches IDs across saved and pending records, preserving leading zeros and reporting duplicate source rows.", ROOT + "grid-state.ts"),
                control(155, Kind.FEATURE, "readStudentId", "Reads a school ID as year, semester and number, such as 23-1-00241. New IDs with eight digits get their dashes when the cell, paste or file is entered, unless existing separators split the digits another way, as in 2020-0241 or a date. An exact match with a saved or pending student is kept. A missing digit is never guessed.", "src/domain/student-id.ts"),
                control(144, Kind.FEATURE, "mapChanges", "Keeps the verified name separate from term details and binds edits to the original revision.", ROOT + "draft.ts"),
            ],
        ),
        Region(
            id="RST-R5", title="Review changes", source=REVIEW,
            does="Previews only the pending rows. Unresolved students can be corrected or excluded while the rest proceed.",
            children=[
                control(108, Kind.BUTTON, "Review and save", "Appears with the number of unsaved changes, in a bar above the tab bar on phones. Opens a read-only server preview with totals and before-and-after values in groups of 50.", CLIENT),
                Dialog(
                    id="RST-D3", title="Review and save", kind="dialog", opened_by="RST-108", source=REVIEW,
                    does="Check the source note, exact IDs, additions, edits, archives, restorations and exclusions before confirming once. Revisit excluded students separately.",
                    children=[
                        control(109, Kind.BUTTON, "Back to roster", "Keeps exclusions, corrections and reasons in the draft for the next preview.", REVIEW),
                        control(119, Kind.INPUT_TEXT, "Source note", "Identifies the batch source. Individual file evidence takes priority for each row.", REVIEW),
                        control(145, Kind.INPUT_TEXT, "Correct student ID", "Changes a proposed ID for this review while preserving the original source row.", REVIEW),
                        control(146, Kind.CHECKBOX, "Same student, use this name", "Only a primary admin may confirm a cross-term name conflict with evidence and a reason. Otherwise exclude the row and refer it privately. Never create another identity.", REVIEW),
                        control(147, Kind.CHECKBOX, "Exclude from this save", "Leaves the row out of the save, clears its correction and requires a reason.", REVIEW),
                        control(148, Kind.BUTTON, "Check corrections", "Revalidates decisions and retained rows. A stale review clears obsolete decisions and keeps the source rows.", REVIEW),
                        control(149, Kind.CHECKBOX, "I checked the exact student IDs and approve these changes", "Enables Save only after the preview and source checks pass.", REVIEW),
                        control(110, Kind.BUTTON, "Save", "Stages an audited plan. Confirms only when the returned IDs, names, source positions and profiles match the approved changes.", REVIEW, Saves.SAVES_TO_SITE),
                    ],
                ),
                control(150, Kind.FEATURE, "matchesReview", "Rejects an unexpected staged result so the officer can inspect the original operation.", ROOT + "request.ts"),
            ],
        ),
        Region(
            id="RST-R6", title="Unfinished saves and receipts", source=CONFIRM,
            does="Stay in the same tab. For Still saving or Not confirmed check again later. Leave the lock intact on storage or check failure. Never clear site data.",
            notes=[
                "The server discovers up to 4,999 active handles in one scoped read. Overflow, malformed claims or conflicting receipts stop discovery.",
                "Browser storage holds operation identifiers and recovery state only. Invalid legacy recovery entries stay untouched and block writes.",
            ],
            children=[
                control(111, Kind.BUTTON, "Check save result", "Reads the original handle without replay. An applied result opens its historical receipt.", CONFIRM),
                control(112, Kind.BUTTON, "Dismiss expired save", "Dismisses a server-confirmed expired handle and checks for another outstanding operation.", CONFIRM),
                control(113, Kind.BUTTON, "Dismiss unfinished save", "Use only for Not saved. Check for another unfinished save before editing.", CONFIRM),
                control(114, Kind.BUTTON, "Save these changes", "For Ready to save, inspect the exact staged students and any separate draft warning. Confirm only the recognized list.", CONFIRM, Saves.SAVES_TO_SITE),
                control(115, Kind.BUTTON, "Done", "Closes the historical receipt and preserves unrelated draft work.", CONFIRM),
                control(151, Kind.BUTTON, "Go back to editing", "Keeps the draft after an unapplied review. On a migrated database it expires that exact plan under lock. Legacy dismissal affects this tab only.", CONFIRM, Saves.SAVES_TO_SITE),
                control(152, Kind.INPUT_SEARCH, "Search these students", "Finds a staged name or ID when the review exceeds 50 rows.", CONFIRM),
                control(153, Kind.FEATURE, "useRosterSave", "Records the handle before sending a mutation and locks uncertain outcomes until inspection.", ROOT + "use-roster-save.ts"),
                control(154, Kind.FEATURE, "migrateLegacyClearanceRosterRecovery", "Moves valid roster handles into session-scoped recovery and keeps up to 50 dismissed handles.", ROOT + "recovery.ts"),
                control(116, Kind.FEATURE, "rosterSettingsRuntime", "Accepts bounded same-origin POST requests and checks session, term, permissions and revision. Clients without profile support cannot confirm profile-bearing reviews.", ROUTE, Saves.SAVES_TO_SITE),
            ],
        ),
    ],
)
