from model import Element, Kind, Page, Region, Saves

CLIENT = "src/components/admin/settings/account-setup-client.tsx"
ACCESS_ACTIONS = "src/server/admin/actions/access.ts"

PAGE = Page(
    id="ACC", title="Officer accounts", route="/admin/settings?tab=accounts",
    file="app/(admin)/admin/settings/page.tsx",
    purpose="Invite council officers, choose the sections they can use, and manage their sign-in access and setup links in the Settings Officer accounts tab.",
    notes=[
        "The standalone /admin/settings/accounts address requires super-admin access and redirects to /admin/settings?tab=accounts. Choose Accounts in Settings. Its accessible name is Officer accounts.",
        "The Settings page server-fetches the account list when this tab is active and owns the refreshAccounts server action; AccountSetupClient receives initialAccounts and refreshAccounts from that page and renders without a duplicate page title.",
        "Only primary admins manage accounts. Clearance grants hosted officers setup and signing in the enabled scope. Only hosted primary admins can verify off-system, override, revoke another signer or cancel a pending save.",
        "Invitations and regenerated setup links may email the intended person if email is configured. The UI does not establish email delivery.",
        "A setup link is a credential. Share only with its intended owner through a trusted channel; do not put it in help records or screenshots.",
        "After an unknown result use Refresh list. Check access, sections and setup status before I reviewed the refreshed accounts. Stay blocked if refresh fails. A duplicate invitation cannot replace a setup link.",
        "Open the latest private invitation at /access/setup. Under Set your password enter the same unique 12–128 character password twice, different from your email. Choose Set password. If uncertain check Dashboard or try signing in before requesting a replacement.",
    ],
    children=[
        Region(id="ACC-R1", title="Account access", does="Separates invitation, access changes, credential regeneration and uncertain-result review.", children=[
            Element(id="ACC-101", kind=Kind.FEATURE, label="AdminAccountsPage redirect", does="Requires super-admin access, then redirects to /admin/settings?tab=accounts; it renders no account controls itself and the Settings page owns the account fetch.", source="app/(admin)/admin/settings/accounts/page.tsx"),
            Element(id="ACC-102", kind=Kind.INPUT_EMAIL, label="Officer email", does="Check for an existing account. Enter the intended officer’s email. Dashboard is always included. Select only needed sections.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
            Element(id="ACC-103", kind=Kind.BUTTON, label="Create invitation", does="After explicit confirmation of possible email, creates the invitation with the selected sections. Choosing Clearance enables the clearance desk, sign-off and setup without a separate clearance access grant or office assignment.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[ACCESS_ACTIONS]),
            Element(id="ACC-104", kind=Kind.BUTTON, label="Save account access", does="To restore access tick Account access enabled and save. No link is sent. Reconcile departing devices before removing sections or disabling with a reason. Changes sign the officer out.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[ACCESS_ACTIONS]),
            Element(id="ACC-105", kind=Kind.BUTTON, label="Regenerate setup link", does="Requires confirmation: invalidates the previous setup link, signs the account out and may email the person if email is configured. Use only after reviewing the current account state.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[ACCESS_ACTIONS]),
            Element(id="ACC-106", kind=Kind.BUTTON, label="Refresh list", does="Refresh replaces edits to existing accounts and keeps the invitation draft. Check email delivery separately.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
            Element(id="ACC-108", kind=Kind.NOTICE, label="Account list unavailable. Refresh to continue.", does="Shows when the account list could not be loaded and directs the administrator to Refresh list before continuing.", source=CLIENT),
            Element(id="ACC-107", kind=Kind.BUTTON, label="Copy setup link", does="Copies the displayed one-time credential for secure sharing with its intended owner. Dismiss it when finished; leaving this page clears the displayed link.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
        ]),
    ],
)
