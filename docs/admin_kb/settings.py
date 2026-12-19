from model import *


PAGE_SOURCE = "app/(admin)/admin/settings/page.tsx"
LOADING_SOURCE = "app/(admin)/admin/settings/loading.tsx"
ERROR_SOURCE = "app/(admin)/admin/settings/error.tsx"
CLIENT_SOURCE = "src/components/admin/settings/settings-client.tsx"
ACTION_SOURCE = "app/(admin)/admin/settings/actions.ts"
HELPERS_SOURCE = "src/components/admin/settings/settings-helpers.ts"
STYLE_SOURCE = "styles/admin-page-settings.css"
TABS_SOURCE = "src/components/admin/settings/settings-tabs.tsx"
DOMAIN_SOURCE = "src/domain/site-settings.ts"
PUBLIC_SETTINGS_SOURCE = "src/components/public/public-site-settings.ts"
E2E_SOURCE = "tests/e2e/admin-settings.spec.ts"
CORRECTIONS_E2E_SOURCE = "src/components/admin/settings/corrections-e2e-test-control.tsx"
UNIT_SOURCE = "tests/admin-settings-helpers.test.ts"
READER_SOURCE = "src/server/admin/reader.ts"
UI_CORE_SOURCE = "src/components/admin/ui/core.tsx"
UI_FIELDS_SOURCE = "src/components/admin/ui/fields.tsx"
UI_ACTIONS_SOURCE = "src/components/admin/ui/form-actions.tsx"
UI_DIALOG_SOURCE = "src/components/admin/ui/dialogs.tsx"
UI_TOAST_SOURCE = "src/components/admin/ui/toast.tsx"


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


def _copy_field(
    id: str,
    label: str,
    field: str,
    hint: str,
    *,
    multiline: bool = False,
) -> list[Element]:
    kind = Kind.TEXTAREA if multiline else Kind.INPUT_TEXT
    return [
        _el(
            f"S-{id}",
            kind,
            label,
            f"Edits {label.lower()} in the shared settings form; Save changes submits it with every other setting.",
            CLIENT_SOURCE,
            saves=Saves.ON_SCREEN_ONLY,
            notes=[f"Setting key: {field}.", hint, "Input stays limited to 280 characters by server validation; the visible counter reports overflow."],
            evidence=[E2E_SOURCE],
        ),
        _el(
            f"S-{id}-count",
            Kind.TEXT,
            f"{label} character counter",
            "Shows the current character count or the exact number of characters over the 280-character limit.",
            CLIENT_SOURCE,
            notes=[f"Counter id: settings-{field}-count."],
            evidence=[],
        ),
        _el(
            f"S-{id}-reset",
            Kind.BUTTON,
            f"Reset {label} to default",
            "Fills the field with its shared default; the value is applied only after Save changes.",
            CLIENT_SOURCE,
            saves=Saves.ON_SCREEN_ONLY,
            notes=["Visible only when this value differs from DEFAULT_SITE_SETTINGS."],
            evidence=[E2E_SOURCE],
        ),
    ]


def _feature(
    id: str,
    label: str,
    does: str,
    source: str,
    notes: list[str] | None = None,
    evidence: list[str] | None = None,
) -> Element:
    return _el(id, Kind.FEATURE, label, does, source, notes=notes, evidence=evidence)


PAGE = Page(
    id="S",
    title="Settings",
    route="/admin/settings",
    file=PAGE_SOURCE,
    purpose="Change the public site's words and sections, and open officer accounts, student roster and email administration when your access allows.",
    status=_status(),
    notes=[
        "Settings owns eight tabs in this order: Homepage, Footer, Terms, Lists, Officer accounts, Student roster, Email (SMTP) and History. Terms, Officer accounts and Email (SMTP) are super-admin only; Student roster appears for Settings users only when they are super admins or hold current roster operator access.",
        "Officer accounts, student roster and SMTP email administration render inside Settings as tabs outside the public settings form; only the active administration panel mounts. The standalone /admin/settings/accounts and /admin/settings/email routes require super-admin access and redirect to ?tab=accounts and ?tab=email; /admin/settings/roster redirects Settings users to ?tab=roster and keeps the standalone workspace for clearance operators without Settings access. The settings page server-fetches the account list when the Officer accounts tab is active and owns its refresh action; /api/admin/settings/roster and /api/admin/settings/smtp keep their existing request contracts.",
        "The old workspace administration cards are removed; the legacy #officer-accounts, #student-roster and #email-smtp anchors select the matching tab. src/server/admin/settings-roster-access.ts resolves the shared roster access props for the Settings tab and the standalone roster route.",
        "The shell supplies the top bar, mobile navigation and Test mode notice; this page does not render them again.",
        "One form submits all editable settings through saveSiteSettingsAction. The action validates the request, checks the admin session and origin, saves through the admin store and revalidates the public routes.",
        "Council admins manage Terms here: add a draft, edit versioned metadata, publish, switch current, archive with a reason, and restore. Published metadata uses the corrections review flow. A council admin who types the name and gives a reason moves a non-current term to Trash for 7 days. Everything that belongs only to that term moves with it, including projects, finances, records, meetings, officers, messages and clearance setup. Students, accounts and settings shared with other terms stay. History retains a deletion note.",
        "primaryCta, secondaryCta, featuredInitiative, featuredEvent and announcementCount are not shown because the public site has no matching rendered control. The save action preserves those saved values; Reset everything restores their shared defaults.",
        "Show the announcement on the homepage is the only announcement control. Announcements always stays in sections, so its position is kept; visibility is only showAnnouncements. The public page hides the starting title and message on purpose.",
        "The public copy reader uses the sandbox admin store only in development when writes run in sandbox mode. Live public requests keep using the public settings reader.",
        "End-to-end checks run against the isolated local sandbox on http://localhost:3002.",
    ],
    children=[
        Region(
            id="S-R14", title="Amount privacy", does="Controls public peso amount masking from the Homepage tab after Homepage sections.",
            source=CLIENT_SOURCE, status=_status(),
            children=[
                _el("S-403", Kind.FEATURE, "Amount privacy", "Saves the public amount style in the shared versioned settings draft. Officers keep full amounts in the admin and public percentages stay exact.", CLIENT_SOURCE,
                    options=["Keep first digit", "Hide last three digits", "Hide all digits", "Show full amounts"],
                    notes=["amountMasking defaults to leading. Missing or unknown stored values fall back to leading; invalid writes are rejected. Server projections remove raw centavo values before serialization, including project amounts and CSV rows."],
                    evidence=["tests/amount-masking.test.ts", "tests/e2e/amount-masking.spec.ts"]),
            ],
        ),
        Region(
            id="S-R13", title="Lists", does="Manages finance categories, document types and meeting types with stable values.",
            source="src/components/admin/settings/lists-section.tsx", status=_status(),
            children=[
                _el("S-401", Kind.FEATURE, "Lists", "Adds, renames, archives, restores or removes unused options. Keeps at least one active option and unique labels, including archived choices. Saves through the existing audit and version check.", "src/components/admin/settings/lists-section.tsx", evidence=["tests/option-lists.test.ts", "tests/e2e/admin-option-lists.spec.ts"]),
                _el("S-402", Kind.FEATURE, "Shared list labels", "Provides the same stable values and labels to admin forms and displays. Archived current values stay selectable. Missing-column readers use built-in choices while Lists explains unavailability.", "src/components/admin/settings/lists-context.tsx", evidence=["src/domain/site-settings.ts"]),
                _el("S-413", Kind.FEATURE, "Student detail placeholders", "Configures example placeholder text for Student ID, Full name, Program / course, Year level, Email, and Mobile number across Payment and Event Attendance forms and enforces matching placeholder-derived client and server validation.", "src/components/admin/settings/student-placeholders-section.tsx", evidence=["tests/student-detail-placeholders.test.ts", "tests/e2e/student-detail-placeholders.spec.ts"]),
            ],
        ),
        Region(
            id="S-R1",
            title="Settings page heading and tabs",
            does="Names the page, links to the public site, and groups site settings and administration into eight access-gated tabs.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-301", Kind.HEADING, "Settings", "Shows the single h1 for the page.", UI_CORE_SOURCE, options=["h1"], evidence=[]),
                _el("S-302", Kind.TEXT, "Settings description", "Explains in plain words that the form changes words and sections on the public site.", CLIENT_SOURCE, notes=["The sentence is 12 words."], evidence=[]),
                _el("S-303", Kind.LINK, "View public site", "Opens the public site in a new tab.", CLIENT_SOURCE, saves=Saves.NAVIGATES, options=["/"], notes=["Uses target=_blank with rel=noopener noreferrer."]),
                _el("S-304", Kind.LIST, "Settings sections", "Selects Homepage, Footer, Terms, Lists, Officer accounts, Student roster, Email (SMTP) or History through the URL. Terms, Officer accounts and Email (SMTP) are available only to super admins; Student roster appears when the viewer is a super admin or holds current roster operator access. Homepage contains hero, announcements, homepage sections, then section titles. History contains recent changes and Reset everything. An unavailable or unknown tab value falls back to Homepage. Browser Back restores the previous tab; the old #officer-accounts, #student-roster and #email-smtp card hashes still select their tab.", TABS_SOURCE, saves=Saves.NAVIGATES, options=["?tab=homepage", "?tab=footer", "?tab=terms", "?tab=lists", "?tab=accounts", "?tab=roster", "?tab=email", "?tab=history"], evidence=["tests/e2e/admin-settings-tabs.spec.ts"]),
                _el("S-305", Kind.FEATURE, "Responsive section navigation", "Uses the shared keyboard-accessible Tabs kit. Desktop places View public site to the right; the tab strip scrolls where needed and wraps on narrow screens with 44px targets.", STYLE_SOURCE, notes=["Public-site panels stay mounted and share a draft. The administration panels mount on selection. Tab panels are capped at 960px. At 1024px and above, section heading and introduction fields share a row with a 280px heading column."]),
                _el("S-381", Kind.FEATURE, "Unsaved changes save bar", "Shows Save changes and Discard on the site settings tabs while settings are unsaved, then hides after a successful save. Each changed site tab has a dot and an accessible unsaved-changes label; an administration tab instead shows a reminder and Return to site settings. Validation reveals the first errored tab and focuses its field; summary links also reveal hidden fields.", CLIENT_SOURCE, evidence=[E2E_SOURCE, "tests/e2e/admin-settings-tabs.spec.ts"]),
            ],
        ),
        Region(
            id="S-R2",
            title="Homepage hero",
            does="Edits the public homepage headline and introduction.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-306", Kind.SECTION, "Homepage hero settings", "Groups the opening homepage copy in one card.", CLIENT_SOURCE),
                *_copy_field("311", "Big headline", "heroHeadline", "Shown at the top of the homepage."),
                *_copy_field("312", "Short introduction", "heroCopy", "Shown beneath the headline on the homepage.", multiline=True),
            ],
        ),
        Region(
            id="S-R3",
            title="Announcements",
            does="Edits the optional custom homepage announcement.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-314", Kind.SECTION, "Announcements settings", "Edits a custom homepage announcement and chooses whether to show it.", CLIENT_SOURCE),
                _el("S-315", Kind.SWITCH, "Show the announcement on the homepage", "Turns the homepage announcement on or off. Visitors see it where Announcements sits in Homepage sections below.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Announcements always stays in Homepage sections, so only this switch controls visibility."], evidence=[E2E_SOURCE]),
                _el("S-382", Kind.NOTICE, "Starting announcement text note", "Warns that visitors will not see the announcement until its title or message changes, shown only while the switch is on and both fields still equal the starting text.", CLIENT_SOURCE, notes=["The starting text is hidden on the public site on purpose."], evidence=[E2E_SOURCE]),
                *_copy_field("316", "Announcement title", "announcementTitle", "Shown above the announcement message."),
                *_copy_field("317", "Announcement message", "announcementBody", "Shown on the homepage when announcements are enabled.", multiline=True),
            ],
        ),
        Region(
            id="S-R4",
            title="Section titles",
            does="Edits titles and short introductions shown on public sections.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-318", Kind.SECTION, "Public section titles", "Groups the five public title and introduction pairs.", CLIENT_SOURCE),
                *_copy_field("319", "Projects title", "projectsTitle", "Shown above the project list on the homepage."),
                *_copy_field("320", "Projects introduction", "projectsSubtitle", "Shown below the Projects title."),
                *_copy_field("321", "Finances title", "fundsTitle", "Shown above the Finances section on the homepage."),
                *_copy_field("322", "Finances introduction", "fundsSubtitle", "Shown below the Finances title."),
                *_copy_field("323", "Documents title", "documentsTitle", "Shown above the document list on the homepage."),
                *_copy_field("324", "Documents introduction", "documentsSubtitle", "Shown below the Documents title."),
                *_copy_field("325", "Officers title", "officersTitle", "Shown above the officer cards on the homepage."),
                *_copy_field("326", "Officers introduction", "officersSubtitle", "Shown below the Officers title."),
                *_copy_field("327", "Events title", "eventsTitle", "Shown at the top of the public Events page."),
                *_copy_field("328", "Events introduction", "eventsSubtitle", "Shown below the Events title when filled in."),
            ],
        ),
        Region(
            id="S-R5",
            title="Homepage sections",
            does="Chooses which homepage sections appear and changes their display order.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-329", Kind.SECTION, "Homepage section order", "Lists every allowed section, including hidden ones, in position order with move controls.", CLIENT_SOURCE, options=["Homepage hero", "Projects", "Finances", "Documents", "Officers", "Announcements"], notes=["The Announcements row has no switch; it shows Shown or Hidden and a Change in Announcements link instead."], evidence=[E2E_SOURCE]),
                _el("S-330", Kind.TEXT, "Hero stays first", "Explains that Hero cannot be hidden or moved.", CLIENT_SOURCE),
                _el("S-331", Kind.TEXT, "Section keyboard help", "Shows that Alt+Arrow keys move a focused visible section.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-313", Kind.SWITCH, "Show events in the homepage hero", "Turns the public hero event showcase on or off.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Public reader: AbstractHero."], evidence=[E2E_SOURCE]),
                _el("S-383", Kind.TEXT, "Announcements visibility status", "Shows Shown or Hidden after the Announcements name, following the single announcement switch.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-384", Kind.BUTTON, "Change in Announcements", "Scrolls to and focuses the announcement switch in the Announcements card.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[E2E_SOURCE]),
                *[
                    _el(f"S-{332 + index}", Kind.SWITCH, f"Show {label}", f"Includes or hides the {label.lower()} section on the public homepage.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=(["Hero switch is checked and disabled."] if section == "hero" else []), evidence=[E2E_SOURCE])
                    for index, (section, label) in enumerate([
                        ("hero", "Homepage hero"),
                        ("projects", "Projects"),
                        ("funds", "Finances"),
                        ("documents", "Documents"),
                        ("officers", "Officers"),
                    ])
                ],
                *[
                    _el(f"S-{338 + index * 2}", Kind.ICON_BUTTON, f"Move {label} up", f"Moves the visible {label.lower()} section one place earlier, while keeping Hero fixed first.", UI_FIELDS_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["44 by 44 pixel target; disabled at the first movable position or when the row is hidden."], evidence=[E2E_SOURCE])
                    for index, label in enumerate(["Homepage hero", "Projects", "Finances", "Documents", "Officers", "Announcements"])
                ],
                *[
                    _el(f"S-{339 + index * 2}", Kind.ICON_BUTTON, f"Move {label} down", f"Moves the visible {label.lower()} section one place later, while keeping Hero fixed first.", UI_FIELDS_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["44 by 44 pixel target; disabled at the last position or when the row is hidden."], evidence=[E2E_SOURCE])
                    for index, label in enumerate(["Homepage hero", "Projects", "Finances", "Documents", "Officers", "Announcements"])
                ],
            ],
        ),
        Region(
            id="S-R6",
            title="Footer",
            does="Edits the statement and contact details shown at the bottom of public pages.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-350", Kind.SECTION, "Footer settings", "Groups the public footer copy and board identity fields.", CLIENT_SOURCE),
                *_copy_field("351", "Footer quote", "footerQuote", "Shown at the bottom of every public page.", multiline=True),
                *_copy_field("352", "Organization name", "footerOrganization", "Shown in the public site footer."),
                *_copy_field("353", "Address line", "footerAddress", "Shown below the organization name in the footer."),
                *_copy_field("354", "Tagline", "tagline", "Used in the public site description and footer brand."),
                *_copy_field("355", "Portal title", "boardTitle", "Used in the public site title and footer link name."),
            ],
        ),
        Region(
            id="S-R7",
            title="Terms",
            does="Manages academic terms and the public default. Draft and archived terms stay hidden.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-356", Kind.BUTTON, "Add term", "Creates a draft with a label, school year, semester and dates. Versions protect edits and lifecycle changes; History pages the audit log.", "src/components/admin/settings/terms-section.tsx", notes=["Only published terms can be current. Choose another current term before archiving. Archive requires a reason; Restore publishes again."]),
                _el("S-357", Kind.TEXT, "Terms", "Lists each term with dates, publication status and the Current badge.", PAGE_SOURCE),
                _el("S-TERMS-REVIEW", Kind.NOTICE, "No term fields changed.", "Identifies a review with no field changes. Closing a modified term offers Keep editing and Discard changes.", "src/components/admin/settings/terms-section.tsx"),
                _el("S-TERMS-DISCARD-LAYOUT", Kind.FEATURE, ".admin-terms-discard-actions", "Keeps the unsaved-term discard controls inside the dialog footer on narrow screens.", "styles/admin-page-terms.css"),
                _el("S-TERMS-MAP", Kind.TEXT, "Public field mapping", "Maps every exposed text field to its public route and element; the browser audit saves distinct values, verifies each output and restores the originals.", "src/components/admin/settings/public-field-map.ts"),
            ],
        ),
        Region(
            id="S-R8",
            title="Recent changes",
            does="Lists up to ten saved settings changes from the admin audit reader.",
            source=PAGE_SOURCE,
            status=_status(),
            children=[
                _el("S-358", Kind.LIST, "Settings audit changes", "Shows the newest five saved settings changes, each naming the changed field labels with its saved time on the right; a Show all disclosure reveals the rest.", CLIENT_SOURCE, notes=["Reads adminReader.listAudit(200), filters site_settings entries and keeps the newest ten.", "More than three changed fields reads as two labels plus a count, e.g. admin changed Big headline, Short introduction and 3 more.", "A reset to defaults reads admin reset all settings to their starting values; audit data without a detectable difference keeps admin saved settings."], evidence=[E2E_SOURCE]),
                _el("S-385", Kind.BUTTON, "Show all changes", "Reveals every loaded settings change beyond the newest five; collapses back with Show less.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Shown only when more than five entries are loaded."], evidence=[E2E_SOURCE]),
                _el("S-359", Kind.EMPTY_STATE, "No settings changes yet", "Explains that saved site setting changes will appear here.", CLIENT_SOURCE, evidence=[]),
                _el("S-360", Kind.ERROR_MESSAGE, "Recent changes are unavailable", "Shows a plain status when the audit reader fails without hiding the settings form.", CLIENT_SOURCE),
            ],
        ),
        Region(
            id="S-R9",
            title="Reset everything",
            does="Confirms replacing every site setting with the shared defaults before saving.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-361", Kind.BUTTON, "Reset all settings to default", "Opens a dialog that names the settings replaced by the reset.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[]),
            ],
        ),
        Dialog(
            id="S-D1",
            title="Discard unsaved changes?",
            kind="dialog",
            opened_by="S-371",
            does="Asks whether to discard the current settings draft before replacing it with the saved baseline.",
            source=UI_ACTIONS_SOURCE,
            status=_status(),
            children=[
                _el("S-364", Kind.BUTTON, "Stay", "Closes the discard prompt and keeps the current draft.", UI_ACTIONS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-365", Kind.BUTTON, "Discard", "Replaces the current draft with the last saved settings.", UI_ACTIONS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
        Dialog(
            id="S-D2",
            title="Reset all settings to default?",
            kind="dialog",
            opened_by="S-361",
            does="Names the homepage words, section order, announcements, footer details and saved term labels that the reset replaces.",
            source=UI_DIALOG_SOURCE,
            status=_status(),
            notes=["The displayed current term still comes from the published term list."],
            children=[
                _el("S-366", Kind.TEXT, "Reset confirmation details", "Explains that the reset fills the form and must still be saved.", CLIENT_SOURCE),
                _el("S-367", Kind.BUTTON, "Keep current settings", "Closes the dialog and leaves the current form values unchanged.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-368", Kind.BUTTON, "Reset all settings to default", "Fills all site settings with DEFAULT_SITE_SETTINGS; no write occurs until Save changes.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
        Region(
            id="S-R10",
            title="Single settings form save",
            does="Shows dirty and pending state, blocks invalid values, and saves all supported fields with one server action.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-369", Kind.FEATURE, "One form for all settings", "Keeps all page inputs in one form and one submit action.", CLIENT_SOURCE, notes=["There is no separate save form."]),
                _el("S-370", Kind.TEXT, "Unsaved changes", "Appears in the sticky form action bar while the draft differs from its last saved baseline.", UI_ACTIONS_SOURCE),
                _el("S-371", Kind.BUTTON, "Discard", "Opens the kit confirmation when the form is dirty; confirmed discard restores the saved baseline.", UI_ACTIONS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-372", Kind.BUTTON, "Save changes", "Submits the entire form once through saveSiteSettingsAction.", ACTION_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=["server action: saveSiteSettingsAction", ACTION_SOURCE, E2E_SOURCE]),
                _el("S-373", Kind.LOADING_STATE, "Saving settings", "Shows the Save changes button as busy and prevents a second submit while the action is pending.", UI_ACTIONS_SOURCE, evidence=[]),
                _el("S-374", Kind.ERROR_MESSAGE, "Settings error summary", "Shows field errors at the start of the form and focuses the invalid field.", UI_CORE_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-375", Kind.TOAST, "Saved in test mode", "Confirms the sandbox store accepted the settings without claiming a live save.", UI_TOAST_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-376", Kind.TOAST, "Saved", "Confirms the live store accepted the settings.", UI_TOAST_SOURCE),
                _el("S-377", Kind.ERROR_MESSAGE, "Settings save failure", "Shows the DAL error message and field errors when settings cannot be saved.", ACTION_SOURCE, evidence=[]),
            ],
        ),
        Region(
            id="S-R11",
            title="Settings helper rules",
            does="Validates the draft, detects changes, keeps Hero first and calculates text length.",
            source=HELPERS_SOURCE,
            status=_status(),
            children=[
                _el("S-378", Kind.FEATURE, "Homepage section order helper", "Rejects a hidden or displaced Hero, duplicate section names and unsupported section names.", HELPERS_SOURCE, evidence=[UNIT_SOURCE]),
                _el("S-379", Kind.FEATURE, "Settings draft validation", "Reports text values beyond 280 characters and section-order errors before the form submits.", HELPERS_SOURCE, evidence=[UNIT_SOURCE, E2E_SOURCE]),
                _el("S-380", Kind.FEATURE, "Sandbox public settings reader", "Returns settings from the admin sandbox store in development sandbox mode and the public settings reader otherwise.", PUBLIC_SETTINGS_SOURCE, notes=["Does not expose secrets or call Supabase with a service-role credential."]),
                _el("S-386", Kind.FEATURE, "Announcement visibility helpers", "Keeps announcements in sections at the same position, appends it to legacy drafts, and reports shown, hidden or waiting-for-custom-text.", HELPERS_SOURCE, evidence=[UNIT_SOURCE]),
                _el("S-387", Kind.FEATURE, "Settings change descriptions", "Names changed fields by their visible labels in form order for the Recent changes list; unknown audit shapes keep the generic saved message.", HELPERS_SOURCE, evidence=[UNIT_SOURCE, E2E_SOURCE]),
                _el("S-388", Kind.FEATURE, "Sandbox corrections test control", "Provides a hidden, super-admin-only control for the local e2e sandbox and preserves the exact setting value around each test.", CORRECTIONS_E2E_SOURCE, evidence=["tests/e2e/helpers/corrections.mjs", "tests/e2e/infra-corrections-helper.spec.ts"]),
                _el("S-389", Kind.LOADING_STATE, "Loading settings", "Renders the shared loading skeleton and the Settings page title while the reader loads.", LOADING_SOURCE, evidence=["tests/admin-settings-page-states.test.ts"]),
                _el("S-390", Kind.ERROR_MESSAGE, "Settings could not load", "Renders the shared load error with Retry and the Settings page title when the settings reader fails.", ERROR_SOURCE, evidence=["tests/admin-settings-page-states.test.ts"]),
            ],
        ),
        Region(
            id="S-R12",
            title="Settings page acceptance",
            does="Tracks the key product and usability requirements for the Settings page.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _feature("S-01", "Settings page heading", "Shows one Settings h1 and a plain sentence describing the page.", CLIENT_SOURCE, evidence=[]),
                _feature("S-02", "Responsive settings form", "Fits 320, 390, 768, 1024 and 1440 pixel viewports without horizontal document overflow. Character counters sit 20 pixels above the next field label at every width.", STYLE_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-03", "One form saves all settings", "Saves the Big headline, Footer quote and all other visible values with one settings action.", ACTION_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-04", "Homepage section controls", "Shows every allowed section, keeps Hero first and supports pointer and Alt+Arrow ordering. The Announcements row keeps its position with no switch: a Shown or Hidden status plus a link that focuses the single announcement switch.", CLIENT_SOURCE, evidence=[E2E_SOURCE, UNIT_SOURCE]),
                _feature("S-05", "Public footer copy", "Shows the configured statement, organization, address and tagline in the public footer.", PUBLIC_SETTINGS_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-06", "Published current term", "Shows the term list result as read-only and explains its source.", PAGE_SOURCE, evidence=[]),
                _feature("S-07", "Recent settings changes", "Shows the newest five audit entries naming the changed field labels, with a Show all disclosure for the rest, plus an empty state and an unavailable state.", READER_SOURCE, evidence=[E2E_SOURCE, UNIT_SOURCE]),
                _feature("S-08", "Confirmed reset", "Confirms a full reset and applies the shared defaults only after Save changes.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-09", "Settings validation", "Shows over-limit character counts, an error summary and focus on the first invalid field.", HELPERS_SOURCE, evidence=[UNIT_SOURCE, E2E_SOURCE]),
                _feature("S-10", "Honest save result", "Shows Saved in test mode for sandbox writes and Saved for live writes.", UI_TOAST_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-11", "Public copy behavior", "Shows saved headline, section titles, section order and footer copy while defaults keep the existing public appearance.", PUBLIC_SETTINGS_SOURCE, evidence=[E2E_SOURCE]),
            ],
        ),
        Region(
            id="S-R15",
            title="Officer accounts, student roster and email tabs",
            does="Renders officer account management, shared student roster verification and SMTP delivery administration as Settings tabs instead of separate workspace cards.",
            source=CLIENT_SOURCE,
            notes=[
                "src/server/admin/settings-roster-access.ts resolves the shared roster access props (Settings access, primary administrator, current roster operator grants and the clearance fallback) for the Settings roster tab and the standalone /admin/settings/roster route.",
            ],
            children=[
                _el("S-404", Kind.FEATURE, "Officer accounts tab", "Renders AccountSetupClient in the super-admin-only Officer accounts tab with the server-fetched account list and the Settings page refreshAccounts server action; the panel mounts only while the tab is active, and a standalone /admin/settings/accounts request redirects here.", PAGE_SOURCE, notes=["Tab id: accounts. Hidden from Settings editors who are not super admins."]),
                _el("S-405", Kind.FEATURE, "Officer account list server fetch", "Loads adminReader.for(access).listAdminAccounts() when a super admin opens the Officer accounts tab and passes initialAccounts plus the refreshAccounts server action to AccountSetupClient; an unavailable list stays null for the client refresh notice.", PAGE_SOURCE, notes=["The Settings page owns account loading and the guarded refresh action."], evidence=["server action: refreshAccounts"]),
                _el("S-406", Kind.FEATURE, "Student roster tab", "Renders StudentRosterSection embedded in the Student roster tab for super admins and Settings users with current roster operator access; the embedded section keeps its own Student roster heading and Back to settings link but omits the duplicate page title. Settings users without roster access see no tab and ?tab=roster falls back to Homepage.", PAGE_SOURCE, notes=["Tab id: roster.", "The standalone /admin/settings/roster route keeps the full workspace for clearance operators without Settings access."]),
                _el("S-407", Kind.FEATURE, "Standalone student roster route", "Redirects every super-admin or Settings-section user to /admin/settings?tab=roster, renders the standalone workspace for clearance operators without Settings access only when getSettingsRosterAccess returns operatorAuthorized, and fails closed with notFound() for everyone else.", "app/(admin)/admin/settings/roster/page.tsx", notes=["Redirect target: /admin/settings?tab=roster."]),
                _el("S-408", Kind.FEATURE, "Email (SMTP) tab", "Renders EmailSettingsSection in the super-admin-only Email (SMTP) tab; the panel mounts only while the tab is active and /api/admin/settings/smtp keeps its existing Settings-section guard and request contract.", PAGE_SOURCE, notes=["Tab id: email. Hidden from Settings editors who are not super admins."]),
                _el("S-409", Kind.FEATURE, "Officer accounts URL redirect", "Requires super-admin access, then redirects /admin/settings/accounts to /admin/settings?tab=accounts without rendering account controls.", "app/(admin)/admin/settings/accounts/page.tsx", notes=["Redirect target: /admin/settings?tab=accounts."]),
                _el("S-410", Kind.FEATURE, "Email settings URL redirect", "Requires super-admin access, then redirects /admin/settings/email to /admin/settings?tab=email without rendering SMTP controls.", "app/(admin)/admin/settings/email/page.tsx", notes=["Redirect target: /admin/settings?tab=email."]),
                _el("S-411", Kind.FEATURE, "Legacy workspace anchors", "Selects the matching Settings tab from the old #officer-accounts, #student-roster and #email-smtp card anchors, then scrolls to the panel wrapper that now carries the anchor; an unavailable tab is ignored.", "src/components/admin/settings/settings-tab-state.ts", notes=["Anchors: #officer-accounts, #student-roster, #email-smtp."]),
                _el("S-412", Kind.FEATURE, "Shared roster access helper", "getSettingsRosterAccess(access) returns canManageRoster plus the shared connected, operatorAuthorized, canAccessSettings and clearanceFallbackHref props for the Settings roster tab and the standalone operator route, so both surfaces apply the same primary-administrator and roster operator access rules.", "src/server/admin/settings-roster-access.ts", notes=["Used by the Settings roster tab and the standalone /admin/settings/roster route."]),
            ],
        ),
    ],
)
