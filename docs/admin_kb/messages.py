from model import *


CHECKLIST = "docs/ADMIN-CHECKLIST.md"
PAGE_SOURCE = "app/(admin)/admin/messages/page.tsx"
VIEW_SOURCE = "src/components/admin/messages/messages-view.tsx"
DETAIL_SOURCE = "src/components/admin/messages/message-detail.tsx"
HELPERS_SOURCE = "src/components/admin/messages/helpers.ts"
CSS_SOURCE = "styles/admin-page-messages.css"
ERROR_SOURCE = "app/(admin)/admin/messages/error.tsx"
LOAD_ERROR_SOURCE = "src/components/admin/messages/message-load-error.tsx"
LOADING_SOURCE = "src/components/public/route-pending-overlay.tsx"
DATA_SOURCE = "src/server/admin/reader.ts"
ACTIONS_SOURCE = "src/server/admin/actions/messages.ts"
E2E_SPEC = "tests/e2e/admin-messages.spec.ts"
UNIT_SPEC = "tests/admin-messages.test.ts"
# Evidence points to live test titles; gate results live in the lane report.
E2E_INTERACTION = E2E_SPEC + ":message list, search, filters and URL state"
E2E_DETAIL = E2E_SPEC + ":detail dialog: status, notes, lock and history"
E2E_GEOMETRY = E2E_SPEC + ":messages geometry, viewports and contrast"
E2E_TOUR = E2E_SPEC + ":messages tour walks every step to Done"
UNIT_VIEW_MODEL = UNIT_SPEC + ':messages view model'
UNIT_HREF = UNIT_SPEC + ':messages view model > "builds hrefs that only carry their own keys"'
UNIT_LOCKS = UNIT_SPEC + ':messages view model > "locks resolved messages without corrections and asks a reason with them"'
UNIT_CORRECTION_GATE = UNIT_SPEC + ':messages view model > "refuses a correction write without a version stamp"'
UNIT_ID_LIMIT = UNIT_SPEC + ':messages view model > "drops a ?id= the store could never own and caps typed search text"'
UNIT_MAILTO = UNIT_SPEC + ':messages view model > "rejects an unsafe mailto target"'
UNIT_ACTIONS = UNIT_SPEC + ":messages correction and reply actions"


def _source(path: str) -> str:
    return path


def _feature(
    id: str,
    label: str,
    does: str,
    rev: Mark,
    fix: Mark,
    easy: Mark,
    ver: Mark,
    notes: list[str] | None = None,
    evidence: list[str] | None = None,
) -> Element:
    return Element(
        id=id,
        kind=Kind.FEATURE,
        label=label,
        does=does,
        status=Status(rev, fix, easy, ver),
        source=_source(VIEW_SOURCE),
        notes=notes or [],
        evidence=evidence or [],
    )


PAGE = Page(
    id="MS",
    title="Messages",
    route="/admin/messages",
    file=PAGE_SOURCE,
    purpose="Read feedback and keep track of what the council did about it.",
    notes=[
        "Match the topic and time before acting. Clear search and filters if needed. Reopening a Resolved message requires corrections and a 10–500 character reason.",
        "Reply by email requires a primary admin, enabled replies and a supplied address. Match the recipient and keep private notes out of Send reply.",
        "The shared viewport frame extends the message surface to the bottom padding. The table or phone list owns scrolling; short viewports allow the page to scroll and keep at least 240 px of rows.",
        "Messages are read through adminReader.listMessages, so test-mode saves appear after revalidation and reload.",
        "Search text, status, topic, sort, page and the selected message live in the URL query (?q=&status=&topic=&sort=&page=&id=); reload and Back restore the exact view.",
        "The page is protected by requireAdminSection('messages'). A page-specific error state is defined in app/(admin)/admin/messages/error.tsx.",
        "The five-step tour targets the visible desktop table or phone list; hidden desktop anchors must not skip phone steps.",
    ],
    children=[
        Region(
            id="MS-R1",
            title="Page header",
            does="Names the page in the top bar. Use Take a tour in the account menu where offered.",
            source=_source(PAGE_SOURCE),
            children=[
                Element(
                    id="MS-101",
                    kind=Kind.HEADING,
                    label="Messages",
                    does="The top bar h1 only; no second title in the page body and no primary action, because messages arrive through the public feedback form.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=PAGE_SOURCE,
                    evidence=[E2E_INTERACTION],
                ),
            ],
        ),
        Region(
            id="MS-R2",
            title="Search, filters, and message list",
            does="Lets the officer find threads by text, status and topic, then pick one to read.",
            source=_source(VIEW_SOURCE),
            children=[
                _feature(
                    "MS-01",
                    "List and status filters",
                    "Tracks the message list and status filters.",
                    Mark.DONE,
                    Mark.DONE,
                    Mark.PARTIAL,
                    Mark.TODO,
                    ["Legacy note unknown; the pre-W5 checklist snapshot was unavailable."],
                    [E2E_INTERACTION, UNIT_VIEW_MODEL + ":unions checkbox topics and intersects them with search and status"],
                ),
                Element(
                    id="MS-102",
                    kind=Kind.INPUT_SEARCH,
                    label="Search messages",
                    does="Filters the list by sender, topic, or message text with a 300 ms debounce; the text lives in ?q=.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                    evidence=[UNIT_VIEW_MODEL],
                ),
                Element(
                    id="MS-103",
                    kind=Kind.RADIO,
                    label="Status",
                    does="In Filter, choose one status. Counts reflect the other filters. Reset clears status and topics but keeps the search. The status is stored in ?status=.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                    options=["All", "New", "In review", "Resolved"],
                    evidence=[UNIT_VIEW_MODEL],
                ),
                Element(
                    id="MS-104",
                    kind=Kind.SELECT,
                    label="Topic",
                    does="TOPIC checkbox group inside Filter. Ticking two topics shows their union. One ?topic= value stores comma-separated topics, or a JSON array when a topic itself contains a comma. On phones Filter is a centered dialog.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                    options=["Funds", "Projects", "Records", "Other topics in the message list"],
                    notes=["These are examples. Available topics depend on the messages and filters. Selected topics stay visible at zero matches. Clear all topic checkboxes to include every topic."],
                ),
                Element(
                    id="MS-105",
                    kind=Kind.TEXT,
                    label="Result count",
                    does="The surface header states the result, e.g. “4 messages” or “2 of 4 messages”, and is wrapped in a polite live region so a filter change is announced.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                ),
                Element(
                    id="MS-106",
                    kind=Kind.LIST,
                    label="Message threads",
                    does="One ScrollTable inside the single surface: Received, From, Topic, Message (one line, ellipsis) and Status. The whole row opens the detail dialog, which is ?id= in the URL.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                ),
                Element(
                    id="MS-107",
                    kind=Kind.LIST_ITEM,
                    label="Message row template",
                    does="New messages carry a 6 px primary dot before From and 500 weight (the row label carries the same news for assistive technology). Under 768 px the table is replaced by rows: “From · Topic” as the primary line, the first 60 characters of the message muted beneath it, and the status chip plus the time trailing.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                    notes=["Rows are at least 72 px tall for touch."],
                    evidence=[E2E_INTERACTION],
                ),
                Element(
                    id="MS-108",
                    kind=Kind.EMPTY_STATE,
                    label="No messages yet",
                    does="Shows when the inbox itself is empty; new student messages appear here.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                ),
                Element(
                    id="MS-109",
                    kind=Kind.EMPTY_STATE,
                    label="No messages match these filters",
                    does="Shows when filters hide every message, with a 20 px line icon in a primary-soft medallion, the list of active filters spelled out, and a single secondary “Clear search and filters” action.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                    evidence=[UNIT_VIEW_MODEL],
                ),
                Element(
                    id="MS-110",
                    kind=Kind.BUTTON,
                    label="Clear search and filters",
                    does="Removes search, status and topic filters and returns to page 1, preserving the sort order and unrelated query values. The toolbar’s Clear-all is hidden while this action is showing.",
                    saves=Saves.NAVIGATES,
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                ),
            ],
        ),
        Region(
            id="MS-R3",
            title="Message detail",
            does="Shows the selected thread, its council status control, and internal notes.",
            source=_source(DETAIL_SOURCE),
            children=[
                _feature(
                    "MS-02",
                    "Message details",
                    "Tracks the message detail view for a selected thread.",
                    Mark.DONE,
                    Mark.DONE,
                    Mark.PARTIAL,
                    Mark.TODO,
                    ["Legacy note unknown; the pre-W5 checklist snapshot was unavailable."],
                    [E2E_INTERACTION],
                ),
                Element(
                    id="MS-111",
                    kind=Kind.LINK,
                    label="Close",
                    does="Close or Escape returns from a nested step first. From message details, choose Keep editing or Discard changes if prompted. Closing clears ?id= and keeps the filters.",
                    saves=Saves.NAVIGATES,
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                    evidence=[E2E_INTERACTION],
                ),
                Element(
                    id="MS-112",
                    kind=Kind.HEADING,
                    label="Message topic",
                    does="Check the topic, sender, time and History. The reply address is restricted to authorized replies.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                ),
                _feature(
                    "MS-03",
                    "Change status (New → In review → Resolved)",
                    "Tracks changing a message through its council review statuses.",
                    Mark.DONE,
                    Mark.DONE,
                    Mark.PARTIAL,
                    Mark.TODO,
                    ["Legacy note unknown; the pre-W5 checklist snapshot was unavailable."],
                    [E2E_INTERACTION],
                ),
                Element(
                    id="MS-113",
                    kind=Kind.RADIO,
                    label="Status",
                    does="Opening a message preserves its current status. Choose In review or Resolved and Save. On conflict reload and check the current status first.",
                    saves=Saves.ON_SCREEN_ONLY,
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                    options=["New", "In review", "Resolved"],
                    notes=["The control disables with a “Saving…” notice while the save is in flight, so it cannot double-submit."],
                    evidence=["server action: setMessageStatusAction", ACTIONS_SOURCE, E2E_INTERACTION, E2E_INTERACTION],
                ),
                Element(
                    id="MS-114",
                    kind=Kind.ERROR_MESSAGE,
                    label="Status save error",
                    does="Choose Reload on conflict. A newer version can replace your selection with the saved status. Check that status and your note drafts before deciding whether to select a change again.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                ),
                Element(
                    id="MS-115",
                    kind=Kind.LIST,
                    label="Internal notes",
                    does="Add note stages private text marked Unsaved. Save commits staged notes and the current note after any status change.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                    notes=["Stored notes contain text only. Neither old nor newly added notes display invented author or time metadata."],
                    evidence=[UNIT_ACTIONS],
                ),
                Element(
                    id="MS-116",
                    kind=Kind.TEXT,
                    label="No notes yet.",
                    does="Shows when the message has no internal notes.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                ),
                Element(
                    id="MS-117",
                    kind=Kind.TEXTAREA,
                    label="Add an internal note",
                    does="Draft up to 1,000 characters. The counter appears at 800. Save can set an unconfirmed note aside for review.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                    notes=["The native character limit remains active even while the counter is hidden."],
                    evidence=[UNIT_ACTIONS],
                ),
                Element(
                    id="MS-118",
                    kind=Kind.BUTTON,
                    label="Save",
                    does="Saves status before notes. If only a note fails, check saved notes before retrying that note. A reply draft can keep the dialog open.",
                    saves=Saves.SAVES_TO_SITE,
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                    options=["primary button with loading state"],
                    notes=["A synchronous busy guard prevents duplicate writes while a request is pending."],
                    evidence=["server action: addMessageNoteAction", ACTIONS_SOURCE, UNIT_ACTIONS],
                ),
                Element(
                    id="MS-119",
                    kind=Kind.ERROR_MESSAGE,
                    label="Couldn't confirm whether your note was saved.",
                    does="An unconfirmed note is set aside. Ordinary Save skips it. Check saved notes before restoring any text.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                    notes=["If only the note fails, the successfully saved status is retained."],
                    evidence=[UNIT_ACTIONS],
                ),
                Element(
                    id="MS-120",
                    kind=Kind.TOAST,
                    label="Saved",
                    does="Confirms the submitted status and notes in the current mode. Check Test mode and any unconfirmed notes separately. A reply still needs Send reply.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=DETAIL_SOURCE,
                    options=["Saved"],
                    notes=[
                        "A saved status or note does not confirm email delivery.",
                        "The success message is the same in fixture and live modes.",
                    ],
                    evidence=[
                        E2E_INTERACTION,
                        E2E_INTERACTION,
                    ],
                ),
                Element(
                    id="MS-121",
                    kind=Kind.FEATURE,
                    label="Invalid message selection",
                    does="Unknown, empty and oversized ?id= values are removed without opening an empty dialog. No detail placeholder remains on the list.",
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=VIEW_SOURCE,
                    evidence=[E2E_INTERACTION],
                ),
                Element(
                    id="MS-122",
                    kind=Kind.LOADING_STATE,
                    label="Loading page",
                    does="Wait for Messages to load before searching.",
                    source=LOADING_SOURCE,
                ),
                Element(
                    id="MS-123",
                    kind=Kind.ERROR_MESSAGE,
                    label="Could not load messages",
                    does="Choose Retry to refresh the Messages list.",
                    source=LOAD_ERROR_SOURCE,
                    notes=["The separate route error screen offers Try again and Back to dashboard."],
                ),
                Element(
                    id="MS-124",
                    kind=Kind.BUTTON,
                    label="Try again",
                    does="Retries loading the messages route.",
                    saves=Saves.ON_SCREEN_ONLY,
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=ERROR_SOURCE,
                ),
                Element(
                    id="MS-125",
                    kind=Kind.LINK,
                    label="Back to dashboard",
                    does="Opens the admin dashboard from the messages error state.",
                    saves=Saves.NAVIGATES,
                    status=Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO),
                    source=ERROR_SOURCE,
                    options=["/admin"],
                ),
                Element("MS-126", Kind.BUTTON, "Check saved notes", "Compare the unconfirmed draft with saved notes. Use Restore to draft only after confirming that note is missing.", source=DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                Element("MS-127", Kind.BUTTON, "Reply by email", "Opens a separate composer when permitted. Verify the recipient before sending.", source=DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                Element("MS-128", Kind.BUTTON, "Send reply", "Sends the reply separately from Save. A test reply does not confirm delivery. If sent but History failed, do not resend.", source=DETAIL_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=["src/server/admin/actions/email.ts#replyToMessageAction"]),
                Element("MS-129", Kind.BUTTON, "Check delivery", "Inspect History after an uncertain send. Missing history cannot rule out delivery. Escalate before considering Send again anyway.", source=DETAIL_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
    ],
)


def _reset_new_element_statuses(node: Page | Region | Dialog | Element) -> None:
    if isinstance(node, Element):
        if node.kind is not Kind.FEATURE:
            node.status = Status()
        return
    for child in node.children:
        _reset_new_element_statuses(child)


_reset_new_element_statuses(PAGE)

_SELF_VERIFIED = {
    "MS-101",
    "MS-102",
    "MS-103",
    "MS-104",
    "MS-105",
    "MS-106",
    "MS-107",
    "MS-109",
    "MS-110",
    "MS-111",
    "MS-112",
    "MS-113",
    "MS-115",
    "MS-116",
    "MS-117",
    "MS-118",
    "MS-119",
    "MS-120",
    "MS-121",
}

_SELF_VERIFIED_EVIDENCE = {
    "MS-101": [E2E_INTERACTION, E2E_GEOMETRY],
    "MS-102": [E2E_INTERACTION, UNIT_VIEW_MODEL],
    "MS-103": [E2E_INTERACTION, UNIT_VIEW_MODEL],
    "MS-104": [E2E_INTERACTION, UNIT_VIEW_MODEL],
    "MS-105": [UNIT_VIEW_MODEL, E2E_GEOMETRY],
    "MS-106": [UNIT_VIEW_MODEL, E2E_GEOMETRY],
    "MS-107": [E2E_INTERACTION, E2E_GEOMETRY],
    "MS-109": [E2E_INTERACTION, UNIT_VIEW_MODEL],
    "MS-110": [E2E_INTERACTION, E2E_GEOMETRY],
    "MS-111": [E2E_INTERACTION],
    "MS-112": [E2E_DETAIL],
    "MS-113": [E2E_DETAIL, UNIT_LOCKS],
    "MS-126": [UNIT_CORRECTION_GATE],
    "MS-127": [UNIT_MAILTO],
    "MS-114": [],
    "MS-115": [E2E_DETAIL],
    "MS-116": [E2E_GEOMETRY, E2E_INTERACTION],
    "MS-117": [UNIT_ACTIONS],
    "MS-118": [E2E_DETAIL],
    "MS-119": [UNIT_ACTIONS],
    "MS-120": [E2E_DETAIL],
    "MS-121": [E2E_INTERACTION, UNIT_ID_LIMIT],
    "MS-108": [E2E_GEOMETRY],
    "MS-122": [E2E_GEOMETRY],
    "MS-123": [],
    "MS-124": [],
    "MS-125": [],
}

def _mark_self_verified(node: Page | Region | Dialog | Element) -> None:
    if isinstance(node, Element):
        if node.id in _SELF_VERIFIED:
            node.status = Status(Mark.DONE, Mark.DONE, Mark.PARTIAL, Mark.TODO)
            node.evidence = list(dict.fromkeys(node.evidence + _SELF_VERIFIED_EVIDENCE[node.id]))
        return
    for child in node.children:
        _mark_self_verified(child)

_mark_self_verified(PAGE)
