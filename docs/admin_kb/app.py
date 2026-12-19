from model import App, Dialog, Element, Kind, Region, Status
from shell import PAGE as SHELL
from ui_kit import PAGE as UI_KIT
from dashboard import PAGE as DASHBOARD
from messages import PAGE as MESSAGES
from projects import PAGE as PROJECTS
from project_editor import PAGE as PROJECT_EDITOR
from finances import PAGE as FINANCES
from records import PAGE as RECORDS
from meetings import PAGE as MEETINGS
from officers import PAGE as OFFICERS
from settings import PAGE as SETTINGS
from accounts import PAGE as ACCOUNTS
from approvals import PAGE as APPROVALS
from trash import PAGE as TRASH
from roster import PAGE as ROSTER
from backend import PAGE as BACKEND
from events import PAGE as EVENTS
from payments import PAGE as PAYMENTS
from event_attendance import PAGE as EVENT_ATTENDANCE
from clearance import PAGE as CLEARANCE, SETUP_PAGE as CLEARANCE_SETUP, OFFICE_PAGE as CLEARANCE_OFFICES, PRINT_PAGE as CLEARANCE_PRINT


ADMIN = App(
    "FTE SSC Student Portal admin",
    [
        SHELL,
        DASHBOARD,
        MESSAGES,
        PROJECTS,
        PROJECT_EDITOR,
        EVENTS,
        EVENT_ATTENDANCE,
        CLEARANCE,
        CLEARANCE_SETUP,
        CLEARANCE_OFFICES,
        CLEARANCE_PRINT,
        FINANCES,
        PAYMENTS,
        RECORDS,
        MEETINGS,
        OFFICERS,
        SETTINGS,
        ACCOUNTS,
        ROSTER,
        BACKEND,
        UI_KIT,
        APPROVALS,
        TRASH,
    ],
)


def _number_elements_in_tree_order(app: App) -> None:
    for page in app.pages:
        elements: list[Element] = []
        dialogs: list[Dialog] = []

        def visit(node: Element | Dialog | Region) -> None:
            if isinstance(node, Element):
                suffix = node.id.rsplit("-", 1)[-1]
                is_legacy_feature = (
                    node.kind is Kind.FEATURE and len(suffix) == 2 and suffix.isdigit()
                )
                if not is_legacy_feature:
                    elements.append(node)
                return
            if isinstance(node, Dialog):
                dialogs.append(node)
            for child in node.children:
                visit(child)

        for child in page.children:
            visit(child)

        replacements = {
            element.id: f"{page.id}-{number:03d}"
            for number, element in enumerate(elements, start=101)
        }
        for element in elements:
            element.id = replacements[element.id]
        for dialog in dialogs:
            dialog.opened_by = replacements.get(dialog.opened_by, dialog.opened_by)


_number_elements_in_tree_order(ADMIN)


def _reset_new_node_statuses(app: App) -> None:
    """Keep review marks only on the legacy feature rows copied from the checklist."""
    def reset(node: Element | Dialog | Region) -> None:
        if isinstance(node, Element):
            suffix = node.id.rsplit("-", 1)[-1]
            is_legacy_feature = node.kind is Kind.FEATURE and len(suffix) == 2 and suffix.isdigit()
            if not is_legacy_feature:
                node.status = Status()
            return
        node.status = Status()
        for child in node.children:
            reset(child)

    for page in app.pages:
        page.status = Status()
        for child in page.children:
            reset(child)


_reset_new_node_statuses(ADMIN)
