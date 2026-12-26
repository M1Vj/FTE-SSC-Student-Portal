from model import Dialog, Element, Kind, Page, Region, Saves

EDITOR = "src/components/admin/events/event-editor-client.tsx"
LIST = "src/components/admin/events/events-explorer.tsx"
DELETE = "src/components/admin/ui/permanent-delete-button.tsx"
PAGE = Page(
    id="EVT", title="Events", route="/admin/events",
    file="app/(admin)/admin/events/page.tsx",
    purpose="Write council event stories, manage ordered photographs, and publish them for students.",
    notes=[
        "The events list fills the shared viewport frame and scrolls internally on desktop and phone. Short viewports permit page scrolling while retaining at least 240 px of rows. Tablet table spacing keeps the Status column in view beside the collapsed sidebar. Event editors keep normal page scrolling.",
        "Use Events to publish articles. Event attendance has its own registration and scanner setup. Students see a published article only in a published term. Draft and archived terms hide it.",
        "Every update, publication change and deletion sends the version loaded by the authorized reader.",
        "Published event edits require corrections mode and a recorded reason. A super admin who confirms the exact title and gives a reason moves the event to Trash for 7 days. Officers with Events access can request deletion.",
        "Events support 0–12 ordered photographs; a non-empty gallery has exactly one cover and every image needs alt text.",
        "Image selection uploads JPG, PNG or WebP files up to 200 KiB through the Events-authorized media endpoint. Uploaded media is public immediately; saving the event separately attaches it. Existing HTTPS and local image references remain readable.",
    ],
    children=[
        Region(id="EVT-R1", title="Toolbar and list", does="Searches, filters, sorts and pages events with URL state.", source=LIST, children=[
            Element(id="EVT-101", kind=Kind.BUTTON, label="New event", does="Opens the event editor with an empty draft.", saves=Saves.NAVIGATES, source=LIST),
            Element(id="EVT-102", kind=Kind.INPUT_SEARCH, label="Search events", does="Searches title and venue. Keeps other URL parameters.", source=LIST),
            Element(id="EVT-103", kind=Kind.BUTTON, label="Filter", does="Shows true multi-select status and term groups with contextual counts.", source=LIST),
            Element(id="EVT-104", kind=Kind.BUTTON, label="Sort", does="Orders by newest, oldest or title.", source=LIST),
            Element(id="EVT-105", kind=Kind.LIST_ITEM, label="Event row", does="Opens the versioned editor. Pages show 25 events on wide screens and 10 on phones.", saves=Saves.NAVIGATES, source=LIST),
        ]),
        Region(id="EVT-R2", title="Event editor", does="Groups Basics, Story, Images and Publish inside the Projects editor structure.", source=EDITOR, children=[
            Element(id="EVT-119", kind=Kind.NOTICE, label="Unsaved draft", does="Shows before an event exists. The save prerequisite spans the full width of the footer when the controls use a narrow grid. After a successful save the footer shows All saved. A refused stale save preserves the typed draft and shows Unsaved changes.", source=EDITOR),
            Element(id="EVT-120", kind=Kind.FEATURE, label="Event sections", does="Navigates Basics, Story, Images and Publish and tracks the current section while scrolling. Published event details are read-only unless the editor enters correction mode.", source=EDITOR),
            Element(id="EVT-118", kind=Kind.FEATURE, label=".evt-image-upload", does="Keeps upload format and public-visibility instructions next to the picker in the event editor.", source="styles/admin-page-events.css"),
            Element(id="EVT-106", kind=Kind.BUTTON, label="Save draft", does="Verify the term, date, address, story, photo order and alt text. Wait for uploads before saving the draft.", saves=Saves.SAVES_TO_SITE, source=EDITOR, evidence=["src/server/admin/actions/events.ts"]),
            Element(id="EVT-107", kind=Kind.BUTTON, label="Save changes", does="Saves the version you reviewed. After a conflict or lost reply preserve edits privately before choosing Reload. Confirming the reload replaces your draft with the saved event.", saves=Saves.SAVES_TO_SITE, source=EDITOR, evidence=["src/server/admin/actions/events.ts"]),
            Element(id="EVT-108", kind=Kind.BUTTON, label="Add image", does="Adds an image slot with a file picker, required alt text, optional caption, ordering and one cover.", saves=Saves.ON_SCREEN_ONLY, source=EDITOR),
            Element(id="EVT-117", kind=Kind.FEATURE, label="PublicImageUpload", does="Uploads public event images with progress, cancel and retry; retains the previous image on failure and blocks record saves while uploading.", saves=Saves.SAVES_TO_SITE, source="src/components/admin/public-image-upload.tsx", notes=["Upload and event save are separate. Removing a draft image does not delete its uploaded object. Never use this public uploader for student proofs or excuses. Production bucket provisioning is a separate integration gate."], evidence=["app/api/admin/media/route.ts", "tests/admin-public-media.test.ts", "tests/admin-public-image-ui.test.ts"]),
            Element(id="EVT-109", kind=Kind.BUTTON, label="Publish event", does="Save changes first. Publish event acts on the saved article immediately. Check the term’s public index and article signed out. An archived or draft term keeps the article hidden. Unpublish event requires a reason. Recheck the old link and separate attendance setup.", saves=Saves.SAVES_TO_SITE, source=EDITOR, evidence=["src/server/admin/actions/events.ts"]),
            Element(id="EVT-110", kind=Kind.BUTTON, label="History", does="Loads critical changes, reasons and actor names with paged older events.", source=EDITOR),
            Dialog(id="EVT-D1", title="Confirm event deletion", kind="dialog", does="Enter the displayed title exactly and give a one-line reason of 10–500 characters. Deletion also removes the gallery and unshared uploads. Check the separate attendance event before proceeding.", opened_by="EVT-111", source=DELETE, children=[
                Element(id="EVT-112", kind=Kind.BUTTON, label="Move to Trash", does="Primary admins move the event to Trash for seven days. Officers see Submit deletion request and must wait for review.", saves=Saves.SAVES_TO_SITE, source=DELETE, evidence=["src/server/admin/actions/hard-delete.ts", "src/server/admin/actions/deletion-approvals.ts"]),
            ]),
            Element(id="EVT-111", kind=Kind.BUTTON, label="Delete", does="Opens the confirmation. Officers see Request deletion.", source=DELETE),
        ]),
        Region(id="EVT-R3", title="Routes and recovery", does="Checks Events section access before loading scoped data.", children=[
            Element(id="EVT-121", kind=Kind.FEATURE, label="EventRecoveryState", does="Keep the draft open and choose Check Events list (opens in new tab). Match the term, title and web address. Only after confirming absence tick the review box and choose Retry save draft. For an uncertain update or publication check the saved version first.", source="src/components/admin/events/event-editor-helpers.ts"),
            Element(id="EVT-113", kind=Kind.FEATURE, label="Events page", does="Loads the council-scoped event list.", source="app/(admin)/admin/events/page.tsx"),
            Element(id="EVT-114", kind=Kind.FEATURE, label="New event page", does="Loads authorized terms for a new draft.", source="app/(admin)/admin/events/new/page.tsx"),
            Element(id="EVT-115", kind=Kind.FEATURE, label="Edit event page", does="Loads the event version before rendering the editor.", source="app/(admin)/admin/events/[id]/edit/page.tsx"),
            Element(id="EVT-116", kind=Kind.ERROR_MESSAGE, label="Could not load events", does="Shows the shared load error and Retry when data cannot load.", source="src/components/admin/events/events-load-error.tsx"),
        ]),
    ],
)
