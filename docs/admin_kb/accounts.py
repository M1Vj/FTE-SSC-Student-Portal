from model import Element, Kind, Page, Region, Saves

CLIENT = "src/components/admin/settings/account-setup-client.tsx"
CREATION_ATTEMPT_SOURCE = "src/components/admin/creation-attempt.ts"
ACCESS_ACTIONS = "src/server/admin/actions/access.ts"

PAGE = Page(
    id="ACC", title="Officer accounts", route="/admin/settings?tab=accounts",
    file="app/(admin)/admin/settings/page.tsx",
    purpose="Invite council officers, choose the sections they can use, and manage their sign-in access and setup links in the Settings Officer accounts tab.",
    notes=[
        "The standalone /admin/settings/accounts address requires super-admin access and redirects to /admin/settings?tab=accounts. Choose Accounts in Settings. Its accessible name is Officer accounts.",
        "The Settings page server-fetches the account list when this tab is active and owns the refreshAccounts server action; AccountSetupClient receives initialAccounts and refreshAccounts from that page and renders without a duplicate page title.",
        "Only primary admins manage accounts. An officer profile and a sign-in account are separate. Marking someone as former or deleting the profile leaves sign-in access unchanged. Only hosted primary admins can verify off-system, override, revoke another signer or cancel a pending save.",
        "Creating an invitation or regenerating a setup link may send email. Mail server acceptance does not confirm delivery. Ask the officer privately whether it arrived.",
        "A setup link is a credential. Share only with its intended owner through a trusted channel; do not put it in help records or screenshots.",
        "If the result is unclear, choose Refresh list. Check the email address, access, sections and setup status before choosing I reviewed the refreshed accounts. Stop if refresh fails. A duplicate invitation cannot replace a setup link.",
        "Open the latest private invitation at /access/setup. Under Set your password enter the same unique 12–128 character password twice, different from your email. Choose Set password. If uncertain check Dashboard or try signing in before requesting a replacement.",
    ],
    children=[
        Region(id="ACC-R1", title="Account access", does="Separates invitation, access changes, credential regeneration and uncertain-result review.", children=[
            Element(id="ACC-109", kind=Kind.FEATURE, label="Creation attempt marker", does="Retains an opaque unresolved creation marker for recovery without storing personal or financial details.", source=CREATION_ATTEMPT_SOURCE),
            Element(id="ACC-101", kind=Kind.FEATURE, label="AdminAccountsPage", does="Requires super-admin access, then redirects to /admin/settings?tab=accounts; it renders no account controls itself and the Settings page owns the account fetch.", source="app/(admin)/admin/settings/accounts/page.tsx"),
            Element(id="ACC-102", kind=Kind.INPUT_EMAIL, label="Officer email", does="Check for an existing account. Enter the intended officer’s email. Dashboard is always included. Select only needed sections.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
            Element(id="ACC-103", kind=Kind.BUTTON, label="Create invitation", does="After explicit confirmation of possible email, creates the invitation with the selected sections. Review Clearance carefully. In the enabled term it gives hosted officers access to student records, setup and signing without a separate office assignment.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[ACCESS_ACTIONS]),
            Element(id="ACC-104", kind=Kind.BUTTON, label="Save account access", does="Reconcile pending and rejected scans on every device first. Changing sections or turning access off signs the officer out. Turning access off requires a reason of at least 10 characters and cancels the setup link. If another admin changes sections at the same time, those changes can survive even when access is off. Choose Refresh list and review each saved section before re-enabling access. Select Account access enabled and save. This sends no link.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[ACCESS_ACTIONS]),
            Element(id="ACC-105", kind=Kind.BUTTON, label="Regenerate setup link", does="Links expire after 72 hours. Choose Refresh list to check the status. If the first invitation expired before setup, “Password setup required” means the officer needs a new link. An expired replacement can show “Access enabled — no outstanding setup link” because expiry leaves the existing password in place. Verify the account and confirm access is enabled. Save or discard edits before regenerating. Confirm only if a replacement is needed. This invalidates the previous link, signs the officer out and may email a new link.", saves=Saves.SAVES_TO_SITE, source=CLIENT, evidence=[ACCESS_ACTIONS]),
            Element(id="ACC-106", kind=Kind.BUTTON, label="Refresh list", does="Refresh replaces edits to existing accounts and keeps the invitation draft. Check email delivery separately.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
            Element(id="ACC-108", kind=Kind.NOTICE, label="Account list unavailable. Refresh to continue.", does="Shows when the account list could not be loaded and directs the administrator to Refresh list before continuing.", source=CLIENT),
            Element(id="ACC-107", kind=Kind.BUTTON, label="Copy setup link", does="Share the one-time link privately with its intended owner, then choose Dismiss setup link. When the tab is hidden, the link disappears. Returning won’t reveal it, even if the request finished while you were away. Check whether the officer received it before regenerating it.", saves=Saves.ON_SCREEN_ONLY, source=CLIENT),
        ]),
    ],
)
