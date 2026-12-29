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
    "The old path trail is retired. The current top bar shows a parent link and title on nested pages. List pages show the title alone.",
    _BREADCRUMB,
    saves=Saves.NAVIGATES,
    evidence=["src/components/admin/admin-shell.tsx#TopBarTitle"],
)
_page_title = _element(Kind.HEADING, "Page title", "Shows the current page name as the single top-bar heading. Nested pages show the parent first.", "src/components/admin/admin-shell.tsx#TopBarTitle", evidence=["src/components/admin/ui/page-title.tsx#usePageTitle"])
_page_parent = _element(Kind.LINK, "Back to {parent}", "Use the parent name or back arrow to return to the parent page. Top-level pages have no parent link.", "src/components/admin/admin-shell.tsx#TopBarTitle", saves=Saves.NAVIGATES)
_help_button = _element(Kind.BUTTON, "Account menu", "Open the menu at your initial for help. Look for question marks beside fields.", _SHELL)
_help_tour = _element(Kind.MENU_ITEM, "Take a tour", "Starts the current page tour where offered.", _SHELL)
_help_purpose = _element(Kind.TEXT, "Page help", "The former page-purpose dialog is retired. Use the tour and field help.", _SHELL)
_help_tours_toggle = _element(Kind.TEXT, "Tour controls", "There is no tours switch in this menu. Use Close or Done in the tour.", _SHELL)
_test_chip = _element(Kind.CHIP, "Test mode", "Marks sandbox writes with the first account-menu row; the top bar carries no Test mode text.", _SHELL, options=["Changes stay on this computer and don't reach the public site."])
_term = _element(Kind.LINK, "Term", "Only a super admin can follow the term to Settings → Terms. Others see the term as text. Recheck it after a rollover.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/settings?tab=terms"])
_theme = _element(
    Kind.MENU_ITEM,
    "Switch to {next} theme",
    "Toggles the resolved theme; the accessible name describes the next theme.",
    _SHELL,
    options=["Switch to light theme", "Switch to dark theme"],
)
_account_trigger = _element(
    Kind.BUTTON,
    "Account menu",
    "Check your name or email at your initial before working. Focus starts on the first visible action, and arrow keys move between visible actions.",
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
    options=["aria-label=More navigation", "Events", "Event attendance", "Payments", "Clearance", "Meetings", "Officers", "Messages", "Approvals", "Student roster", "Settings", "Trash", "View public site", "Sign out"],
)

_more_close = _element(Kind.ICON_BUTTON, "Close", "Closes the More navigation sheet.", _SHELL, options=["type=button"])
_more_messages = _element(Kind.LINK, "Messages", "Opens /admin/messages and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/messages"])
_more_meetings = _element(Kind.LINK, "Meetings", "Opens /admin/meetings and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/meetings"])
_sidebar_roster = _element(Kind.LINK, "Student roster", "Opens /admin/roster. Shown to council admins and officers with Clearance.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/roster"])
_more_officers = _element(Kind.LINK, "Officers", "Opens /admin/officers and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/officers"])
_more_settings = _element(Kind.LINK, "Settings", "Opens /admin/settings and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/admin/settings"])
_more_public = _element(Kind.LINK, "View public site", "Opens the Student Portal and closes the sheet after navigation is accepted.", _SHELL, saves=Saves.NAVIGATES, options=["/"])
_more_signout = _element(Kind.BUTTON, "Sign out", "Uses the same offline attendance safeguards as the account menu before submitting sign-out.", _SHELL, saves=Saves.NAVIGATES, options=["app/(site)/(public)/access/actions.ts#logout"])
_account_signed_in = _element(Kind.TEXT, "Signed in", "Shows the account email when available.", _SHELL)
_account_public = _element(Kind.LINK, "View public site", "Opens the Student Portal.", _SHELL, saves=Saves.NAVIGATES, options=["/"])
_account_signout = _element(Kind.BUTTON, "Sign out", "Cancel discard prompts. Sync scans and reconcile Needs review on every phone first. Sign-out can end other sessions. If only this browser signs out, secure the device. Sign in again and sign out again, or ask a council admin for help.", _SHELL, saves=Saves.NAVIGATES, options=["app/(site)/(public)/access/actions.ts#logout"])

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
_login_close = _element(Kind.BUTTON, "Close", "Closes the public-header administrator sign-in dialog.", _LOGIN_DIALOG)
_login_eyebrow = _element(Kind.NOTICE, "You’re signed out of this browser. Other sessions may still be active. Sign in again, then sign out again to end those sessions, or contact a council admin for help.", "A partial sign-out clears this browser’s session. Keep other devices secure until you can confirm sign-out.", _ACCESS_ENTRY)
_login_heading = _element(Kind.HEADING, "Admin sign in", "Names the public-header sign-in dialog.", _LOGIN_DIALOG)
_login_description = _element(Kind.FEATURE, "AdminLoginDialogHost", "Use your assigned account. The header and mobile menu share one dialog.", _LOGIN_DIALOG)
_dialog_username = _element(
    Kind.INPUT_TEXT,
    "Email or username",
    "Use your assigned email or username, up to 254 characters.",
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
    "Show reveals the password. Hide conceals it. The accessible names are Show password and Hide password.",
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
        "If they’re correct, try again later.",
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
_login_note = _element(Kind.TEXT, "Need account access? Contact your SSC administrator.", "Ask the primary admin privately for access.", _LOGIN_DIALOG)

_access_heading = _element(Kind.HEADING, "Admin sign in", "Page heading on /access.", _ACCESS_ENTRY)
_access_description = _element(Kind.TEXT, "Opening sign in…", "With JavaScript, /access opens the homepage dialog.", "src/components/public/login-route-bridge.tsx")
_access_username = _element(
    Kind.INPUT_TEXT,
    "Email or username",
    "Enter your assigned email or username. The label stays the same. Email configuration affects validation hints.",
    _ACCESS_ENTRY,
    options=["type=text", "inputMode=email", "autoComplete=username", "autoCapitalize=none", "spellCheck=false", "required", "maxLength=254"],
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
    "Forgot your password? Contact your SSC administrator.",
    "Ask the primary admin privately for a new setup link.",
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
        "If they’re correct, try again later.",
    ],
    notes=["Appears after the help note so the submit button remains directly followed by that note."],
    evidence=["tests/e2e/admin-login-email.spec.ts#wrong credentials receive a generic error"],
)
_access_submit = _element(
    Kind.BUTTON,
    "Sign in",
    "Signing in… means the request is pending. Wait for the result.",
    _ACCESS_ENTRY,
    saves=Saves.NAVIGATES,
    options=["Sign in", "Signing in…", "pending spinner", "disabled while pending", "aria-busy=true while pending"],
    evidence=[],
)

_loading = _element(
    Kind.LOADING_STATE,
    "Loading page",
    "Wait for the requested page before acting.",
    "src/components/public/route-pending-overlay.tsx#RouteLoadingFallback",
    options=["role=status"],
)
_error_label = _element(Kind.BUTTON, "Reload this page", "Reload may discard unsaved edits. Preserve drafts privately first.", "app/(admin)/admin/error.tsx#AdminError")
_error_heading = _element(Kind.HEADING, "This page couldn’t load", "Error-state heading.", "app/(admin)/admin/error.tsx#AdminError")
_error_copy = _element(Kind.TEXT, "Reloading may discard unsaved changes.", "Error-state explanation.", "app/(admin)/admin/error.tsx#AdminError")
_retry = _element(Kind.BUTTON, "Try again", "Calls the route reset handler.", "app/(admin)/admin/error.tsx#AdminError")
_back_dashboard = _element(Kind.LINK, "Back to dashboard", "Opens /admin from other sections. On Dashboard use Go to the public board.", "app/(admin)/admin/error.tsx#AdminError", saves=Saves.NAVIGATES, options=["/admin"])
_support_code = _element(Kind.TEXT, "Support code: {supportCode}", "Appears only when the error has a digest.", "app/(admin)/admin/error.tsx#AdminError")
_admin_not_found_label = _element(Kind.TEXT, "Page not found", "Admin not-found state label.", "app/(admin)/admin/not-found.tsx#AdminNotFound")
_admin_not_found_heading = _element(Kind.HEADING, "This admin page isn’t here", "Admin not-found heading.", "app/(admin)/admin/not-found.tsx#AdminNotFound")
_admin_not_found_copy = _element(Kind.TEXT, "Page not found", "Use the menu after returning to Dashboard. If a section is missing, ask the primary admin to check access.", "app/(admin)/admin/not-found.tsx#AdminNotFound")
_admin_not_found_home = _element(Kind.LINK, "Go to Dashboard", "Opens /admin from the admin not-found state.", "app/(admin)/admin/not-found.tsx#AdminNotFound", saves=Saves.NAVIGATES, options=["/admin"])
_not_found_code = _element(Kind.TEXT, "404", "Not-found page eyebrow.", "app/not-found.tsx#NotFound")
_not_found_heading = _element(Kind.HEADING, "That page is not published.", "Public-site not-found page heading for unmatched public routes.", "app/not-found.tsx#NotFound", notes=["Unknown admin project-edit slugs use the admin route-segment not-found page instead."])
_not_found_copy = _element(Kind.TEXT, "The link may be outdated, or the publication was archived. Start from the Student Portal or browse all projects and events.", "Shared not-found page explanation.", "app/not-found.tsx#NotFound")
_not_found_home = _element(Kind.LINK, "Back to home", "Opens /.", "app/not-found.tsx#NotFound", saves=Saves.NAVIGATES, options=["/"])
_not_found_projects = _element(Kind.LINK, "All projects", "Opens /projects.", "app/not-found.tsx#NotFound", saves=Saves.NAVIGATES, options=["/projects"])
_not_found_events = _element(Kind.LINK, "All events", "Opens /events.", "app/not-found.tsx#NotFound", saves=Saves.NAVIGATES, options=["/events"])


_g_features = [
    _feature("G-01", "Sign-in page `/access`", _ACCESS_ENTRY, (Mark.DONE, Mark.TODO, Mark.TODO, Mark.TODO), 'Earlier review (2deed40) flagged the mobile header. The standalone form offers password help.'),
    _feature("G-02", '"Admin login" pop-up on the public header', _LOGIN_DIALOG, (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), 'Email or username accepts up to 254 characters.'),
    _feature("G-03", "Sign-in security (email, lockout, session expiry, sign out)", _LOGIN_ACTION, (Mark.DONE, Mark.DONE, Mark.NA, Mark.DONE), "2deed40. Per-process limits need a shared store before multi-server deployment."),
    _feature("G-04", "Page layout scrolls normally, nothing clipped", _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "At phone and tablet widths, the page content scrolls in its own area that ends above the navigation; desktop keeps document scrolling.", ["tests/e2e/admin-shell-kit.spec.ts:the mobile page scroll area ends above navigation at every phone and tablet width"]),
    _feature("G-05", 'Top bar and account menu', _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.PARTIAL), "The account menu shows the identity supplied by the verified admin layout.", ["tests/e2e/admin-shell.spec.ts"]),
    _feature("G-06", "Sidebar navigation (desktop)", _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), 'View public site is available in the sidebar. At 1024–1279px the 72px icon rail has accessible labels and a saved expand preference. The 44px kit IconButton sits at the sidebar bottom; its Collapse/Expand tooltip opens beside the rail. If storage rejects a write, the selected rail state still updates for this session.', ["tests/e2e/admin-shell-kit.spec.ts:the laptop rail toggle stays at the sidebar bottom with a 44px tooltip target", "tests/e2e/admin-shell-kit.spec.ts:the rail keeps the selected state when local storage rejects a write"]),
    _feature("G-07", "Mobile navigation (bottom bar + More)", _SHELL, (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "One bottom navigation system remains below 1024px; More contains the secondary routes and shell actions. The content scroll area ends above the navigation so it does not cover the page. If the viewport expands to desktop while More is open, the sheet closes and focus moves to the page content.", ["tests/e2e/admin-shell-kit.spec.ts:More navigation closes and moves focus when the desktop layout opens", "tests/e2e/admin-shell-kit.spec.ts:mobile shell shows the five labelled tabs and the exact test-mode notice", "tests/e2e/admin-shell-kit.spec.ts:the mobile page scroll area ends above navigation at every phone and tablet width"]),
    _feature("G-08", "Test-mode notice", "src/components/admin/admin-shell.tsx#AccountMenu", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), 'The top bar carries no "Test mode" text. The exact "Test mode" wording plus the explanation line is the first row of the account menu, with an avatar dot, in both themes.', ["tests/e2e/admin-shell-kit.spec.ts:no test-mode text in the top bar"]),
    _feature("G-09", "Test mode", "src/components/admin/admin-shell.tsx#AccountMenu", (Mark.DONE, Mark.TODO, Mark.TODO, Mark.TODO), "A button label alone cannot establish live access."),
    _feature("G-10", "Page titles: one title per page, no repeated hero banner", "app/(admin)/admin/page.tsx#AdminDashboardPage", (Mark.DONE, Mark.TODO, Mark.TODO, Mark.TODO), "Check for a single title on the dashboard, projects and settings pages."),
    _feature("G-11", "Admin dark mode", "src/components/public/theme-provider.tsx#PublicThemeProvider", (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), "Shell done. Page bodies are partly light-only; editor cards have poor contrast in dark.", ["tests/e2e/admin-kit.spec.ts"]),
    _feature("G-12", "Loading screen", "app/(admin)/admin/loading.tsx#AdminLoading", (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), "5471eec recorded the earlier skeleton. The route now uses the shared loader.", ["app/(admin)/admin/loading.tsx", "tests/navigation-premium.test.ts"]),
    _feature("G-13", "Error screen", "app/(admin)/admin/error.tsx#AdminError", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "Use Try again first. Keep any support code. Reload this page may discard edits.", ["app/(admin)/admin/error.tsx"]),
    _feature("G-14", '"Page not found" inside the admin', "app/(admin)/admin/not-found.tsx#AdminNotFound", (Mark.DONE, Mark.PARTIAL, Mark.TODO, Mark.TODO), "Choose Go to Dashboard after an old link fails. Restricted links may also return you there.", ["app/(admin)/admin/not-found.tsx", "https://nextjs.org/docs/app/api-reference/functions/not-found"]),
    _feature("G-15", "Shared UI parts (buttons, fields, tables, tabs, dialogs, toasts)", "src/components/admin/ui/index.tsx", (Mark.DONE, Mark.DONE, Mark.DONE, Mark.TODO), "Shared components, responsive states, dark tokens, field errors, dialog focus, and mobile table cards are implemented in src/components/admin/ui.", ["tests/e2e/admin-kit.spec.ts"]),
    _feature("G-16", "Saving really works (data layer)", "src/domain/repository.ts", (Mark.DONE, Mark.TODO, Mark.NA, Mark.TODO), "For a lost reply keep the original tab open and check the saved item in its original term. If only refresh failed, refresh once without repeating the write."),
    _feature("G-17", "Unsaved-changes warning", "src/components/admin/ui/guarded-link.tsx#useUnsavedChangesGuard", (Mark.DONE, Mark.PARTIAL, Mark.PARTIAL, Mark.TODO), "Guarded links warn for registered changes. Save before leaving. A warning cannot recover lost text.", ["tests/e2e/admin-kit.spec.ts#unsaved navigation offers Stay and Leave and navigates only after Leave", "https://nextjs.org/docs/app/api-reference/components/link#onnavigate"]),
    _feature("G-18", "Search engines kept out of admin pages", "app/robots.ts#robots", (Mark.DONE, Mark.DONE, Mark.NA, Mark.DONE), "noindex headers (2deed40)."),
    _feature("G-19", "Help for first-time officers", "app/(admin)/admin/page.tsx#AdminDashboardPage", (Mark.TODO, Mark.TODO, Mark.TODO, Mark.TODO), 'Choose Take a tour from your account menu where offered.'),
]


PAGE = Page(
    id="G",
    title="Everywhere",
    route="Everywhere",
    file="app/(admin)/admin/layout.tsx",
    purpose="Sign in and find the sections assigned to you.",
    notes=[
        "Dashboard is included. Events, Event attendance, Payments and Finances are separate permissions. A visible link does not guarantee access.",
        "Only primary admins manage Terms, Officer accounts, Email, Approvals and Trash. Check roster and clearance access separately. The public semester selector cannot change the term on an admin form.",
    ],
    children=[
        Region(
            id="G-R1",
            title="Shared admin shell",
            does="Use the sidebar or More on phones. Check the page title, term and account before making changes.",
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
            does="Lists permitted sections on phones. Approvals and Trash require a primary admin. When the desktop layout opens, the sheet closes and focus returns to the page content.",
            source=_SHELL,
            children=[_more_close, _more_meetings, _more_officers, _more_messages, _more_settings, _more_public, _more_signout],
        ),
        Dialog(
            id="G-D2",
            title="Account",
            kind="menu",
            opened_by=_account_trigger.id,
            does="Check your identity and Test mode here. Change theme, View public site, Take a tour where available or Sign out.",
            source=_SHELL,
            children=[_account_signed_in, _account_public, _account_signout],
        ),
        Dialog(
            id="G-D9",
            title="Help in the account menu",
            kind="menu",
            opened_by=_help_button.id,
            does="Find Take a tour here on supported pages.",
            source=_SHELL,
            children=[_help_tour, _help_purpose, _help_tours_toggle],
        ),
        Dialog(
            id="G-D10",
            title="What this page is for (retired)",
            kind="dialog",
            opened_by=_help_purpose.id,
            does="This former dialog has no current trigger. Use Take a tour.",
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
            title="Admin sign in",
            kind="dialog",
            opened_by=_public_login_trigger.id,
            does="Enter Email or username and Password, then choose Sign in. Use Close to return to the public page.",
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
                "With an active session, /access goes to the dashboard. Otherwise JavaScript opens the same Admin sign in dialog via /?login=admin, preserving the term and any partial sign-out warning.",
                "Without JavaScript use the standalone form. The Show and Hide controls need JavaScript. Wait as directed after too many attempts.",
            ],
        ),
        Region(
            id="G-R4",
            title="Admin loading, error, and not-found states",
            does="Describes the route-level loader and retryable errors, plus admin and public not-found screens.",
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
        "G-05": ("G-R1", "Shows the page title and term. Open your account menu for the theme and public site."),
        "G-06": ("G-R1", "Provides the desktop sidebar links to admin pages."),
        "G-07": ("G-R1", "Provides the mobile bottom navigation and More menu."),
        "G-08": ("G-R1", "Displays the test-mode notice explaining that preview actions do not reach the live site."),
        "G-09": ("G-R1", "Check Test mode in the account menu before working."),
        "G-10": ("G-R1", "Shows one page title on each admin page without repeating the hero banner."),
        "G-11": ("G-R1", "Applies the selected dark appearance across the admin interface."),
        "G-12": ("G-R4", "Shows the shared loading indicator while an admin page is loading."),
        "G-13": ("G-R4", "Shows an admin error screen with retry and dashboard navigation."),
        "G-14": ("G-R4", "Shows the page-not-found fallback for unavailable routes."),
        "G-15": ("G-R1", "Uses shared admin buttons, fields, tables, tabs, dialogs, and toasts."),
        "G-16": ("G-R1", "Check the result of each save in the relevant section. Test mode cannot establish a live save."),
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
                does="Names the development showcase in the top bar.",
                source="src/components/admin/ui/page-title.tsx",
            ),
            Element(
                id="G-202",
                kind=Kind.TEXT,
                label="Preview the shared admin controls, forms, tables, and feedback states.",
                does="This describes the development showcase. It opens with the toolbar, without a separate introduction.",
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
            does="Previews button variants, sizes, loading and disabled states. The card rows below describe the former example.",
            source="src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent",
            children=[
                _kit_element(203, Kind.HEADING, "Buttons", "Names the button examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(204, Kind.BUTTON, "Primary", "Shows a primary button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=primary", "size=md"]),
                _kit_element(205, Kind.BUTTON, "Secondary", "Shows a secondary button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=secondary", "size=md"]),
                _kit_element(206, Kind.BUTTON, "Ghost", "Shows a ghost button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=ghost", "size=md"]),
                _kit_element(207, Kind.BUTTON, "Danger", "Shows a danger button.", "src/components/admin/ui/buttons.tsx#Button", options=["variant=danger", "size=md"]),
                _kit_element(208, Kind.BUTTON, "Small", "Shows the small button size.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["size=sm"]),
                _kit_element(209, Kind.BUTTON, "With icon", "Shows a button with a decorative plus icon.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["icon=＋"]),
                _kit_element(210, Kind.BUTTON, "Saving…", "Shows the loading button state.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["loading=true", "disabled=true", "aria-busy=true"]),
                _kit_element(211, Kind.BUTTON, "Disabled", "Shows a disabled button.", "src/components/admin/ui/buttons.tsx#Button", options=["disabled=true"]),
                _kit_element(212, Kind.LINK, "Button link", "Navigates to the admin dashboard and asks before leaving a dirty page.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.NAVIGATES, options=["href=/admin", "variant=secondary"], notes=["Uses GuardedLink; clicking while a page has unsaved changes opens the Stay/Leave dialog."]),
                _kit_element(213, Kind.ICON_BUTTON, "More actions", "Shows an icon-only button with an accessible label.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["aria-label=More actions", "icon=⋯", "type=button"]),
                _kit_element(342, Kind.HEADING, "Card", "Former heading. The current showcase uses a list surface for the paged table.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(343, Kind.SECTION, "Card title", "The former bordered card example had a title, description, action and body. It is absent from the current showcase.", "src/components/admin/ui/core.tsx#Card"),
            ],
        ),
    ]
)
_kit_root.children.append(
    Region(
        id="G-R10",
        title="Filters and pagination",
        does="Search and Status narrow 80 sample projects. Updated after shows a filter without changing the matches. Previous and Next move through 25 per page. The chip and numbered-link rows describe the former toolbar.",
        source="src/components/admin/ui/toolbar.tsx#Toolbar",
        children=[
            _kit_element(269, Kind.HEADING, "Filters and pagination", "The former heading is absent. Look for the toolbar above Showcase projects and the page controls below it.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(270, Kind.BUTTON, "All filter chip", "The former All chip showed every status.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.NONE, options=["aria-pressed", "value=all"], notes=["Former chip. In Filter, select Published, Ongoing or Proposed under Status. Clear all status checkboxes to include every status."]),
            _kit_element(271, Kind.BUTTON, "Published filter chip", "The former chip filtered to Published. Use the Published checkbox now.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.NONE, options=["aria-pressed", "value=published"], notes=["Former chip. In Filter, select Published, Ongoing or Proposed under Status. Clear all status checkboxes to include every status."]),
            _kit_element(272, Kind.BUTTON, "Draft filter chip", "Draft is absent from the current Status choices.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.NONE, options=["aria-pressed", "value=draft"], notes=["Former chip. In Filter, select Published, Ongoing or Proposed under Status. Clear all status checkboxes to include every status."]),
            _kit_element(273, Kind.INPUT_SEARCH, "Search projects", "Searches the paged list and tall table by project name. The separate Data table keeps its sample rows.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["placeholder=Search projects"]),
            _kit_element(274, Kind.BUTTON, "Clear search", "Delete the text in Search projects to clear only the search.", "src/components/admin/ui/page-toolbar.tsx#PageToolbar", saves=Saves.ON_SCREEN_ONLY, notes=["The current toolbar uses a search input. A browser may supply a clear control."]),
            _kit_element(275, Kind.BUTTON, "Filter", "Opens a popover on wider screens or a dialog on phones. Choose Done to close.", "src/components/admin/ui/filter-menu.tsx#FilterMenu", saves=Saves.ON_SCREEN_ONLY, notes=["The badge appears once a filter group is active."]),
            _kit_element(276, Kind.CHIP, "Active filter count", "Counts active groups beside Filter. Multiple status selections count as one group.", "src/components/admin/ui/filter-menu.tsx#FilterMenu", notes=["Hidden until a filter group differs from its default."]),
            _kit_element(277, Kind.BUTTON, "Add project", "Opens the Add project example. Save project only closes the dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(278, Kind.NOTICE, "Project count", "The header starts at 80 projects and counts matches. Page numbers appear below the table without an item range.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(279, Kind.BUTTON, "Previous", "Moves back one page in the demo without changing the address.", "src/components/admin/ui/pagination-bar.tsx#PaginationBar", saves=Saves.ON_SCREEN_ONLY, options=["aria-label=Go to previous page"]),
            _kit_element(280, Kind.LINK, "1", "Former page-one link. Use Previous to return to the first page.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NONE, options=["aria-label=Page 1", "href=?page=1"]),
            _kit_element(281, Kind.TEXT, "2", "Former page-two marker. The current bar shows Page n of m.", "src/components/admin/ui/toolbar.tsx#Pagination", options=["aria-current=page"]),
            _kit_element(282, Kind.LINK, "3", "Former page-three link. Use Next to advance from page two.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NONE, options=["aria-label=Page 3", "href=?page=3"]),
            _kit_element(283, Kind.LINK, "4", "Former page-four link. The unfiltered example ends on page four.", "src/components/admin/ui/toolbar.tsx#Pagination", saves=Saves.NONE, options=["aria-label=Page 4", "href=?page=4"]),
            _kit_element(284, Kind.BUTTON, "Next", "Moves forward one page in the demo without changing the address.", "src/components/admin/ui/pagination-bar.tsx#PaginationBar", saves=Saves.ON_SCREEN_ONLY, options=["aria-label=Go to next page"]),
            Dialog(
                id="G-D4",
                title="Filter",
                kind="dialog",
                opened_by="G-275",
                does="On phones, open Filter to choose Status and Updated after. Only Status narrows the demo list. Choose Done to close. Search stays in the toolbar.",
                source="src/components/admin/ui/filter-menu.tsx#FilterMenu",
                children=[
                    _kit_element(285, Kind.ICON_BUTTON, "Close", "Closes the phone Filter dialog. Done closes the panel at any width.", "src/components/admin/ui/dialogs.tsx#Dialog"),
                    _kit_element(286, Kind.TEXT, "Refine the results shown below.", "Former sheet description. The current Filter panel groups Status and Updated after.", "src/components/admin/ui/toolbar.tsx#Toolbar"),
                    _kit_element(287, Kind.SELECT, "Project category", "Former category selector. The current example offers Status and Updated after. The listed categories belong to the old example.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.NONE, options=["All categories", "Community service"]),
                    _kit_element(289, Kind.BUTTON, "All filter chip", "Former sheet chip. Leave Status unchecked for all projects.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.NONE, options=["aria-pressed", "value=all"]),
                    _kit_element(290, Kind.BUTTON, "Published filter chip", "Former sheet chip. Use the Published checkbox in Filter.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.NONE, options=["aria-pressed", "value=published"]),
                    _kit_element(291, Kind.BUTTON, "Draft filter chip", "Former sheet chip. Draft is absent from the current choices.", "src/components/admin/ui/toolbar.tsx#FilterChips", saves=Saves.NONE, options=["aria-pressed", "value=draft"]),
                    _kit_element(292, Kind.BUTTON, "Reset", "Clears Status and Updated after, keeping the search. Clear all on the toolbar also clears the search.", "src/components/admin/ui/filter-menu.tsx#FilterMenu", saves=Saves.ON_SCREEN_ONLY),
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
                _kit_element(305, Kind.HEADING, "Shared states", "Names the feedback-state examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(306, Kind.BUTTON, "Show toast", "Shows the sample save notification.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["message=Saved"]),
                _kit_element(307, Kind.BUTTON, "Trigger toast hook", "Shows a toast with the message Kit notification.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
                _kit_element(308, Kind.CHIP, "Published", "Shows the positive Published status chip.", "src/components/admin/ui/core.tsx#StatusChip", options=["tone=positive"]),
                _kit_element(309, Kind.EMPTY_STATE, "No matching projects", "Demonstrates an empty project search.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(310, Kind.TEXT, "Try changing the filters or search terms.", "Suggests how to leave the empty state.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(311, Kind.BUTTON, "Clear filters", "This example button has no click handler. Use Reset filters in the No matches example to clear the demo filters.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(312, Kind.LOADING_STATE, "Loading project summary", "Shows an accessible loading skeleton.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["role=status", "aria-label=Loading project summary"]),
                _kit_element(313, Kind.ERROR_MESSAGE, "There is a problem", "Shows an assertive summary for the invalid Contact email and Visibility fields.", "src/components/admin/ui/core.tsx#ErrorSummary", options=["role=alert"]),
                _kit_element(314, Kind.LINK, "Contact email", "Moves to the invalid Contact email field.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.NAVIGATES, options=["href=#kit-error-email"]),
                _kit_element(345, Kind.LINK, "Visibility", "Moves focus to the invalid Visibility radio group.", "src/components/admin/ui/core.tsx#ErrorSummary", saves=Saves.NAVIGATES, options=["href=#kit-radio"]),
                _kit_element(315, Kind.ERROR_MESSAGE, "Enter a valid email address.", "Shows the email validation message in the error summary.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(316, Kind.NOTICE, "Notifications", "Groups notifications. Each message announces itself politely, except danger alerts, which interrupt.", "src/components/admin/ui/toast.tsx#ToastProvider", options=["role=region", "position=bottom-right at 640px and wider", "position=bottom-center below 640px"], evidence=["tests/e2e/admin-kit.spec.ts: tablet toast and dirty form actions stay above the fixed navigation"], notes=["At 640–1023px, the bottom-right toast is offset above the fixed bottom navigation."]),
                _kit_element(317, Kind.TOAST, "Saved", "Shows a timed example notification. No project was saved.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["role=status", "aria-live=polite", "default duration=5000ms"], notes=["In dark theme, uses the raised admin surface with ink text."]),
                _kit_element(318, Kind.TOAST, "Kit notification", "Announces the sample hook notification and dismisses it after its timeout.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["role=status", "aria-live=polite", "default duration=5000ms"], notes=["In dark theme, uses the raised admin surface with ink text."]),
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
                _kit_element(323, Kind.BUTTON, "Mark dirty", "Turns on the leave warning. Choose Mark saved to clear it without saving data.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["Mark saved", "Mark dirty"]),
                _kit_element(324, Kind.LINK, "Leave this page", "Navigates to the sample destination after confirmation when the form is dirty.", "src/components/admin/ui/guarded-link.tsx#GuardedLink", saves=Saves.NAVIGATES, options=["href=/admin/ui-kit?destination=example"], notes=["Choose Mark dirty first. Check the warning on the sample link, shell links, Button link, Data table links and browser navigation. The sample page buttons update only the list."]),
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
                        _kit_element(329, Kind.ICON_BUTTON, "Close", "Closes the navigation warning.", "src/components/admin/ui/dialogs.tsx#Dialog", saves=Saves.ON_SCREEN_ONLY),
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
                        _kit_element(334, Kind.ICON_BUTTON, "Close", "Closes the discard confirmation.", "src/components/admin/ui/dialogs.tsx#Dialog", saves=Saves.ON_SCREEN_ONLY, options=["type=button"]),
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
        does="Open dialog demonstrates Add project. The sheet rows document a retired example.",
        source="src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent",
        children=[
            _kit_element(293, Kind.HEADING, "Dialog", "Names the example dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(294, Kind.BUTTON, "Open dialog", "Opens the example dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
            Dialog(
                id="G-D5",
                title="Add project",
                kind="dialog",
                opened_by="G-294",
                does="The example has Close, Cancel and Save project. All three dismiss the dialog.",
                children=[
                    _kit_element(295, Kind.TEXT, "The native dialog keeps keyboard focus inside while it is open.", "Describes the example dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(296, Kind.ICON_BUTTON, "Close", "Closes the example dialog and returns focus to its trigger.", "src/components/admin/ui/dialogs.tsx#Dialog", saves=Saves.ON_SCREEN_ONLY, options=["type=button"]),
                    _kit_element(297, Kind.TEXT, "This dialog restores focus to its trigger after closing.", "Explains the dialog's focus restoration behavior.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(346, Kind.TEXT, "More dialog details", "The former expandable summary is absent. The example now explains focus restoration.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(298, Kind.BUTTON, "Save project", "Save project and Cancel both close this example without creating a project. The former Done button is absent.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY),
                ],
                source="src/components/admin/ui/dialogs.tsx#Dialog",
                notes=["Escape and backdrop clicks close the modal; focus returns to the trigger when it closes."],
            ),
            _kit_element(299, Kind.HEADING, "Sheet", "Former sheet example, absent from the current showcase.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(300, Kind.BUTTON, "Open sheet", "Retired trigger. On phones, use Filter to try a dialog.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.NONE),
            Dialog(
                id="G-D6",
                title="Example sheet",
                kind="sheet",
                opened_by="G-300",
                does="This former sheet had a close control, explanatory copy and Apply. It is no longer mounted.",
                children=[
                    _kit_element(301, Kind.TEXT, "A mobile-friendly panel for secondary controls.", "Described the former sheet.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(302, Kind.ICON_BUTTON, "Close dialog", "Closed the former sheet and returned focus to its trigger.", "src/components/admin/ui/dialogs.tsx#Sheet", saves=Saves.NONE),
                    _kit_element(303, Kind.TEXT, "Sheets retain a close control and a sticky action area.", "Described the former sheet’s close control and action area.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                    _kit_element(304, Kind.BUTTON, "Apply", "Closed the former sheet. The current Filter panel uses Done.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.NONE),
                ],
                source="src/components/admin/ui/dialogs.tsx#Sheet",
                notes=["Historical behavior included Escape, backdrop dismissal, focus restoration and automatic closure above 639px."],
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
            _kit_element(215, Kind.INPUT_TEXT, "Project title", "Edits a required project title.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["required", "placeholder=Enter a project title", "maxLength=80"], notes=["Initially empty."]),
            _kit_element(216, Kind.INPUT_TEXT, "Filled title", "Edits a project title with a sample value.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["defaultValue=Campus reading corners", "maxLength=80"]),
            _kit_element(217, Kind.INPUT_EMAIL, "Contact email", "Edits an email field containing an invalid sample value.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["defaultValue=not-an-email", "error=Enter a valid email address."]),
            _kit_element(218, Kind.ERROR_MESSAGE, "Enter a valid email address.", "Shows the email field's supplied error message.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(219, Kind.INPUT_TEXT, "Disabled field", "Shows a read-only sample value in a disabled text field.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["defaultValue=Read only value", "disabled=true"]),
            _kit_element(220, Kind.TEXTAREA, "Project summary", "Edits a sample project summary with helper text and a live character counter.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["hint=Share a short public description.", "maxLength=180"], notes=["defaultValue=A quiet place to read between classes."]),
            _kit_element(221, Kind.TEXTAREA, "Internal note", "Edits an internal note with an error state.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["error=Add a note before saving."]),
            _kit_element(222, Kind.ERROR_MESSAGE, "Add a note before saving.", "Shows the internal-note field's supplied error message.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(223, Kind.TEXT, "Character counters", "Appear at 80% of the limit. Type 64 characters in a title or 144 in Project summary to see the counter.", "src/components/admin/ui/fields.tsx#CopyAndCounter", notes=["Rendered for both 80-character title fields and the 180-character project summary."]),
            _kit_element(224, Kind.SELECT, "Academic term", "Chooses one of the sample academic terms.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["2026–2027 First Semester", "2026–2027 Second Semester"], notes=["The first semester is selected initially.", "Rendered with src/components/admin/ui/fields.tsx#SelectField."]),
            _kit_element(225, Kind.SELECT, "Status with error", "Chooses a sample status while showing an error.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["Choose status", "Published"], notes=["The placeholder option is selected initially.", "Rendered with src/components/admin/ui/fields.tsx#SelectField."]),
            _kit_element(226, Kind.ERROR_MESSAGE, "Choose a status.", "Shows the status select's supplied error message.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
            _kit_element(227, Kind.INPUT_NUMBER, "Participant count", "Edits a non-negative participant count.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["min=0", "placeholder=0"]),
            _kit_element(228, Kind.INPUT_NUMBER, "Budget", "Edits a peso amount and converts the displayed decimal amount to whole cents.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["valueCents=8450000", "step=0.01"], notes=["The initial displayed amount is ₱84,500.00; the example tracks whole cents. Controlled values refresh while idle and the displayed value is copied into the draft when editing starts."]),
            _kit_element(348, Kind.BUTTON, "Set budget to ₱75,000.00", "Updates the controlled money field value while it is idle.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, evidence=["tests/e2e/admin-kit.spec.ts: controlled money fields keep an updated cents value on focus"], notes=["The control demonstrates an external value update; its browser test could not complete after the sandbox health endpoint returned HTTP 500."]),
            _kit_element(229, Kind.INPUT_DATE, "Review date", "Edits a sample review date.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["defaultValue=2026-10-15"]),
            _kit_element(230, Kind.INPUT_FILE, "Supporting document", "Selects a PDF or image file for the preview form and rejects other types or files over 1024 bytes.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["accept=application/pdf,image/*", "maxBytes=1024", "input cleared on rejection", "drop files are validated"]),
            _kit_element(231, Kind.TEXT, "Drop a file here or choose from this device.", "Explains the file drop area and file picker.", "src/components/admin/ui/fields.tsx#FileField"),
            _kit_element(232, Kind.BUTTON, "Choose file", "Opens the native file picker for the supporting document field.", "src/components/admin/ui/fields.tsx#FileField", saves=Saves.ON_SCREEN_ONLY),
            _kit_element(233, Kind.LIST_ITEM, "Selected file name — formatted size", "Shows the attempted file name and formatted size after a file is chosen or dropped.", "src/components/admin/ui/fields.tsx#FileField", notes=["No item appears before selection. Rejected files remain visible for feedback but are removed from the native input and are not passed to the accepted-files callback."]),
            _kit_element(344, Kind.NOTICE, "No file selected.", "After selection, announces 1 accepted or 0 accepted based on file type and size.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", notes=["Supporting document accepts one PDF or image up to 1,024 bytes."]),
            _kit_element(347, Kind.ERROR_MESSAGE, "File size or type error", "Explains why the selected or dropped file was rejected.", "src/components/admin/ui/fields.tsx#FileField"),
            _kit_element(234, Kind.CHECKBOX, "Keep as draft", "Toggles the sample draft checkbox.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["hint=Only admins can see drafts."]),
            _kit_element(235, Kind.SWITCH, "Show on the Student Portal", "Shows the sample public-visibility switch in its checked state.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["checked=true"]),
            _kit_element(236, Kind.RADIO, "Visibility", "Shows the two sample visibility choices with descriptions.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", saves=Saves.ON_SCREEN_ONLY, options=["Public — Visible to visitors.", "Admin only — Visible to board officers.", "tabIndex=-1 on the group error target"], notes=["Public is selected initially.", "Rendered with src/components/admin/ui/fields.tsx#RadioGroupField."]),
            _kit_element(349, Kind.LOADING_STATE, "Form submit actions", "While a save is pending the action bar is busy and the group containing custom submit controls is inert.", "src/components/admin/ui/form-actions.tsx#FormActions", options=["aria-busy=true", "inert"], evidence=["tests/admin-kit-foundation.test.ts: disables custom submit controls while a form action is saving"]),
        ],
    )
)
_kit_root.children.extend(
    [
        Region(
            id="G-R8",
            title="Stat strips",
            does="Historical examples only. The following headings, tile values and links are absent from the current showcase. See Balance, Spent and Semestral budget above Showcase projects.",
            source="src/components/admin/ui/core.tsx#StatStrip",
            children=[
                _kit_element(237, Kind.HEADING, "Stat strips", "Names the stat-strip examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(238, Kind.HEADING, "One item", "Names the one-item stat strip.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(239, Kind.TILE, "Projects: 12", "This former link showed a count for the current semester. It is absent from the showcase.", "src/components/admin/ui/core.tsx#StatStrip", saves=Saves.NONE, options=["href=/admin/projects"], notes=["The old example linked to Projects."]),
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
            does="Shows a desktop table with sort indicators and responsive mobile cards. Use Sort above Showcase projects to reorder the paged example.",
            source="src/components/admin/ui/data-table.tsx#DataTable",
            children=[
                _kit_element(252, Kind.HEADING, "Data table", "Names the table examples.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(253, Kind.TABLE, "Sample projects", "Shows seven sample projects with a responsive mobile-card view.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", notes=["Project and Updated change the sort indicator only. Updated starts descending. Project names link to /admin/projects/{id} through GuardedLink when a page has registered unsaved changes."]),
                _kit_element(254, Kind.TABLE_COLUMN, "Project", "Shows the project name and links it to its project route.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["primary", "sortable"]),
                _kit_element(255, Kind.BUTTON, "Project ↕", "Changes the Project sort indicator. The seven sample rows keep their original order.", "src/components/admin/ui/data-table.tsx#DataTable", saves=Saves.ON_SCREEN_ONLY, options=["sort direction toggles between ascending and descending"]),
                _kit_element(256, Kind.TABLE_COLUMN, "Status", "Shows each project's status badge.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(257, Kind.TABLE_COLUMN, "Budget", "Shows each project's peso amount aligned to the end.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["align=right"]),
                _kit_element(258, Kind.TABLE_COLUMN, "Updated", "Shows each project's last-updated date.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["sortable"]),
                _kit_element(259, Kind.BUTTON, "Updated ↓", "Changes the Updated sort indicator. The seven sample rows keep their original order.", "src/components/admin/ui/data-table.tsx#DataTable", saves=Saves.ON_SCREEN_ONLY, options=["initial direction=descending", "sort direction toggles between ascending and descending"]),
                _kit_element(260, Kind.LIST_ITEM, "Sample project row", "Shows one project row with its name, status, budget, and updated date.", "src/components/admin/ui/kit-showcase.tsx#showcaseRows", saves=Saves.NAVIGATES, notes=["Renders seven sample rows; the project name links to /admin/projects/{id}."]),
                _kit_element(261, Kind.CHIP, "Published / Ongoing / Proposed status badge", "Displays the row status as a status chip.", "src/components/admin/ui/core.tsx#StatusChip", options=["Published", "Ongoing", "Proposed"], notes=["The same seven projects supply both desktop and mobile layouts."]),
                _kit_element(262, Kind.TEXT, "Forced mobile preview", "The separate preview was removed. Narrow the screen to see the responsive cards.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(263, Kind.TABLE, "Mobile sample projects", "The former two-card preview is absent. Sample projects uses the same seven rows on narrow screens.", "src/components/admin/ui/data-table.tsx#DataTable", notes=["The responsive card view uses the same four columns; project names link to /admin/projects/{id}."]),
                _kit_element(264, Kind.TABLE_COLUMN, "Project", "Shows the project name as the mobile card title.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent", options=["primary"]),
                _kit_element(265, Kind.TABLE_COLUMN, "Status", "Shows each sample project's status in the mobile card.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(266, Kind.TABLE_COLUMN, "Budget", "Shows each sample project's budget in the mobile card.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(267, Kind.TABLE_COLUMN, "Updated", "Shows each sample project's update date in the mobile card.", "src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent"),
                _kit_element(268, Kind.LIST_ITEM, "Mobile sample project card", "Shows each sample project as a linked card on narrow screens.", "src/components/admin/ui/data-table.tsx#DataTable", saves=Saves.NAVIGATES, notes=["All seven sample projects have cards."]),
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
    _kit_element(338, Kind.BUTTON, "Previous", "Shows a disabled previous-page control when page 1 is current.", "src/components/admin/ui/pagination-bar.tsx#PaginationBar", notes=["Disabled at the first page."]),
    _kit_element(339, Kind.BUTTON, "Next", "Shows a disabled next-page control when the last page is current.", "src/components/admin/ui/pagination-bar.tsx#PaginationBar", notes=["Disabled at pageCount."]),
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
