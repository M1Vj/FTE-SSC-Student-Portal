from model import *


PAGE_SOURCE = "app/(admin)/admin/settings/page.tsx"
LOADING_SOURCE = "app/(admin)/admin/settings/loading.tsx"
ERROR_SOURCE = "app/(admin)/admin/settings/error.tsx"
CLIENT_SOURCE = "src/components/admin/settings/settings-client.tsx"
TERMS_REVIEW_SOURCE = "src/components/admin/settings/read-terms-for-review.ts"
VERSION_REVIEW_SOURCE = "src/components/admin/settings/review-version.ts"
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
            "Save changes submits this field with the other site settings.",
            "src/components/admin/settings/public-field-map.ts",
            saves=Saves.ON_SCREEN_ONLY,
            notes=[f"Setting key: {field}.", hint, "The server accepts up to 280 characters. Shorten longer text before saving."],
            evidence=[E2E_SOURCE],
        ),
        _el(
            f"S-{id}-count",
            Kind.TEXT,
            f"{label} character counter",
            "Appears at 224 characters. Above 280 it shows how many characters to remove.",
            CLIENT_SOURCE,
            notes=[f"Counter id: settings-{field}-count."],
            evidence=[],
        ),
        _el(
            f"S-{id}-reset",
            Kind.BUTTON,
            "Reset to default",
            f"Restores the default for {label} in the draft. Choose Save changes to apply it.",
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
    purpose="Change the public site's words and sections, and open officer accounts and email administration when your access allows.",
    status=_status(),
    notes=[
        "The tabs read Homepage, Footer, Terms, Lists, Privacy, Accounts, Email and History. Screen readers use Attendance privacy, Officer accounts and Email (SMTP) for the shortened names. Only super admins see Terms, Accounts and Email. The student roster has its own page at /admin/roster.",
        "Officer accounts and SMTP email administration render inside Settings as tabs outside the public settings form; only the active administration panel mounts. The standalone /admin/settings/accounts and /admin/settings/email routes require super-admin access and redirect to ?tab=accounts and ?tab=email; /admin/settings/roster and ?tab=roster redirect to /admin/roster. The settings page server-fetches the account list when the Officer accounts tab is active and owns its refresh action; /api/admin/settings/roster and /api/admin/settings/smtp keep their existing request contracts.",
        "The old workspace administration cards are removed; the legacy #officer-accounts and #email-smtp anchors select the matching tab, and #student-roster opens /admin/roster.",
        "The shell supplies the top bar, mobile navigation and Test mode indicator in the account menu; this page does not render them again.",
        "Save changes covers public settings, list options and attendance privacy. Terms, accounts and email have separate actions. Check the public result signed out, including amounts in attached files.",
        "Only super admins can open Terms. Add term creates a hidden draft. Check dates and school year before Publish. Set as current changes the default and leaves the previous term published. Restore publishes even a term archived as a draft. Check all public content first. To change published metadata when allowed choose Correct, Review correction and Save correction with a reason. Delete moves a non-current term to Trash with its draft and published projects, events, expenses, records, meetings, officer profiles, term messages and unshared files. Exclusive linked attendance and payment trees, including registrations, attempts, submissions and collection records, are deleted. Shared attendance and payment sources remain but lose this term’s mapping links. Check the term, linked sources and Trash deadline before retrying or restoring. Sign-in accounts and site settings remain. History keeps a deletion note.",
        "primaryCta, secondaryCta, featuredInitiative, featuredEvent and announcementCount are not shown because the public site has no matching rendered control. The save action preserves those saved values.",
        "Show the announcement on the homepage is the only announcement control. Announcements always stays in sections, so its position is kept; visibility is only showAnnouncements. The public page hides the starting title and message on purpose.",
        "The public copy reader uses the sandbox admin store only in development when writes run in sandbox mode. Live public requests keep using the public settings reader.",
        "End-to-end checks run against the isolated local sandbox on http://localhost:3002.",
    ],
    children=[
        Region(
            id="S-R20", title="Recovery review helpers", does="Keeps term and settings recovery checks explicit before an administrator retries.",
            source=CLIENT_SOURCE, status=_status(),
            children=[
                _el("S-420", Kind.FEATURE, "Read terms for review", "Loads the term snapshot used by review and correction flows.", TERMS_REVIEW_SOURCE),
                _el("S-421", Kind.FEATURE, "Review settings version", "Checks the version before applying a settings recovery action.", VERSION_REVIEW_SOURCE),
            ],
        ),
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
                _el("S-301", Kind.HEADING, "Settings", "Shows the single h1 in the top bar.", CLIENT_SOURCE, options=["h1"], evidence=[]),
                _el("S-302", Kind.TEXT, "Settings description", "Choose a tab to change public text, sections or other settings.", CLIENT_SOURCE, notes=["The page uses section headings and help instead of a single introductory sentence."], evidence=[]),
                _el("S-303", Kind.LINK, "View public site", "Opens the public site in a new tab.", CLIENT_SOURCE, saves=Saves.NAVIGATES, options=["/"], notes=["Uses target=_blank with rel=noopener noreferrer."]),
                _el("S-304", Kind.LIST, "Settings sections", "Choose Homepage, Footer, Terms, Lists, Privacy, Accounts, Email or History. The address keeps the selected tab. Only super admins see Terms, Accounts and Email. Homepage contains Homepage hero, Announcements, Homepage sections, Amount privacy and Section titles. History contains recent changes and Reset public homepage & lists. An unavailable or unknown tab value falls back to Homepage. Browser Back restores the previous tab; the old #officer-accounts and #email-smtp card hashes still select their tab, and #student-roster opens /admin/roster.", TABS_SOURCE, saves=Saves.NAVIGATES, options=["?tab=homepage", "?tab=footer", "?tab=terms", "?tab=lists", "?tab=attendance-privacy", "?tab=accounts", "?tab=email", "?tab=history"], evidence=["tests/e2e/admin-settings-tabs.spec.ts"]),
                _el("S-305", Kind.FEATURE, "Responsive section navigation", "Uses the shared keyboard-accessible Tabs kit. Desktop places View public site to the right; the tab strip scrolls where needed and wraps on narrow screens with 44px targets.", STYLE_SOURCE, notes=["Public-site panels stay mounted and share a draft. The administration panels mount on selection. Tab panels are capped at 960px. At 1024px and above, section heading and introduction fields share a row with a 280px heading column."]),
                _el("S-381", Kind.FEATURE, "Unsaved changes save bar", "Shows Save changes and Discard while editing. After an unconfirmed save, Review the unconfirmed save replaces Discard and Save changes is disabled. The bar hides after a successful save. Each changed site tab has a dot and an accessible unsaved-changes label; an administration tab instead shows a reminder and Return to site settings. Validation reveals the first errored tab and focuses its field; summary links also reveal hidden fields.", CLIENT_SOURCE, evidence=[E2E_SOURCE, "tests/e2e/admin-settings-tabs.spec.ts"]),
            ],
        ),
        Region(
            id="S-R2",
            title="Homepage hero",
            does="Edits the public homepage headline and introduction.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-306", Kind.SECTION, "Homepage hero", "Groups the opening homepage copy in one card.", CLIENT_SOURCE),
                *_copy_field("311", "Big headline", "heroHeadline", "The editor accepts multiple lines for the headline at the top of the homepage."),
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
                _el("S-314", Kind.SECTION, "Announcements", "Edits a custom homepage announcement and chooses whether to show it.", CLIENT_SOURCE),
                _el("S-315", Kind.SWITCH, "Show the announcement on the homepage", "Turns the homepage announcement on or off. Visitors see it where Announcements sits in Homepage sections below.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Announcements always stays in Homepage sections, so only this switch controls visibility."], evidence=[E2E_SOURCE]),
                _el("S-382", Kind.NOTICE, "Add your own announcement title or message to show it.", "Warns that visitors will not see the announcement until its title or message changes, shown only while the switch is on and both fields still equal the starting text.", CLIENT_SOURCE, notes=["The starting text is hidden on the public site on purpose."], evidence=[E2E_SOURCE]),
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
                _el("S-318", Kind.SECTION, "Section titles", "Groups the five public title and introduction pairs.", CLIENT_SOURCE),
                *_copy_field("319", "Projects section heading (homepage)", "projectsTitle", "Shown above the project list on the homepage."),
                *_copy_field("320", "Projects section introduction (homepage)", "projectsSubtitle", "This multiline field appears below the Projects title on the homepage."),
                *_copy_field("321", "Finance section heading (homepage)", "fundsTitle", "Shown above the Finances section on the homepage."),
                *_copy_field("322", "Finance section introduction (homepage)", "fundsSubtitle", "This multiline field appears below the Finances title on the homepage."),
                *_copy_field("323", "Documents section heading (homepage)", "documentsTitle", "Shown above the document list on the homepage."),
                *_copy_field("324", "Documents section introduction (homepage)", "documentsSubtitle", "This multiline field appears below the Documents title on the homepage."),
                *_copy_field("325", "Officers section heading (homepage)", "officersTitle", "Shown above the officer cards on the homepage."),
                *_copy_field("326", "Officers section introduction (homepage)", "officersSubtitle", "This multiline field appears below the Officers title on the homepage."),
                *_copy_field("327", "Events page heading", "eventsTitle", "Shown at the top of the public Events page."),
                *_copy_field("328", "Events page introduction", "eventsSubtitle", "Shown below the Events title when filled in."),
            ],
        ),
        Region(
            id="S-R5",
            title="Homepage sections",
            does="Chooses which homepage sections appear and changes their display order.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-329", Kind.SECTION, "Homepage section order", "Lists active sections in order followed by hidden sections. Homepage hero stays fixed. Student services has separate Show Payments in Student services and Show Attendance in Student services switches.", CLIENT_SOURCE, options=["Homepage hero", "Student services", "Projects", "Finances", "Documents", "Officers", "Announcements"], notes=["The Announcements row has no switch; use Change in Announcements to reach its switch."], evidence=[E2E_SOURCE]),
                _el("S-330", Kind.TEXT, "Hero stays first", "Explains that Hero cannot be hidden or moved.", CLIENT_SOURCE),
                _el("S-331", Kind.TEXT, "Move sections with the arrow buttons or Alt+Arrow keys. Hero stays first.", "Focus the move controls for a visible section and press Alt+Up or Alt+Down.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-313", Kind.SWITCH, "Show events in the homepage hero", "Turns the public hero event showcase on or off.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Public reader: AbstractHero."], evidence=[E2E_SOURCE]),
                _el("S-383", Kind.TEXT, "Announcements visibility status", "Hidden means the switch is off. Awaiting text means the sample needs editing. Shown after saving still needs Save changes. Shown indicates that the saved announcement was already visible.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-384", Kind.BUTTON, "Change in Announcements", "Scrolls to and focuses the announcement switch in the Announcements card.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[E2E_SOURCE]),
                *[
                    _el(f"S-{332 + index}", Kind.SWITCH, f"Show {label}", "The hero is always visible. Its switch is disabled." if section == "hero" else f"Includes or hides the {label.lower()} section on the public homepage.", CLIENT_SOURCE, saves=Saves.NONE if section == "hero" else Saves.ON_SCREEN_ONLY, notes=(["Hero switch is checked and disabled."] if section == "hero" else []), evidence=[E2E_SOURCE])
                    for index, (section, label) in enumerate([
                        ("hero", "Homepage hero"),
                        ("projects", "Projects"),
                        ("funds", "Finances"),
                        ("documents", "Documents"),
                        ("officers", "Officers"),
                    ])
                ],
                *[
                    _el(f"S-{338 + index * 2}", Kind.ICON_BUTTON, f"Move {label} up", "There is no up arrow for Homepage hero. The row reads Fixed first." if label == "Homepage hero" else f"Moves {label} one place earlier in the order, below the fixed hero.", CLIENT_SOURCE, saves=Saves.NONE if label == "Homepage hero" else Saves.ON_SCREEN_ONLY, notes=[] if label == "Homepage hero" else ["Disabled at the first movable position or when the section is outside the current order."], evidence=[E2E_SOURCE])
                    for index, label in enumerate(["Homepage hero", "Projects", "Finances", "Documents", "Officers", "Announcements"])
                ],
                *[
                    _el(f"S-{339 + index * 2}", Kind.ICON_BUTTON, f"Move {label} down", "There is no down arrow for Homepage hero. Move the other sections to change their order." if label == "Homepage hero" else f"Moves {label} one place later in the order.", CLIENT_SOURCE, saves=Saves.NONE if label == "Homepage hero" else Saves.ON_SCREEN_ONLY, notes=[] if label == "Homepage hero" else ["Disabled at the last position or when the section is outside the current order."], evidence=[E2E_SOURCE])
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
                _el("S-350", Kind.SECTION, "Footer", "Groups the public footer copy and board identity fields.", CLIENT_SOURCE),
                _el("S-351", Kind.TEXTAREA, "Footer statement", "The former Footer quote is hidden. Edit Footer statement line 1 through Footer statement line 4. Each has its own required text box. Check the preview before Save changes.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["The form retains footerQuote for older statements. Editing any line replaces the older statement."], evidence=[E2E_SOURCE]),
                _el("S-351-count", Kind.TEXT, "Footer statement character counters", "Each line has its own 280-character limit. Its counter appears at 224 characters and reports any excess.", CLIENT_SOURCE, notes=["Counter IDs run from settings-footerStatementLine1-count through settings-footerStatementLine4-count."]),
                _el("S-351-reset", Kind.BUTTON, "Reset to default", "Resets just the changed statement line beside the button. Save changes applies the draft.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Shown on lines that differ from the default."], evidence=[E2E_SOURCE]),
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
                _el("S-356", Kind.BUTTON, "Add term", "Opens the term form. Check the label, school year, semester and dates, then choose Add term to save a hidden draft.", "src/components/admin/settings/terms-section.tsx", notes=["Archive hides a non-current term and requires a reason. Restore publishes even an archived draft. After a lost reply use Reload term list if offered. Preserve any edits privately, close the dialog and check the list and Term history before retrying. Reopen dependent forms after rollover."]),
                _el("S-357", Kind.TEXT, "Terms", "Check the term, dates, status and Current badge. The current term is protected, even when chosen by date. To remove it, first choose Set as current on another published term. For a non-current term, choose Delete, type the exact name shown, give a one-line reason of 10–500 characters and choose Move to Trash. If protected records block deletion, stop and review them. If the reply is lost, check Terms and Trash before retrying. For recovery, open Trash and check the Manila time shown under “Restore before”. Choose Restore and confirm within that 7-day window. Check the restored items and files.", "src/components/admin/settings/terms-section.tsx"),
                _el("S-TERMS-REVIEW", Kind.NOTICE, "No term fields changed.", "Identifies a review with no field changes. Closing a modified term offers Keep editing and Discard changes.", "src/components/admin/settings/terms-section.tsx"),
                _el("S-TERMS-DISCARD-LAYOUT", Kind.FEATURE, ".admin-terms-discard-actions", "Keeps the unsaved-term discard controls inside the dialog footer on narrow screens.", "styles/admin-page-terms.css"),
                _el("S-TERMS-MAP", Kind.TEXT, "Public field mapping", "Maps every exposed text field to its public route and element; the browser audit saves distinct values, verifies each output and restores the originals.", "src/components/admin/settings/public-field-map.ts"),
            ],
        ),
        Region(
            id="S-R8",
            title="Recent changes",
            does="Shows up to ten permitted settings changes from the latest 200 audit entries. An empty list cannot establish that nothing changed.",
            source=PAGE_SOURCE,
            status=_status(),
            children=[
                _el("S-358", Kind.LIST, "Settings audit changes", "History shows up to five recent settings changes visible to your account. Choose Show all when available to see up to ten from the latest 200 audit entries. Older changes can fall outside this list.", CLIENT_SOURCE, notes=["Reads adminReader.listAudit(200), filters site_settings entries and keeps the newest ten.", "More than three changed fields reads as two labels plus a count, e.g. admin changed Big headline, Short introduction and 3 more.", "A reset to defaults reads admin reset all settings to their starting values; audit data without a detectable difference keeps admin saved settings."], evidence=[E2E_SOURCE]),
                _el("S-385", Kind.BUTTON, "Show all", "Reveals every loaded settings change beyond the newest five; collapses back with Show less.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, notes=["Shown only when more than five entries are loaded."], evidence=[E2E_SOURCE]),
                _el("S-359", Kind.EMPTY_STATE, "No recent settings changes visible to you", "Older changes and restricted history may be absent.", CLIENT_SOURCE, evidence=[]),
                _el("S-360", Kind.ERROR_MESSAGE, "Could not load recent settings changes", "The settings form remains available. Copy unsaved edits before choosing Retry because it reloads the page.", CLIENT_SOURCE),
            ],
        ),
        Region(
            id="S-R9",
            title="Reset public homepage & lists",
            does="Review the reset in History. It replaces unsaved site edits.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-361", Kind.BUTTON, "Reset public homepage & lists", "Opens a dialog that names the settings replaced by the reset.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY, evidence=[]),
            ],
        ),
        Dialog(
            id="S-D1",
            title="Discard unsaved changes?",
            kind="dialog",
            opened_by="S-371",
            does="From the site settings save bar, choose Stay to keep your draft or Discard to restore the saved settings. Switching tabs with unsaved Accounts or Email edits opens a separate prompt. Discard and switch loses those edits.",
            source=UI_ACTIONS_SOURCE,
            status=_status(),
            children=[
                _el("S-364", Kind.BUTTON, "Stay", "Closes the discard prompt and keeps the current draft.", UI_ACTIONS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-365", Kind.BUTTON, "Discard", "Replaces the current draft with the last saved settings.", UI_ACTIONS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
        Dialog(
            id="S-D2",
            title="Reset public homepage & lists?",
            kind="dialog",
            opened_by="S-361",
            does="Resets homepage text, section order and visibility, amount privacy, footer and student placeholders. Saved list options and the attendance notice stay unchanged.",
            source=UI_DIALOG_SOURCE,
            status=_status(),
            notes=["The displayed current term still comes from the published term list."],
            children=[
                _el("S-366", Kind.TEXT, "The reset replaces unsaved site edits. Select Save changes to apply it.", "Copy any draft text you need before confirming the reset.", CLIENT_SOURCE),
                _el("S-367", Kind.BUTTON, "Cancel", "Closes the dialog and leaves the current form values unchanged.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-368", Kind.BUTTON, "Reset public homepage & lists", "Replaces unsaved site edits. Choose Save changes to apply the reset or Discard to abandon it. Other fields stay locked until you decide.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
        Region(
            id="S-R10",
            title="Single settings form save",
            does="Shows dirty and pending state, blocks invalid values, and saves all supported fields with one server action.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _el("S-369", Kind.FEATURE, "Public settings form", "Public settings share Save changes. Terms, Officer accounts and Email have separate controls.", CLIENT_SOURCE),
                _el("S-370", Kind.TEXT, "Unsaved changes", "Appears in the sticky form action bar while the draft differs from its last saved baseline.", UI_ACTIONS_SOURCE),
                _el("S-371", Kind.BUTTON, "Discard", "Opens the kit confirmation when the form is dirty; confirmed discard restores the saved baseline.", UI_ACTIONS_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-372", Kind.BUTTON, "Save changes", "Saves public settings, lists and attendance privacy together. After a lost reply choose Review the unconfirmed save, then Reload. Compare before saving again. Use saved settings discards your edits. Copy anything you need first.", CLIENT_SOURCE, saves=Saves.SAVES_TO_SITE, evidence=["server action: saveSiteSettingsAction", ACTION_SOURCE, E2E_SOURCE]),
                _el("S-373", Kind.LOADING_STATE, "Save changes", "The button keeps its accessible name while busy. Wait for the result before leaving the page.", CLIENT_SOURCE, evidence=[UI_ACTIONS_SOURCE]),
                _el("S-374", Kind.ERROR_MESSAGE, "Settings error summary", "Shows field errors at the start of the form and focuses the invalid field.", UI_CORE_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-375", Kind.TOAST, "Saved in test mode", "Confirms the sandbox store accepted the settings without claiming a live save.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _el("S-376", Kind.TOAST, "Saved", "Confirms the live store accepted the settings.", CLIENT_SOURCE),
                _el("S-377", Kind.BUTTON, "Review the unconfirmed save", "Takes you to the review notice. Choose Reload there to compare the saved settings with your edits. A separate Reload on a version error reloads the whole page. Preserve edits privately before using it.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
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
                _el("S-388", Kind.FEATURE, "Sandbox corrections test control", "For isolated tests only. Ask the primary admin to check locked corrections. Never use a test control or recreate a record to unlock it.", CORRECTIONS_E2E_SOURCE, evidence=["tests/e2e/helpers/corrections.mjs", "tests/e2e/infra-corrections-helper.spec.ts"]),
                _el("S-389", Kind.LOADING_STATE, "Loading settings", "Renders the shared loading skeleton and the Settings page title while the reader loads.", LOADING_SOURCE, evidence=["tests/admin-settings-page-states.test.ts"]),
                _el("S-390", Kind.ERROR_MESSAGE, "Could not load settings", "Renders the shared load error with Retry and the Settings page title when the settings reader fails.", ERROR_SOURCE, evidence=["tests/admin-settings-page-states.test.ts"]),
            ],
        ),
        Region(
            id="S-R12",
            title="Settings page acceptance",
            does="Tracks the key product and usability requirements for the Settings page.",
            source=CLIENT_SOURCE,
            status=_status(),
            children=[
                _feature("S-01", "Settings page heading", "Shows one Settings heading above the tabs.", CLIENT_SOURCE, evidence=[]),
                _feature("S-02", "Responsive settings form", "Fits 320, 390, 768, 1024 and 1440 pixel viewports without horizontal document overflow. Character counters sit 20 pixels above the next field label at every width.", STYLE_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-03", "One form saves site settings", "Saves public copy, visibility, lists and attendance privacy together.", ACTION_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-04", "Homepage section controls", "Shows every allowed section, keeps Hero first and supports pointer and Alt+Arrow ordering. The Announcements row keeps its position with no switch: a visibility status and a link to the single announcement switch.", CLIENT_SOURCE, evidence=[E2E_SOURCE, UNIT_SOURCE]),
                _feature("S-05", "Public footer copy", "Shows the configured statement, organization, address and tagline in the public footer.", PUBLIC_SETTINGS_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-06", "Published current term", "Check the public default against the current term in Terms. The public semester selector cannot retarget an admin form or clearance release.", PAGE_SOURCE, evidence=[]),
                _feature("S-07", "Recent settings changes", "History shows up to five recent changes visible to your account. Show all reveals the remaining loaded entries. An empty list cannot confirm that a change failed.", CLIENT_SOURCE, evidence=[E2E_SOURCE, UNIT_SOURCE]),
                _feature("S-08", "Confirmed reset", "Applies the reviewed public defaults only after Save changes. Saved list choices and attendance privacy survive.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-09", "Settings validation", "Shows over-limit character counts, an error summary and focus on the first invalid field.", HELPERS_SOURCE, evidence=[UNIT_SOURCE, E2E_SOURCE]),
                _feature("S-10", "Honest save result", "Shows Saved in test mode for sandbox writes and Saved for live writes.", CLIENT_SOURCE, evidence=[E2E_SOURCE]),
                _feature("S-11", "Public copy behavior", "Shows saved headline, section titles, section order and footer copy while defaults keep the existing public appearance.", PUBLIC_SETTINGS_SOURCE, evidence=[E2E_SOURCE]),
            ],
        ),
        Region(
            id="S-R15",
            title="Officer accounts and email tabs",
            does="Renders officer account management and SMTP delivery administration as Settings tabs instead of separate workspace cards.",
            source=CLIENT_SOURCE,
            notes=[
                "src/server/admin/settings-roster-access.ts resolves who may open /admin/roster and whether the session holds current roster operator access.",
            ],
            children=[
                _el("S-415", Kind.FEATURE, "usePanelDraft", "Guards navigation while edits are unsaved or a request is pending. Reports the active panel state to Settings and clears it when the panel closes.", "src/components/admin/settings/panel-draft.ts"),
                _el("S-414", Kind.FEATURE, "claimSmtpTest", "Save email settings before Send test email. Tests use saved settings and your admin address, at most once per minute. Check inbox and spam before I checked the inbox if delivery is uncertain.", "app/api/admin/settings/smtp/route.ts"),
                _el("S-404", Kind.FEATURE, "Officer accounts tab", "Choose Accounts to manage officer access. The super-admin-only tab renders AccountSetupClient with the server-fetched account list and the Settings page refreshAccounts server action; the panel mounts only while the tab is active, and a standalone /admin/settings/accounts request redirects here.", PAGE_SOURCE, notes=["Tab id: accounts. Hidden from Settings editors who are not super admins."]),
                _el("S-405", Kind.FEATURE, "Officer account list server fetch", "Loads adminReader.for(access).listAdminAccounts() when a super admin opens the Officer accounts tab and passes initialAccounts plus the refreshAccounts server action to AccountSetupClient; an unavailable list stays null for the client refresh notice.", PAGE_SOURCE, notes=["The Settings page owns account loading and the guarded refresh action."], evidence=["server action: refreshAccounts"]),
                _el("S-407", Kind.FEATURE, "Old student roster address", "Redirects /admin/settings/roster to /admin/roster, which checks access itself.", "app/(admin)/admin/settings/roster/page.tsx", notes=["Redirect target: /admin/roster."]),
                _el("S-408", Kind.FEATURE, "Email (SMTP) tab", "Choose Email to configure payment receipt email as a primary admin. A host, port, security or username change requires the password again. Review saved settings after a conflict. Feedback replies use another service.", PAGE_SOURCE, notes=["Tab id: email. Hidden from Settings editors who are not super admins."]),
                _el("S-409", Kind.FEATURE, "AdminAccountsPage", "Requires super-admin access, then redirects /admin/settings/accounts to /admin/settings?tab=accounts without rendering account controls.", "app/(admin)/admin/settings/accounts/page.tsx", notes=["Redirect target: /admin/settings?tab=accounts."]),
                _el("S-410", Kind.FEATURE, "EmailSettingsPage", "Requires super-admin access, then redirects /admin/settings/email to /admin/settings?tab=email without rendering SMTP controls.", "app/(admin)/admin/settings/email/page.tsx", notes=["Redirect target: /admin/settings?tab=email."]),
                _el("S-411", Kind.FEATURE, "Legacy workspace anchors", "Selects the matching Settings tab from the old #officer-accounts and #email-smtp card anchors, then scrolls to the panel wrapper that now carries the anchor; an unavailable tab is ignored.", "src/components/admin/settings/settings-tab-state.ts", notes=["Anchors: #officer-accounts, #email-smtp. #student-roster opens /admin/roster."]),
                _el("S-412", Kind.FEATURE, "getRosterAccess", "getRosterAccess(access) returns canView for council admins, officers with Clearance and roster operators, plus the connected, operatorAuthorized and canManageAccounts props. Only operators receive student data.", "src/server/admin/settings-roster-access.ts", notes=["Used by /admin/roster."]),
            ],
        ),
        Region(
            id="S-R16", title="Student services and settings review", source=CLIENT_SOURCE,
            does="Check the public destination after saving. Visibility changes do not create a collection or open registration.",
            children=[
                _el("S-payments", Kind.SWITCH, "Show Payments in Student services", "Controls the payment link in Student services.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-attendance", Kind.SWITCH, "Show Attendance in Student services", "Controls the attendance link in Student services.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-privacy", Kind.SECTION, "Attendance privacy", "Sets the starting notice for new attendance events. Check wording and version for each event.", CLIENT_SOURCE),
                _el("S-review", Kind.BUTTON, "Keep my edits", "Offered when edits remain and none conflict with the saved settings. Check the resulting draft before saving. If someone changed the same fields, copy your edits privately before choosing Use saved settings.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
                _el("S-saved", Kind.BUTTON, "Use saved settings", "Discards local edits and adopts the saved version.", CLIENT_SOURCE, saves=Saves.ON_SCREEN_ONLY),
            ],
        ),
    ],
)
