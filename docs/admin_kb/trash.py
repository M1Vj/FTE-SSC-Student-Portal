"""Super-admin Trash: restore or permanently remove deleted items."""

from model import Dialog, Element, Kind, Page, Region, Saves


PAGE_SOURCE = "app/(admin)/admin/trash/page.tsx"
CLIENT = "src/components/admin/trash/trash-client.tsx"
ACTIONS = "src/server/admin/actions/trash.ts"


PAGE = Page(
    id="TRS",
    title="Trash",
    route="/admin/trash",
    file=PAGE_SOURCE,
    purpose="Restore deleted items or remove them for good. Deleted items stay here for 7 days.",
    notes=[
        "Only super admins can open Trash and see its link under Setup on desktop and More on phones. The link shows how many items are waiting.",
        "Every delete in the admin moves the item, everything deleted with it and its files to Trash. A daily cleanup removes items whose 7 days have passed.",
        "Restoring a term brings back everything the term delete removed. Restore stops with a message when a newer item now uses the same name or code, or when the item's term is gone.",
    ],
    children=[
        Region(
            "TRS-R1", "Deleted items", "Lists items in Trash with when they will be removed for good.",
            source=CLIENT,
            children=[
                Element("TRS-101", Kind.LOADING_STATE, "Loading Trash", "Shows while the page loads deleted items.", source=PAGE_SOURCE),
                Element("TRS-102", Kind.ERROR_MESSAGE, "Could not load Trash", "Shows when deleted items cannot be read.", source=CLIENT),
                Element("TRS-103", Kind.INPUT_SEARCH, "Search Trash", "Filters by name, reason, the person who deleted it, term or type.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-104", Kind.BUTTON, "Filter", "Filters by item type and term.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-105", Kind.BUTTON, "Empty Trash", "Opens a batch confirmation that includes items hidden by search or filters across all terms.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-106", Kind.LIST_ITEM, "Deleted item", "Shows the name, type, term, who deleted it, when, and the reason.", source=CLIENT),
                Element("TRS-107", Kind.CHIP, "Deletes in N days", "Counts Manila calendar days until the item can no longer be restored. Turns amber on the last two days.", source=CLIENT),
                Element("TRS-108", Kind.BUTTON, "Restore", "Opens the restore confirmation for this item.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-109", Kind.MENU_ITEM, "Delete forever…", "Opens the confirmation to remove this item for good.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-110", Kind.EMPTY_STATE, "Trash is empty", "Shows “Deleted items will appear here.” when Trash is empty. The introduction explains the seven-day retention period.", source=CLIENT),
                Element("TRS-111", Kind.EMPTY_STATE, "Nothing in Trash matches", "Shows when no item matches after the whole list has loaded. Earlier searches report only on loaded items.", source=CLIENT),
                Element("TRS-117", Kind.BUTTON, "Load more items", "Fetches older items so the search and filters can include them.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-118", Kind.FEATURE, ".moreItems", "Lets the loaded count and the button wrap onto separate lines in narrow views.", source="src/components/admin/trash/trash.module.css"),
            ],
        ),
        Dialog(
            "TRS-D1", "Restore item", "dialog", "TRS-108",
            "Explains that the item, its files and everything deleted with it come back where they were.",
            source=CLIENT,
            children=[
                Element("TRS-112", Kind.BUTTON, "Restore", "Restores the item and refreshes the affected pages. Errors appear inside the dialog.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[f"{ACTIONS}#restoreTrashAction"]),
                Element("TRS-119", Kind.FEATURE, "restoreNotice", "Warns when changed links were skipped, files are unavailable or files are still moving back.", source="src/components/admin/trash/trash-helpers.ts"),
            ],
        ),
        Dialog(
            "TRS-D2", "Delete forever", "dialog", "TRS-109",
            "Removes the item and its files for good.",
            source=CLIENT,
            children=[
                Element("TRS-113", Kind.INPUT_TEXT, "Type the exact name to confirm", "Enables Delete forever when the input matches the item name.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-114", Kind.BUTTON, "Delete forever", "Removes the item and its stored files. This cannot be undone.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[f"{ACTIONS}#purgeTrashAction"]),
            ],
        ),
        Dialog(
            "TRS-D3", "Empty Trash", "dialog", "TRS-105",
            "Shows how many items will be permanently removed and how many will remain.",
            source=CLIENT,
            children=[
                Element("TRS-115", Kind.INPUT_TEXT, "Type EMPTY to confirm", "Enables Empty Trash when the input is EMPTY.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-116", Kind.BUTTON, "Empty Trash", "Removes the confirmed batch. Files still used by live items are kept.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[f"{ACTIONS}#emptyTrashAction"]),
                Element("TRS-120", Kind.FEATURE, "prepareEmptyTrashAction", "Prepares up to 200 items for the current operator. The confirmation ID identifies which batch to check again if cleanup is incomplete.", source=ACTIONS),
            ],
        ),
    ],
)
