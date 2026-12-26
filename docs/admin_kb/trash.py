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
    purpose="Restore deleted items or remove them for good. Check the exact seven-day restore deadline.",
    notes=[
        "Only super admins can open Trash and see its link under Setup on desktop and More on phones. The navigation count can be incomplete.",
        "Restore eligible items before the displayed Manila deadline. Expired items can await cleanup even after restoration closes.",
        "After restoring a term, check its dependent items and files. Restore stops with a message when a newer item now uses the same name or code, or when the item's term is gone.",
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
                Element("TRS-107", Kind.TEXT, "Restore before", "Check the Manila date and time for this item.", source=CLIENT),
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
            "Review the item and what will return. After an uncertain restore check Trash and the original section.",
            source=CLIENT,
            children=[
                Element("TRS-112", Kind.BUTTON, "Restore", "Restores the item and refreshes the affected pages. Errors appear inside the dialog.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[f"{ACTIONS}#restoreTrashAction"]),
                Element("TRS-119", Kind.FEATURE, "restoreNotice", "Warns when changed links were skipped, files are unavailable or files are still moving back.", source="src/components/admin/trash/trash-helpers.ts"),
            ],
        ),
        Dialog(
            "TRS-D2", "Delete forever", "dialog", "TRS-109",
            "Permanently removes the item. Check the result for pending file cleanup.",
            source=CLIENT,
            children=[
                Element("TRS-113", Kind.INPUT_TEXT, "Type the exact name to confirm", "Enables Delete forever when the input matches the item name.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-114", Kind.BUTTON, "Delete forever", "Cannot be undone. Confirm the exact item first. If uncertain check Trash before acting again.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[f"{ACTIONS}#purgeTrashAction"]),
            ],
        ),
        Dialog(
            "TRS-D3", "Empty Trash", "dialog", "TRS-105",
            "Review every item in this batch across all terms, including unloaded and filtered items. If the review changed or expired, review again.",
            source=CLIENT,
            children=[
                Element("TRS-115", Kind.INPUT_TEXT, "Type EMPTY to confirm", "Enables Empty Trash when the input is EMPTY.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-116", Kind.BUTTON, "Empty Trash", "Removes the confirmed batch. Files still used by live items are kept.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[f"{ACTIONS}#emptyTrashAction"]),
                Element("TRS-120", Kind.FEATURE, "prepareEmptyTrashAction", "Prepares up to 200 items for the current operator. The confirmation ID identifies which batch to check again if cleanup is incomplete.", source=ACTIONS),
                Element("TRS-review", Kind.BUTTON, "Review last batch", "After an interruption inspect the original batch. Never start a fresh batch to check the last one.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("TRS-retry", Kind.BUTTON, "Retry this batch", "Can finish irreversible deletion and cleanup on that original batch. Use only for an authorized removal.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[f"{ACTIONS}#emptyTrashAction"]),
            ],
        ),
    ],
)
