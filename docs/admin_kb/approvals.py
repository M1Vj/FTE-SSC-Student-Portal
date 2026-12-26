"""Super-admin review of deletion requests."""

from model import Dialog, Element, Kind, Page, Region, Saves


PAGE_SOURCE = "app/(admin)/admin/approvals/page.tsx"
CLIENT = "src/components/admin/approvals/approvals-client.tsx"
CARD = "src/components/admin/approvals/approval-card.tsx"
DECISION = "src/components/admin/approvals/approval-decision-dialog.tsx"
RECONCILIATION = "src/components/admin/approvals/approval-reconciliation-dialog.tsx"
DECIDE_ACTION = "src/server/admin/actions/deletion-approvals.ts#decideDeletionAction"


PAGE = Page(
    id="APR",
    title="Approvals",
    route="/admin/approvals",
    file=PAGE_SOURCE,
    purpose="Review officers’ requests to move items to Trash for up to 7 days.",
    notes=[
        "Officers choose Request deletion on the item, type the displayed text exactly, give a one-line reason of 10–500 characters and choose Submit deletion request. The item stays in place until approval. Only primary admins can open Approvals under Overview or More.",
        "After an uncertain decision choose Refresh requests, then Clear filters if needed. Match the request ID and original item before checking Trash and any file warning. Do not repeat the decision on a namesake. Processing requests remain pending. After 15 minutes, a super admin can review the item and audit history and record a reconciliation. Approved, declined, failed, and reconciled requests appear under Reviewed requests.",
    ],
    children=[
        Region(
            "APR-R1", "Request queue", "Separates requests awaiting an outcome from the review history.",
            source=CLIENT,
            children=[
                Element("APR-101", Kind.LOADING_STATE, "Loading approval requests", "Shows while the page loads the request list.", source=PAGE_SOURCE),
                Element("APR-102", Kind.ERROR_MESSAGE, "Could not load approval requests", "Use Refresh requests after a failed read. If a decision was just submitted, check its outcome and the item before trying again.", source=CLIENT),
                Element("APR-103", Kind.BUTTON, "Refresh requests", "Reloads the current requests and their statuses.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
                Element("APR-104", Kind.HEADING, "Pending requests", "Shows pending and processing requests.", source=CLIENT),
                Element("APR-105", Kind.EMPTY_STATE, "No pending requests", "With filters applied, an empty list can mean no matches. Choose Clear filters to check the full queue.", source=CLIENT),
                Element("APR-106", Kind.HEADING, "Reviewed requests", "Shows approved, declined, failed, and reconciled requests with their review details.", source=CLIENT),
                Element("APR-107", Kind.EMPTY_STATE, "No reviewed requests", "Clear filters before treating an empty result as an empty review history.", source=CLIENT),
                Element("APR-190", Kind.FEATURE, "Request card layout", "Sets the queue spacing, card frame and text sizes in both themes.", source="src/components/admin/approvals/approvals.module.css"),
                Element("APR-108", Kind.LIST_ITEM, "Requested by", "Check the Request snapshot, title, type, ID, captured version, term, attachments and reason. Stop on missing or conflicting identity.", source=CARD),
                Element("APR-120", Kind.BUTTON, "Item details", "Reveals the stable item ID, linked item ID when applicable, and captured term.", source=CARD),
                Element("APR-121", Kind.LINK, "Open source in a new tab", "When offered, a source link can open the current-term list. Match the original term and ID. Never substitute a namesake.", saves=Saves.NAVIGATES, source=CARD),
                Element("APR-109", Kind.BUTTON, "Approve", "Opens the deletion confirmation for this pending request.", saves=Saves.ON_SCREEN_ONLY, source=CARD),
                Element("APR-110", Kind.BUTTON, "Decline", "Opens the decline dialog for this pending request.", saves=Saves.ON_SCREEN_ONLY, source=CARD),
                Element("APR-115", Kind.BUTTON, "Reconcile request", "Opens reconciliation for a request that has been in Processing for at least 15 minutes.", saves=Saves.ON_SCREEN_ONLY, source=CARD),
            ],
        ),
        Dialog(
            "APR-D1", "Approve and move to Trash", "dialog", "APR-109",
            "Shows who requested the deletion and why, then explains what the deletion removes and that super admins can restore it from Trash for up to 7 days. For catalog entries, it explains that identifiable project links are removed and the existing file URL stays the same.",
            source=DECISION,
            children=[
                Element("APR-111", Kind.INPUT_TEXT, "Type the exact title to confirm", "Enables approval when the input exactly matches the displayed title.", saves=Saves.ON_SCREEN_ONLY, source=DECISION),
                Element("APR-112", Kind.BUTTON, "Move to Trash", "Attempts the approved move. Check Reviewed requests, Trash and any storage warning after refresh.", saves=Saves.SAVES_TO_SITE, source=DECISION, evidence=[DECIDE_ACTION]),
            ],
        ),
        Dialog(
            "APR-D2", "Decline deletion request", "dialog", "APR-110",
            "Shows who requested the deletion and why. Declining keeps the item, saves the note under Reviewed requests, and lets officers request deletion again.",
            source=DECISION,
            children=[
                Element("APR-113", Kind.INPUT_TEXT, "Decline note", "Requires a single-line reason of up to 500 characters before the request can be declined.", saves=Saves.ON_SCREEN_ONLY, source=DECISION),
                Element("APR-114", Kind.BUTTON, "Decline request", "Saves the note and moves the request to Reviewed requests.", saves=Saves.SAVES_TO_SITE, source=DECISION, evidence=[DECIDE_ACTION]),
            ],
        ),
        Dialog(
            "APR-D3", "Reconcile deletion request", "dialog", "APR-115",
            "Records the super admin's findings after checking the item and its audit history.",
            source=RECONCILIATION,
            children=[
                Element("APR-116", Kind.SELECT, "Disposition", "Check the item, History and storage. Absence alone cannot prove deletion. Choose Item deletion observed only with evidence of deletion, otherwise choose Outcome unresolved.", saves=Saves.ON_SCREEN_ONLY, source=RECONCILIATION, options=["Choose a disposition", "Outcome unresolved", "Item deletion observed"]),
                Element("APR-117", Kind.INPUT_TEXT, "Type the exact title to confirm", "Requires the displayed title to match exactly.", saves=Saves.ON_SCREEN_ONLY, source=RECONCILIATION),
                Element("APR-118", Kind.INPUT_TEXT, "Operator note", "Records what the reviewer found in the item and audit history.", saves=Saves.ON_SCREEN_ONLY, source=RECONCILIATION),
                Element("APR-119", Kind.BUTTON, "Save reconciliation", "Moves the request to Reviewed requests and keeps new requests blocked for this item. It cannot replay or stop a deletion already in progress.", saves=Saves.SAVES_TO_SITE, source=RECONCILIATION, evidence=["src/server/admin/actions/deletion-approvals.ts#reconcileDeletionAction"]),
            ],
        ),
    ],
)
