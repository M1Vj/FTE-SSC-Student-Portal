"""Shared admin shell, authentication entry points, and global states."""

from itertools import count

from model import *


_element_ids = count(101)
PAGE_PREFIX = "G"


def _element(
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
        id=f"{PAGE_PREFIX}-{next(_element_ids)}",
        kind=kind,
        label=label,
        does=does,
        saves=saves,
        status=Status() if status is None else status,
        source=source,
        options=[] if options is None else options,
        notes=[] if notes is None else notes,
        evidence=[] if evidence is None else evidence,
    )


def _feature(
    checklist_id: str,
    label: str,
    source: str,
    marks: tuple[Mark, Mark, Mark, Mark],
    note: str,
    evidence: list[str] | None = None,
) -> Element:
    return Element(
        id=checklist_id,
        kind=Kind.FEATURE,
        label=label,
        does="Tracks the existing review status for this shared admin feature.",
        status=Status(rev=marks[0], fix=marks[1], easy=marks[2], ver=marks[3]),
        source=source,
        notes=[note] if note else [],
        evidence=[] if evidence is None else evidence,
    )


_SHELL = "src/components/admin/admin-shell.tsx#AdminShell"
_BREADCRUMB = "src/components/admin/admin-breadcrumb.tsx#AdminBreadcrumb"
_PUBLIC_SHELL = "src/components/public/public-shell.tsx#PublicShell"
_ACCESS_ENTRY = "src/components/public/access-entry.tsx#AccessEntry"
_ACCESS_FORM = "src/components/public/access-form.tsx#AccessForm"
_LOGIN_DIALOG = "src/components/public/admin-login-dialog.tsx#AdminLoginTrigger"
_LOGIN_ACTION = "app/(site)/(public)/access/actions.ts#login"


_skip = _element(
    Kind.LINK,
    "Skip to main content",
    "Moves keyboard focus to the admin main content.",
    _SHELL,
    saves=Saves.NAVIGATES,
    options=["#admin-content"],
)
_brand = _element(
    Kind.LINK,
    "FTE SSC Student Portal",
    "Returns to Dashboard from the brand link. The 28px crest is frameless in the full sidebar and icon rail in both themes.",
    _SHELL,
    saves=Saves.NAVIGATES,
    options=["/admin"],
)
_sidebar_overview = _element(Kind.HEADING, "Overview", "Labels the Overview navigation group.", _SHELL)
_sidebar_dashboard = _element(Kind.LINK, "Dashboard", "Opens /admin.", _SHELL, saves=Saves.NAVIGATES, options=["/admin"])
_sidebar_messages = _element(Kind.LINK, "Messages", "Opens /admin/messages.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/messages"])
_sidebar_manage = _element(Kind.HEADING, "Manage", "Labels the Manage navigation group.", _SHELL)
_sidebar_projects = _element(Kind.LINK, "Projects", "Opens /admin/projects.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/projects"])
_sidebar_finances = _element(Kind.LINK, "Finances", "Opens /admin/finances.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/finances"])
_sidebar_records = _element(Kind.LINK, "Records", "Opens /admin/records.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/records"])
_sidebar_meetings = _element(Kind.LINK, "Meetings", "Opens /admin/meetings.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/meetings"])
_sidebar_setup = _element(Kind.HEADING, "Setup", "Labels the Setup navigation group.", _SHELL)
_sidebar_officers = _element(Kind.LINK, "Officers", "Opens /admin/officers.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/officers"])
_sidebar_settings = _element(Kind.LINK, "Settings", "Opens /admin/settings.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/settings"])
_rail_toggle = _element(Kind.BUTTON, "Collapse sidebar", "At desktop widths, a sidebar button toggles the full sidebar and 72px icon rail. It exposes aria-expanded, controls the navigation region, and stores the preference in fte-admin-rail. The current page is identified on its navigation link.", _SHELL, options=["Collapse sidebar", "Expand sidebar", "fte-admin-rail"])
_page_parent = _element(Kind.LINK, "Parent page", "Nested pages show a muted parent link such as Projects before the item name.", _SHELL)
_help_button = _element(
    Kind.ICON_BUTTON,
    "Help",
    "Opens the page help menu with a tour replay, a page-purpose dialog, and a tours on/off switch.",
    _SHELL,
    options=["Take the tour of this page", "What this page is for", "Turn tours off", "Turn tours on"],
)
_test_chip = _element(
    Kind.CHIP,
    "Test mode",
    "No top-bar chip. Test mode is the first row of the account menu, with an explanation line, and part of the account button's accessible name.",
    _SHELL,
    options=["Changes stay on this computer and don't reach the live site."],
)

_breadcrumb = _element(
    Kind.LINK,
    "Breadcrumb",
    "Shows path labels such as Dashboard, Projects, Finances, Records, Meetings, Officers, Settings, Messages, and Edit; parent crumbs link to their route.",
    _BREADCRUMB,
    saves=Saves.NAVIGATES,
    options=["Dashboard", "Projects", "Finances", "Records", "Meetings", "Officers", "Settings", "Messages", "Edit"],
)
_page_title = _element(Kind.HEADING, "Page title", "Shows the current page name as the single top-bar heading; nested pages show a muted parent link first.", "src/components/admin/ui/page-title.tsx#usePageTitle")
_page_parent = _element(Kind.LINK, "Parent page link", "Returns to the parent list from a nested page title.", _SHELL)
_help_button = _element(Kind.ICON_BUTTON, "Help", "Opens the page help menu with the tour replay, the page purpose, the menu collapse control, and the tours switch.", _SHELL, options=["Take the tour of this page", "What this page is for", "Collapse or expand the menu", "Turn tours off", "Turn tours on"])
_help_tour = _element(Kind.MENU_ITEM, "Take the tour of this page", "Replays the guided tour for the current page.", _SHELL)
_help_purpose = _element(Kind.MENU_ITEM, "What this page is for", "Opens a dialog with the page purpose and its help topics.", _SHELL)
_help_tours_toggle = _element(Kind.MENU_ITEM, "Turn tours off", "Switches first-visit guided tours off or on for this browser.", _SHELL, options=["Turn tours off", "Turn tours on"])
_test_chip = _element(Kind.CHIP, "Test mode", "Marks sandbox writes with the first account-menu row; the top bar carries no Test mode text.", _SHELL, options=["These changes don't affect the public site."])
_term = _element(Kind.BUTTON, "Term", "A ghost button with a calendar icon and the short term label; links to the Settings Terms tab when the user may open Settings, otherwise plain text. Phones keep only the semester part visually while the year stays screen-reader-only and the full label sits on the control's accessible name.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/settings?tab=terms"])
_theme = _element(
    Kind.ICON_BUTTON,
    "Switch theme",
    "Toggles the resolved theme; the accessible name describes the next theme.",
    _SHELL,
    options=["Switch to light theme", "Switch to dark theme"],
)
_account_trigger = _element(
    Kind.BUTTON,
    "Council account menu",
    "Opens the account menu from the avatar and name button and displays the current identity, or Council admin when no account identity is present. Focus starts on the first visible action, and arrow keys move between visible actions.",
    _SHELL,
    options=["Signed-in identity", "aria-haspopup=menu", "aria-expanded"],
)
_mobile_dashboard = _element(Kind.LINK, "Dashboard", "Mobile bottom navigation link to /admin.", _SHELL, saves=Saves.NAVIGATES, options=["/admin"])
_mobile_finances = _element(Kind.LINK, "Finances", "Mobile label for the /admin/finances route.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/finances"])
_mobile_projects = _element(Kind.LINK, "Projects", "Mobile bottom navigation link to /admin/projects.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/projects"])
_mobile_records = _element(Kind.LINK, "Records", "Mobile bottom navigation link to /admin/records.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/records"])
_mobile_more = _element(
    Kind.BUTTON,
    "More",
    "Opens the More navigation sheet; it is marked active when a secondary route is current.",
    _SHELL,
    options=["aria-label=More navigation", "Meetings", "Officers", "Messages", "Approvals", "Settings", "View public site", "Sign out"],
)

_more_close = _element(Kind.ICON_BUTTON, "Close dialog", "Closes the More navigation sheet.", _SHELL, options=["type=button"])
_more_messages = _element(Kind.LINK, "Messages", "Opens /admin/messages and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/messages"])
_more_meetings = _element(Kind.LINK, "Meetings", "Opens /admin/meetings and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/meetings"])
_sidebar_roster = _element(Kind.LINK, "Student roster", "Opens /admin/roster. Shown to council admins and officers with Clearance.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/roster"])
_more_officers = _element(Kind.LINK, "Officers", "Opens /admin/officers and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/officers"])
_more_settings = _element(Kind.LINK, "Settings", "Opens /admin/settings and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/settings"])
_more_public = _element(Kind.LINK, "View public site", "Opens the Student Portal and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/"])
_more_signout = _element(Kind.BUTTON, "Sign out", "Uses the same offline attendance safeguards as the account menu before submitting sign-out.", _SHELL, saves=Saves.NAVIGATES, options=["app/(site)/(public)/access/actions.ts#logout"])
_account_signed_in = _element(Kind.TEXT, "Signed in as {email or username}", "Shows the email from the verified session when present, otherwise the username.", _SHELL)
_account_public = _element(Kind.LINK, "View public site", "Opens the Student Portal.", _SHELL, saves=Saves.NAVIGATES, options=["/"])
_account_signout = _element(Kind.BUTTON, "Sign out", "Asks for explicit confirmation before discarding unsynced or review-needed attendance. If offline data cannot be cleared, sign-out stops so the administrator can retry.", _SHELL, saves=Saves.NAVIGATES, options=["app/(site)/(public)/access/actions.ts#logout"])

for _guarded_link in (
    _brand,
    _sidebar_dashboard,
    _sidebar_messages,
    _sidebar_projects,
    _sidebar_finances,
    _sidebar_records,
    _sidebar_meetings,
    _sidebar_officers,
    _sidebar_roster,
    _sidebar_settings,
    _mobile_dashboard,
    _mobile_finances,
    _mobile_projects,
    _mobile_records,
    _more_messages,
    _more_meetings,
    _more_officers,
    _more_settings,
    _more_public,
    _account_public,
    _breadcrumb,
):
    _guarded_link.notes.append("Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.")

_public_login_trigger = _element(
    Kind.BUTTON,
    "Admin login",
    "Opens the administrator sign-in dialog from the public header; a menu variant also closes the mobile public menu, and the no-script fallback links to /access.",
    _PUBLIC_SHELL,
    options=["header variant", "menu variant", "noscript href=/access"],
)
_public_noscript_login = _element(Kind.LINK, "Admin login", "No-script public-header fallback link to /access.", _PUBLIC_SHELL, saves=Saves.NAVIGATES, options=["/access"])
_login_close = _element(Kind.BUTTON, "Close admin login", "Closes the public-header administrator sign-in dialog.", _LOGIN_DIALOG)
_login_eyebrow = _element(Kind.TEXT, "Council access", "Dialog eyebrow.", _LOGIN_DIALOG)
_login_heading = _element(Kind.HEADING, "Administrator sign in", "Names the public-header sign-in dialog.", _LOGIN_DIALOG)
_login_description = _element(Kind.TEXT, "Manage council records and publications.", "Explains the sign-in dialog.", _LOGIN_DIALOG)
_dialog_username = _element(
    Kind.INPUT_TEXT,
    "Email or username",
    "Required sign-in identifier; the public-header trigger uses AccessForm's default emailConfigured=false, so it accepts an email or username up to 254 characters.",
    _ACCESS_FORM,
    options=["type=text", "inputMode=email", "autoComplete=username", "autoCapitalize=none", "spellCheck=false", "required", "maxLength=254"],
)
_dialog_username_error = _element(
    Kind.ERROR_MESSAGE,
    "Enter your email or username",
    "Appears with role=alert when the sign-in identifier is empty.",
    _ACCESS_FORM,
    options=["role=alert"],
)
_dialog_password = _element(
    Kind.INPUT_PASSWORD,
    "Password",
    "Required password field with autocomplete=current-password and a 256-character maximum; its input type changes between password and text.",
    _ACCESS_FORM,
    options=["type=password|text", "autoComplete=current-password", "required", "maxLength=256"],
)
_dialog_password_toggle = _element(
    Kind.BUTTON,
    "Show password",
    "Toggles password visibility; the visible label and accessible name change to Hide password when shown.",
    _ACCESS_FORM,
    options=["Show", "Hide", "Show password", "Hide password"],
)
_dialog_password_error = _element(
    Kind.ERROR_MESSAGE,
    "Enter your password",
    "Appears with role=alert when the password is empty.",
    _ACCESS_FORM,
    options=["role=alert"],
)
_dialog_error = _element(
    Kind.ERROR_MESSAGE,
    "Sign-in error",
    "Shows the returned login message with role=status and aria-live=polite when present and not pending.",
    _ACCESS_FORM,
    options=[
        "Sign-in is unavailable on this address.",
        "Too many attempts. Wait a minute, then try again.",
        "Check your email or username and password.",
        "Sign-in is unavailable. Try again later.",
    ],
)
_dialog_signin = _element(
    Kind.BUTTON,
    "Sign in",
    "Submits credentials; while pending the button says Signing in… and is disabled.",
    _ACCESS_FORM,
    saves=Saves.NAVIGATES,
    options=["Sign in", "Signing in…", "disabled while pending"],
)
_login_note = _element(Kind.TEXT, "Only council administrators can sign in. Forgot your password? Ask the council's technical lead.", "Explains who can sign in and where to ask for help.", _LOGIN_DIALOG)

_access_heading = _element(Kind.HEADING, "Administrator sign in", "Page heading on /access.", _ACCESS_ENTRY)
_access_description = _element(Kind.TEXT, "Manage publications, officers, funds, and council records.", "Sign-in page description.", _ACCESS_ENTRY)
_access_username = _element(
    Kind.INPUT_TEXT,
    "Email or username",
    "Required sign-in identifier sent to the login action; the label changes to Email when an administrator account has a configured email address.",
    _ACCESS_ENTRY,
    options=["type=text", "inputMode=email", "autoComplete=username", "autoCapitalize=none", "spellCheck=false", "required", "maxLength=254", "label=Email or username when emailConfigured=false", "label=Email when emailConfigured=true"],
    notes=["emailConfigured depends on whether a local administrator account has an email address; the live configuration was not inspected."],
)
_access_identifier_error = _element(
    Kind.ERROR_MESSAGE,
    "Enter your email or username",
    "Appears with role=alert when the identifier is empty and emailConfigured is false.",
    _ACCESS_ENTRY,
    options=["role=alert"],
)
_access_email_error = _element(
    Kind.ERROR_MESSAGE,
    "Enter your email",
    "Appears with role=alert when the identifier is empty and emailConfigured is true.",
    _ACCESS_ENTRY,
    options=["role=alert"],
)
_access_password = _element(
    Kind.INPUT_PASSWORD,
    "Password",
    "Required password input capped at 256 characters; its visibility is controlled by Show/Hide.",
    _ACCESS_ENTRY,
    options=["type=password|text", "required", "maxLength=256", "autoComplete=current-password"],
)
_access_password_toggle = _element(
    Kind.BUTTON,
    "Show password",
    "Toggles password visibility; the label changes between Show and Hide.",
    _ACCESS_ENTRY,
    options=["Show", "Hide"],
)
_access_password_error = _element(
    Kind.ERROR_MESSAGE,
    "Enter your password",
    "Appears with role=alert when the password is empty.",
    _ACCESS_ENTRY,
    options=["role=alert"],
)
_access_security_notice = _element(
    Kind.TEXT,
    "Only council administrators can sign in. Forgot your password? Ask the council's technical lead.",
    "Explains who can sign in and where to ask for help.",
    _ACCESS_ENTRY,
    evidence=[],
)
_access_error = _element(
    Kind.ERROR_MESSAGE,
    "Sign-in error",
    "Shows the returned login message with role=status and aria-live=polite when present and not pending.",
    _ACCESS_ENTRY,
    options=[
        "Sign-in is unavailable on this address.",
        "Too many attempts. Wait a minute, then try again.",
        "Check your email and password.",
        "Check your email or username and password.",
        "Sign-in is unavailable. Try again later.",
    ],
    notes=["Appears after the help note so the submit button remains directly followed by that note."],
    evidence=["tests/e2e/admin-login-email.spec.ts#wrong credentials receive a generic error"],
)
_access_submit = _element(
    Kind.BUTTON,
    "Sign in",
    "Submits the login action; while pending the button is disabled and displays its loading state.",
    _ACCESS_ENTRY,
    saves=Saves.NAVIGATES,
    options=["Sign in", "pending spinner", "disabled while pending", "aria-busy=true while pending"],
    evidence=[],
)

_loading = _element(
    Kind.LOADING_STATE,
    "Council workspace is loading.",
    "Shows a heading skeleton, three card skeletons, one panel skeleton, and an accessible loading status.",
    "app/(admin)/admin/loading.tsx#AdminLoading",
    options=["3 card skeletons", "1 panel skeleton", "aria-busy=true", "Council workspace is loading."],
)
_error_label = _element(Kind.TEXT, "Something went wrong", "Error-state label.", "app/(admin)/admin/error.tsx#AdminError")
_error_heading = _element(Kind.HEADING, "This page couldn’t load", "Error-state heading.", "app/(admin)/admin/error.tsx#AdminError")
_error_copy = _element(Kind.TEXT, "Your work elsewhere in the council workspace is unaffected. You can retry or return to the dashboard.", "Error-state explanation.", "app/(admin)/admin/error.tsx#AdminError")
_retry = _element(Kind.BUTTON, "Try again", "Calls the route reset handler.", "app/(admin)/admin/error.tsx#AdminError")
_back_dashboard = _element(Kind.LINK, "Back to dashboard", "Opens /admin.", "app/(admin)/admin/error.tsx#AdminError", saves=Saves.NAVIGATES, options=["/admin"])
_support_code = _element(Kind.TEXT, "Support code: {error.digest}", "Appears only when the error has a digest.", "app/(admin)/admin/error.tsx#AdminError")
_admin_not_found_label = _element(Kind.TEXT, "Not found", "Admin not-found state label.", "app/(admin)/admin/not-found.tsx#AdminNotFound")
_admin_not_found_heading = _element(Kind.HEADING, "This admin page isn’t here", "Admin not-found heading.", "app/(admin)/admin/not-found.tsx#AdminNotFound")
_admin_not_found_copy = _element(Kind.TEXT, "Check the address or return to the dashboard.", "Admin not-found explanation.", "app/(admin)/admin/not-found.tsx#AdminNotFound")
_admin_not_found_home = _element(Kind.LINK, "Go to dashboard", "Opens /admin from the admin not-found state.", "app/(admin)/admin/not-found.tsx#AdminNotFound", saves=Saves.NAVIGATES, options=["/admin"])
_not_found_code = _element(Kind.TEXT, "404", "Not-found page eyebrow.", "app/not-found.tsx#NotFound")
_not_found_heading = _element(Kind.HEADING, "That page is not published.", "Public-site not-found page heading for unmatched public routes.", "app/not-found.tsx#NotFound", notes=["Unknown admin project-edit slugs use the admin route-segment not-found page instead."])
_not_found_copy = _element(Kind.TEXT, "The link may be outdated, or the publication was archived. Start from the Student Portal or browse all projects and events.", "Shared not-found page explanation.", "app/not-found.tsx#NotFound")
_not_found_home = _element(Kind.LINK, "Back to home", "Opens /.", "app/not-found.tsx#NotFound", saves=Saves.NAVIGATES, options=["/"])
_not_found_projects = _element(Kind.LINK, "All projects", "Opens /projects.", "app/not-found.tsx#NotFound", saves=Saves.NAVIGATES, options=["/projects"])
_not_found_events = _element(Kind.LINK, "All events", "Opens /events.", "app/not-found.tsx#NotFound", saves=Saves.NAVIGATES, options=["/events"])


_g_features = [
    _feature("G-01", "Sign-in page `/access`", _ACCESS_ENTRY, (Mark.DONE, Mark.TODO, Mark.TODO, Mark.TODO), 'Mobile header broken at 390px (links crammed, theme button drops below the header). The long technical paragraph about cookies and throttling should be replaced by one friendly line. The field says "Email or username" (2deed40).'),
    _feature("G-02", '"Admin login" pop-up on the public header', _LOGIN_DIALOG, (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), 'Centred, no flicker. The field still says "Username" and is capped at 64 characters, so it blocks email sign-in.'),
    _feature("G-03", "Sign-in security (email, lockout, session expiry, sign out)", _LOGIN_ACTION, (Mark.DONE, Mark.DONE, Mark.NA, Mark.DONE), "2deed40. Per-process limits need a shared store before multi-server deployment."),
    _feature("G-04", "Page layout scrolls normally, nothing clipped", _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "At phone and tablet widths, the page content scrolls in its own area that ends above the navigation; desktop keeps document scrolling.", ["tests/e2e/admin-shell-kit.spec.ts:the mobile page scroll area ends above navigation at every phone and tablet width"]),
    _feature("G-05", 'Top bar: breadcrumb, term, theme toggle, "View public site", account menu', _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.PARTIAL), "The account menu shows the identity supplied by the verified admin layout.", ["tests/e2e/admin-shell.spec.ts"]),
    _feature("G-06", "Sidebar navigation (desktop)", _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), 'The sidebar footer link was removed; at 1024–1279px the 72px icon rail has accessible labels and a saved expand preference. The 44px kit IconButton sits at the sidebar bottom; its Collapse/Expand tooltip opens beside the rail. If storage rejects a write, the selected rail state still updates for this session.', ["tests/e2e/admin-shell-kit.spec.ts:the laptop rail toggle stays at the sidebar bottom with a 44px tooltip target", "tests/e2e/admin-shell-kit.spec.ts:the rail keeps the selected state when local storage rejects a write"]),
    _feature("G-07", "Mobile navigation (bottom bar + More)", _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "One bottom navigation system remains below 1024px; More contains the secondary routes and shell actions. The content scroll area ends above the navigation so it does not cover the page. If the viewport expands to desktop while More is open, the sheet closes and focus moves to the page content.", ["tests/e2e/admin-shell-kit.spec.ts:More navigation closes and moves focus when the desktop layout opens", "tests/e2e/admin-shell-kit.spec.ts:mobile shell shows the five labelled tabs and the exact test-mode notice", "tests/e2e/admin-shell-kit.spec.ts:the mobile page scroll area ends above navigation at every phone and tablet width"]),
    _feature("G-08", "Test-mode notice", "src/components/admin/admin-shell.tsx#AccountMenu", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), 'The top bar carries no "Test mode" text. The exact "Test mode" wording plus the explanation line is the first row of the account menu, with an avatar dot, in both themes.', ["tests/e2e/admin-shell-kit.spec.ts:no test-mode text in the top bar"]),
    _feature("G-09", '"(preview)" added to button labels', "app/(admin)/admin/page.tsx#AdminDashboardPage", (Mark.DONE, Mark.TODO, Mark.TODO, Mark.TODO), "Remove from every button; the single notice explains it."),
    _feature("G-10", "Page titles: one title per page, no repeated hero banner", "app/(admin)/admin/page.tsx#AdminDashboardPage", (Mark.DONE, Mark.TODO, Mark.TODO, Mark.TODO), "The dashboard, projects and settings pages repeat the title in a big gradient hero."),
    _feature("G-11", "Admin dark mode", "src/components/public/theme-provider.tsx#PublicThemeProvider", (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), "Shell done. Page bodies are partly light-only; editor cards have poor contrast in dark.", ["tests/e2e/admin-kit.spec.ts"]),
    _feature("G-12", "Loading screen (skeleton)", "app/(admin)/admin/loading.tsx#AdminLoading", (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), "5471eec added a skeleton. Check that it matches each page.", ["app/(admin)/admin/loading.tsx", "tests/navigation-premium.test.ts"]),
    _feature("G-13", "Error screen", "app/(admin)/admin/error.tsx#AdminError", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "The screen uses a plain message, Retry, and a link back to the dashboard.", ["app/(admin)/admin/error.tsx"]),
    _feature("G-14", '"Page not found" inside the admin', "app/(admin)/admin/not-found.tsx#AdminNotFound", (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), "The admin route-segment fallback is implemented. A dynamic route check still depends on the project-editor page lane.", ["app/(admin)/admin/not-found.tsx", "https://nextjs.org/docs/app/api-reference/functions/not-found"]),
    _feature("G-15", "Shared UI parts (buttons, fields, tables, tabs, dialogs, toasts)", "src/components/admin/ui/index.tsx", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "Shared components, responsive states, dark tokens, field errors, dialog focus, and mobile table cards are implemented in src/components/admin/ui.", ["tests/e2e/admin-kit.spec.ts"]),
    _feature("G-16", "Saving really works (data layer)", "src/domain/repository.ts", (Mark.DONE, Mark.TODO, Mark.NA, Mark.TODO), "Only project visibility and one settings form save today. Everything else is on-screen only. DAL-1 is in progress."),
    _feature("G-17", "Unsaved-changes warning", "src/components/admin/ui/guarded-link.tsx#useUnsavedChangesGuard", (Mark.DONE, Mark.PARTIAL, Mark.PARTIAL, Mark.TODO), "The reusable guard registers dirty state and shell links request confirmation. Page forms still need to call useUnsavedChangesGuard(dirty).", ["tests/e2e/admin-kit.spec.ts#unsaved navigation offers Stay and Leave and navigates only after Leave", "https://nextjs.org/docs/app/api-reference/components/link#onnavigate"]),
    _feature("G-18", "Search engines kept out of admin pages", "app/robots.ts#robots", (Mark.DONE, Mark.DONE, Mark.NA, Mark.DONE), "noindex headers (2deed40)."),
    _feature("G-19", "Help for first-time officers", "app/(admin)/admin/page.tsx#AdminDashboardPage", (Mark.TODO, Mark.TODO, Mark.TODO, Mark.TODO), 'Dashboard "Getting started" card, plus a short "What is this page for?" line on each page.'),
]


PAGE = Page(
    id="G",
    title="Everywhere",
    route="Everywhere",
    file="app/(admin)/admin/layout.tsx",
    purpose="Navigate the council workspace and sign in as an administrator.",
    children=[
        Region(
            id="G-R1",
            title="Shared admin shell",
            does="Provides the rail and tab-bar navigation, the top bar with the page title, help, test-mode and term chips, and the account menu shared across admin routes.",
            source=_SHELL,
            children=[
                _skip,
                _brand,
                _sidebar_overview,
                _sidebar_dashboard,
                _sidebar_messages,
                _sidebar_manage,
                _sidebar_projects,
                _sidebar_finances,
                _sidebar_records,
                _sidebar_meetings,
                _sidebar_setup,
                _sidebar_officers,
                _sidebar_roster,
                _sidebar_settings,
                _rail_toggle,
                _breadcrumb,
                _page_title,
                _page_parent,
                _help_button,
                _test_chip,
                _term,
                _theme,
                _account_trigger,
                _mobile_dashboard,
                _mobile_projects,
                _mobile_finances,
                _mobile_records,
                _mobile_more,
            ],
        ),
        Dialog(
            id="G-D1",
            title="More navigation",
            kind="sheet",
            opened_by=_mobile_more.id,
            does="Shows secondary navigation in a bottom sheet on phones. Approvals appears for super admins only. When the desktop layout opens, the sheet closes and focus returns to the page content.",
            source=_SHELL,
            children=[_more_close, _more_meetings, _more_officers, _more_messages, _more_settings, _more_public, _more_signout],
        ),
        Dialog(
            id="G-D2",
            title="Council account",
            kind="menu",
            opened_by=_account_trigger.id,
            does="Shows the signed-in identity, public-board link, and sign-out action.",
            source=_SHELL,
            children=[_account_signed_in, _account_public, _account_signout],
        ),
        Dialog(
            id="G-D9",
            title="Help",
            kind="menu",
            opened_by=_help_button.id,
            does="Offers the page tour, the page-purpose dialog, and the tours on/off switch.",
            source=_SHELL,
            children=[_help_tour, _help_purpose, _help_tours_toggle],
        ),
        Dialog(
            id="G-D10",
            title="What this page is for",
            kind="dialog",
            opened_by=_help_purpose.id,
            does="Explains the current page in two to three sentences and lists its help topics.",
            source=_SHELL,
            children=[],
        ),
        Region(
            id="G-R2",
            title="Public-header administrator entry",
            does="Provides desktop-header and mobile-menu Admin login triggers, plus a no-script /access link.",
            source=_PUBLIC_SHELL,
            children=[_public_login_trigger, _public_noscript_login],
        ),
        Dialog(
            id="G-D3",
            title="Administrator sign in",
            kind="dialog",
            opened_by=_public_login_trigger.id,
            does="Uses a centered public-header dialog with a close control, AccessForm, and authorization note.",
            source=_LOGIN_DIALOG,
            children=[_login_close, _login_eyebrow, _login_heading, _login_description, _dialog_username, _dialog_username_error, _dialog_password, _dialog_password_toggle, _dialog_password_error, _dialog_error, _dialog_signin, _login_note],
            notes=[
                'The public-header trigger uses AccessForm with emailConfigured=false, so the identifier label is "Email or username" and its maximum length is 254 characters.',
                "The embedded form implementation is src/components/public/access-form.tsx#AccessForm.",
            ],
        ),
        Region(
            id="G-R3",
            title="Sign-in page /access",
            does="Lets an authorized council administrator sign in using an email address or username and password.",
            source=_ACCESS_ENTRY,
            children=[_access_heading, _access_description, _access_username, _access_identifier_error, _access_email_error, _access_password, _access_password_toggle, _access_password_error, _access_submit, _access_security_notice, _access_error],
            notes=[
                "The identifier label depends on the configured administrator account data; the live setting was not inspected.",
                "G1's initial capture reported a 69-word local credential-handling paragraph, but the current AccessEntry source renders the administrator-help note instead.",
                "The form flows from fields and conditional field errors to Sign in, the help note, then any returned sign-in message; the normal button gap is 24px and its gap to the help note is 16px.",
            ],
        ),
        Region(
            id="G-R4",
            title="Admin loading, error, and not-found states",
            does="Describes the route-level skeleton and retryable errors, plus admin and public not-found screens.",
            source="app/(admin)/admin/loading.tsx#AdminLoading",
            children=[_loading, _error_label, _error_heading, _error_copy, _retry, _back_dashboard, _support_code, _admin_not_found_label, _admin_not_found_heading, _admin_not_found_copy, _admin_not_found_home, _not_found_code, _not_found_heading, _not_found_copy, _not_found_home, _not_found_projects, _not_found_events],
            notes=["An unknown project edit slug and an unmatched admin address use the admin not-found screen. The app-level not-found.tsx remains the public fallback. Recheck signed-in and signed-out behavior in the approved browser."],
        ),
        Region(
            id="G-R5",
            title="Existing G checklist features",
            does="Carries the existing G-01–G-19 marks and notes from docs/ADMIN-CHECKLIST.md.",
            source="docs/ADMIN-CHECKLIST.md",
            children=_g_features,
        ),
    ],
)


def _place_legacy_features() -> None:
    placements = {
        "G-01": ("G-R3", "Provides the administrator sign-in page at /access."),
        "G-02": ("G-R2", "Opens the administrator login dialog from the public header."),
        "G-03": ("G-R3", "Handles administrator sign-in, lockout, session expiry, and sign-out."),
        "G-04": ("G-R1", "Keeps the shared admin layout scrollable without clipping its page content."),
        "G-05": ("G-R1", "Shows the breadcrumb, term, theme control, public-site link, and account menu in the top bar."),
        "G-06": ("G-R1", "Provides the desktop sidebar links to admin pages."),
        "G-07": ("G-R1", "Provides the mobile bottom navigation and More menu."),
        "G-08": ("G-R1", "Displays the test-mode notice explaining that preview actions do not reach the live site."),
        "G-09": ("G-R1", "Marks preview-only actions with a preview label."),
        "G-10": ("G-R1", "Shows one page title on each admin page without repeating the hero banner."),
        "G-11": ("G-R1", "Applies the selected dark appearance across the admin interface."),
        "G-12": ("G-R4", "Shows the shared loading skeleton while an admin page is loading."),
        "G-13": ("G-R4", "Shows an admin error screen with retry and dashboard navigation."),
        "G-14": ("G-R4", "Shows the page-not-found fallback for unavailable routes."),
        "G-15": ("G-R1", "Uses shared admin buttons, fields, tables, tabs, dialogs, and toasts."),
        "G-16": ("G-R1", "Uses admin API routes for the project-visibility and site-settings changes that persist."),
        "G-17": ("G-R1", "Warns about local unsaved edits in the project editor."),
        "G-18": ("G-R1", "Keeps admin routes out of search-engine indexing."),
        "G-19": ("G-R1", "Provides help text for officers using the admin for the first time."),
    }
    feature_region = next(region for region in PAGE.children if isinstance(region, Region) and region.id == "G-R5")
    features = {child.id: child for child in feature_region.children if isinstance(child, Element)}
    if set(features) != set(placements):
        raise ValueError("Everywhere legacy feature map is incomplete")
    PAGE.children.remove(feature_region)
    regions = {region.id: region for region in PAGE.children if isinstance(region, Region)}
    for identifier, (region_id, does) in placements.items():
        feature = features[identifier]
        feature.does = does
        regions[region_id].children.append(feature)


_place_legacy_features()


def _annotate_shell_elements(nodes: list[Element | Region | Dialog]) -> None:
    for node in nodes:
        if isinstance(node, Element):
            if node.source in {_SHELL, _BREADCRUMB, "src/components/admin/ui/core.tsx#TestModeNotice"}:
                node.status = Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.TODO)
                node.evidence = ["tests/e2e/admin-shell-kit.spec.ts", "tests/e2e/admin-shell.spec.ts"]
                node.commit = ""
        elif isinstance(node, (Region, Dialog)):
            _annotate_shell_elements(node.children)


_annotate_shell_elements(PAGE.children)


PAGE.children.append(
    Region(
        id="G-R5",
        title="Development-only route /admin/ui-kit",
        does="Previews the shared admin controls, forms, tables, and feedback states for development review.",
        source="app/(admin)/admin/ui-kit/page.tsx#AdminUIKitPage",
        children=[
            Element(
                id="G-201",
                kind=Kind.HEADING,
                label="UI kit",
                does="Names the development showcase page.",
                source="app/(admin)/admin/ui-kit/page.tsx#AdminUIKitPage",
            ),
            Element(
                id="G-202",
                kind=Kind.TEXT,
                label="Preview the shared admin controls, forms, tables, and feedback states.",
                does="Explains what the development showcase previews.",
                source="src/components/admin/ui/kit-showcase.tsx#KitShowcase",
            ),
        ],
        notes=["The route calls notFound() in production."],
    )
)


def _kit_element(
    number: int,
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
        id=f"G-{number:03d}",
        kind=kind,
        label=label,
        does=does,
        saves=saves,
        status=Status() if status is None else status,
        source=source,
        options=[] if options is None else options,
        notes=[] if notes is None else notes,
        evidence=[] if evidence is None else evidence,
    )


_kit_root = next(
    child for child in PAGE.children if isinstance(child, Region) and child.id == "G-R5"
)
_kit_root.children.extend(
    [
        Region(
            id="G-R6",
            title="Buttons and cards",
            does="Previews the shared button variants, sizes, loading state, disabled state, and card surface.",
            source="src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent",
            children=[
                _kit_element(203, Kind.HEADING, "Buttons", "Names the button examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(204, Kind.BUTTON, "Primary", "Shows a primary button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=primary", "size=md"]),
                _kit_element(205, Kind.BUTTON, "Secondary", "Shows a secondary button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=secondary", "size=md"]),
                _kit_element(206, Kind.BUTTON, "Ghost", "Shows a ghost button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=ghost", "size=md"]),
                _kit_element(207, Kind.BUTTON, "Danger", "Shows a danger button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=danger", "size=md"]),
                _kit_element(208, Kind.BUTTON, "Small", "Shows the small button size.", "src/components/admin/ui/buttons.tsx#Button", options=["size=sm"]),
                _kit_element(209, Kind.BUTTON, "With icon", "Shows a button with a decorative plus icon.", "src/components/admin/ui/buttons.tsx#Button", options=["icon=＋"]),
                _kit_element(210, Kind.BUTTON, "Saving", "Shows the loading button state.", "src/components/admin/ui/buttons.tsx#Button", options=["loading=true", "disabled=true", "aria-busy=true"]),
                _kit_element(211, Kind.BUTTON, "Disabled", "Shows a disabled button.", "src/components/admin/ui/buttons.tsx#Button", options=["disabled=true"]),
                _kit_element(212, Kind.LINK, "Button link", "Navigates to the admin dashboard and asks before leaving a dirty page.", "src/components/admin/ui/buttons.tsx#ButtonLink", saves=Saves.NAVIGATES, options=["href=/admin", "variant=secondary"], notes=["Uses GuardedLink; clicking while a page has unsaved changes opens the Stay/Leave dialog."]),
                _kit_element(213, Kind.ICON_BUTTON, "More actions", "Shows an icon-only button with an accessible label.", "src/components/admin/ui/buttons.tsx#IconButton", options=["aria-label=More actions", "icon=⋯", "type=button"]),
                _kit_element(342, Kind.HEADING, "Card", "Names the shared card example.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(343, Kind.SECTION, "Card title", "Shows a bordered card with a title, description, action, and body.", "src/components/admin/ui/core.tsx#Card"),
            ],
        ),
    ]
)
_kit_root.children.append(
    Region(
        id="G-R10",
        title="Filters and pagination",
        does="Filters the sample project list on screen and links between its four sample pages.",
        source="src/components/admin/ui/toolbar.tsx#Toolbar",
        children=[
            _kit_element(269, Kind.HEADING, "Filters and pagination", "Names the filter and pagination examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(270, Kind.BUTTON, "All filter chip", "Shows all sample project statuses and selects the all filter.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.ON_SCREEN_ONLY, options=["aria-pressed", "value=all"], notes=["One chip is in the standalone group; one responsive toolbar instance moves between the desktop row and mobile sheet."]),
            _kit_element(271, Kind.BUTTON, "Published filter chip", "Filters the sample projects to Published status.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.ON_SCREEN_ONLY, options=["aria-pressed", "value=published"], notes=["One chip is in the standalone group; one responsive toolbar instance moves between the desktop row and mobile sheet."]),
            _kit_element(272, Kind.BUTTON, "Draft filter chip", "Filters the sample projects to Draft status.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.ON_SCREEN_ONLY, options=["aria-pressed", "value=draft"], notes=["One chip is in the standalone group; one responsive toolbar instance moves between the desktop row and mobile sheet."]),
            _kit_element(273, Kind.INPUT_SEARCH, "Search projects", "Filters the sample projects by the entered search text.", "src/components/admin/ui/toolbar.tsx#SearchControl", saves=Saves.ON_SCREEN_ONLY, options=["placeholder=Name or status"]),
            _kit_element(274, Kind.BUTTON, "Clear search", "Clears the sample project search text.", "src/components/admin/ui/toolbar.tsx#SearchControl", saves=Saves.ON_SCREEN_ONLY, notes=["Appears beside the toolbar search only while that field contains text."]),
            _kit_element(275, Kind.BUTTON, "Filters", "Opens the mobile filter sheet and shows the active filter count when nonzero.", "src/components/admin/ui/toolbar.tsx#Toolbar", saves=Saves.ON_SCREEN_ONLY, options=["aria-haspopup=dialog"], notes=["The button is the mobile filter trigger; status starts at All, so the initial active count is 0."]),
            _kit_element(276, Kind.CHIP, "Active filter count", "Shows the number of active filters beside Filters when the count is greater than zero.", "src/components/admin/ui/toolbar.tsx#Toolbar", notes=["Initially absent because activeFilterCount is 0."]),
            _kit_element(277, Kind.BUTTON, "Add project", "Shows a primary sample action button without a click handler.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(278, Kind.NOTICE, "Showing 1–3 of 12 projects", "Announces the sample result range politely.", "src/components/admin/ui/toolbar.tsx#Toolbar"),
            _kit_element(279, Kind.LINK, "Previous", "Navigates to sample page 1.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NAVIGATES, options=["aria-label=Previous page", "href=?page=1"]),
            _kit_element(280, Kind.LINK, "1", "Navigates to sample page 1.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NAVIGATES, options=["aria-label=Page 1", "href=?page=1"]),
            _kit_element(281, Kind.TEXT, "2", "Marks sample page 2 as the current page.", "src/components/admin/ui/toolbar.tsx#Pagination", options=["aria-current=page"]),
            _kit_element(282, Kind.LINK, "3", "Navigates to sample page 3.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NAVIGATES, options=["aria-label=Page 3", "href=?page=3"]),
            _kit_element(283, Kind.LINK, "4", "Navigates to sample page 4.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NAVIGATES, options=["aria-label=Page 4", "href=?page=4"]),
            _kit_element(284, Kind.LINK, "Next", "Navigates to sample page 3.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NAVIGATES, options=["aria-label=Next page", "href=?page=3"]),
            Dialog(
                id="G-D4",
                title="Filters",
                kind="sheet",
                opened_by="G-275",
                does="Shows the responsive filter controls in a mobile bottom sheet, closes it when resizing to desktop, and keeps search in the toolbar.",
                source="src/components/admin/ui/toolbar.tsx#Toolbar",
                children=[
                    _kit_element(285, Kind.ICON_BUTTON, "Close dialog", "Closes the mobile filter sheet.", "src/components/admin/ui/dialogs.tsx#Sheet"),
                    _kit_element(286, Kind.TEXT, "Refine the results shown below.", "Explains the filter sheet.", "src/components/admin/ui/toolbar.tsx#Toolbar"),
                    _kit_element(287, Kind.SELECT, "Project category", "Chooses a project category from the mobile filter sheet.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["All categories", "Community service"]),
                    _kit_element(289, Kind.BUTTON, "All filter chip", "Selects all sample project statuses inside the sheet.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.ON_SCREEN_ONLY, options=["aria-pressed", "value=all"]),
                    _kit_element(290, Kind.BUTTON, "Published filter chip", "Filters the sample projects to Published status inside the sheet.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.ON_SCREEN_ONLY, options=["aria-pressed", "value=published"]),
                    _kit_element(291, Kind.BUTTON, "Draft filter chip", "Filters the sample projects to Draft status inside the sheet.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.ON_SCREEN_ONLY, options=["aria-pressed", "value=draft"]),
                    _kit_element(292, Kind.BUTTON, "Clear filters", "Resets the sample status filter to All.", "src/components/admin/ui/toolbar.tsx#Toolbar", saves=Saves.ON_SCREEN_ONLY),
                ],
            ),
        ],
    )
)
_kit_root.children.extend(
    [
        Region(
            id="G-R12",
            title="Feedback states",
            does="Shows example notifications, a status chip, an empty state, a loading skeleton, and a form-error summary.",
            source="src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent",
            children=[
                _kit_element(305, Kind.HEADING, "Other states", "Names the feedback-state examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(306, Kind.BUTTON, "Show toast", "Shows the sample save notification.", "src/components/admin/ui/interactive.tsx#ToastButton", saves=Saves.ON_SCREEN_ONLY, options=["message=Saved in the preview workspace"]),
                _kit_element(307, Kind.BUTTON, "Trigger toast hook", "Shows a toast with the message Kit notification.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
                _kit_element(308, Kind.CHIP, "Published", "Shows the positive Published status chip.", "src/components/admin/ui/core.tsx#StatusChip", options=["tone=positive"]),
                _kit_element(309, Kind.EMPTY_STATE, "No matching records", "Explains when search and filters return no records.", "src/components/admin/ui/core.tsx#EmptyState"),
                _kit_element(310, Kind.TEXT, "Try changing the filters or search terms.", "Suggests how to leave the empty state.", "src/components/admin/ui/core.tsx#EmptyState"),
                _kit_element(311, Kind.BUTTON, "Clear filters", "Shows the empty-state action button.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(312, Kind.LOADING_STATE, "Loading project summary", "Shows an accessible loading skeleton.", "src/components/admin/ui/core.tsx#Skeleton", options=["role=status", "aria-label=Loading project summary"]),
                _kit_element(313, Kind.ERROR_MESSAGE, "There is a problem", "Shows an assertive summary for the invalid Contact email and Visibility fields.", "src/components/admin/ui/core.tsx#ErrorSummary", options=["role=alert"]),
                _kit_element(314, Kind.LINK, "Contact email", "Moves to the invalid Contact email field.", "src/components/admin/ui/core.tsx#ErrorSummary", saves=Saves.NAVIGATES, options=["href=#kit-error-email"]),
                _kit_element(345, Kind.LINK, "Visibility", "Moves focus to the invalid Visibility radio group.", "src/components/admin/ui/core.tsx#ErrorSummary", saves=Saves.NAVIGATES, options=["href=#kit-radio"]),
                _kit_element(315, Kind.ERROR_MESSAGE, "Enter a valid email address.", "Shows the email validation message in the error summary.", "src/components/admin/ui/core.tsx#ErrorSummary"),
                _kit_element(316, Kind.NOTICE, "Notifications", "Provides the polite live region that contains toast messages.", "src/components/admin/ui/toast.tsx#ToastProvider", options=["role=region", "position=bottom-right at 640px and wider", "position=bottom-center below 640px"], evidence=["tests/e2e/admin-kit.spec.ts: tablet toast and dirty form actions stay above the fixed navigation"], notes=["At 640–1023px, the bottom-right toast is offset above the fixed bottom navigation."]),
                _kit_element(317, Kind.TOAST, "Saved in the preview workspace", "Announces the sample save notification and dismisses it after its timeout.", "src/components/admin/ui/toast.tsx#Toast", options=["role=status", "aria-live=polite", "default duration=5000ms"], notes=["In dark theme, uses the raised admin surface with ink text."]),
                _kit_element(318, Kind.TOAST, "Kit notification", "Announces the sample hook notification and dismisses it after its timeout.", "src/components/admin/ui/toast.tsx#Toast", options=["role=status", "aria-live=polite", "default duration=5000ms"], notes=["In dark theme, uses the raised admin surface with ink text."]),
                _kit_element(319, Kind.BUTTON, "Dismiss notification", "Dismisses an active toast.", "src/components/admin/ui/toast.tsx#Toast", saves=Saves.ON_SCREEN_ONLY, options=["aria-label=Dismiss notification"], notes=["One dismiss button appears for each active toast; the default timer pauses while its region is hovered or focused."]),
            ],
        ),
        Region(
            id="G-R13",
            title="Guarded navigation and form actions",
            does="Starts saved, then demonstrates dirty-state changes, a navigation warning, and confirmation before discarding a form.",
            source="src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent",
            children=[
                _kit_element(320, Kind.HEADING, "Guarded navigation", "Names the navigation and form-action examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(321, Kind.TEXT, "This example has unsaved changes.", "Shows the dirty-form message after Mark dirty is activated.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(322, Kind.TEXT, "This example is saved.", "Shows the initial message and returns to it after Save example or Mark saved.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(323, Kind.BUTTON, "Mark saved / Mark dirty", "Toggles the sample dirty state and changes its button label.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["Mark saved", "Mark dirty"]),
                _kit_element(324, Kind.LINK, "Leave this page", "Navigates to the sample destination after confirmation when the form is dirty.", "src/components/admin/ui/guarded-link.tsx#GuardedLink", saves=Saves.NAVIGATES, options=["href=/admin/ui-kit?destination=example"], notes=["The beforeunload warning, shell links, kit-generated PageHeader/StatStrip/DataTable/Pagination/ButtonLink links, and browser Back/Forward are guarded while the sample is dirty. Repeated Back presses remain blocked while the confirmation is open."]),
                _kit_element(325, Kind.NOTICE, "Unsaved changes", "Shows the FormActions status while the form is dirty.", "src/components/admin/ui/form-actions.tsx#FormActions", evidence=["tests/e2e/admin-kit.spec.ts: tablet toast and dirty form actions stay above the fixed navigation"], notes=["Hidden after the Save example action clears the dirty state.", "The sticky action bar sits above fixed bottom navigation through 767px."]),
                _kit_element(326, Kind.BUTTON, "Cancel", "Calls the sample cancel handler or opens a discard confirmation while dirty.", "src/components/admin/ui/form-actions.tsx#FormActions", saves=Saves.ON_SCREEN_ONLY),
                _kit_element(327, Kind.BUTTON, "Save example", "Prevents form submission and clears the sample dirty state.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
                Dialog(
                    id="G-D7",
                    title="Leave without saving?",
                    kind="dialog",
                    opened_by="G-324",
                    does="Asks whether to stay or leave when the guarded link is activated with unsaved changes.",
                    children=[
                        _kit_element(328, Kind.TEXT, "Your unsaved changes will be lost if you leave this page.", "Explains the navigation warning.", "src/components/admin/ui/guarded-link.tsx#GuardedLink"),
                        _kit_element(329, Kind.ICON_BUTTON, "Close dialog", "Closes the navigation warning.", "src/components/admin/ui/dialogs.tsx#Dialog", saves=Saves.ON_SCREEN_ONLY),
                        _kit_element(330, Kind.TEXT, "Choose Stay to keep editing, or Leave to continue to the linked page.", "Explains the navigation choices.", "src/components/admin/ui/guarded-link.tsx#GuardedLink"),
                        _kit_element(331, Kind.BUTTON, "Stay", "Closes the warning and keeps the user on the form.", "src/components/admin/ui/guarded-link.tsx#GuardedLink", saves=Saves.ON_SCREEN_ONLY),
                        _kit_element(332, Kind.BUTTON, "Leave", "Clears the dirty state and navigates to the guarded link destination.", "src/components/admin/ui/guarded-link.tsx#GuardedLink", saves=Saves.NAVIGATES),
                    ],
                    source="src/components/admin/ui/guarded-link.tsx#GuardedLink",
                    notes=["The dialog is conditional on dirty state and a guarded link or browser history navigation attempt."],
                ),
                Dialog(
                    id="G-D8",
                    title="Discard unsaved changes?",
                    kind="dialog",
                    opened_by="G-326",
                    does="Asks whether to stay in the form or discard changes after Cancel is selected while dirty.",
                    children=[
                        _kit_element(333, Kind.TEXT, "Your changes will be lost if you discard them.", "Explains the discard confirmation.", "src/components/admin/ui/form-actions.tsx#FormActions"),
                        _kit_element(334, Kind.ICON_BUTTON, "Close dialog", "Closes the discard confirmation.", "src/components/admin/ui/dialogs.tsx#Dialog", saves=Saves.ON_SCREEN_ONLY, options=["type=button"]),
                        _kit_element(335, Kind.TEXT, "Choose Stay to keep editing, or Discard to close this form.", "Explains the discard choices.", "src/components/admin/ui/form-actions.tsx#FormActions"),
                        _kit_element(336, Kind.BUTTON, "Stay", "Closes the confirmation and keeps the form open.", "src/components/admin/ui/form-actions.tsx#FormActions", saves=Saves.ON_SCREEN_ONLY),
                        _kit_element(337, Kind.BUTTON, "Discard", "Closes the confirmation and clears the dirty state.", "src/components/admin/ui/form-actions.tsx#FormActions", saves=Saves.ON_SCREEN_ONLY),
                    ],
                    source="src/components/admin/ui/form-actions.tsx#FormActions",
                    notes=["The dialog is conditional on a dirty form and a Cancel action."],
                ),
            ],
        ),
    ]
)

_kit_root.children.append(
    Region(
        id="G-R11",
        title="Dialog and sheet examples",
        does="Opens one centered example dialog and one bottom sheet using the shared native-modal component.",
        source="src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent",
        children=[
            _kit_element(293, Kind.HEADING, "Dialog", "Names the example dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(294, Kind.BUTTON, "Open dialog", "Opens the example dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
            Dialog(
                id="G-D5",
                title="Example dialog",
                kind="dialog",
                opened_by="G-294",
                does="Shows a native modal dialog with a description, body text, close control, and Done action.",
                children=[
                    _kit_element(295, Kind.TEXT, "The native dialog keeps keyboard focus inside while it is open.", "Describes the example dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(296, Kind.ICON_BUTTON, "Close dialog", "Closes the example dialog and returns focus to its trigger.", "src/components/admin/ui/dialogs.tsx#Dialog", saves=Saves.ON_SCREEN_ONLY, options=["type=button"]),
                    _kit_element(297, Kind.TEXT, "This dialog restores focus to its trigger after closing.", "Explains the dialog's focus restoration behavior.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(346, Kind.TEXT, "More dialog details", "Shows a keyboard-reachable details summary in the dialog body.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(298, Kind.BUTTON, "Done", "Closes the example dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
                ],
                source="src/components/admin/ui/dialogs.tsx#Dialog",
                notes=["Escape and backdrop clicks close the modal; focus returns to the trigger when it closes."],
            ),
            _kit_element(299, Kind.HEADING, "Sheet", "Names the example sheet.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(300, Kind.BUTTON, "Open sheet", "Opens the bottom-sheet example.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
            Dialog(
                id="G-D6",
                title="Example sheet",
                kind="sheet",
                opened_by="G-300",
                does="Shows a bottom sheet with a close control, explanatory copy, and Apply action.",
                children=[
                    _kit_element(301, Kind.TEXT, "A mobile-friendly panel for secondary controls.", "Describes the example sheet.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(302, Kind.ICON_BUTTON, "Close dialog", "Closes the example sheet and returns focus to its trigger.", "src/components/admin/ui/dialogs.tsx#Sheet", saves=Saves.ON_SCREEN_ONLY),
                    _kit_element(303, Kind.TEXT, "Sheets retain a close control and a sticky action area.", "Explains the sheet's close control and action area.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(304, Kind.BUTTON, "Apply", "Closes the example sheet.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
                ],
                source="src/components/admin/ui/dialogs.tsx#Sheet",
                notes=["The sheet is positioned at the bottom; Escape and backdrop clicks close it, and focus returns to the trigger. Resizing above 639px closes the sheet and returns focus to the visible toolbar search or filter control."],
            ),
        ],
    )
)
_kit_root.children.append(
    Region(
        id="G-R7",
        title="Fields",
        does="Previews the shared text, selection, number, money, date, file, checkbox, switch, and radio controls.",
        source="src/components/admin/ui/fields.tsx",
        children=[
            _kit_element(214, Kind.HEADING, "Fields", "Names the field examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(215, Kind.INPUT_TEXT, "Project title", "Edits a required project title.", "src/components/admin/ui/fields.tsx#TextField", saves=Saves.ON_SCREEN_ONLY, options=["required", "placeholder=Enter a project title", "maxLength=80"], notes=["Initially empty."]),
            _kit_element(216, Kind.INPUT_TEXT, "Filled title", "Edits a project title with a sample value.", "src/components/admin/ui/fields.tsx#TextField", saves=Saves.ON_SCREEN_ONLY, options=["defaultValue=Campus reading corners", "maxLength=80"]),
            _kit_element(217, Kind.INPUT_EMAIL, "Contact email", "Edits an email field containing an invalid sample value.", "src/components/admin/ui/fields.tsx#TextField", saves=Saves.ON_SCREEN_ONLY, options=["defaultValue=not-an-email", "error=Enter a valid email address."]),
            _kit_element(218, Kind.ERROR_MESSAGE, "Enter a valid email address.", "Shows the email field's supplied error message.", "src/components/admin/ui/fields.tsx#TextField"),
            _kit_element(219, Kind.INPUT_TEXT, "Disabled field", "Shows a read-only sample value in a disabled text field.", "src/components/admin/ui/fields.tsx#TextField", options=["defaultValue=Read only value", "disabled=true"]),
            _kit_element(220, Kind.TEXTAREA, "Project summary", "Edits a sample project summary with helper text and a live character counter.", "src/components/admin/ui/fields.tsx#TextareaField", saves=Saves.ON_SCREEN_ONLY, options=["hint=Share a short public description.", "maxLength=180"], notes=["defaultValue=A quiet place to read between classes."]),
            _kit_element(221, Kind.TEXTAREA, "Internal note", "Edits an internal note with an error state.", "src/components/admin/ui/fields.tsx#TextareaField", saves=Saves.ON_SCREEN_ONLY, options=["error=Add a note before saving."]),
            _kit_element(222, Kind.ERROR_MESSAGE, "Add a note before saving.", "Shows the internal-note field's supplied error message.", "src/components/admin/ui/fields.tsx#TextareaField"),
            _kit_element(223, Kind.TEXT, "Character counters", "Show the current character count beside fields with a maximum length.", "src/components/admin/ui/fields.tsx#CopyAndCounter", notes=["Rendered for both 80-character title fields and the 180-character project summary."]),
            _kit_element(224, Kind.SELECT, "Academic term", "Chooses one of the sample academic terms.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["2026–2027 First Semester", "2026–2027 Second Semester"], notes=["The first semester is selected initially.", "Rendered with src/components/admin/ui/fields.tsx#SelectField."]),
            _kit_element(225, Kind.SELECT, "Status with error", "Chooses a sample status while showing an error.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["Choose status", "Published"], notes=["The placeholder option is selected initially.", "Rendered with src/components/admin/ui/fields.tsx#SelectField."]),
            _kit_element(226, Kind.ERROR_MESSAGE, "Choose a status.", "Shows the status select's supplied error message.", "src/components/admin/ui/fields.tsx#SelectField"),
            _kit_element(227, Kind.INPUT_NUMBER, "Participant count", "Edits a non-negative participant count.", "src/components/admin/ui/fields.tsx#NumberField", saves=Saves.ON_SCREEN_ONLY, options=["min=0", "placeholder=0"]),
            _kit_element(228, Kind.INPUT_NUMBER, "Budget", "Edits a peso amount and converts the displayed decimal amount to whole cents.", "src/components/admin/ui/fields.tsx#MoneyField", saves=Saves.ON_SCREEN_ONLY, options=["valueCents=8450000", "step=0.01"], notes=["The initial displayed amount is ₱84,500.00; the hint says Stored as whole cents. Controlled values refresh while idle and the displayed value is copied into the draft when editing starts."]),
            _kit_element(348, Kind.BUTTON, "Set budget to ₱75,000", "Updates the controlled money field value while it is idle.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, evidence=["tests/e2e/admin-kit.spec.ts: controlled money fields keep an updated cents value on focus"], notes=["The control demonstrates an external value update; its browser test could not complete after the sandbox health endpoint returned HTTP 500."]),
            _kit_element(229, Kind.INPUT_DATE, "Review date", "Edits a sample review date.", "src/components/admin/ui/fields.tsx#DateField", saves=Saves.ON_SCREEN_ONLY, options=["defaultValue=2026-10-15"]),
            _kit_element(230, Kind.INPUT_FILE, "Supporting document", "Selects a PDF or image file for the preview form and rejects other types or files over 1024 bytes.", "src/components/admin/ui/fields.tsx#FileField", saves=Saves.ON_SCREEN_ONLY, options=["accept=application/pdf,image/*", "maxBytes=1024", "input cleared on rejection", "drop files are validated"]),
            _kit_element(231, Kind.TEXT, "Drop a file here or choose from this device.", "Explains the file drop area and file picker.", "src/components/admin/ui/fields.tsx#FileField"),
            _kit_element(232, Kind.BUTTON, "Choose file", "Opens the native file picker for the supporting document field.", "src/components/admin/ui/fields.tsx#FileField", saves=Saves.ON_SCREEN_ONLY),
            _kit_element(233, Kind.LIST_ITEM, "Selected file name — formatted size", "Shows the attempted file name and formatted size after a file is chosen or dropped.", "src/components/admin/ui/fields.tsx#FileField", notes=["No item appears before selection. Rejected files remain visible for feedback but are removed from the native input and are not passed to the accepted-files callback."]),
            _kit_element(344, Kind.NOTICE, "File acceptance status", "Announces how many selected files passed both the type and size checks.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", notes=["The initial status is No file selected; a matching file within the limit changes it to 1 accepted, while rejected selections report 0 accepted."]),
            _kit_element(347, Kind.ERROR_MESSAGE, "File size or type error", "Explains why the selected or dropped file was rejected.", "src/components/admin/ui/fields.tsx#FileField"),
            _kit_element(234, Kind.CHECKBOX, "Keep as draft", "Toggles the sample draft checkbox.", "src/components/admin/ui/fields.tsx#CheckboxField", saves=Saves.ON_SCREEN_ONLY, options=["hint=Only admins can see drafts."]),
            _kit_element(235, Kind.SWITCH, "Show on the Student Portal", "Shows the sample public-visibility switch in its checked state.", "src/components/admin/ui/fields.tsx#SwitchField", saves=Saves.ON_SCREEN_ONLY, options=["checked=true"]),
            _kit_element(236, Kind.RADIO, "Visibility", "Shows the two sample visibility choices with descriptions.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["Public — Visible to visitors.", "Admin only — Visible to board officers.", "tabIndex=-1 on the group error target"], notes=["Public is selected initially.", "Rendered with src/components/admin/ui/fields.tsx#RadioGroupField."]),
            _kit_element(349, Kind.LOADING_STATE, "Custom form submit controls disabled while saving", "Marks the form actions as busy and disables a supplied submit control while a save is pending.", "src/components/admin/ui/form-actions.tsx#FormActions", options=["aria-busy=true", "disabled fieldset"], evidence=["tests/admin-kit-foundation.test.ts: disables custom submit controls while a form action is saving"]),
        ],
    )
)
_kit_root.children.extend(
    [
        Region(
            id="G-R8",
            title="Stat strips",
            does="Shows one-, two-, three-, and four-item summaries using the shared stat tiles.",
            source="src/components/admin/ui/core.tsx#StatStrip",
            children=[
                _kit_element(237, Kind.HEADING, "Stat strips", "Names the stat-strip examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(238, Kind.HEADING, "One item", "Names the one-item stat strip.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(239, Kind.TILE, "Projects: 12", "Shows the project count and the detail Current semester.", "src/components/admin/ui/core.tsx#StatStrip", saves=Saves.NAVIGATES, options=["href=/admin/projects"], notes=["One tile in the one-item strip.", "Uses GuardedLink when a page has registered unsaved changes."]),
                _kit_element(240, Kind.HEADING, "Two items", "Names the two-item stat strip.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(241, Kind.TILE, "Published: 8", "Shows the published count with a positive tone.", "src/components/admin/ui/core.tsx#StatStrip", options=["tone=positive"]),
                _kit_element(242, Kind.TILE, "Draft: 4", "Shows the draft count.", "src/components/admin/ui/core.tsx#StatStrip"),
                _kit_element(243, Kind.HEADING, "Three items", "Names the three-item stat strip.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(244, Kind.TILE, "Budget: ₱145k", "Shows the sample budget total.", "src/components/admin/ui/core.tsx#StatStrip"),
                _kit_element(245, Kind.TILE, "Review: 2", "Shows the review count with a warning tone.", "src/components/admin/ui/core.tsx#StatStrip", options=["tone=warning"]),
                _kit_element(246, Kind.TILE, "Overdue: 1", "Shows the overdue count with a danger tone.", "src/components/admin/ui/core.tsx#StatStrip", options=["tone=danger"]),
                _kit_element(247, Kind.HEADING, "Four items", "Names the four-item stat strip.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(248, Kind.TILE, "Projects: 12", "Shows the sample project count.", "src/components/admin/ui/core.tsx#StatStrip"),
                _kit_element(249, Kind.TILE, "Reports: 5", "Shows the sample report count.", "src/components/admin/ui/core.tsx#StatStrip"),
                _kit_element(250, Kind.TILE, "Drafts: 4", "Shows the sample draft count.", "src/components/admin/ui/core.tsx#StatStrip"),
                _kit_element(251, Kind.TILE, "Needs review: 2", "Shows the needs-review count with a warning tone.", "src/components/admin/ui/core.tsx#StatStrip", options=["tone=warning"]),
            ],
        ),
        Region(
            id="G-R9",
            title="Data tables",
            does="Shows the sample project rows as sortable desktop tables and responsive mobile cards.",
            source="src/components/admin/ui/data-table.tsx#DataTable",
            children=[
                _kit_element(252, Kind.HEADING, "Data table", "Names the table examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(253, Kind.TABLE, "Sample projects", "Shows twenty sample projects with a responsive mobile-card view.", "src/components/admin/ui/data-table.tsx#DataTable", notes=["The Project and Updated columns are sortable; the initial sort is Updated descending. Project names link to /admin/projects/{id} through GuardedLink when a page has registered unsaved changes."]),
                _kit_element(254, Kind.TABLE_COLUMN, "Project", "Shows the project name and links it to its project route.", "src/components/admin/ui/data-table.tsx#DataTable", options=["primary", "sortable"]),
                _kit_element(255, Kind.BUTTON, "Project ↕", "Sorts the sample table by project name.", "src/components/admin/ui/data-table.tsx#DataTable", saves=Saves.ON_SCREEN_ONLY, options=["sort direction toggles between ascending and descending"]),
                _kit_element(256, Kind.TABLE_COLUMN, "Status", "Shows each project's status badge.", "src/components/admin/ui/data-table.tsx#DataTable"),
                _kit_element(257, Kind.TABLE_COLUMN, "Budget", "Shows each project's peso amount aligned to the end.", "src/components/admin/ui/data-table.tsx#DataTable", options=["align=right"]),
                _kit_element(258, Kind.TABLE_COLUMN, "Updated", "Shows each project's last-updated date.", "src/components/admin/ui/data-table.tsx#DataTable", options=["sortable"]),
                _kit_element(259, Kind.BUTTON, "Updated ↓", "Sorts the sample table by its updated date.", "src/components/admin/ui/data-table.tsx#DataTable", saves=Saves.ON_SCREEN_ONLY, options=["initial direction=descending", "sort direction toggles between ascending and descending"]),
                _kit_element(260, Kind.LIST_ITEM, "Sample project row", "Shows one project row with its name, status, budget, and updated date.", "src/components/admin/ui/kit-showcase.tsx#showcaseRows", saves=Saves.NAVIGATES, notes=["Renders 20 hard-coded rows; the project name links to /admin/projects/{id}."]),
                _kit_element(261, Kind.CHIP, "Published / Ongoing / Proposed status badge", "Displays the row status as a status chip.", "src/components/admin/ui/core.tsx#StatusChip", options=["Published", "Ongoing", "Proposed"], notes=["The sample has 20 row statuses across its desktop and mobile render paths."]),
                _kit_element(262, Kind.TEXT, "Forced mobile preview", "Labels the compact sample table.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(263, Kind.TABLE, "Mobile sample projects", "Shows the first two sample projects in a forced compact preview.", "src/components/admin/ui/data-table.tsx#DataTable", notes=["The responsive card view uses the same four columns; project names link to /admin/projects/{id}."]),
                _kit_element(264, Kind.TABLE_COLUMN, "Project", "Shows the project name as the mobile card title.", "src/components/admin/ui/data-table.tsx#DataTable", options=["primary"]),
                _kit_element(265, Kind.TABLE_COLUMN, "Status", "Shows each sample project's status in the mobile card.", "src/components/admin/ui/data-table.tsx#DataTable"),
                _kit_element(266, Kind.TABLE_COLUMN, "Budget", "Shows each sample project's budget in the mobile card.", "src/components/admin/ui/data-table.tsx#DataTable"),
                _kit_element(267, Kind.TABLE_COLUMN, "Updated", "Shows each sample project's update date in the mobile card.", "src/components/admin/ui/data-table.tsx#DataTable"),
                _kit_element(268, Kind.LIST_ITEM, "Mobile sample project card", "Shows one of the first two sample projects as a linked mobile card.", "src/components/admin/ui/data-table.tsx#DataTable", saves=Saves.NAVIGATES, notes=["Renders 2 cards."]),
            ],
        ),
    ]
)

_kit_root.children.sort(
    key=lambda child: (0, int(child.id.rsplit("-", 1)[1]))
    if isinstance(child, Element)
    else (1, int(child.id.rsplit("R", 1)[1]))
)

_kit_filter_region = next(
    child for child in _kit_root.children if isinstance(child, Region) and child.id == "G-R10"
)
_kit_filter_dialog_index = next(
    index for index, child in enumerate(_kit_filter_region.children) if isinstance(child, Dialog)
)
_kit_filter_region.children[_kit_filter_dialog_index:_kit_filter_dialog_index] = [
    _kit_element(338, Kind.BUTTON, "Previous", "Shows a disabled previous-page control when page 1 is current.", "src/components/admin/ui/toolbar.tsx#PageControl", notes=["Disabled at the first page."]),
    _kit_element(339, Kind.BUTTON, "Next", "Shows a disabled next-page control when the last page is current.", "src/components/admin/ui/toolbar.tsx#PageControl", notes=["Disabled at pageCount."]),
]

_kit_table_region = next(
    child for child in _kit_root.children if isinstance(child, Region) and child.id == "G-R9"
)
_kit_table_region.children.extend(
    [
        _kit_element(340, Kind.EMPTY_STATE, "No results", "Shows the default empty-table message when a data table receives no rows.", "src/components/admin/ui/data-table.tsx#DataTable", notes=["The showcase tables each receive rows, so this branch is not shown initially."]),
        _kit_element(341, Kind.TEXT, "There is nothing to show yet.", "Explains the default empty-table state.", "src/components/admin/ui/data-table.tsx#DataTable"),
    ]
)

_kit_feedback_region = next(
    child for child in _kit_root.children if isinstance(child, Region) and child.id == "G-R12"
)
next(
    child for child in _kit_feedback_region.children if isinstance(child, Element) and child.id == "G-317"
).notes.append("Appears after Show toast is activated.")
next(
    child for child in _kit_feedback_region.children if isinstance(child, Element) and child.id == "G-318"
).notes.append("Appears after Trigger toast hook is activated.")


def _reset_new_element_statuses(node: Page | Region | Dialog | Element) -> None:
    if isinstance(node, Element):
        if node.kind is not Kind.FEATURE:
            node.status = Status()
        return
    for child in node.children:
        _reset_new_element_statuses(child)


def _annotate_kit_elements(nodes: list[Element | Region | Dialog]) -> None:
    for node in nodes:
        if isinstance(node, Element):
            if node.source.startswith("src/components/admin/ui/") or node.source == "app/(admin)/admin/ui-kit/page.tsx#AdminUIKitPage":
                node.status = Status(rev=Mark.DONE, fix=Mark.DONE, easy=Mark.DONE, ver=Mark.TODO)
                node.evidence = ["tests/e2e/admin-kit.spec.ts"]
                node.commit = ""
        elif isinstance(node, (Region, Dialog)):
            _annotate_kit_elements(node.children)


_annotate_kit_elements(_kit_root.children)
_reset_new_element_statuses(PAGE)

PAGE.children.extend(
    [
        Region(
            id="G-R20",
            title="Shared admin foundation styles",
            does="Keeps the 240px sidebar or 72px rail within the viewport, with a 56px brand row and fixed utilities. Only the navigation scrolls to reveal current and focused links.",
            source="styles/admin-foundation.css",
        ),
        Region(
            id="G-R21",
            title="Shared admin kit styles",
            does="Defines light and dark workspace surfaces, control borders and focus colors. Aligns navigation, menus, dialogs, tables and notifications across officer pages.",
            source="styles/admin-kit.css",
        ),
        Region(
            id="G-R22",
            title="Admin reference compatibility styles",
            does="Provides scoped compatibility styling for the admin shell and its existing component classes.",
            source="styles/reference-admin.css",
        ),
        Region(
            id="G-R23",
            title="Meetings page styles",
            does="Defines the responsive layout and visual presentation for the Meetings page.",
            source="styles/admin-page-meetings.css",
        ),
        Region(
            id="G-R24",
            title="Settings page styles",
            does="Defines the responsive layout and visual presentation for the Settings page.",
            source="styles/admin-page-settings.css",
        ),
        Region(
            id="G-R25",
            title="Admin contrast overrides",
            does="Raises text and control contrast within the admin shell without changing public styles.",
            source="styles/admin-contrast-overrides.css",
        ),
        Region(
            id="G-R26",
            title="Admin component styles",
            does="Defines the shared admin page headers, cards, buttons, fields, tables, and responsive controls.",
            source="styles/admin-ui.css",
        ),
        Region(
            id="G-R27",
            title="Messages page styles",
            does="Keeps status and date details together, wraps message text, and separates notes and reply previews with a divider.",
            source="styles/admin-page-messages.css",
        ),
    ]
)

PAGE.children.append(Element(id="G-901", kind=Kind.FEATURE, label="UnknownAdminPage", does="Routes unmatched admin addresses to the admin not-found screen after the existing access check; signed-out requests use the access gate.", source="app/(admin)/admin/[...slug]/page.tsx"))
