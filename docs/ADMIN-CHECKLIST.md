# Admin checklist

GENERATED from docs/admin_kb — edit the Python, then run python3 docs/admin_kb markdown --write

For shift procedures see the [operator handoff](stakeholder-handoff.md) and [desk guide](desk-guide.md). Use the [handover checklist](handover-acceptance.md) for separate acceptance testing.

## How to read it

Each row has four status columns:

| Column | Meaning |
| --- | --- |
| **Rev** | Reviewed: someone looked at it (screenshots at phone and desktop size, light and dark) and wrote down its problems. |
| **Fix** | Fixed or upgraded: the problems in the row were addressed in code. |
| **Easy** | Passes the "easy for everyone" bar below. |
| **Ver** | Verified: checked again after the fix, with screenshots and tests. The commit is noted in Notes. |

Marks: ✅ done · ⚠️ partly · ☐ not yet · — not applicable.

Marks record earlier reviews. They do not certify the current build. Saves to site describes a connected, authorized action. Test mode and practice data cannot confirm a live save.

If a reply is lost, keep the original tab open. Check the same item, term and history before any retry. If only the refresh failed after a confirmed save, refresh without repeating the action. Pause and ask the responsible administrator if the result stays unclear.

## The "easy for everyone" bar

The admin will be used by student council officers who are not technical, change every year and use it on their phones. Every page must pass all of these before its **Easy** box is ticked.

1. **Says what it's for.** One plain sentence under the page title explains what you do here. No internal words (slug, RLS, fixture, preview workspace, SDG without its full name, ADMIN_RECORDS).
2. **One obvious next step.** One primary button per screen, named for the result ("Save project", "Record expense"), not the mechanism.
3. **Every field is labelled.** Visible label above each input; placeholder is only an example, never the label; a short hint when the format isn't obvious (dates, money, file types).
4. **Smart defaults and pickers.** Dates use a date picker. Money is typed as pesos and formatted automatically. Lists offer every valid choice (all 17 SDGs, every committee). Web addresses are generated from the title.
5. **Mistakes are hard and recoverable.** Deleting or unpublishing asks for confirmation in plain words. Where possible, show "Undo" after the action. Leaving a page with unsaved changes warns first.
6. **Clear feedback.** After every save the page says exactly what happened: "Saved", "Saved in test mode only (the live site is unchanged)" or "Couldn't save: reason + what to do". Errors appear next to the field and in a summary at the top of the form.
7. **Nothing hidden or cut off.** No sideways scrolling at 320px wide. Nothing overlaps. Buttons are at least 44×44px on touch screens.
8. **Consistent words and looks.** The same thing has the same name everywhere (see the glossary). The same component looks and behaves the same on every page. There is one page title, with no repeated hero banner.
9. **Not too much text.** No paragraph over about 40 words on a working screen. Longer help goes behind a "Learn more" link or disclosure.
10. **Works for everyone.** Keyboard-only use works, focus is always visible, screen readers get names and states, contrast passes WCAG 2.2 AA in light and dark, and it respects reduced motion.

## Glossary (use these words everywhere)

| Use | Instead of |
| --- | --- |
| Finances | Spending Management, Funds, Ledger (as page names) |
| Records | Official records, Admin records, Record library |
| Web address | Slug, Project Slug |
| Responsible committee | Committee Owner, Owner |
| UN Sustainable Development Goals (SDGs) | SDGs / Tags (first mention on a page) |
| Public page | Public detail page, Public story |
| Test mode | Preview workspace, (preview), Local preview only |
| Messages | Feedback items, Student messages (as page names) |

## Progress

```text
Page                                               | Route                           | Elements | Dialogs | Rev     | Fix     | Easy    | Ver
Everywhere                                         | Everywhere                      | 251      | 10      | 18/283  | 9/283   | 7/283   | 2/283
Dashboard                                          | /admin                          | 42       | 0       | 9/58    | 9/58    | 9/58    | 7/58
Messages                                           | /admin/messages                 | 32       | 0       | 3/36    | 3/36    | 0/36    | 0/36
Projects                                           | /admin/projects                 | 84       | 3       | 6/101   | 6/101   | 6/101   | 6/101
Edit Project                                       | /admin/projects/[slug]/edit     | 145      | 2       | 13/162  | 2/162   | 2/162   | 0/162
Events                                             | /admin/events                   | 21       | 1       | 0/26    | 0/26    | 0/26    | 0/26
Event attendance                                   | /admin/event-attendance         | 34       | 0       | 0/35    | 0/35    | 0/35    | 0/35
Clearance                                          | /admin/clearance                | 20       | 0       | 0/29    | 0/29    | 0/29    | 0/29
Clearance operator setup                           | /admin/clearance/setup          | 13       | 0       | 0/15    | 0/15    | 0/15    | 0/15
Clearance signing offices (compatibility redirect) | /admin/clearance/setup/offices  | 1        | 0       | 0/2     | 0/2     | 0/2     | 0/2
Private clearance slip                             | /admin/clearance/print/[caseId] | 8        | 0       | 0/10    | 0/10    | 0/10    | 0/10
Finances                                           | /admin/finances                 | 90       | 7       | 7/108   | 7/108   | 7/108   | 0/108
Payments                                           | /admin/payments                 | 47       | 0       | 0/48    | 0/48    | 0/48    | 0/48
Records                                            | /admin/records                  | 88       | 6       | 5/107   | 5/107   | 5/107   | 0/107
Meetings                                           | /admin/meetings                 | 41       | 2       | 8/46    | 8/46    | 8/46    | 0/46
Officers                                           | /admin/officers                 | 70       | 7       | 5/83    | 5/83    | 0/83    | 0/83
Settings                                           | /admin/settings                 | 154      | 2       | 11/173  | 11/173  | 0/173   | 0/173
Officer accounts                                   | /admin/settings?tab=accounts    | 8        | 0       | 0/10    | 0/10    | 0/10    | 0/10
Student roster                                     | /admin/roster                   | 60       | 4       | 0/71    | 0/71    | 0/71    | 0/71
Admin implementation map                           | Behind the scenes               | 87       | 0       | 9/96    | 8/96    | 0/96    | 2/96
UI kit                                             | /admin/ui-kit                   | 45       | 0       | 0/54    | 0/54    | 0/54    | 0/54
Approvals                                          | /admin/approvals                | 22       | 3       | 0/27    | 0/27    | 0/27    | 0/27
Trash                                              | /admin/trash                    | 22       | 3       | 0/27    | 0/27    | 0/27    | 0/27
Total                                              | —                               | 1385     | 50      | 94/1607 | 73/1607 | 44/1607 | 17/1607
```

Progress fractions count DONE marks over every page, region, dialog, and element; the Elements and Dialogs columns count only those node types.

## Terminal commands

Run `python3 docs/admin_kb` for the progress table. Use `tree [PAGE_ID]` for the outline, `show ID` for every field and its path, `todo` for unfinished status checks, `find TEXT` for text search, `saves` for persistence groups, `check` for structural validation, `drift [--strict]` for changed-source and label checks, `check --drift [--strict]` for both checks, and `markdown --write` to regenerate this file. Its changed-file checks cover staged and unstaged edits relative to `HEAD` plus nonignored untracked files; run them before committing, because `drift` does not compare a committed branch with `main`.

## 1. G Everywhere (`Everywhere`)

Purpose: Sign in and find the sections assigned to you.

Source: app/(admin)/admin/layout.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Dashboard is included. Events, Event attendance, Payments and Finances are separate permissions. A visible link does not guarantee access.<br>Only primary admins manage Terms, Officer accounts, Email, Approvals and Trash. Check roster and clearance access separately. The public semester selector cannot change the term on an admin form.

Elements listed: 251 (10 dialogs)

### Region: Shared admin shell

Use the sidebar or More on phones. Check the page title, term and account before making changes.
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-101 | Skip to main content | link | Skip to main content | Moves keyboard focus to the admin main content. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: #admin-content<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-102 | FTE SSC Student Portal | link | FTE SSC Student Portal | Returns to Dashboard from the brand link. The 28px crest is frameless in the full sidebar and icon rail in both themes. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-103 | Overview | heading | Overview | Labels the Overview navigation group. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-104 | Dashboard | link | Dashboard | Opens /admin. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-105 | Messages | link | Messages | Opens /admin/messages. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/messages<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-106 | Manage | heading | Manage | Labels the Manage navigation group. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-107 | Projects | link | Projects | Opens /admin/projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/projects<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-108 | Finances | link | Finances | Opens /admin/finances. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/finances<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-109 | Records | link | Records | Opens /admin/records. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/records<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-110 | Meetings | link | Meetings | Opens /admin/meetings. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/meetings<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-111 | Setup | heading | Setup | Labels the Setup navigation group. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-112 | Officers | link | Officers | Opens /admin/officers. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/officers<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-113 | Student roster | link | Student roster | Opens /admin/roster. Shown to council admins and officers with Clearance. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/roster<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-114 | Settings | link | Settings | Opens /admin/settings. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/settings<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-115 | Collapse sidebar | button | Collapse sidebar | At desktop widths, a sidebar button toggles the full sidebar and 72px icon rail. It exposes aria-expanded, controls the navigation region, and stores the preference in fte-admin-rail. The current page is identified on its navigation link. | — | ☐ | ☐ | ☐ | ☐ | Options: Collapse sidebar; Expand sidebar; fte-admin-rail<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-116 | Breadcrumb | link | Breadcrumb | The old path trail is retired. The current top bar shows a parent link and title on nested pages. List pages show the title alone. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Source: src/components/admin/admin-breadcrumb.tsx#AdminBreadcrumb |
| G-117 | Page title | heading | Page title | Shows the current page name as the single top-bar heading. Nested pages show the parent first. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#TopBarTitle |
| G-118 | Back to {parent} | link | Back to {parent} | Use the parent name or back arrow to return to the parent page. Top-level pages have no parent link. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#TopBarTitle |
| G-119 | Account menu | button | Account menu | Open the menu at your initial for help. Look for question marks beside fields. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-120 | Test mode | chip/badge | Test mode | Marks sandbox writes with the first account-menu row; the top bar carries no Test mode text. | — | ☐ | ☐ | ☐ | ☐ | Options: Changes stay on this computer and don't reach the public site.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-121 | Term | link | Term | Only a super admin can follow the term to Settings → Terms. Others see the term as text. Recheck it after a rollover. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/settings?tab=terms<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-122 | Switch to {next} theme | menu item | Switch to {next} theme | Toggles the resolved theme; the accessible name describes the next theme. | — | ☐ | ☐ | ☐ | ☐ | Options: Switch to light theme; Switch to dark theme<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-123 | Account menu | button | Account menu | Check your name or email at your initial before working. Focus starts on the first visible action, and arrow keys move between visible actions. | — | ☐ | ☐ | ☐ | ☐ | Options: Signed-in identity; aria-haspopup=menu; aria-expanded<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-124 | Dashboard | link | Dashboard | Mobile bottom navigation link to /admin. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-125 | Projects | link | Projects | Mobile bottom navigation link to /admin/projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/projects<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-126 | Finances | link | Finances | Mobile label for the /admin/finances route. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/finances<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-127 | Records | link | Records | Mobile bottom navigation link to /admin/records. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/records<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-128 | More | button | More | Opens the More navigation sheet; it is marked active when a secondary route is current. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-label=More navigation; Events; Event attendance; Payments; Clearance; Meetings; Officers; Messages; Approvals; Student roster; Settings; Trash; View public site; Sign out<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-04 | Page layout scrolls normally, nothing clipped | feature | Page layout scrolls normally, nothing clipped | Keeps the shared admin layout scrollable without clipping its page content. | — | ✅ | ✅ | ✅ | ☐ | At phone and tablet widths, the page content scrolls in its own area that ends above the navigation; desktop keeps document scrolling.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-05 | Top bar and account menu | feature | Top bar and account menu | Shows the page title and term. Open your account menu for the theme and public site. | — | ✅ | ✅ | ✅ | ☐ | The account menu shows the identity supplied by the verified admin layout.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-06 | Sidebar navigation (desktop) | feature | Sidebar navigation (desktop) | Provides the desktop sidebar links to admin pages. | — | ✅ | ✅ | ✅ | ☐ | View public site is available in the sidebar. At 1024–1279px the 72px icon rail has accessible labels and a saved expand preference. The 44px kit IconButton sits at the sidebar bottom; its Collapse/Expand tooltip opens beside the rail. If storage rejects a write, the selected rail state still updates for this session.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-07 | Mobile navigation (bottom bar + More) | feature | Mobile navigation (bottom bar + More) | Provides the mobile bottom navigation and More menu. | — | ✅ | ✅ | ✅ | ☐ | One bottom navigation system remains below 1024px; More contains the secondary routes and shell actions. The content scroll area ends above the navigation so it does not cover the page. If the viewport expands to desktop while More is open, the sheet closes and focus moves to the page content.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-08 | Test-mode notice | feature | Test-mode notice | Displays the test-mode notice explaining that preview actions do not reach the live site. | — | ✅ | ✅ | ✅ | ☐ | The top bar carries no "Test mode" text. The exact "Test mode" wording plus the explanation line is the first row of the account menu, with an avatar dot, in both themes.<br>Source: src/components/admin/admin-shell.tsx#AccountMenu |
| G-09 | Test mode | feature | Test mode | Check Test mode in the account menu before working. | — | ✅ | ☐ | ☐ | ☐ | A button label alone cannot establish live access.<br>Source: src/components/admin/admin-shell.tsx#AccountMenu |
| G-10 | Page titles: one title per page, no repeated hero banner | feature | Page titles: one title per page, no repeated hero banner | Shows one page title on each admin page without repeating the hero banner. | — | ✅ | ☐ | ☐ | ☐ | Check for a single title on the dashboard, projects and settings pages.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| G-11 | Admin dark mode | feature | Admin dark mode | Applies the selected dark appearance across the admin interface. | — | ✅ | ⚠️ | ☐ | ☐ | Shell done. Page bodies are partly light-only; editor cards have poor contrast in dark.<br>Source: src/components/public/theme-provider.tsx#PublicThemeProvider |
| G-15 | Shared UI parts (buttons, fields, tables, tabs, dialogs, toasts) | feature | Shared UI parts (buttons, fields, tables, tabs, dialogs, toasts) | Uses shared admin buttons, fields, tables, tabs, dialogs, and toasts. | — | ✅ | ✅ | ✅ | ☐ | Shared components, responsive states, dark tokens, field errors, dialog focus, and mobile table cards are implemented in src/components/admin/ui.<br>Source: src/components/admin/ui/index.tsx |
| G-16 | Saving really works (data layer) | feature | Saving really works (data layer) | Check the result of each save in the relevant section. Test mode cannot establish a live save. | — | ✅ | ☐ | — | ☐ | For a lost reply keep the original tab open and check the saved item in its original term. If only refresh failed, refresh once without repeating the write.<br>Source: src/domain/repository.ts |
| G-17 | Unsaved-changes warning | feature | Unsaved-changes warning | Warns about local unsaved edits in the project editor. | — | ✅ | ⚠️ | ⚠️ | ☐ | Guarded links warn for registered changes. Save before leaving. A warning cannot recover lost text.<br>Source: src/components/admin/ui/guarded-link.tsx#useUnsavedChangesGuard |
| G-18 | Search engines kept out of admin pages | feature | Search engines kept out of admin pages | Keeps admin routes out of search-engine indexing. | — | ✅ | ✅ | — | ✅ | noindex headers (2deed40).<br>Source: app/robots.ts#robots |
| G-19 | Help for first-time officers | feature | Help for first-time officers | Provides help text for officers using the admin for the first time. | — | ☐ | ☐ | ☐ | ☐ | Choose Take a tour from your account menu where offered.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D1 | More navigation | sheet | More navigation | Lists permitted sections on phones. Approvals and Trash require a primary admin. When the desktop layout opens, the sheet closes and focus returns to the page content. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-128.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: More navigation

Lists permitted sections on phones. Approvals and Trash require a primary admin. When the desktop layout opens, the sheet closes and focus returns to the page content. (opened by `G-128`).
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-129 | Close | icon button | Close | Closes the More navigation sheet. | — | ☐ | ☐ | ☐ | ☐ | Options: type=button<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-130 | Meetings | link | Meetings | Opens /admin/meetings and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/meetings<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-131 | Officers | link | Officers | Opens /admin/officers and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/officers<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-132 | Messages | link | Messages | Opens /admin/messages and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/messages<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-133 | Settings | link | Settings | Opens /admin/settings and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/settings<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-134 | View public site | link | View public site | Opens the Student Portal and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-135 | Sign out | button | Sign out | Uses the same offline attendance safeguards as the account menu before submitting sign-out. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: app/(site)/(public)/access/actions.ts#logout<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D2 | Account | menu | Account | Check your identity and Test mode here. Change theme, View public site, Take a tour where available or Sign out. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-123.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: Account

Check your identity and Test mode here. Change theme, View public site, Take a tour where available or Sign out. (opened by `G-123`).
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-136 | Signed in | text | Signed in | Shows the account email when available. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-137 | View public site | link | View public site | Opens the Student Portal. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-138 | Sign out | button | Sign out | Cancel discard prompts. Sync scans and reconcile Needs review on every phone first. Sign-out can end other sessions. If only this browser signs out, secure the device. Sign in again and sign out again, or ask a council admin for help. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: app/(site)/(public)/access/actions.ts#logout<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D9 | Help in the account menu | menu | Help in the account menu | Find Take a tour here on supported pages. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-119.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: Help in the account menu

Find Take a tour here on supported pages. (opened by `G-119`).
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-139 | Take a tour | menu item | Take a tour | Starts the current page tour where offered. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-140 | Page help | text | Page help | The former page-purpose dialog is retired. Use the tour and field help. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-141 | Tour controls | text | Tour controls | There is no tours switch in this menu. Use Close or Done in the tour. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D10 | What this page is for (retired) | dialog | What this page is for (retired) | This former dialog has no current trigger. Use Take a tour. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-140.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: What this page is for (retired)

This former dialog has no current trigger. Use Take a tour. (opened by `G-140`).
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Public-header administrator entry

Provides desktop-header and mobile-menu Admin login triggers, plus a no-script /access link.
Source: src/components/public/public-shell.tsx#PublicShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-142 | Admin login | button | Admin login | Opens the administrator sign-in dialog from the public header; a menu variant also closes the mobile public menu, and the no-script fallback links to /access. | — | ☐ | ☐ | ☐ | ☐ | Options: header variant; menu variant; noscript href=/access<br>Source: src/components/public/public-shell.tsx#PublicShell |
| G-143 | Admin login | link | Admin login | No-script public-header fallback link to /access. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /access<br>Source: src/components/public/public-shell.tsx#PublicShell |
| G-02 | "Admin login" pop-up on the public header | feature | "Admin login" pop-up on the public header | Opens the administrator login dialog from the public header. | — | ✅ | ⚠️ | ☐ | ☐ | Email or username accepts up to 254 characters.<br>Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D3 | Admin sign in | dialog | Admin sign in | Enter Email or username and Password, then choose Sign in. Use Close to return to the public page. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-142.<br>Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |

#### Dialog: Admin sign in

Enter Email or username and Password, then choose Sign in. Use Close to return to the public page. (opened by `G-142`).
Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The public-header trigger uses AccessForm with emailConfigured=false, so the identifier label is "Email or username" and its maximum length is 254 characters.<br>The embedded form implementation is src/components/public/access-form.tsx#AccessForm.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-144 | Close | button | Close | Closes the public-header administrator sign-in dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |
| G-145 | You’re signed out of this browser. Other sessions may still be active. Sign in again, then sign out again to end those sessions, or contact a council admin for help. | notice | You’re signed out of this browser. Other sessions may still be active. Sign in again, then sign out again to end those sessions, or contact a council admin for help. | A partial sign-out clears this browser’s session. Keep other devices secure until you can confirm sign-out. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/access-entry.tsx#AccessEntry |
| G-146 | Admin sign in | heading | Admin sign in | Names the public-header sign-in dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |
| G-147 | AdminLoginDialogHost | feature | AdminLoginDialogHost | Use your assigned account. The header and mobile menu share one dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |
| G-148 | Email or username | input(text) | Email or username | Use your assigned email or username, up to 254 characters. | — | ☐ | ☐ | ☐ | ☐ | Options: type=text; inputMode=email; autoComplete=username; autoCapitalize=none; spellCheck=false; required; maxLength=254<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-149 | Enter your email or username | error message | Enter your email or username | Appears with role=alert when the sign-in identifier is empty. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-150 | Password | input(password) | Password | Required password field with autocomplete=current-password and a 256-character maximum; its input type changes between password and text. | — | ☐ | ☐ | ☐ | ☐ | Options: type=password\|text; autoComplete=current-password; required; maxLength=256<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-151 | Show password | button | Show password | Show reveals the password. Hide conceals it. The accessible names are Show password and Hide password. | — | ☐ | ☐ | ☐ | ☐ | Options: Show; Hide; Show password; Hide password<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-152 | Enter your password | error message | Enter your password | Appears with role=alert when the password is empty. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-153 | Sign-in error | error message | Sign-in error | Shows the returned login message with role=status and aria-live=polite when present and not pending. | — | ☐ | ☐ | ☐ | ☐ | Options: Sign-in is unavailable on this address.; Too many attempts. Wait a minute, then try again.; Check your email or username and password.; If they’re correct, try again later.<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-154 | Sign in | button | Sign in | Submits credentials; while pending the button says Signing in… and is disabled. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Sign in; Signing in…; disabled while pending<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-155 | Need account access? Contact your SSC administrator. | text | Need account access? Contact your SSC administrator. | Ask the primary admin privately for access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |

### Region: Sign-in page /access

Lets an authorized council administrator sign in using an email address or username and password.
Source: src/components/public/access-entry.tsx#AccessEntry
Status: [ ☐ ☐ ☐ ☐ ]
Notes: With an active session, /access goes to the dashboard. Otherwise JavaScript opens the same Admin sign in dialog via /?login=admin, preserving the term and any partial sign-out warning.<br>Without JavaScript use the standalone form. The Show and Hide controls need JavaScript. Wait as directed after too many attempts.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-156 | Admin sign in | heading | Admin sign in | Page heading on /access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/access-entry.tsx#AccessEntry |
| G-157 | Opening sign in… | text | Opening sign in… | With JavaScript, /access opens the homepage dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/login-route-bridge.tsx |
| G-158 | Email or username | input(text) | Email or username | Enter your assigned email or username. The label stays the same. Email configuration affects validation hints. | — | ☐ | ☐ | ☐ | ☐ | emailConfigured depends on whether a local administrator account has an email address; the live configuration was not inspected.<br>Options: type=text; inputMode=email; autoComplete=username; autoCapitalize=none; spellCheck=false; required; maxLength=254<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-159 | Enter your email or username | error message | Enter your email or username | Appears with role=alert when the identifier is empty and emailConfigured is false. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-160 | Enter your email | error message | Enter your email | Appears with role=alert when the identifier is empty and emailConfigured is true. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-161 | Password | input(password) | Password | Required password input capped at 256 characters; its visibility is controlled by Show/Hide. | — | ☐ | ☐ | ☐ | ☐ | Options: type=password\|text; required; maxLength=256; autoComplete=current-password<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-162 | Show password | button | Show password | Toggles password visibility; the label changes between Show and Hide. | — | ☐ | ☐ | ☐ | ☐ | Options: Show; Hide<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-163 | Enter your password | error message | Enter your password | Appears with role=alert when the password is empty. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-164 | Sign in | button | Sign in | Signing in… means the request is pending. Wait for the result. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Sign in; Signing in…; pending spinner; disabled while pending; aria-busy=true while pending<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-165 | Forgot your password? Contact your SSC administrator. | text | Forgot your password? Contact your SSC administrator. | Ask the primary admin privately for a new setup link. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/access-entry.tsx#AccessEntry |
| G-166 | Sign-in error | error message | Sign-in error | Shows the returned login message with role=status and aria-live=polite when present and not pending. | — | ☐ | ☐ | ☐ | ☐ | Appears after the help note so the submit button remains directly followed by that note.<br>Options: Sign-in is unavailable on this address.; Too many attempts. Wait a minute, then try again.; Check your email and password.; Check your email or username and password.; If they’re correct, try again later.<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-01 | Sign-in page `/access` | feature | Sign-in page `/access` | Provides the administrator sign-in page at /access. | — | ✅ | ☐ | ☐ | ☐ | Earlier review (2deed40) flagged the mobile header. The standalone form offers password help.<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-03 | Sign-in security (email, lockout, session expiry, sign out) | feature | Sign-in security (email, lockout, session expiry, sign out) | Handles administrator sign-in, lockout, session expiry, and sign-out. | — | ✅ | ✅ | — | ✅ | 2deed40. Per-process limits need a shared store before multi-server deployment.<br>Source: app/(site)/(public)/access/actions.ts#login |

### Region: Admin loading, error, and not-found states

Describes the route-level loader and retryable errors, plus admin and public not-found screens.
Source: app/(admin)/admin/loading.tsx#AdminLoading
Status: [ ☐ ☐ ☐ ☐ ]
Notes: An unknown project edit slug and an unmatched admin address use the admin not-found screen. The app-level not-found.tsx remains the public fallback. Recheck signed-in and signed-out behavior in the approved browser.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-167 | Loading page | loading state | Loading page | Wait for the requested page before acting. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/public/route-pending-overlay.tsx#RouteLoadingFallback |
| G-168 | Reload this page | button | Reload this page | Reload may discard unsaved edits. Preserve drafts privately first. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-169 | This page couldn’t load | heading | This page couldn’t load | Error-state heading. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-170 | Reloading may discard unsaved changes. | text | Reloading may discard unsaved changes. | Error-state explanation. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-171 | Try again | button | Try again | Calls the route reset handler. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-172 | Back to dashboard | link | Back to dashboard | Opens /admin from other sections. On Dashboard use Go to the public board. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/error.tsx#AdminError |
| G-173 | Support code: {supportCode} | text | Support code: {supportCode} | Appears only when the error has a digest. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-174 | Page not found | text | Page not found | Admin not-found state label. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-175 | This admin page isn’t here | heading | This admin page isn’t here | Admin not-found heading. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-176 | Page not found | text | Page not found | Use the menu after returning to Dashboard. If a section is missing, ask the primary admin to check access. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-177 | Go to Dashboard | link | Go to Dashboard | Opens /admin from the admin not-found state. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-178 | 404 | text | 404 | Not-found page eyebrow. | — | ☐ | ☐ | ☐ | ☐ | Source: app/not-found.tsx#NotFound |
| G-179 | That page is not published. | heading | That page is not published. | Public-site not-found page heading for unmatched public routes. | — | ☐ | ☐ | ☐ | ☐ | Unknown admin project-edit slugs use the admin route-segment not-found page instead.<br>Source: app/not-found.tsx#NotFound |
| G-180 | The link may be outdated, or the publication was archived. Start from the Student Portal or browse all projects and events. | text | The link may be outdated, or the publication was archived. Start from the Student Portal or browse all projects and events. | Shared not-found page explanation. | — | ☐ | ☐ | ☐ | ☐ | Source: app/not-found.tsx#NotFound |
| G-181 | Back to home | link | Back to home | Opens /. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /<br>Source: app/not-found.tsx#NotFound |
| G-182 | All projects | link | All projects | Opens /projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /projects<br>Source: app/not-found.tsx#NotFound |
| G-183 | All events | link | All events | Opens /events. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /events<br>Source: app/not-found.tsx#NotFound |
| G-12 | Loading screen | feature | Loading screen | Shows the shared loading indicator while an admin page is loading. | — | ✅ | ⚠️ | ☐ | ☐ | 5471eec recorded the earlier skeleton. The route now uses the shared loader.<br>Source: app/(admin)/admin/loading.tsx#AdminLoading |
| G-13 | Error screen | feature | Error screen | Shows an admin error screen with retry and dashboard navigation. | — | ✅ | ✅ | ✅ | ☐ | Use Try again first. Keep any support code. Reload this page may discard edits.<br>Source: app/(admin)/admin/error.tsx#AdminError |
| G-14 | "Page not found" inside the admin | feature | "Page not found" inside the admin | Shows the page-not-found fallback for unavailable routes. | — | ✅ | ⚠️ | ☐ | ☐ | Choose Go to Dashboard after an old link fails. Restricted links may also return you there.<br>Source: app/(admin)/admin/not-found.tsx#AdminNotFound |

### Region: Development-only route /admin/ui-kit

Previews the shared admin controls, forms, tables, and feedback states for development review.
Source: app/(admin)/admin/ui-kit/page.tsx#AdminUIKitPage
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The route calls notFound() in production.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-184 | UI kit | heading | UI kit | Names the development showcase in the top bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/page-title.tsx |
| G-185 | Preview the shared admin controls, forms, tables, and feedback states. | text | Preview the shared admin controls, forms, tables, and feedback states. | This describes the development showcase. It opens with the toolbar, without a separate introduction. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcase |

### Region: Buttons and cards

Previews button variants, sizes, loading and disabled states. The card rows below describe the former example.
Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-186 | Buttons | heading | Buttons | Names the button examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-187 | Primary | button | Primary | Shows a primary button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=primary; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-188 | Secondary | button | Secondary | Shows a secondary button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=secondary; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-189 | Ghost | button | Ghost | Shows a ghost button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=ghost; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-190 | Danger | button | Danger | Shows a danger button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=danger; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-191 | Small | button | Small | Shows the small button size. | — | ☐ | ☐ | ☐ | ☐ | Options: size=sm<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-192 | With icon | button | With icon | Shows a button with a decorative plus icon. | — | ☐ | ☐ | ☐ | ☐ | Options: icon=＋<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-193 | Saving… | button | Saving… | Shows the loading button state. | — | ☐ | ☐ | ☐ | ☐ | Options: loading=true; disabled=true; aria-busy=true<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-194 | Disabled | button | Disabled | Shows a disabled button. | — | ☐ | ☐ | ☐ | ☐ | Options: disabled=true<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-195 | Button link | link | Button link | Navigates to the admin dashboard and asks before leaving a dirty page. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink; clicking while a page has unsaved changes opens the Stay/Leave dialog.<br>Options: href=/admin; variant=secondary<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-196 | More actions | icon button | More actions | Shows an icon-only button with an accessible label. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-label=More actions; icon=⋯; type=button<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-197 | Card | heading | Card | Former heading. The current showcase uses a list surface for the paged table. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-198 | Card title | section | Card title | The former bordered card example had a title, description, action and body. It is absent from the current showcase. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#Card |

### Region: Fields

Previews the shared text, selection, number, money, date, file, checkbox, switch, and radio controls.
Source: src/components/admin/ui/fields.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-199 | Fields | heading | Fields | Names the field examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-200 | Project title | input(text) | Project title | Edits a required project title. | On screen only | ☐ | ☐ | ☐ | ☐ | Initially empty.<br>Options: required; placeholder=Enter a project title; maxLength=80<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-201 | Filled title | input(text) | Filled title | Edits a project title with a sample value. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=Campus reading corners; maxLength=80<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-202 | Contact email | input(email) | Contact email | Edits an email field containing an invalid sample value. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=not-an-email; error=Enter a valid email address.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-203 | Enter a valid email address. | error message | Enter a valid email address. | Shows the email field's supplied error message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-204 | Disabled field | input(text) | Disabled field | Shows a read-only sample value in a disabled text field. | — | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=Read only value; disabled=true<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-205 | Project summary | textarea | Project summary | Edits a sample project summary with helper text and a live character counter. | On screen only | ☐ | ☐ | ☐ | ☐ | defaultValue=A quiet place to read between classes.<br>Options: hint=Share a short public description.; maxLength=180<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-206 | Internal note | textarea | Internal note | Edits an internal note with an error state. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: error=Add a note before saving.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-207 | Add a note before saving. | error message | Add a note before saving. | Shows the internal-note field's supplied error message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-208 | Character counters | text | Character counters | Appear at 80% of the limit. Type 64 characters in a title or 144 in Project summary to see the counter. | — | ☐ | ☐ | ☐ | ☐ | Rendered for both 80-character title fields and the 180-character project summary.<br>Source: src/components/admin/ui/fields.tsx#CopyAndCounter |
| G-209 | Academic term | select | Academic term | Chooses one of the sample academic terms. | On screen only | ☐ | ☐ | ☐ | ☐ | The first semester is selected initially.<br>Rendered with src/components/admin/ui/fields.tsx#SelectField.<br>Options: 2026–2027 First Semester; 2026–2027 Second Semester<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-210 | Status with error | select | Status with error | Chooses a sample status while showing an error. | On screen only | ☐ | ☐ | ☐ | ☐ | The placeholder option is selected initially.<br>Rendered with src/components/admin/ui/fields.tsx#SelectField.<br>Options: Choose status; Published<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-211 | Choose a status. | error message | Choose a status. | Shows the status select's supplied error message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-212 | Participant count | input(number) | Participant count | Edits a non-negative participant count. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: min=0; placeholder=0<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-213 | Budget | input(number) | Budget | Edits a peso amount and converts the displayed decimal amount to whole cents. | On screen only | ☐ | ☐ | ☐ | ☐ | The initial displayed amount is ₱84,500.00; the example tracks whole cents. Controlled values refresh while idle and the displayed value is copied into the draft when editing starts.<br>Options: valueCents=8450000; step=0.01<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-214 | Set budget to ₱75,000.00 | button | Set budget to ₱75,000.00 | Updates the controlled money field value while it is idle. | On screen only | ☐ | ☐ | ☐ | ☐ | The control demonstrates an external value update; its browser test could not complete after the sandbox health endpoint returned HTTP 500.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-215 | Review date | input(date) | Review date | Edits a sample review date. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=2026-10-15<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-216 | Supporting document | input(file) | Supporting document | Selects a PDF or image file for the preview form and rejects other types or files over 1024 bytes. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: accept=application/pdf,image/*; maxBytes=1024; input cleared on rejection; drop files are validated<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-217 | Drop a file here or choose from this device. | text | Drop a file here or choose from this device. | Explains the file drop area and file picker. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#FileField |
| G-218 | Choose file | button | Choose file | Opens the native file picker for the supporting document field. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#FileField |
| G-219 | Selected file name — formatted size | list item template | Selected file name — formatted size | Shows the attempted file name and formatted size after a file is chosen or dropped. | — | ☐ | ☐ | ☐ | ☐ | No item appears before selection. Rejected files remain visible for feedback but are removed from the native input and are not passed to the accepted-files callback.<br>Source: src/components/admin/ui/fields.tsx#FileField |
| G-220 | No file selected. | notice | No file selected. | After selection, announces 1 accepted or 0 accepted based on file type and size. | — | ☐ | ☐ | ☐ | ☐ | Supporting document accepts one PDF or image up to 1,024 bytes.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-221 | File size or type error | error message | File size or type error | Explains why the selected or dropped file was rejected. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#FileField |
| G-222 | Keep as draft | checkbox | Keep as draft | Toggles the sample draft checkbox. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: hint=Only admins can see drafts.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-223 | Show on the Student Portal | switch | Show on the Student Portal | Shows the sample public-visibility switch in its checked state. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: checked=true<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-224 | Visibility | radio group | Visibility | Shows the two sample visibility choices with descriptions. | On screen only | ☐ | ☐ | ☐ | ☐ | Public is selected initially.<br>Rendered with src/components/admin/ui/fields.tsx#RadioGroupField.<br>Options: Public — Visible to visitors.; Admin only — Visible to board officers.; tabIndex=-1 on the group error target<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-225 | Form submit actions | loading state | Form submit actions | While a save is pending the action bar is busy and the group containing custom submit controls is inert. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-busy=true; inert<br>Source: src/components/admin/ui/form-actions.tsx#FormActions |

### Region: Stat strips

Historical examples only. The following headings, tile values and links are absent from the current showcase. See Balance, Spent and Semestral budget above Showcase projects.
Source: src/components/admin/ui/core.tsx#StatStrip
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-226 | Stat strips | heading | Stat strips | Names the stat-strip examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-227 | One item | heading | One item | Names the one-item stat strip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-228 | Projects: 12 | tile | Projects: 12 | This former link showed a count for the current semester. It is absent from the showcase. | — | ☐ | ☐ | ☐ | ☐ | The old example linked to Projects.<br>Options: href=/admin/projects<br>Source: src/components/admin/ui/core.tsx#StatStrip |
| G-229 | Two items | heading | Two items | Names the two-item stat strip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-230 | Published: 8 | tile | Published: 8 | Shows the published count with a positive tone. | — | ☐ | ☐ | ☐ | ☐ | Options: tone=positive<br>Source: src/components/admin/ui/core.tsx#StatStrip |
| G-231 | Draft: 4 | tile | Draft: 4 | Shows the draft count. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#StatStrip |
| G-232 | Three items | heading | Three items | Names the three-item stat strip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-233 | Budget: ₱145k | tile | Budget: ₱145k | Shows the sample budget total. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#StatStrip |
| G-234 | Review: 2 | tile | Review: 2 | Shows the review count with a warning tone. | — | ☐ | ☐ | ☐ | ☐ | Options: tone=warning<br>Source: src/components/admin/ui/core.tsx#StatStrip |
| G-235 | Overdue: 1 | tile | Overdue: 1 | Shows the overdue count with a danger tone. | — | ☐ | ☐ | ☐ | ☐ | Options: tone=danger<br>Source: src/components/admin/ui/core.tsx#StatStrip |
| G-236 | Four items | heading | Four items | Names the four-item stat strip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-237 | Projects: 12 | tile | Projects: 12 | Shows the sample project count. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#StatStrip |
| G-238 | Reports: 5 | tile | Reports: 5 | Shows the sample report count. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#StatStrip |
| G-239 | Drafts: 4 | tile | Drafts: 4 | Shows the sample draft count. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#StatStrip |
| G-240 | Needs review: 2 | tile | Needs review: 2 | Shows the needs-review count with a warning tone. | — | ☐ | ☐ | ☐ | ☐ | Options: tone=warning<br>Source: src/components/admin/ui/core.tsx#StatStrip |

### Region: Data tables

Shows a desktop table with sort indicators and responsive mobile cards. Use Sort above Showcase projects to reorder the paged example.
Source: src/components/admin/ui/data-table.tsx#DataTable
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-241 | Data table | heading | Data table | Names the table examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-242 | Sample projects | table | Sample projects | Shows seven sample projects with a responsive mobile-card view. | — | ☐ | ☐ | ☐ | ☐ | Project and Updated change the sort indicator only. Updated starts descending. Project names link to /admin/projects/{id} through GuardedLink when a page has registered unsaved changes.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-243 | Project | table column | Project | Shows the project name and links it to its project route. | — | ☐ | ☐ | ☐ | ☐ | Options: primary; sortable<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-244 | Project ↕ | button | Project ↕ | Changes the Project sort indicator. The seven sample rows keep their original order. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: sort direction toggles between ascending and descending<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-245 | Status | table column | Status | Shows each project's status badge. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-246 | Budget | table column | Budget | Shows each project's peso amount aligned to the end. | — | ☐ | ☐ | ☐ | ☐ | Options: align=right<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-247 | Updated | table column | Updated | Shows each project's last-updated date. | — | ☐ | ☐ | ☐ | ☐ | Options: sortable<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-248 | Updated ↓ | button | Updated ↓ | Changes the Updated sort indicator. The seven sample rows keep their original order. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: initial direction=descending; sort direction toggles between ascending and descending<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-249 | Sample project row | list item template | Sample project row | Shows one project row with its name, status, budget, and updated date. | Navigates | ☐ | ☐ | ☐ | ☐ | Renders seven sample rows; the project name links to /admin/projects/{id}.<br>Source: src/components/admin/ui/kit-showcase.tsx#showcaseRows |
| G-250 | Published / Ongoing / Proposed status badge | chip/badge | Published / Ongoing / Proposed status badge | Displays the row status as a status chip. | — | ☐ | ☐ | ☐ | ☐ | The same seven projects supply both desktop and mobile layouts.<br>Options: Published; Ongoing; Proposed<br>Source: src/components/admin/ui/core.tsx#StatusChip |
| G-251 | Forced mobile preview | text | Forced mobile preview | The separate preview was removed. Narrow the screen to see the responsive cards. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-252 | Mobile sample projects | table | Mobile sample projects | The former two-card preview is absent. Sample projects uses the same seven rows on narrow screens. | — | ☐ | ☐ | ☐ | ☐ | The responsive card view uses the same four columns; project names link to /admin/projects/{id}.<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-253 | Project | table column | Project | Shows the project name as the mobile card title. | — | ☐ | ☐ | ☐ | ☐ | Options: primary<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-254 | Status | table column | Status | Shows each sample project's status in the mobile card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-255 | Budget | table column | Budget | Shows each sample project's budget in the mobile card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-256 | Updated | table column | Updated | Shows each sample project's update date in the mobile card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-257 | Mobile sample project card | list item template | Mobile sample project card | Shows each sample project as a linked card on narrow screens. | Navigates | ☐ | ☐ | ☐ | ☐ | All seven sample projects have cards.<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-258 | No results | empty state | No results | Shows the default empty-table message when a data table receives no rows. | — | ☐ | ☐ | ☐ | ☐ | The showcase tables each receive rows, so this branch is not shown initially.<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-259 | There is nothing to show yet. | text | There is nothing to show yet. | Explains the default empty-table state. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/data-table.tsx#DataTable |

### Region: Filters and pagination

Search and Status narrow 80 sample projects. Updated after shows a filter without changing the matches. Previous and Next move through 25 per page. The chip and numbered-link rows describe the former toolbar.
Source: src/components/admin/ui/toolbar.tsx#Toolbar
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-260 | Filters and pagination | heading | Filters and pagination | The former heading is absent. Look for the toolbar above Showcase projects and the page controls below it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-261 | All filter chip | button | All filter chip | The former All chip showed every status. | — | ☐ | ☐ | ☐ | ☐ | Former chip. In Filter, select Published, Ongoing or Proposed under Status. Clear all status checkboxes to include every status.<br>Options: aria-pressed; value=all<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-262 | Published filter chip | button | Published filter chip | The former chip filtered to Published. Use the Published checkbox now. | — | ☐ | ☐ | ☐ | ☐ | Former chip. In Filter, select Published, Ongoing or Proposed under Status. Clear all status checkboxes to include every status.<br>Options: aria-pressed; value=published<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-263 | Draft filter chip | button | Draft filter chip | Draft is absent from the current Status choices. | — | ☐ | ☐ | ☐ | ☐ | Former chip. In Filter, select Published, Ongoing or Proposed under Status. Clear all status checkboxes to include every status.<br>Options: aria-pressed; value=draft<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-264 | Search projects | input(search) | Search projects | Searches the paged list and tall table by project name. The separate Data table keeps its sample rows. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: placeholder=Search projects<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-265 | Clear search | button | Clear search | Delete the text in Search projects to clear only the search. | On screen only | ☐ | ☐ | ☐ | ☐ | The current toolbar uses a search input. A browser may supply a clear control.<br>Source: src/components/admin/ui/page-toolbar.tsx#PageToolbar |
| G-266 | Filter | button | Filter | Opens a popover on wider screens or a dialog on phones. Choose Done to close. | On screen only | ☐ | ☐ | ☐ | ☐ | The badge appears once a filter group is active.<br>Source: src/components/admin/ui/filter-menu.tsx#FilterMenu |
| G-267 | Active filter count | chip/badge | Active filter count | Counts active groups beside Filter. Multiple status selections count as one group. | — | ☐ | ☐ | ☐ | ☐ | Hidden until a filter group differs from its default.<br>Source: src/components/admin/ui/filter-menu.tsx#FilterMenu |
| G-268 | Add project | button | Add project | Opens the Add project example. Save project only closes the dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-269 | Project count | notice | Project count | The header starts at 80 projects and counts matches. Page numbers appear below the table without an item range. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-270 | Previous | button | Previous | Moves back one page in the demo without changing the address. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Go to previous page<br>Source: src/components/admin/ui/pagination-bar.tsx#PaginationBar |
| G-271 | 1 | link | 1 | Former page-one link. Use Previous to return to the first page. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Page 1; href=?page=1<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-272 | 2 | text | 2 | Former page-two marker. The current bar shows Page n of m. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-current=page<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-273 | 3 | link | 3 | Former page-three link. Use Next to advance from page two. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Page 3; href=?page=3<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-274 | 4 | link | 4 | Former page-four link. The unfiltered example ends on page four. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Page 4; href=?page=4<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-275 | Next | button | Next | Moves forward one page in the demo without changing the address. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Go to next page<br>Source: src/components/admin/ui/pagination-bar.tsx#PaginationBar |
| G-276 | Previous | button | Previous | Shows a disabled previous-page control when page 1 is current. | — | ☐ | ☐ | ☐ | ☐ | Disabled at the first page.<br>Source: src/components/admin/ui/pagination-bar.tsx#PaginationBar |
| G-277 | Next | button | Next | Shows a disabled next-page control when the last page is current. | — | ☐ | ☐ | ☐ | ☐ | Disabled at pageCount.<br>Source: src/components/admin/ui/pagination-bar.tsx#PaginationBar |
| G-D4 | Filter | dialog | Filter | On phones, open Filter to choose Status and Updated after. Only Status narrows the demo list. Choose Done to close. Search stays in the toolbar. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-266.<br>Source: src/components/admin/ui/filter-menu.tsx#FilterMenu |

#### Dialog: Filter

On phones, open Filter to choose Status and Updated after. Only Status narrows the demo list. Choose Done to close. Search stays in the toolbar. (opened by `G-266`).
Source: src/components/admin/ui/filter-menu.tsx#FilterMenu
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-278 | Close | icon button | Close | Closes the phone Filter dialog. Done closes the panel at any width. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx#Dialog |
| G-279 | Refine the results shown below. | text | Refine the results shown below. | Former sheet description. The current Filter panel groups Status and Updated after. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx#Toolbar |
| G-280 | Project category | select | Project category | Former category selector. The current example offers Status and Updated after. The listed categories belong to the old example. | — | ☐ | ☐ | ☐ | ☐ | Options: All categories; Community service<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-281 | All filter chip | button | All filter chip | Former sheet chip. Leave Status unchecked for all projects. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-pressed; value=all<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-282 | Published filter chip | button | Published filter chip | Former sheet chip. Use the Published checkbox in Filter. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-pressed; value=published<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-283 | Draft filter chip | button | Draft filter chip | Former sheet chip. Draft is absent from the current choices. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-pressed; value=draft<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-284 | Reset | button | Reset | Clears Status and Updated after, keeping the search. Clear all on the toolbar also clears the search. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx#FilterMenu |

### Region: Dialog and sheet examples

Open dialog demonstrates Add project. The sheet rows document a retired example.
Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-285 | Dialog | heading | Dialog | Names the example dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-286 | Open dialog | button | Open dialog | Opens the example dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-D5 | Add project | dialog | Add project | The example has Close, Cancel and Save project. All three dismiss the dialog. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-286.<br>Source: src/components/admin/ui/dialogs.tsx#Dialog |
| G-292 | Sheet | heading | Sheet | Former sheet example, absent from the current showcase. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-293 | Open sheet | button | Open sheet | Retired trigger. On phones, use Filter to try a dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-D6 | Example sheet | sheet | Example sheet | This former sheet had a close control, explanatory copy and Apply. It is no longer mounted. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-293.<br>Source: src/components/admin/ui/dialogs.tsx#Sheet |

#### Dialog: Add project

The example has Close, Cancel and Save project. All three dismiss the dialog. (opened by `G-286`).
Source: src/components/admin/ui/dialogs.tsx#Dialog
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Escape and backdrop clicks close the modal; focus returns to the trigger when it closes.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-287 | The native dialog keeps keyboard focus inside while it is open. | text | The native dialog keeps keyboard focus inside while it is open. | Describes the example dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-288 | Close | icon button | Close | Closes the example dialog and returns focus to its trigger. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: type=button<br>Source: src/components/admin/ui/dialogs.tsx#Dialog |
| G-289 | This dialog restores focus to its trigger after closing. | text | This dialog restores focus to its trigger after closing. | Explains the dialog's focus restoration behavior. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-290 | More dialog details | text | More dialog details | The former expandable summary is absent. The example now explains focus restoration. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-291 | Save project | button | Save project | Save project and Cancel both close this example without creating a project. The former Done button is absent. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |

#### Dialog: Example sheet

This former sheet had a close control, explanatory copy and Apply. It is no longer mounted. (opened by `G-293`).
Source: src/components/admin/ui/dialogs.tsx#Sheet
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Historical behavior included Escape, backdrop dismissal, focus restoration and automatic closure above 639px.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-294 | A mobile-friendly panel for secondary controls. | text | A mobile-friendly panel for secondary controls. | Described the former sheet. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-295 | Close dialog | icon button | Close dialog | Closed the former sheet and returned focus to its trigger. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx#Sheet |
| G-296 | Sheets retain a close control and a sticky action area. | text | Sheets retain a close control and a sticky action area. | Described the former sheet’s close control and action area. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-297 | Apply | button | Apply | Closed the former sheet. The current Filter panel uses Done. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |

### Region: Feedback states

Shows example notifications, a status chip, an empty state, a loading skeleton, and a form-error summary.
Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-298 | Shared states | heading | Shared states | Names the feedback-state examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-299 | Show toast | button | Show toast | Shows the sample save notification. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: message=Saved<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-300 | Trigger toast hook | button | Trigger toast hook | Shows a toast with the message Kit notification. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-301 | Published | chip/badge | Published | Shows the positive Published status chip. | — | ☐ | ☐ | ☐ | ☐ | Options: tone=positive<br>Source: src/components/admin/ui/core.tsx#StatusChip |
| G-302 | No matching projects | empty state | No matching projects | Demonstrates an empty project search. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-303 | Try changing the filters or search terms. | text | Try changing the filters or search terms. | Suggests how to leave the empty state. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-304 | Clear filters | button | Clear filters | This example button has no click handler. Use Reset filters in the No matches example to clear the demo filters. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-305 | Loading project summary | loading state | Loading project summary | Shows an accessible loading skeleton. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status; aria-label=Loading project summary<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-306 | There is a problem | error message | There is a problem | Shows an assertive summary for the invalid Contact email and Visibility fields. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/admin/ui/core.tsx#ErrorSummary |
| G-307 | Contact email | link | Contact email | Moves to the invalid Contact email field. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: href=#kit-error-email<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-308 | Visibility | link | Visibility | Moves focus to the invalid Visibility radio group. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: href=#kit-radio<br>Source: src/components/admin/ui/core.tsx#ErrorSummary |
| G-309 | Enter a valid email address. | error message | Enter a valid email address. | Shows the email validation message in the error summary. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-310 | Notifications | notice | Notifications | Groups notifications. Each message announces itself politely, except danger alerts, which interrupt. | — | ☐ | ☐ | ☐ | ☐ | At 640–1023px, the bottom-right toast is offset above the fixed bottom navigation.<br>Options: role=region; position=bottom-right at 640px and wider; position=bottom-center below 640px<br>Source: src/components/admin/ui/toast.tsx#ToastProvider |
| G-311 | Saved | toast | Saved | Shows a timed example notification. No project was saved. | — | ☐ | ☐ | ☐ | ☐ | In dark theme, uses the raised admin surface with ink text.<br>Appears after Show toast is activated.<br>Options: role=status; aria-live=polite; default duration=5000ms<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-312 | Kit notification | toast | Kit notification | Announces the sample hook notification and dismisses it after its timeout. | — | ☐ | ☐ | ☐ | ☐ | In dark theme, uses the raised admin surface with ink text.<br>Appears after Trigger toast hook is activated.<br>Options: role=status; aria-live=polite; default duration=5000ms<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-313 | Dismiss notification | button | Dismiss notification | Dismisses an active toast. | On screen only | ☐ | ☐ | ☐ | ☐ | One dismiss button appears for each active toast; the default timer pauses while its region is hovered or focused.<br>Options: aria-label=Dismiss notification<br>Source: src/components/admin/ui/toast.tsx#Toast |

### Region: Guarded navigation and form actions

Starts saved, then demonstrates dirty-state changes, a navigation warning, and confirmation before discarding a form.
Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-314 | Guarded navigation | heading | Guarded navigation | Names the navigation and form-action examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-315 | This example has unsaved changes. | text | This example has unsaved changes. | Shows the dirty-form message after Mark dirty is activated. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-316 | This example is saved. | text | This example is saved. | Shows the initial message and returns to it after Save example or Mark saved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-317 | Mark dirty | button | Mark dirty | Turns on the leave warning. Choose Mark saved to clear it without saving data. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Mark saved; Mark dirty<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-318 | Leave this page | link | Leave this page | Navigates to the sample destination after confirmation when the form is dirty. | Navigates | ☐ | ☐ | ☐ | ☐ | Choose Mark dirty first. Check the warning on the sample link, shell links, Button link, Data table links and browser navigation. The sample page buttons update only the list.<br>Options: href=/admin/ui-kit?destination=example<br>Source: src/components/admin/ui/guarded-link.tsx#GuardedLink |
| G-319 | Unsaved changes | notice | Unsaved changes | Shows the FormActions status while the form is dirty. | — | ☐ | ☐ | ☐ | ☐ | Hidden after the Save example action clears the dirty state.<br>The sticky action bar sits above fixed bottom navigation through 767px.<br>Source: src/components/admin/ui/form-actions.tsx#FormActions |
| G-320 | Cancel | button | Cancel | Calls the sample cancel handler or opens a discard confirmation while dirty. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx#FormActions |
| G-321 | Save example | button | Save example | Prevents form submission and clears the sample dirty state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-D7 | Leave without saving? | dialog | Leave without saving? | Asks whether to stay or leave when the guarded link is activated with unsaved changes. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-318.<br>Source: src/components/admin/ui/guarded-link.tsx#GuardedLink |
| G-D8 | Discard unsaved changes? | dialog | Discard unsaved changes? | Asks whether to stay in the form or discard changes after Cancel is selected while dirty. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-320.<br>Source: src/components/admin/ui/form-actions.tsx#FormActions |

#### Dialog: Leave without saving?

Asks whether to stay or leave when the guarded link is activated with unsaved changes. (opened by `G-318`).
Source: src/components/admin/ui/guarded-link.tsx#GuardedLink
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The dialog is conditional on dirty state and a guarded link or browser history navigation attempt.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-322 | Your unsaved changes will be lost if you leave this page. | text | Your unsaved changes will be lost if you leave this page. | Explains the navigation warning. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/guarded-link.tsx#GuardedLink |
| G-323 | Close | icon button | Close | Closes the navigation warning. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx#Dialog |
| G-324 | Choose Stay to keep editing, or Leave to continue to the linked page. | text | Choose Stay to keep editing, or Leave to continue to the linked page. | Explains the navigation choices. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/guarded-link.tsx#GuardedLink |
| G-325 | Stay | button | Stay | Closes the warning and keeps the user on the form. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/guarded-link.tsx#GuardedLink |
| G-326 | Leave | button | Leave | Clears the dirty state and navigates to the guarded link destination. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/guarded-link.tsx#GuardedLink |

#### Dialog: Discard unsaved changes?

Asks whether to stay in the form or discard changes after Cancel is selected while dirty. (opened by `G-320`).
Source: src/components/admin/ui/form-actions.tsx#FormActions
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The dialog is conditional on a dirty form and a Cancel action.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-327 | Your changes will be lost if you discard them. | text | Your changes will be lost if you discard them. | Explains the discard confirmation. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx#FormActions |
| G-328 | Close | icon button | Close | Closes the discard confirmation. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: type=button<br>Source: src/components/admin/ui/dialogs.tsx#Dialog |
| G-329 | Choose Stay to keep editing, or Discard to close this form. | text | Choose Stay to keep editing, or Discard to close this form. | Explains the discard choices. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx#FormActions |
| G-330 | Stay | button | Stay | Closes the confirmation and keeps the form open. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx#FormActions |
| G-331 | Discard | button | Discard | Closes the confirmation and clears the dirty state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx#FormActions |

### Region: Shared admin foundation styles

Keeps the 240px sidebar or 72px rail within the viewport, with a 56px brand row and fixed utilities. Only the navigation scrolls to reveal current and focused links.
Source: styles/admin-foundation.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Shared admin kit styles

Defines light and dark workspace surfaces, control borders and focus colors. Aligns navigation, menus, dialogs, tables and notifications across officer pages.
Source: styles/admin-kit.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Admin reference compatibility styles

Provides scoped compatibility styling for the admin shell and its existing component classes.
Source: styles/reference-admin.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Meetings page styles

Defines the responsive layout and visual presentation for the Meetings page.
Source: styles/admin-page-meetings.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Settings page styles

Defines the responsive layout and visual presentation for the Settings page.
Source: styles/admin-page-settings.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Admin contrast overrides

Raises text and control contrast within the admin shell without changing public styles.
Source: styles/admin-contrast-overrides.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Admin component styles

Defines the shared admin page headers, cards, buttons, fields, tables, and responsive controls.
Source: styles/admin-ui.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Messages page styles

Keeps status and date details together, wraps message text, and separates notes and reply previews with a divider.
Source: styles/admin-page-messages.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-332 | UnknownAdminPage | feature | UnknownAdminPage | Routes unmatched admin addresses to the admin not-found screen after the existing access check; signed-out requests use the access gate. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/[...slug]/page.tsx |

## 2. D Dashboard (`/admin`)

Purpose: Shows what needs attention, the next meetings, term spending and recent activity in one responsive grid.

Source: app/(admin)/admin/page.tsx#AdminDashboardPage

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The shell top bar carries the only page title; the body starts with the greeting line.<br>Only assigned queues appear. Meetings requires Meetings access and spending requires Finances. Recent activity covers permitted changes across terms.<br>If the term changes, stop and verify the original term before using a link. Reload dashboard retries failed reads. Check working sections directly.

Elements listed: 42 (0 dialogs)

### Region: Dashboard greeting

Names the page in the top bar and greets the signed-in officer.
Source: app/(admin)/admin/page.tsx#AdminDashboardPage
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-101 | Dashboard | heading | Dashboard | Names the /admin page in the shell top bar. | — | ☐ | ☐ | ☐ | ☐ | DashboardTitle calls usePageTitle so the shell top bar shows the single h1; the page body carries no duplicate title or introduction.<br>Options: h1<br>Source: src/components/admin/dashboard/dashboard-title.tsx#DashboardTitle |
| D-102 | Time-aware greeting with the signed-in name | text | Time-aware greeting with the signed-in name | Greets the signed-in officer above the grid, outside any surface. | — | ☐ | ☐ | ☐ | ☐ | Rendered by app/(admin)/admin/page.tsx#AdminDashboardPage from dashboard-data#greetingLine using the Asia/Manila time of day and the first name from requireAdminSection displayName.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-103 | Manila date and current term line | text | Manila date and current term line | Shows the weekday, day, month and current term under the greeting. | — | ☐ | ☐ | ☐ | ☐ | Rendered by app/(admin)/admin/page.tsx#AdminDashboardPage from dashboard-data#formatDashboardDateLine and the scoped current term, e.g. Thursday, 1 October · 1st Semester 2026–27. If no published term can be resolved or the read fails, the dashboard shows “Current term unavailable”. If the term changes during loading, term-specific tasks and figures are withheld. Check the term with a council admin and choose Reload dashboard before relying on tasks, meetings or figures. Messages and activity can still appear. A successful empty queue says “No tasks to show on your dashboard”; a failed or partial read names the missing section instead.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-104 | dashboard-welcome | notice | dashboard-welcome | Anchors the first-visit guided tour to the greeting paragraph. | — | ☐ | ☐ | ☐ | ☐ | The tour starts here and skips hidden targets.<br>Options: data-tour=dashboard-welcome; carries the dash-greeting paragraph<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-01 | Page title | feature | Page title | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The shell top bar names the page Dashboard with no duplicate title in the body.<br>Names the page in the top bar and greets the signed-in officer.<br>Source: src/components/admin/dashboard/dashboard-title.tsx#DashboardTitle |
| D-06 | Welcome tour | feature | Welcome tour | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The tour covers visible stops from Welcome through Account menu. Hidden steps are skipped.<br>Introduces the dashboard through visible tour steps.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-09 | Legacy sections removed | feature | Legacy sections removed | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | Stat tiles, Getting started and duplicate headings are gone.<br>Keeps removed legacy sections out of the page.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Region: To do

Shows attention links or the empty state.
Source: src/components/admin/dashboard/attention-list.tsx#AttentionList
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-105 | To do | heading | To do | Names the to-do block. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/ui/surface.tsx#Surface renders the block title as an h2. The dashboard tour explains the queues. The shared concise help list has no inline tip for dashboard.todo.<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-106 | To do | list | To do | Shows up to six links for New messages, records Waiting for review, Approved private expenses and permitted payment and excuse reviews. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/dashboard/dashboard-data.ts#buildAttention groups related tasks when needed to keep every available queue in the list.<br>Review pending payments requires Payments access and opens one payable filtered to pending submissions. The dashboard checks explicit current-term associations first, then unassigned payables with a submission during this term in Manila. The payable page covers all pending submissions for that payable.<br>Review pending excuses requires Event attendance access and opens the Excuses tab for one event dated this term with a Submitted or Appealed request. Only the event code or payable ID is needed for navigation. Review details stay on the destination page.<br>Return after review for the next queue. A successful empty queue says “No tasks to show on your dashboard”. If a check fails or the term changes, the status identifies affected sections, says the list may be incomplete and offers Reload dashboard. Other available links remain usable.<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-107 | dash-todo-row | list item template | dash-todo-row | Shows a 20px icon, the text with a meta line, and a trailing chevron; the whole 48px row is the link. | — | ☐ | ☐ | ☐ | ☐ | Options: row min-height=48px; icon=20px; whole row is the link<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-108 | No tasks to show on your dashboard. | empty state | No tasks to show on your dashboard. | This covers only the queues the dashboard checked. If a permitted queue could not be checked, the To do card names the missing sections and warns that the list may be incomplete. Use the Payments and Event attendance links when offered to check other dates. Dashboard-only accounts get access guidance instead. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-02 | To do | feature | To do | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ☐ | Up to six links cover New messages and current-term records Waiting for review, Approved private expenses, pending payments and pending excuses or appeals. Groups can open a list. Meetings and account access are separate.<br>Lists actionable work without inventing meeting or access tasks.<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-08 | Keyboard and contrast | feature | Keyboard and contrast | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ☐ | Rows are links and the activity content measures the shared dialog-body scroller for keyboard access. Escape precedence for help inside the dialog remains a reproduced shared-kit verification gap.<br>Keeps to-do rows and the dialog usable by keyboard.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Region: Next meetings

Shows the next meetings and a link to the meetings register.
Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-109 | Next meetings | heading | Next meetings | Names the next-meetings block. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/ui/surface.tsx#Surface renders the block title as an h2 with a HelpTip.<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |
| D-110 | All meetings | link | All meetings | Opens the meetings register. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/meetings<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |
| D-111 | Next meetings | list | Next meetings | Shows the next three upcoming meetings ordered by date. | — | ☐ | ☐ | ☐ | ☐ | Upcoming meetings are selected by src/components/admin/dashboard/dashboard-data.ts#selectUpcomingMeetings on the Asia/Manila calendar day.<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |
| D-112 | dash-meeting-item | list item template | dash-meeting-item | Shows the meeting date, title, time and available venue. No time listed means the time is missing. | — | ☐ | ☐ | ☐ | ☐ | Options: badge=40x40; meta example=4:00 PM, SSC Conference Hall<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |
| D-113 | No meetings scheduled from today onward. | empty state | No meetings scheduled from today onward. | This means the schedule was checked and no upcoming meetings were found. Without a current term or if the check fails, the card says “Meetings are temporarily unavailable.” Check the term and reload before relying on the schedule. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |
| D-04 | Next meetings | feature | Next meetings | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The next three meetings show month-over-day badges with time and venue.<br>Shows the next three meetings with date badges.<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |

### Region: Spending and recent activity

Shows term spending beside readable audit entries.
Source: app/(admin)/admin/page.tsx#AdminDashboardPage
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-03 | Balance figure | feature | Balance figure | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The term balance appears exactly once, as the Spending block header figure.<br>Shows the term balance once, in the Spending block header.<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-05 | Spending this term | feature | Spending this term | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The chart ranks up to five categories by amount and combines any remaining categories in one row.<br>The combined row never reuses a category name, even when Other is a real category.<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-07 | Responsive grid | feature | Responsive grid | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | Row pairs keep equal heights with 24px gaps at desktop and stack below 768px.<br>Keeps row pairs at equal heights with 24px gaps.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Region: Spending this term

Shows the balance figure and the category rows.
Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-114 | Spending this term | heading | Spending this term | Names the term-spending block. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/ui/surface.tsx#Surface renders the block title as an h2 with a HelpTip.<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-115 | Available balance | text | Available balance | Shows the term balance in the Spending header. Balance unavailable means the term or funds could not be confirmed. Do not treat it as zero. | — | ☐ | ☐ | ☐ | ☐ | Balance is funds.availableCents formatted as money. Admin spending includes Approved private expenses. Public Spent uses published expenses in Automatic mode or the saved manual amount. Negative balance means spending and commitments exceed funds.<br>Options: figure=20/28/600 tabular; label=12/16 muted Available balance<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-116 | Open finances | link | Open finances | Opens the finances register. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/finances<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-117 | dash-spend-list | list | dash-spend-list | Shows up to five categories by amount. If there are more, the sixth row combines the rest. Its label is Other unless a category already uses that name, even one in the combined row. The next choices are Other categories, Other categories (2) and so on until the label is unique. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/dashboard/dashboard-data.ts#spendingByCategory adds positive, non-voided expenses dated within the term in whole cents.<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-118 | dash-spend-row | list item template | dash-spend-row | Shows the category label, an 8px primary bar on a sunken track, the right-aligned amount and the muted percent; columns align across rows. | — | ☐ | ☐ | ☐ | ☐ | Bars grow from zero in 400ms with a 40ms stagger; static under reduced motion. Bar width matches the printed percentage; percentages sum to 100.<br>Options: amount uses src/components/admin/dashboard/dashboard-data.ts#formatCategoryMoney; bar width uses row.share; percentage uses row.percent<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-119 | No spending recorded yet. | empty state | No spending recorded yet. | The ledger loaded for the current term and has no non-voided expenses, so the card says “No spending recorded yet.” If entries load but none qualify for this term, it says “No spending this term yet.” If the term or expenses cannot be read, it says “Spending is temporarily unavailable.” Use Reload dashboard to check again. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |

### Region: Recent activity

Shows audit entries with names, plus the View-all dialog.
Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-120 | Recent activity | heading | Recent activity | Names the recent-activity block. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/ui/surface.tsx#Surface renders the block title as an h2 with a HelpTip.<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-121 | Recent activity | list | Recent activity | Shows up to four recent readable activity groups with relative times; View all shows up to 50 readable entries from the newest 200 audit entries, with consecutive repeats grouped. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/dashboard/dashboard-data.ts#resolveRecentRows uses audit labels across terms. A generic name can appear. Never match a historical item by a current name alone.<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-122 | dash-scroll | list | dash-scroll | Wraps the recent-activity rows and becomes a labelled, keyboard-focusable region only while it really scrolls. | — | ☐ | ☐ | ☐ | ☐ | Satisfies scrollable-region-focusable without adding a phantom tab stop when the list fits. In the activity dialog, dash-dialog-content measures the shared dialog body and becomes its keyboard target without adding another scroller.<br>Options: tabindex and role=region are added after measurement<br>Source: src/components/admin/dashboard/scroll-region.tsx#ScrollRegion |
| D-123 | dash-activity-row | list item template | dash-activity-row | Shows the actor, a readable action and the entity name, with a relative-time meta line; rows are not links. | — | ☐ | ☐ | ☐ | ☐ | Action, entity and time formatting use src/components/admin/dashboard/dashboard-data.ts.<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-124 | No recent activity to show you. | empty state | No recent activity to show you. | Shown when no entries in the dashboard’s recent window are readable for this officer; older entries may exist. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status; initial rendering is not proof of a live announcement<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-125 | View all | button | View all | Opens the recent-activity dialog for up to 50 readable entries from the newest 200 audit entries. | — | ☐ | ☐ | ☐ | ☐ | Options: dialog size=md; keyboard: focuses the dialog title on open<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |

### Region: Loading state

Shows the route loader while the page loads.
Source: app/(admin)/admin/loading.tsx#AdminLoading
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-126 | Loading page | loading state | Loading page | Wait for the dashboard before checking totals. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/public/route-pending-overlay.tsx#RouteLoadingFallback |

### Region: Error state

Shows a heading and recovery controls if the admin route fails.
Source: app/(admin)/admin/error.tsx#AdminError
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-127 | Reload this page | button | Reload this page | Reloading can discard unsaved changes. Keep any support code. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| D-128 | This page couldn’t load | heading | This page couldn’t load | Names the admin route error state. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| D-129 | Try again | button | Try again | Retries rendering the dashboard route. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| D-130 | Go to the public board | link | Go to the public board | Leaves the dashboard for the public site. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /<br>Source: app/(admin)/admin/error.tsx#AdminError |

### Region: Dashboard page styles

Sets the greeting, the 12-column grid, block rows, badges, bars and dialog trigger from tokens only.
Source: styles/admin-page-dashboard.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Dashboard data helpers

Builds the attention items, upcoming meetings, spending rows, recent activity and the greeting and date lines.
Source: src/components/admin/dashboard/dashboard-data.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Dashboard scroll region

Makes overflowing block lists keyboard reachable. In the activity dialog it measures the existing body scroller, preserving one scroll area.
Source: src/components/admin/dashboard/scroll-region.tsx#ScrollRegion
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Dashboard component barrel

Re-exports the dashboard components and helpers that the route and the app shell import.
Source: src/components/admin/dashboard/index.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Dashboard help content

Explains attention items, meetings, term spending, balance rules and the private activity feed.
Source: src/components/admin/help/content/dashboard.ts#content
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Dashboard tour

Guides first-time officers through visible permitted blocks, then Menu and Account menu.
Source: src/components/admin/help/tours/dashboard.ts#tour
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Review queues and recovery

Open the permitted queue, review the item there and return for the next queue. A missing link cannot rule out other work.
Source: app/(admin)/admin/page.tsx#AdminDashboardPage
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-131 | Review pending payments | link | Review pending payments | Opens one payable’s pending submissions. Verify the date and term, especially on an unassigned payable. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/dashboard/dashboard-data.ts |
| D-132 | Review pending excuses | link | Review pending excuses | Opens one event’s Excuses tab for a submitted request or appeal. Check the event before deciding. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/dashboard/dashboard-data.ts |
| D-133 | Reload dashboard | button | Reload dashboard | Rechecks unavailable data. After a term change verify the term again before opening a task. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

## 3. MS Messages (`/admin/messages`)

Purpose: Read feedback and keep track of what the council did about it.

Source: app/(admin)/admin/messages/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Match the topic and time before acting. Clear search and filters if needed. Reopening a Resolved message requires corrections and a 10–500 character reason.<br>Reply by email requires a primary admin, enabled replies and a supplied address. Match the recipient and keep private notes out of Send reply.<br>The shared viewport frame extends the message surface to the bottom padding. The table or phone list owns scrolling; short viewports allow the page to scroll and keep at least 240 px of rows.<br>Messages are read through adminReader.listMessages, so test-mode saves appear after revalidation and reload.<br>Search text, status, topic, sort, page and the selected message live in the URL query (?q=&status=&topic=&sort=&page=&id=); reload and Back restore the exact view.<br>The page is protected by requireAdminSection('messages'). A page-specific error state is defined in app/(admin)/admin/messages/error.tsx.<br>The five-step tour targets the visible desktop table or phone list; hidden desktop anchors must not skip phone steps.

Elements listed: 32 (0 dialogs)

### Region: Page header

Names the page in the top bar. Use Take a tour in the account menu where offered.
Source: app/(admin)/admin/messages/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MS-101 | Messages | heading | Messages | The top bar h1 only; no second title in the page body and no primary action, because messages arrive through the public feedback form. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/messages/page.tsx |

### Region: Search, filters, and message list

Lets the officer find threads by text, status and topic, then pick one to read.
Source: src/components/admin/messages/messages-view.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MS-01 | List and status filters | feature | List and status filters | Tracks the message list and status filters. | — | ✅ | ✅ | ⚠️ | ☐ | Legacy note unknown; the pre-W5 checklist snapshot was unavailable.<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-102 | Search messages | input(search) | Search messages | Filters the list by sender, topic, or message text with a 300 ms debounce; the text lives in ?q=. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |
| MS-103 | Status | radio group | Status | In Filter, choose one status. Counts reflect the other filters. Reset clears status and topics but keeps the search. The status is stored in ?status=. | — | ☐ | ☐ | ☐ | ☐ | Options: All; New; In review; Resolved<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-104 | Topic | select | Topic | TOPIC checkbox group inside Filter. Ticking two topics shows their union. One ?topic= value stores comma-separated topics, or a JSON array when a topic itself contains a comma. On phones Filter is a centered dialog. | — | ☐ | ☐ | ☐ | ☐ | These are examples. Available topics depend on the messages and filters. Selected topics stay visible at zero matches. Clear all topic checkboxes to include every topic.<br>Options: Funds; Projects; Records; Other topics in the message list<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-105 | Result count | text | Result count | The surface header states the result, e.g. “4 messages” or “2 of 4 messages”, and is wrapped in a polite live region so a filter change is announced. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |
| MS-106 | Message threads | list | Message threads | One ScrollTable inside the single surface: Received, From, Topic, Message (one line, ellipsis) and Status. The whole row opens the detail dialog, which is ?id= in the URL. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |
| MS-107 | Message row template | list item template | Message row template | New messages carry a 6 px primary dot before From and 500 weight (the row label carries the same news for assistive technology). Under 768 px the table is replaced by rows: “From · Topic” as the primary line, the first 60 characters of the message muted beneath it, and the status chip plus the time trailing. | — | ☐ | ☐ | ☐ | ☐ | Rows are at least 72 px tall for touch.<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-108 | No messages yet | empty state | No messages yet | Shows when the inbox itself is empty; new student messages appear here. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |
| MS-109 | No messages match these filters | empty state | No messages match these filters | Shows when filters hide every message, with a 20 px line icon in a primary-soft medallion, the list of active filters spelled out, and a single secondary “Clear search and filters” action. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |
| MS-110 | Clear search and filters | button | Clear search and filters | Removes search, status and topic filters and returns to page 1, preserving the sort order and unrelated query values. The toolbar’s Clear-all is hidden while this action is showing. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |

### Region: Message detail

Shows the selected thread, its council status control, and internal notes.
Source: src/components/admin/messages/message-detail.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MS-02 | Message details | feature | Message details | Tracks the message detail view for a selected thread. | — | ✅ | ✅ | ⚠️ | ☐ | Legacy note unknown; the pre-W5 checklist snapshot was unavailable.<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-111 | Close | link | Close | Close or Escape returns from a nested step first. From message details, choose Keep editing or Discard changes if prompted. Closing clears ?id= and keeps the filters. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-112 | Message topic | heading | Message topic | Check the topic, sender, time and History. The reply address is restricted to authorized replies. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-03 | Change status (New → In review → Resolved) | feature | Change status (New → In review → Resolved) | Tracks changing a message through its council review statuses. | — | ✅ | ✅ | ⚠️ | ☐ | Legacy note unknown; the pre-W5 checklist snapshot was unavailable.<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-113 | Status | radio group | Status | Opening a message preserves its current status. Choose In review or Resolved and Save. On conflict reload and check the current status first. | On screen only | ☐ | ☐ | ☐ | ☐ | The control disables with a “Saving…” notice while the save is in flight, so it cannot double-submit.<br>Options: New; In review; Resolved<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-114 | Status save error | error message | Status save error | Choose Reload on conflict. A newer version can replace your selection with the saved status. Check that status and your note drafts before deciding whether to select a change again. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-115 | Internal notes | list | Internal notes | Add note stages private text marked Unsaved. Save commits staged notes and the current note after any status change. | — | ☐ | ☐ | ☐ | ☐ | Stored notes contain text only. Neither old nor newly added notes display invented author or time metadata.<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-116 | No notes yet. | text | No notes yet. | Shows when the message has no internal notes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-117 | Add an internal note | textarea | Add an internal note | Draft up to 1,000 characters. The counter appears at 800. Save can set an unconfirmed note aside for review. | — | ☐ | ☐ | ☐ | ☐ | The native character limit remains active even while the counter is hidden.<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-118 | Save | button | Save | Saves status before notes. If only a note fails, check saved notes before retrying that note. A reply draft can keep the dialog open. | Saves to site | ☐ | ☐ | ☐ | ☐ | A synchronous busy guard prevents duplicate writes while a request is pending.<br>Options: primary button with loading state<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-119 | Couldn't confirm whether your note was saved. | error message | Couldn't confirm whether your note was saved. | An unconfirmed note is set aside. Ordinary Save skips it. Check saved notes before restoring any text. | — | ☐ | ☐ | ☐ | ☐ | If only the note fails, the successfully saved status is retained.<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-120 | Saved | toast | Saved | Confirms the submitted status and notes in the current mode. Check Test mode and any unconfirmed notes separately. A reply still needs Send reply. | — | ☐ | ☐ | ☐ | ☐ | A saved status or note does not confirm email delivery.<br>The success message is the same in fixture and live modes.<br>Options: Saved<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-121 | Invalid message selection | feature | Invalid message selection | Unknown, empty and oversized ?id= values are removed without opening an empty dialog. No detail placeholder remains on the list. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |
| MS-122 | Loading page | loading state | Loading page | Wait for Messages to load before searching. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/route-pending-overlay.tsx |
| MS-123 | Could not load messages | error message | Could not load messages | Choose Retry to refresh the Messages list. | — | ☐ | ☐ | ☐ | ☐ | The separate route error screen offers Try again and Back to dashboard.<br>Source: src/components/admin/messages/message-load-error.tsx |
| MS-124 | Try again | button | Try again | Retries loading the messages route. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/messages/error.tsx |
| MS-125 | Back to dashboard | link | Back to dashboard | Opens the admin dashboard from the messages error state. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/messages/error.tsx |
| MS-126 | Check saved notes | button | Check saved notes | Compare the unconfirmed draft with saved notes. Use Restore to draft only after confirming that note is missing. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-127 | Reply by email | button | Reply by email | Opens a separate composer when permitted. Verify the recipient before sending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-128 | Send reply | button | Send reply | Sends the reply separately from Save. A test reply does not confirm delivery. If sent but History failed, do not resend. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-129 | Check delivery | button | Check delivery | Inspect History after an uncertain send. Missing history cannot rule out delivery. Escalate before considering Send again anyway. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |

## 4. P Projects (`/admin/projects`)

Purpose: Review council projects and choose which ones appear on the Student Portal.

Source: app/(admin)/admin/projects/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Confirm the term in New project. If creation loses its reply, retry only in that same dialog with unchanged details and the same term. If it closed, the term changed or a draft may already exist, check the original list first.<br>The shared list frame fills the viewport below the top bar. Only the table or phone list scrolls; short viewports allow page scrolling and retain at least 240 px of rows. Tablet table spacing keeps the Budget column in view beside the collapsed sidebar.<br>G2 initial capture groups report no horizontal overflow at 390x844 (4 captures per theme), 768x1024 (2 per theme), and 1440x900 (2 per theme).

Elements listed: 84 (3 dialogs)

### Region: Administration sidebar

Council administration links open the dashboard and management pages.
Source: src/components/admin/admin-shell.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-101 | Skip to main content | link | Skip to main content | Skip to main content. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-102 | FTE SSC Student Portal | link | FTE SSC Student Portal | Open the Dashboard. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-103 | Overview | heading | Overview | Groups Dashboard, Messages and, for primary admins, Approvals. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-104 | Dashboard | link | Dashboard | Open the Dashboard. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-105 | Messages | link | Messages | Open Messages. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-106 | Manage | heading | Manage | Groups Projects, Events, Event attendance, Finances, Payments, Records, Clearance and Meetings according to access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-107 | Projects | link | Projects | Open Projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Active on this route.<br>Source: src/components/admin/admin-shell.tsx |
| P-108 | Finances | link | Finances | Open Finances. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-109 | Records | link | Records | Open Records. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-110 | Meetings | link | Meetings | Open Meetings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-111 | Setup | heading | Setup | Groups Officers, Student roster, Settings and Trash according to access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-112 | Officers | link | Officers | Open Officers. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-113 | Settings | link | Settings | Open Settings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-114 | Expand sidebar | button | Expand sidebar | Expand or collapse the 72px icon rail; remember the choice in local storage. | — | ☐ | ☐ | ☐ | ☐ | Options: Expand sidebar; Collapse sidebar; fte-admin-rail<br>Source: src/components/admin/admin-shell.tsx |

### Region: Top bar

Check the title and term. Use the account menu for theme and public site.
Source: src/components/admin/admin-shell.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-115 | Projects | heading | Projects | Shows the page title. Dashboard is in navigation. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-116 | Term | chip/badge | Term | Shows the current period. Only primary admins can open Terms from here. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-117 | Switch to {next} theme | menu item | Switch to {next} theme | Switch to the other theme. | On screen only | ☐ | ☐ | ☐ | ☐ | Accessible name and title are Switch to light theme or Switch to dark theme, based on the resolved theme.<br>Options: light; dark<br>Source: src/components/admin/admin-shell.tsx |
| P-118 | View public site | link | View public site | Open the public site from the sidebar or account menu. | Navigates | ☐ | ☐ | ☐ | ☐ | The same link is available in the mobile More sheet.<br>Source: src/components/admin/admin-shell.tsx |
| P-119 | Account menu | button | Account menu | Open the menu at your initial. | — | ☐ | ☐ | ☐ | ☐ | Check the displayed identity and any Test mode notice.<br>Source: src/components/admin/admin-shell.tsx |
| P-120 | Menu | button | Menu | Opens mobile navigation from the top bar. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |

### Region: Test mode notice

Explains that changes stay on this computer and do not reach the live site.
Source: src/components/admin/admin-shell.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-121 | Test mode | notice | Test mode | In the account menu, warns that changes stay on this computer and do not reach the public site. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |

### Region: Page title and primary action

Names the page in the top bar and offers one primary New project action in the toolbar.
Source: src/components/admin/projects/list/projects-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-01 | Page title | feature | Page title | Shows the Projects title in the top bar through usePageTitle; the toolbar carries the single New project action. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-122 | Projects | heading | Projects | Show the page title in the top bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-123 | New project | button | New project | Open the New project dialog when a term is available. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |

### Region: Removed: project summary tiles

The four stat tiles are gone; the result count in the list surface header replaces them.
Source: src/components/admin/projects/list/projects-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-02 | Summary tiles (All / Ongoing / Completed / Proposed) | feature | Summary tiles (All / Ongoing / Completed / Proposed) | Four counts used to sit above the list and link to the filtered project list; the v3 rebuild removes every stat tile, so the result count in the list surface header is the only count above the table. | — | ✅ | ✅ | ✅ | ✅ | The v3 art direction forbids stat-tile rows on list pages; the Filter menu still offers the same status choices, and the result count tells the officer how many projects match.<br>Source: app/(admin)/admin/projects/page.tsx |
| P-124 | Removed summary tiles | text | Removed summary tiles | No stat tiles render on the projects list. | — | ☐ | ☐ | ☐ | ☐ | See P-129 for the number of matching projects.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |

### Region: Project list

Search, filter, sort, and page the projects; each row links once to its editor.
Source: src/components/admin/projects/list/projects-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-125 | Projects | section | Projects | Group the project list controls and table. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-03 | Search, status filter, sort | feature | Search, status filter, sort | Keep project search, status filtering, sorting, and page number in the page address. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-126 | Project name | input(search) | Project name | Search projects by name or ID. | On screen only | ☐ | ☐ | ☐ | ☐ | Debounced 300 ms; kept in ?q=.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-127 | Filter | menu | Filter | Choose Status and Public page. Reset clears those groups and keeps the search. Clear all also clears the search. | On screen only | ☐ | ☐ | ☐ | ☐ | Kept in ?status= and ?visibility=. Counts are contextual to the search and the other group.<br>Options: All; Proposed; Ongoing; Completed; Any; Public; Hidden<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-128 | Sort | button | Sort | Sort the list by name, newest, or status through the Sort menu. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Name A–Z; Newest; Status<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-129 | {n} projects | text | {n} projects | Shows the matching count, using project for one and projects otherwise. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-helpers.ts |
| P-06 | New project | feature | New project | Create a private draft for the displayed term and open its editor. | — | ✅ | ✅ | ✅ | ✅ | The sandbox accepts the generated project form, shows the result toast, redirects to its editor, and keeps the project in the list after reload.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-D1 | New project | dialog | New project | Check the displayed term and enter the project details. Only Create project submits the draft and opens the editor. | — | ☐ | ☐ | ☐ | ☐ | Opened by P-123.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-04 | Project table | feature | Project table | List the projects with name, status, public page, budget used and updated; rows become compact rows on phones. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-140 | Projects | table | Projects | List the projects from the admin reader. | — | ☐ | ☐ | ☐ | ☐ | Desktop columns: Name, Status, Public page, Budget used, Updated. Twenty-five rows per page on desktop, ten on phones. The Card details column is removed; the list DTO carries an optional updated stamp that renders the Updated column.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-141 | Council projects: status, public page, budget used and updated | text | Council projects: status, public page, budget used and updated | Provide the table caption. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-142 | Name | table column | Name | Show the project name with its muted /projects/{slug} address; the whole row opens the editor. | Navigates | ☐ | ☐ | ☐ | ☐ | Route: /admin/projects/{project.slug}/edit. No underlined links sit inside rows.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-143 | Status | table column | Status | Show the project status chip. | — | ☐ | ☐ | ☐ | ☐ | Options: Completed; Ongoing; Proposed<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-144 | Public page | table column | Public page | Shown requires a published project with its separate page visible. A Hidden project can still have a public card. Check the term and the signed-out view before sharing a link. | — | ☐ | ☐ | ☐ | ☐ | Options: Shown; Hidden<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-145 | Removed: Card details column | text | Removed: Card details column | The bare Card details column is gone. | — | ☐ | ☐ | ☐ | ☐ | Removed in the v3 rebuild.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-146 | Budget used | table column | Budget used | Show the spent and planned peso amounts, right-aligned, with a thin 4px bar underneath. | — | ☐ | ☐ | ☐ | ☐ | Projects without a planned budget show No budget set.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-05 | One way to edit | feature | One way to edit | Give each row exactly one link to its editor. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-147 | Project row | list item template | Project row | Show each project with status, visibility, and budget. | — | ☐ | ☐ | ☐ | ☐ | Example rows from the fixture: PROJ-2026-001 Project Basa (Completed); PROJ-2026-002 Teaching Laboratory Revitalization (Ongoing); PROJ-2026-003 Peer Mentoring Hub (Proposed); PROJ-2026-004 Learning Access Toolkit (Completed); PROJ-2026-005 Digital Portfolio Lab (Ongoing); PROJ-2026-006 Community Teaching Clinic (Proposed); PROJ-2026-007 Student Accessibility Wayfinding (Completed); PROJ-2026-008 Practice Teaching Exchange (Ongoing).<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-148 | Project pages | section | Project pages | Use Previous or Next when results span several pages. | On screen only | ☐ | ☐ | ☐ | ☐ | Twenty-five rows per page on desktop, ten on phones; page number kept in ?page= and paged with push.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-149 | No projects yet | empty state | No projects yet | Explain there are no projects; use the toolbar New project action to add one. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-150 | No projects match these filters | empty state | No projects match these filters | Choose Clear filters to clear the search, status and public-page filter. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-151 | Removed: helper footer | text | Removed: helper footer | The Open-a-project helper sentence is gone. | — | ☐ | ☐ | ☐ | ☐ | Removed in the v3 rebuild.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |

#### Dialog: New project

Check the displayed term and enter the project details. Only Create project submits the draft and opens the editor. (opened by `P-123`).
Source: src/components/admin/projects/list/new-project-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: IDs are generated by the DAL and never typed. Closing clears the form. If creation succeeded but the editor did not open, use Reload Projects and locate the saved draft. If a name has no ASCII slug-safe characters, submission opens a custom web address field. Escape and backdrop dismissal are ignored while the create action is pending. A valid sandbox submission shows the create result toast, opens the new project's editor, and persists in the sandbox store after reload.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-130 | Project name | input(text) | Project name | Enter the project name for the draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Required, 3–120 characters.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-131 | Web address: /projects/{auto-slug} | text | Web address: /projects/{auto-slug} | Preview the address generated from the name. | — | ☐ | ☐ | ☐ | ☐ | If no lowercase letters or numbers remain in the generated address, form validation reveals the custom address field.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-132 | Change | button | Change | Reveal the editable web address field. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-133 | Web address | input(text) | Web address | Enter a custom address with lowercase letters, numbers, and hyphens. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-134 | Status | radio group | Status | Choose the work status. Even Completed starts private. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Completed; Ongoing; Proposed<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-135 | Short summary | textarea | Short summary | Enter one or two sentences for the project card. | On screen only | ☐ | ☐ | ☐ | ☐ | 280 characters max with a counter.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-136 | Draft by default | text | Draft by default | New projects start as drafts. Review and publish the saved version from the editor. | — | ☐ | ☐ | ☐ | ☐ | Creation sends published=false.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-137 | Cancel | button | Cancel | Closes an unchanged form. For unsaved edits, choose Stay to keep editing or Discard to close. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-138 | Create project | button | Create project | Creates a private draft. If the message confirms a save in the reviewed term, choose Reload Projects and locate that draft. A request to review the term alone does not confirm a save. For an unconfirmed save, retry only in this dialog with unchanged details and term. | Saves to site | ☐ | ☐ | ☐ | ☐ | Keeps its accessible name while showing loading; it cannot double-submit. The dialog remains open until the result arrives.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-139 | There is a problem | error message | There is a problem | Review the validation summary and correct the listed fields before submitting again. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |

### Region: Project rows on small screens

Show each project as a labelled card under 768 px through the kit table.
Source: src/components/admin/projects/list/projects-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-152 | Project cards | list | Project cards | Show one card for each project. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-153 | Project card | list item template | Project card | Show the name, the status and budget meta line, and the public-page chip. | — | ☐ | ☐ | ☐ | ☐ | Tapping the row opens /admin/projects/{project.slug}/edit.<br>Options: Ongoing · ₱12,000 of ₱20,000<br>Source: src/components/admin/projects/list/projects-explorer.tsx |

### Region: Mobile navigation

Open an admin destination from the mobile navigation bar.
Source: src/components/admin/admin-shell.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-154 | Dashboard | link | Dashboard | Open the Dashboard. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-155 | Finances | link | Finances | Open Finances. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-156 | Projects | link | Projects | Open Projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Active on this route.<br>Source: src/components/admin/admin-shell.tsx |
| P-157 | Records | link | Records | Open Records. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-158 | More | button | More | Open permitted sections and account actions. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-D3 | More | dialog | More | Show admin links omitted from the mobile navigation bar. | — | ☐ | ☐ | ☐ | ☐ | Opened by P-120.<br>Source: src/components/ui/responsive-dialog.tsx |
| P-D4 | Account | menu | Account | Show the signed-in account and its actions. | — | ☐ | ☐ | ☐ | ☐ | Opened by P-119.<br>Source: src/components/ui/responsive-dialog.tsx |

#### Dialog: More

Show admin links omitted from the mobile navigation bar. (opened by `P-120`).
Source: src/components/ui/responsive-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The top-bar Menu and mobile More buttons open the same sheet.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-159 | Overview | heading | Overview | Group the remaining overview link. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-160 | Messages | link | Messages | Open Messages. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-161 | Manage | heading | Manage | Group the remaining management link. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-162 | Meetings | link | Meetings | Open Meetings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-163 | Setup | heading | Setup | Group the setup links. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-164 | Officers | link | Officers | Open Officers. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-165 | Settings | link | Settings | Open Settings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-166 | View public site | link | View public site | Open the public site. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-167 | Sign out | button | Sign out | Cancel any discard prompt and reconcile scanner phones before signing out. | Navigates | ☐ | ☐ | ☐ | ☐ | A partial sign-out may leave other sessions active. Secure the device and tell the administrator.<br>Source: src/components/admin/admin-shell.tsx |
| P-168 | Close | button | Close | Dismiss More. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/ui/responsive-dialog.tsx |

#### Dialog: Account

Show the signed-in account and its actions. (opened by `P-119`).
Source: src/components/ui/responsive-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Take a tour appears when a tour is available.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-169 | Signed in | text | Signed in | Show the current account identity. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-170 | View public site | link | View public site | Open the public site. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-171 | Sign out | button | Sign out | Cancel any discard prompt and reconcile scanner phones before signing out. | Navigates | ☐ | ☐ | ☐ | ☐ | A partial sign-out may leave other sessions active. Secure the device and tell the administrator.<br>Source: src/components/admin/admin-shell.tsx |
| P-172 | Account menu | text | Account menu | Dismiss with Escape or the account button. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |

### Region: Loading and error states

Shows the shared loader and recovery actions.
Source: app/(admin)/admin/loading.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-173 | Loading page | loading state | Loading page | Wait for the register to open. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/route-pending-overlay.tsx |
| P-174 | This page couldn’t load | error message | This page couldn’t load | Try again or go back to Dashboard. Reload this page can discard edits. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-175 | Try again | button | Try again | Retry loading the page. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-176 | Back to dashboard | link | Back to dashboard | Open the Dashboard. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-177 | Support code: {supportCode} | text | Support code: {supportCode} | Show the error digest when one is available. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-178 | Could not load projects | error message | Could not load projects | When the projects reader fails, ProjectsLoadError renders the shared LoadError state with a Retry that refreshes the route; the top-bar title still reads Projects (Project in the editor). | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/projects-load-error.tsx |

### Region: Projects page styles

Provides the list layout (toolbar alignment, table columns, pagination bar) from tokens only; page CSS is layout only.
Source: styles/admin-page-projects.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Projects list helpers

Builds page-size, status and visibility filters, sort options, and URL-state parsing for the projects explorer.
Source: src/components/admin/projects/list/projects-helpers.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Projects help content

Documents what an officer does on the projects list, what the public sees, and the supported changes.
Source: src/components/admin/help/content/projects.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Projects tour

Replays the guided tour of the projects list toolbar, surface, and creation dialog.
Source: src/components/admin/help/tours/projects.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

## 5. E Edit Project (`/admin/projects/[slug]/edit`)

Purpose: Update a project record, choose what the public can see, and save supported changes.

Source: app/(admin)/admin/projects/[slug]/edit/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Check the term, address, dates, budget and evidence. Save changes before Publish project. Verify the card, separate page and visible sections signed out.<br>Turning off Public page can leave a published card. To hide amount, timeline and committee there too, turn off their card switch. Give a reason when prompted.<br>Preserve draft text privately after a lost save or publication reply. Reload and compare the saved details and public state before acting again.<br>Historical G2 crawl: Project Basa showed 540 visible main words at 390x844 with no horizontal overflow; at 768x1024 and 1440x900 its scroll width was 1487px and overflowed. Captures reported console errors; runtime was not rechecked for this package.<br>During earlier EDIT verification, the 3002 sandbox route loaded the editor and /access returned 200. Browser captures at 320, 390, 768, 1024 and 1440 reported document width equal to the viewport; the page was not checked against the owner server.

Elements listed: 145 (2 dialogs)

### Region: Project heading and section navigation

Names the project, provides route actions, and links to each editor section.
Source: src/components/admin/projects/project-editor-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-101 | Project name | heading | Project name | Shows the current project name in the top bar with a Projects parent breadcrumb, set through usePageTitle; no second title renders in the page body. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-102 | View public page | link | View public page | Opens the public page in a new tab when available. If the toolbar shows Check publication, reload and verify the saved state before sharing a link. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/editor-toolbar.tsx |
| E-103 | Editor route | section | Editor route | Loads the project and its pickers on the server. The editor sends the rendered version with changes and deletion requests. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/projects/[slug]/edit/page.tsx |
| E-104 | History | button | History | Opens the project change history with reasons. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/history.tsx#HistoryButton |
| E-105 | Editor section | section | Editor section | Wraps one editor section with its heading and the in-page link target that the section rail and the tour jump to. | On screen only | ☐ | ☐ | ☐ | ☐ | Every section renders through this component, so its heading level and help tip stay identical.<br>Source: src/components/admin/projects/editor/section.tsx |
| E-106 | Correct… | button | Correct… | Save or discard visibility changes first. For locked public details, choose Correct… when available, edit, choose Review correction and give a reason before Save correction. Use Resume correction for a paused draft. | On screen only | ☐ | ☐ | ☐ | ☐ | The action is visible in the editor toolbar when corrections are allowed.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-107 | Delete | button | Delete | Opens a confirmation. A primary admin types the exact name, gives a reason and chooses Move to Trash. Officers choose Request deletion, then Submit deletion request. Check linked expenses separately. | On screen only | ☐ | ☐ | ☐ | ☐ | Deletion keeps a one-line audit note and retains linked expenses.<br>Source: src/components/admin/ui/permanent-delete-button.tsx |
| E-108 | Edit sections | list | Edit sections | Use the section links to jump within the editor. Photos appears only when the project has photos, giving nine links instead of eight. | — | ☐ | ☐ | ☐ | ☐ | The editor supplies the links to section-nav.tsx.<br>Source: src/components/admin/projects/editor/section-nav.tsx |
| E-109 | Basics | link | Basics | Moves to the Basics section and becomes the current link while that section is in view. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-110 | Who can see it | link | Who can see it | Moves to the visibility section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-111 | SDGs | link | SDGs | Moves to the UN Sustainable Development Goals (SDGs) section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-112 | Objectives | link | Objectives | Moves to the objectives section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-113 | Timeline | link | Timeline | Moves to the timeline section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-114 | Budget | link | Budget | Moves to the budget section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-115 | Photos | link | Photos | Moves to Photos when available. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-116 | Documents | link | Documents | Moves to the documents section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-117 | Public page sections | link | Public page sections | Moves to the public-page-sections visibility section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-01 | Responsive editor layout and section navigation | feature | Responsive editor layout and section navigation | Uses a 220px section rail and an 880px maximum-width form on desktop; the section links become a horizontal bar below 1024px. | — | ✅ | ✅ | ✅ | ☐ | The historical 1440px viewport capture showed 1495px document width; the revised Playwright check found zero overflow at 320, 390, 768, 1024 and 1440. The 220px section rail appears at 1024px and wider; the nav becomes a horizontal strip below that breakpoint.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-02 | Slim editor top row | feature | Slim editor top row | Shows a ghost View public page link only when the project is published and its page is visible, the project history button, and visible correction and deletion buttons by role and project state. | Navigates | ✅ | ✅ | ✅ | ☐ | The old All projects back link, status chip and PageHeader are removed; the top bar breadcrumb covers navigation. Permanent deletion uses the rendered version and the server-resolved project name.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Basics

Edits the project's name, web address, status, committee, short summary, and full description.
Source: src/components/admin/projects/editor/basics-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-118 | Basics | heading | Basics | Labels the core project information section. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/basics-section.tsx |
| E-119 | Project name | input(text) | Project name | Edits the project name; it is required and must be 3 to 120 characters. | On screen only | ☐ | ☐ | ☐ | ☐ | Max length: 120 characters.<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-120 | Web address | input(text) | Web address | Shows the current /projects/<slug> address as read-only until Change enables editing. | On screen only | ☐ | ☐ | ☐ | ☐ | Editable address has a maximum length of 60 characters; changing it breaks old links.<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-121 | Change | button | Change | Edit the web address and fix errors before choosing Close. Close hides the field. Save changes applies the new address and moves the editor. Save visibility separately. Locked addresses offer Copy link. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/basics-section.tsx |
| E-122 | Status | radio group | Status | Chooses the project's status. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Proposed; Ongoing; Completed<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-123 | Responsible committee | select | Responsible committee | Chooses a committee value supplied from officer committees and existing project owners. | On screen only | ☐ | ☐ | ☐ | ☐ | Additional option labels are populated at runtime by the route from committeesFrom(...); their current data values are not fixed in this module.<br>Options: Choose a committee<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-124 | Card summary | textarea | Card summary | Edits the short summary used on the project card. | On screen only | ☐ | ☐ | ☐ | ☐ | Maximum 280 characters; three rows.<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-125 | Full description | textarea | Full description | Edits the project's full description. | On screen only | ☐ | ☐ | ☐ | ☐ | Maximum 4,000 characters; seven rows.<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-126 | Project name must be 3 to 120 characters. | error message | Project name must be 3 to 120 characters. | Check the length after removing spaces from both ends. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-127 | Use lowercase letters, numbers and single hyphens, up to 60 characters. | error message | Use lowercase letters, numbers and single hyphens, up to 60 characters. | When changing the web address, put hyphens only between letters or numbers. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-128 | Choose Proposed, Ongoing or Completed. | error message | Choose Proposed, Ongoing or Completed. | Select a work status. Publishing is a separate decision. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-129 | Use no more than 120 characters. | error message | Use no more than 120 characters. | Check the length of Responsible committee. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-130 | Use no more than 280 characters. | error message | Use no more than 280 characters. | Shorten the Card summary. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-131 | Use no more than 4000 characters. | error message | Use no more than 4000 characters. | Shorten the Full description. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-03 | Basics | feature | Basics | Edits project name, web address, status, responsible committee, card summary, and full description using labelled fields. | — | ✅ | ⚠️ | ⚠️ | ☐ | The address stays read-only until Change is selected; an edited value warns that changing it breaks old links. Save and reload of the card summary passed in test mode.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-14 | Field labels, hints and counters | feature | Field labels, hints and counters | Provides visible field labels, short hints, text counters, validation messages, and accessible names for controls. | — | ✅ | ⚠️ | ⚠️ | ☐ | The browser check submitted an invalid date, linked End date from ErrorSummary, and focused that field; labels and counters are visible in the editor captures.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Who can see it

Sets whether the public project page and card details are visible.
Source: src/components/admin/projects/editor/visibility-sections.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-132 | Who can see it | heading | Who can see it | Labels the project-page visibility section. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-133 | Public page | switch | Public page | Turning this off hides the separate page and keeps the published card visible. Saving either switch leaves a draft private. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-134 | Show amount, timeline and committee on the card | switch | Show amount, timeline and committee on the card | The saved choice applies when Public page is off. With the page on, visitors can open the card details either way. Amount masking still applies. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-135 | Publish project | button | Publish project | Opens a confirmation for a saved draft. Save or discard pending changes first. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-D2 | Publish this project? | dialog | Publish this project? | Explains when students can see the card and whether the saved settings enable a separate page. | — | ☐ | ☐ | ☐ | ☐ | Opened by E-135.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-138 | Public page visibility error | error message | Public page visibility error | Shows a field error for the public-page switch when one is returned. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-139 | Card details visibility error | error message | Card details visibility error | Shows a field error for the card-details switch when one is returned. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-140 | Reason for hiding public details | textarea | Reason for hiding public details | Enter 10–500 characters when hiding the public page or card details. Save changes sends the reason with the visibility change. | On screen only | ☐ | ☐ | ☐ | ☐ | The reason travels with the visibility write; the store refuses to hide a public page without one.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-141 | Unpublished | text | Unpublished | History can show Published or Unpublished with a reason. A change to a single switch can leave no such entry. Recheck the saved switches and the public page and card signed out. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/history.ts#projectVisibilityEvent |
| E-04 | Public page visibility switches | feature | Public page visibility switches | Choose whether visitors can open the page and whether the card shows amount, timeline and committee; save both with the project form. | Saves to site | ✅ | ⚠️ | ⚠️ | ☐ | Project fields use updateProjectAction and visibility uses the existing guarded project API in the same Save changes flow. The browser check confirmed the switch stays changed after a partial visibility failure, retry succeeds, and the saved value survives reload; the editor-scoped toast position keeps Save changes clickable.<br>Source: src/components/admin/projects/project-editor-client.tsx |

#### Dialog: Publish this project?

Explains when students can see the card and whether the saved settings enable a separate page. (opened by `E-135`).
Source: src/components/admin/projects/project-editor-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-136 | Cancel | button | Cancel | Closes the confirmation without publishing. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-137 | Publish project | button | Publish project | Publishes the saved version after validation. If the outcome is uncertain, reload to check the saved project. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |

### Region: UN Sustainable Development Goals (SDGs) and custom tags

Choose up to five goals. Custom tag controls are disabled.
Source: src/components/admin/projects/editor/sdg-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-142 | UN Sustainable Development Goals (SDGs) | heading | UN Sustainable Development Goals (SDGs) | Labels the goal picker. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-143 | selected (maximum 5) | text | selected (maximum 5) | The count below the goals includes the selection limit. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-144 | UN Sustainable Development Goals (SDGs) | checkbox | UN Sustainable Development Goals (SDGs) | Shows a checkbox grid; an officer may select up to five of the listed goals. | On screen only | ☐ | ☐ | ☐ | ☐ | The source offers 17 of the 17 UN Sustainable Development Goals; this control is a checkbox grid, not a select. Each label shows its goal number and short name; goal names and numbers come from src/components/admin/projects/sdgs.ts.<br>Options: 1 No Poverty; 2 Zero Hunger; 3 Good Health and Well-Being; 4 Quality Education; 5 Gender Equality; 6 Clean Water and Sanitation; 7 Affordable and Clean Energy; 8 Decent Work and Economic Growth; 9 Industry, Innovation and Infrastructure; 10 Reduced Inequalities; 11 Sustainable Cities and Communities; 12 Responsible Consumption and Production; 13 Climate Action; 14 Life Below Water; 15 Life on Land; 16 Peace, Justice and Strong Institutions; 17 Partnerships for the Goals<br>Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-145 | Selected goal count | text | Selected goal count | Shows the current number selected out of five. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-146 | You can pick up to 5 goals. | error message | You can pick up to 5 goals. | To choose another goal, clear one of the five already selected. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-147 | Custom tags | text | Custom tags | Hidden while custom tags are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-148 | Tag length validation | text | Tag length validation | Hidden while custom tags are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-149 | Tag count validation | text | Tag count validation | Hidden while custom tags are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-150 | Duplicate tag validation | text | Duplicate tag validation | Hidden while custom tags are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-151 | Added tags | text | Added tags | Hidden while custom tags are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-152 | Added tag template | text | Added tag template | Hidden while custom tags are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-153 | Remove tag | text | Remove tag | Hidden while custom tags are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-06 | UN Sustainable Development Goals and custom tags | feature | UN Sustainable Development Goals and custom tags | Offers 17 goals and blocks a sixth selection. Custom tags are unavailable. | — | ✅ | ⚠️ | ⚠️ | ☐ | The grid uses official UN colors and short names and changes from two columns below 768px, to three columns at 768–1023px, to four columns at 1024px and wider. Earlier browser review covered all 17 labels, the five-goal cap, the limit message and the former tag controls.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Objectives

Edits, reorders, and removes the project's objectives.
Source: src/components/admin/projects/editor/objectives-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-154 | Objectives | heading | Objectives | Labels the outcome section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-155 | No objectives yet. | empty state | No objectives yet. | Shows when the project has no objective rows. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-156 | Project objectives | list | Project objectives | Lists objective text fields in order. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-157 | Objective row template | list item template | Objective row template | Shows an objective text field and controls to move it up or down or remove it. | On screen only | ☐ | ☐ | ☐ | ☐ | Renders once per objective, up to 12; Alt+ArrowUp and Alt+ArrowDown also reorder the focused row.<br>Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-158 | Objective | input(text) | Objective | Edits one objective, with a maximum of 200 characters. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-159 | Move up | icon button | Move up | Moves the objective one position earlier; disabled for the first row. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-160 | Move down | icon button | Move down | Moves the objective one position later; disabled for the last row. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-161 | Remove objective | icon button | Remove objective | Removes the objective from local editor state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-162 | Add objective | button | Add objective | Adds a blank objective while fewer than 12 objectives exist. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/objectives-section.tsx |
| E-163 | Objective validation | error message | Objective validation | For each objective, requires 3 to 200 non-padding characters; the section also rejects more than 12 rows. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-07 | Objectives | feature | Objectives | Adds, edits, removes, and reorders up to 12 objectives with 44px controls and Alt+Arrow keyboard movement. | — | ✅ | ⚠️ | ⚠️ | ☐ | Browser interaction verified Alt+ArrowDown reorders the focused objective; screenshot review confirmed the 44px row controls. The empty-state screenshot shows No objectives yet.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Timeline and milestones

Edits project dates and milestones. The progress field is hidden.
Source: src/components/admin/projects/editor/timeline-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-164 | Timeline | heading | Timeline | Labels the schedule section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-165 | Start date | input(date) | Start date | Edits the project start date. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-166 | End date | input(date) | End date | Edits the project end date. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-167 | Use a valid date. | error message | Use a valid date. | Check the start and end dates. If a saved timeline cannot be read, review it before choosing Replace timeline or Clear timeline. Clearing removes both dates from the draft. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-168 | End date must be on or after the start date | error message | End date must be on or after the start date | Check the order of the dates when changing the timeline. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-169 | Milestones | heading | Milestones | Subheading that introduces the ordered milestone list. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-170 | No milestones yet. | empty state | No milestones yet. | Shows when no milestones are staged. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-171 | Project milestones | list | Project milestones | Lists milestone label and date pairs. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-172 | Milestone row template | list item template | Milestone row template | Shows a milestone name, date, and remove button; date blur sorts milestones by date. | On screen only | ☐ | ☐ | ☐ | ☐ | Renders once per milestone, up to 20.<br>Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-173 | Milestone | input(text) | Milestone | Edits a milestone label, up to 120 characters. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-174 | Date | input(date) | Date | Enter the date beside the numbered milestone. Leaving this field sorts the milestones by date. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-175 | Remove milestone | icon button | Remove milestone | Removes that milestone from local editor state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-176 | Add milestone | button | Add milestone | Adds a blank milestone while fewer than 20 milestones exist. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-177 | Milestone validation | error message | Milestone validation | For each milestone row, requires a 3 to 120 character label and valid calendar date; a newly added blank row must be completed or removed. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-178 | Progress | text | Progress | Hidden while progress editing is unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-179 | Progress | text | Progress | Hidden while progress editing is unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-180 | Progress preview | text | Progress preview | Hidden while progress editing is unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-181 | Progress validation | text | Progress validation | Hidden while progress editing is unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-08 | Timeline, milestones and progress | feature | Timeline, milestones and progress | Edits dates and sorts up to 20 milestones by date on blur. Progress is unavailable. | — | ✅ | ⚠️ | ⚠️ | ☐ | End date must be on or after start date; browser validation linked and focused End date. The editor does not offer a progress input.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Budget

Edits the planned budget and links expense receipts to track spending.
Source: src/components/admin/projects/editor/budget-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-182 | Budget | heading | Budget | Labels the budget section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-183 | Planned budget | input(number) | Planned budget | Edits the planned amount in Philippine pesos. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-184 | Spent so far | input(number) | Spent so far | Read-only when locked, receipts are linked or the selection changed. Otherwise enter the amount manually. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-185 | Enter a valid amount from ₱0 to ₱100,000,000.00. | error message | Enter a valid amount from ₱0 to ₱100,000,000.00. | Enter ₱0.00 to clear a saved amount. Linked receipts determine spending when selected. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-186 | Budget usage summary | text | Budget usage summary | Shows the amount spent compared with the planned budget, or says no planned budget is set. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-187 | Budget usage preview | image | Budget usage preview | Shows the budget percentage bar and an over-budget label, or says no planned budget is set. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-188 | Linked receipts | checkbox | Linked receipts | When unlocked with Finances access, use Search receipts to link up to 50 expenses. Check the term and every amount. Available total excludes missing amounts. Resolve those before relying on the figure. | On screen only | ☐ | ☐ | ☐ | ☐ | Each ledger option shows the receipt number, description and amount.<br>Source: src/components/admin/projects/editor/budget-section.tsx |
| E-09 | Budget | feature | Budget | Edits the planned budget, shows a usage line and bar, and links expense receipts. | Saves to site | ✅ | ⚠️ | ⚠️ | ☐ | Removing the last linked receipt resets spending to ₱0.00. Blank previously-set manual amounts must be explicitly changed to ₱0.00.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Photos

Read-only when present. The section is hidden without evidence photos. No upload, removal or caption editing is available here.
Source: src/components/admin/projects/editor/photos-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-189 | Photos | heading | Photos | Labels the photos section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-190 | Cover | text | Cover | The cover preview has no separate heading or replacement control. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-191 | Cover photo | image | Cover photo | Displays the project cover image with project-specific alternative text. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-192 | No cover photo found | text | No cover photo found | Failed cover images are omitted. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-193 | Replace cover | text | Replace cover | Unavailable in the read-only photo gallery. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-194 | Cover file error | text | Cover file error | Unavailable in the read-only photo gallery. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-195 | Evidence gallery | text | Evidence gallery | Existing images appear under Photos. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-196 | No evidence photos yet. | text | No evidence photos yet. | With no evidence photos the section is hidden. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-197 | Evidence photos | list | Evidence photos | Shows the project's evidence-photo cards when any exist. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-198 | Evidence photo template | list item template | Evidence photo template | Shows the available preview and any existing caption. | — | ☐ | ☐ | ☐ | ☐ | Renders once per evidence photo; there is no source-level maximum row count.<br>Source: src/components/admin/projects/editor/photos-section.tsx |
| E-199 | Evidence photo preview | image | Evidence photo preview | Uses the caption or Evidence photo as alternative text. Unsupported or failed images are omitted. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-200 | Caption for photo | text | Caption for photo | Unavailable in the read-only photo gallery. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-201 | Remove photo | text | Remove photo | Unavailable in the read-only photo gallery. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-202 | Attach file | text | Attach file | Unavailable in the read-only photo gallery. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-203 | Evidence file error | text | Evidence file error | Unavailable in the read-only photo gallery. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-204 | Photo caption validation | text | Photo caption validation | Unavailable in the read-only photo gallery. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-05 | Cover photo | feature | Cover photo | Displays a loadable cover in Photos. No replacement control is available. | — | ✅ | ⚠️ | ⚠️ | ☐ | The browser scrolled to Photos and confirmed the project cover image loaded. File selection is now hidden.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-10 | Evidence photos | feature | Evidence photos | Shows available photos and their existing captions. Missing images are omitted. | — | ✅ | ⚠️ | ⚠️ | ☐ | Earlier browser review confirmed six real Project Basa thumbnails loaded from the matching image paths. Provided image paths are used directly; caption-only fixture photos follow the public page's naming rules while the data model lacks photo paths. Photo captions and chosen files are not persisted by the current DAL.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Documents

Manages uploaded documents and shows existing linked council records.
Source: src/components/admin/projects/editor/documents-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-205 | Documents | heading | Documents | Labels the documents section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/documents-section.tsx |
| E-206 | No documents yet. | empty state | No documents yet. | Shows when there are no uploads or linked records. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/document-list.tsx |
| E-207 | Linked records | list | Linked records | Lists existing council records with their type and date. Council admins can open a matching entry in Records. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/document-list.tsx |
| E-208 | Uploaded files | list | Uploaded files | Public switches save separately. Turning one off requires confirmation and may require corrections to be enabled. A primary admin can choose Delete and confirm Move to Trash. Officers use Request deletion. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/document-list.tsx |
| E-11 | Documents | feature | Documents | Uploads start private. Check the project, term and contents before switching Public on. File visibility saves separately. After Unpublish test the public link signed out. Earlier signed links may work for 90 seconds from issue and downloaded copies remain. | Saves to site | ☐ | ☐ | ☐ | ☐ | Uploads start private. Public downloads require a published term and project, Public page enabled, Documents visible and the file marked Public. Existing linked council records are listed separately.<br>When permitted, confirm Unpublish and check a copied portal link signed out. New requests should fail. Earlier signed links may work for 90 seconds from issue. Downloaded copies remain. Move to Trash has a seven-day restore window.<br>Source: src/components/admin/shared/document-list.tsx |

### Region: Public page sections

Controls which content sections appear on the project's public page.
Source: src/components/admin/projects/editor/visibility-sections.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-209 | Public page sections | heading | Public page sections | Labels the list of public-content visibility switches. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-210 | Rationale and objectives | switch | Rationale and objectives | Controls whether the public project page shows the Rationale and Objectives chapters. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-211 | Results | switch | Results | Controls whether the public project page shows status notes, progress and reported results. When off, the Status chapter still shows the project status and owner. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-212 | Evidence | switch | Evidence | Controls the evidence photos. The Evidence section can still appear for documents when photos are hidden. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-213 | Documents | switch | Documents | Controls the linked records and public uploads on the project page. Turning this on can expose previously published files. Review each file first. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-214 | Public section visibility error | error message | Public section visibility error | Shows any field error associated with an individual public-section switch. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-12 | Public page sections | feature | Public page sections | Controls whether Rationale and objectives, Results, Evidence, and Documents appear on the public project page and saves them with project details. Status, Timeline and Budget always show. | Saves to site | ✅ | ⚠️ | ⚠️ | ☐ | The current DAL supports publicSections. The previous editor check did not change the switch values. The updated labels and hints still need visual verification.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Save actions, validation, and feedback

Submits supported project changes, discards local edits, and reports save state.
Source: src/components/admin/projects/project-editor-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-215 | Validation error summary | error message | Validation error summary | Lists client or server field errors when the submitted draft is invalid or the server rejects a field. | — | ☐ | ☐ | ☐ | ☐ | The first invalid field receives focus.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-216 | Save action notice | notice | Save action notice | Shows a save or validation notice when submission cannot proceed or the visibility write fails. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-217 | Unsupported changes notice | notice | Unsupported changes notice | Lists changes the editor cannot save. Other supported project details can still be saved. Check the saved version before leaving. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-218 | One editor surface | text | One editor surface | Visible sections share a single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-219 | Unsaved changes | text | Unsaved changes | Appears while the form differs from its saved baseline. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-220 | Discard | button | Discard | Opens a confirmation when you have unsaved edits. Disabled when nothing has changed or a save is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-D1 | Discard your changes? | dialog | Discard your changes? | Asks whether to keep editing or discard changes; the dialog says the changes will be lost. | — | ☐ | ☐ | ☐ | ☐ | Opened by E-220.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-224 | Save changes | button | Save changes | Submits supported project fields through the updateProjectAction server action and saves visibility switches through the admin projects API when changed. | Saves to site | ☐ | ☐ | ☐ | ☐ | Disabled when no supported field is dirty or field errors exist; shows a loading state while the action is pending.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-225 | Saving… | loading state | Saving… | Shows the save button's loading indicator and marks the editor fieldset disabled while the action is pending. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-226 | Could not save changes | error message | Could not save changes | Check the server message. Preserve the draft privately before reloading if the version or result is uncertain. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-227 | Project details were saved, but page visibility may not have saved. | error message | Project details were saved, but page visibility may not have saved. | Keep the saved details. Reload and compare the saved switches and public result before any further change. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-228 | Saved in test mode | toast | Saved in test mode | Shows after a successful sandbox-mode save. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-229 | Saved | toast | Saved | Shows after a successful non-sandbox project save. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-230 | Could not save changes | toast | Could not save changes | Shows a danger toast when the server action fails. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-231 | Project details were saved, but page visibility could not be saved. | toast | Project details were saved, but page visibility could not be saved. | Shows a danger toast when the separate visibility API write fails after project details are saved. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-13 | Save actions and unsaved-change guards | feature | Save actions and unsaved-change guards | Shows a sticky Discard and Save changes bar, confirms discard, guards shell and page navigation, and reports supported save results with a toast. | Saves to site | ✅ | ⚠️ | ⚠️ | ☐ | The form Discard dialog stayed open for review and restored the baseline. The back-link guard showed and retained edits after choosing Stay in the browser check, but a visual probe observed its native dialog close itself during the opening transition; request a KIT lifecycle fix. Summary save and reload and visibility failure and retry passed. Unsupported tags, progress, photo edits, linked records, and file selections remain visibly unsaved because the current DAL lacks fields for them.<br>Source: src/components/admin/projects/project-editor-client.tsx |

#### Dialog: Discard your changes?

Asks whether to keep editing or discard changes; the dialog says the changes will be lost. (opened by `E-220`).
Source: src/components/admin/projects/project-editor-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-221 | Every unsaved edit on this page will be thrown away, and this cannot be undone. | text | Every unsaved edit on this page will be thrown away, and this cannot be undone. | Discard restores the saved project in the editor. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-222 | Keep editing | button | Keep editing | Closes the dialog and keeps the current draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-223 | Discard | button | Discard | Closes the dialog and restores the saved baseline. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Editor page styles

Provides the editor layout (section rail, single surface, sticky save bar, menus) from tokens only; page CSS is layout only.
Source: styles/admin-page-project-editor.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Editor help content

Documents what an officer does in the project editor, what the public sees, and the supported changes.
Source: src/components/admin/help/content/project-editor.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Editor tour

Walks through the editor sections, field help, public visibility switches, and the save bar.
Source: src/components/admin/help/tours/project-editor.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

## 6. EVT Events (`/admin/events`)

Purpose: Write council event stories, manage ordered photographs, and publish them for students.

Source: app/(admin)/admin/events/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The events list fills the shared viewport frame and scrolls internally on desktop and phone. Short viewports permit page scrolling while retaining at least 240 px of rows. Tablet table spacing keeps the Status column in view beside the collapsed sidebar. Event editors keep normal page scrolling.<br>Use Events to publish articles. Event attendance has its own registration and scanner setup. Students see a published article only in a published term. Draft and archived terms hide it.<br>Every update, publication change and deletion sends the version loaded by the authorized reader.<br>Published event edits require corrections mode and a recorded reason. A super admin who confirms the exact title and gives a reason moves the event to Trash for 7 days. Officers with Events access can request deletion.<br>Events support 0–12 ordered photographs; a non-empty gallery has exactly one cover and every image needs alt text.<br>Image selection uploads JPG, PNG or WebP files up to 200 KiB through the Events-authorized media endpoint. Uploaded media is public immediately; saving the event separately attaches it. Existing HTTPS and local image references remain readable.

Elements listed: 21 (1 dialogs)

### Region: Toolbar and list

Searches, filters, sorts and pages events with URL state.
Source: src/components/admin/events/events-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EVT-101 | New event | button | New event | Opens the event editor with an empty draft. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-explorer.tsx |
| EVT-102 | Search events | input(search) | Search events | Searches title and venue. Keeps other URL parameters. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-explorer.tsx |
| EVT-103 | Filter | button | Filter | Shows true multi-select status and term groups with contextual counts. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-explorer.tsx |
| EVT-104 | Sort | button | Sort | Orders by newest, oldest or title. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-explorer.tsx |
| EVT-105 | Event row | list item template | Event row | Opens the versioned editor. Pages show 25 events on wide screens and 10 on phones. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-explorer.tsx |

### Region: Event editor

Groups Basics, Story, Images and Publish inside the Projects editor structure.
Source: src/components/admin/events/event-editor-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EVT-106 | Unsaved draft | notice | Unsaved draft | Shows before an event exists. The save prerequisite spans the full width of the footer when the controls use a narrow grid. After a successful save the footer shows All saved. A refused stale save preserves the typed draft and shows Unsaved changes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-107 | Event sections | feature | Event sections | Navigates Basics, Story, Images and Publish and tracks the current section while scrolling. Published event details are read-only unless the editor enters correction mode. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-108 | .evt-image-upload | feature | .evt-image-upload | Keeps upload format and public-visibility instructions next to the picker in the event editor. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-page-events.css |
| EVT-109 | Save draft | button | Save draft | Verify the term, date, address, story, photo order and alt text. Wait for uploads before saving the draft. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-110 | Save changes | button | Save changes | Saves the version you reviewed. After a conflict or lost reply preserve edits privately before choosing Reload. Confirming the reload replaces your draft with the saved event. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-111 | Add image | button | Add image | Adds an image slot with a file picker, required alt text, optional caption, ordering and one cover. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-112 | PublicImageUpload | feature | PublicImageUpload | Uploads public event images with progress, cancel and retry; retains the previous image on failure and blocks record saves while uploading. | Saves to site | ☐ | ☐ | ☐ | ☐ | Upload and event save are separate. Removing a draft image does not delete its uploaded object. Never use this public uploader for student proofs or excuses. Production bucket provisioning is a separate integration gate.<br>Source: src/components/admin/public-image-upload.tsx |
| EVT-113 | Publish event | button | Publish event | Save changes first. Publish event acts on the saved article immediately. Check the term’s public index and article signed out. An archived or draft term keeps the article hidden. Unpublish event requires a reason. Recheck the old link and separate attendance setup. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-114 | History | button | History | Loads critical changes, reasons and actor names with paged older events. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-D1 | Confirm event deletion | dialog | Confirm event deletion | Enter the displayed title exactly and give a one-line reason of 10–500 characters. Deletion also removes the gallery and unshared uploads. Check the separate attendance event before proceeding. | — | ☐ | ☐ | ☐ | ☐ | Opened by EVT-116.<br>Source: src/components/admin/ui/permanent-delete-button.tsx |
| EVT-116 | Delete | button | Delete | Opens the confirmation. Officers see Request deletion. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/permanent-delete-button.tsx |

#### Dialog: Confirm event deletion

Enter the displayed title exactly and give a one-line reason of 10–500 characters. Deletion also removes the gallery and unshared uploads. Check the separate attendance event before proceeding. (opened by `EVT-116`).
Source: src/components/admin/ui/permanent-delete-button.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EVT-115 | Move to Trash | button | Move to Trash | Primary admins move the event to Trash for seven days. Officers see Submit deletion request and must wait for review. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/permanent-delete-button.tsx |

### Region: Routes and recovery

Checks Events section access before loading scoped data.
Source:
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EVT-117 | EventRecoveryState | feature | EventRecoveryState | Keep the draft open and choose Check Events list (opens in new tab). Match the term, title and web address. Only after confirming absence tick the review box and choose Retry save draft. For an uncertain update or publication check the saved version first. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-helpers.ts |
| EVT-118 | Events page | feature | Events page | Loads the council-scoped event list. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/events/page.tsx |
| EVT-119 | New event page | feature | New event page | Loads authorized terms for a new draft. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/events/new/page.tsx |
| EVT-120 | Edit event page | feature | Edit event page | Loads the event version before rendering the editor. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/events/[id]/edit/page.tsx |
| EVT-121 | Could not load events | error message | Could not load events | Shows the shared load error and Retry when data cannot load. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-load-error.tsx |

## 7. ATT Event attendance (`/admin/event-attendance`)

Purpose: Run student event check-ins and review attendance privately.

Source: app/(admin)/admin/event-attendance/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Uses the independent Event attendance permission; officer meeting attendance stays separate.<br>Open registrations can appear in Student services and associated public event pages. Links stay noindex; draft links return not found.<br>Registration issues a private QR pass, never attendance. Officer scans record attendance.<br>Optional PIN self check-in is lower assurance and off by default.<br>Prepared identities expire 24 hours after the last session; unresolved attempts remain for reconciliation. Sync batches contain at most 50.<br>Restrict rosters, exports and pass replacements to authorized people. Registration and check-in are separate. Check each session against the physical ID.<br>Only required students can be absent or fined. Refresh Fines after corrections. Check sessions, devices, pending excuses and appeals, rates and caps. PROVISIONAL or stale figures cannot support sanctions. FINAL applies at the report time. No money is collected here.

Elements listed: 34 (0 dialogs)

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-101 | EventAttendancePage | feature | EventAttendancePage | Guards the new page with the independent Event attendance permission. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/event-attendance/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-102 | New attendance event | button | New attendance event | Edits draft/open/closed events, required fields, sessions and an optional roster from the student roster or CSV. The CSV accepts the student roster download and its heading names. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-103 | Use student roster | button | Use student roster | Previews changes to the event roster, with program and year, and lists IDs skipped for names over 120 characters. A student with no program or year in the student roster keeps the one already in this list. IDs match with or without dashes. Applying fills the editor until Save event is used. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/settings-roster-choice.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-104 | Save event | button | Save event | Check linked article, date, Manila registration and session windows, fields, privacy and roster. Save the draft and confirm Rules before setting Event status to Open and saving again. Check Copy student link. If uncertain inspect Attendance events first. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-105 | PIN | tab | PIN | If enabled, shows the session PIN. This lower-assurance option lacks an officer ID check. | — | ☐ | ☐ | ☐ | ☐ | Options: PIN<br>Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-106 | Open officer scanner | link | Open officer scanner | Opens the camera and manual lookup for this event. Keep the page open. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-107 | readOfflineScope | feature | readOfflineScope | Reads the officer's event snapshot and queued attempts together. A replay check also reads the recorded marker for the session and registration because a missing queue entry alone cannot confirm attendance. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/offline-store.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-108 | Student summary | button | Student summary | Lists each student's attendance across all sessions. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-109 | Manual correction | tab | Manual correction | Check the student and session in the refreshed table. Supply a reason before adding or removing attendance. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Manual correction<br>Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-110 | Download CSV | link | Download CSV | Exports attendance and roster absentees with spreadsheet-safe cells. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-111 | ScannerPage | feature | ScannerPage | Requires Event attendance permission and binds the scanner to the signed-in account. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/event-attendance/[code]/scan/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-112 | EVENT_STATUS_LABELS | feature | EVENT_STATUS_LABELS | Names the Draft, Open and Closed event statuses the same way in the list, event page and event form. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-status-labels.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-113 | .ea-connectivity | feature | .ea-connectivity | Differentiates online and offline scanner status in light and dark themes. Camera retry stays in the page flow when access is denied. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-event-attendance.css |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-114 | Approved attendance privacy notice | feature | Approved attendance privacy notice | Configures approved controller/contact, purposes, retention, recipients and processing basis before opening. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/privacy-editor.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-115 | Start camera | button | Start camera | Starts the camera. A scan can record attendance immediately. For a mistaken entry use Undo within ten seconds where offered. If uncertain check the table and history. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-116 | Retry camera | button | Retry camera | Retries camera access after a refusal. The scanner points to the browser site controls to allow camera access. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-117 | AttendanceUpgradePage | feature | AttendanceUpgradePage | Guards the excuses, rules, fines and devices tabs with Event attendance permission. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/event-attendance/[code]/upgrade/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-118 | Save rules | button | Save rules | Under Excuses, rules and fines → Rules preview required students and check authority, deadline, attachment retention and fine amounts before saving. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/required-attendees.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-119 | Approve excuse | button | Approve excuse | Check the event, missed sessions, reason, attachment and history. Reject… needs a student-facing reason. Prefer another reviewer for an appeal. The warning allows continuation and the appeal decision is final. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/excuse-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-120 | Download fines CSV | link | Download fines CSV | Exports formula-safe required-student fines with provisional/final status and generation time. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/fines-tab.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-121 | Review next | button | Review next | Opens the oldest excuse needing a decision in the current view and advances after each decision or skip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/excuses-tab.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-122 | Remove expired files | button | Remove expired files | Cleanup permanently removes expired attachments. Decisions and history stay. Check and finish cleanup can complete earlier removals. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/attendance-upgrade.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-123 | Saved on this phone | notice | Saved on this phone | This and Already saved on this phone mean pending. Recorded confirms attendance. Already recorded preserves the original. Check the table and queue if no result appears. A beep alone is insufficient. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-124 | Reissue | button | Reissue | Under Registrations verify identity and give a reason. Replacement revokes the old pass and device recovery. Share privately. Check with the lead after a lost reply before any repeat. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-125 | Scanner session | select | Scanner session | Check every phone after loading. The scanner suggests the only session that appears open by the phone clock. Confirm the line and schedule. It never switches automatically. After switching remove the previous pass before Resume scanning. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Choose a session; Event sessions<br>Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-126 | Prepare offline | button | Prepare offline | While online use More → Prepare offline. Check Offline list saved until. Prepare again after edits or reissues. Stay online if storage fails. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-127 | Find student | button | Find student | If the camera fails, match the physical ID and session before Record. For a closed session choose the right line or ask the lead for a correction. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-128 | Record walk-in | button | Record walk-in | Requires a connection, physical ID check and reason. Verify the resulting attendance. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-129 | Sync now | button | Sync now | Reconnect each phone under its original account. If access expired sign in again and reopen the same scanner. Use More → Sync now. Match accepted and already recorded counts to the refreshed table. Unknown counts or interrupted sync need another check. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-130 | Add attendance | button | Add attendance | For a verified missing scan use Manual correction with a reason. Check the row before resolving the rejected scan on the phone. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-131 | Resolve | button | Resolve | Needs review means rejected evidence. Under Scans to check use Resolve… and explain the correction or dismissal. Resolution records that explanation only. Check history and queue if uncertain. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-132 | Clear offline data | button | Clear offline data | Stop scanning. Require zero pending and zero Needs review on each phone. Clear online under More. Cancel Discard and clear. If cleared locally, reconnect and Sync now. Check Prepared devices before handoff or final figures. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-133 | Retire device… | button | Retire device… | For a lost phone alert the lead. Match operator, device and preparation time. Retirement can affect finality without uploading or erasing scans. Reconcile first or establish evidence is unrecoverable. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/attendance-upgrade.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-134 | Check current status | button | Check current status | After an uncertain excuse or appeal decision, read the saved status before deciding again. Skip leaves the request undecided. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/excuse-detail.tsx |

## 8. CLR Clearance (`/admin/clearance`)

Purpose: Check each student’s identity and requirements before signing. Verify the saved signature.

Source: app/(admin)/admin/clearance/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Hosted primary admins can use Set up clearance or Open signing desk when enabled. Officers with Clearance can land on the desk or setup. A built-in admin login cannot operate either. For access failures try Retry clearance access, then ask the administrator to check the release and scope.<br>New checklists use one FTE SSC signature. Older ones may require several roles. Only hosted primary admins can override a requirement, verify off-system, revoke someone else’s signature or cancel a pending save. Check each signer and time.<br>Under all-payables policy check verified order totals for every required payable. Pending, rejected, cancelled or refunded entries and excess cash cannot fill a shortfall. No waiver, manual substitution or automatic signature.<br>For a lost reply use Unconfirmed saves → Check original save on the same student. Leave that case locked if missing, stale or unavailable, even when switching students. Refresh status before any new decision.<br>Source/DOM tests are not desktop/mobile visual acceptance. Real browser validation remains outstanding.

Elements listed: 20 (0 dialogs)

### Region: Gated desk bootstrap

Loads a current authorized first page only after explicit deployment configuration; no automatic save retry.
Source: src/components/admin/clearance/installed-desk.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-101 | InstalledClearanceDesk | feature | InstalledClearanceDesk | Fetches the fixed same-origin officer endpoint, rejects invalid bootstrap shape and reports unavailable access without attempting a save. | — | ☐ | ☐ | ☐ | ☐ | "Retry clearance access" uses admin-ui-button admin-ui-button--secondary.<br>Source: src/components/admin/clearance/installed-desk.tsx |

### Region: Authorized officer host

Connects authorized desk data to same-origin saves with read-only recovery and no automatic retry.
Source: src/components/admin/clearance/http-officer-application.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-102 | HttpOfficerClearanceApplication | feature | HttpOfficerClearanceApplication | Renders the officer desk through an authorized host endpoint; stale-session responses are rejected. The host supplies trusted session, origin and rate guards and production transport. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/http-officer-application.tsx |

### Region: Officer application

Loads the separately enabled officer desk with current permissions and original-request recovery.
Source: src/components/admin/clearance/officer-application.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-103 | OfficerClearanceApplication | feature | OfficerClearanceApplication | Connects the desk to exact term/template projections, the internal sign-off, manual-only/read-only capabilities, single command admission and original-request recovery. Synthetic tests are not live or browser acceptance. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/officer-application.tsx |

### Region: Configuration draft

Plans the term, groups and requirements before separate approval and publication. New templates use the single internal FTE SSC sign-off.
Source: src/components/admin/clearance/clearance-configuration.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-104 | Clearance template draft | feature | Clearance template draft | Edits a policy draft and invalidates review on changes. In the gated operator host, explicit save, approval and selection are separate server-authorized actions. Group names do not enroll students or grant authority. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-configuration.tsx |

### Region: Private clearance slip link

Opens the selected case in a separate private print view without signing or issuing clearance.
Source: src/components/admin/clearance/clearance-workspace.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-105 | Open clearance slip | link | Open clearance slip | Preserves the bounded authorized page cursor and hides the link during pending, stale or unfinished manual edits. The print endpoint rechecks current authorization independently. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |

### Region: Synthetic roster review

Unmounted standalone domain-review component that previews invented rows only; no import, persistence, or live route.
Source: src/components/admin/clearance/roster-review.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Retained standalone synthetic domain-review harness; roster verification and import use the Student roster page at /admin/roster (src/components/admin/settings/student-roster-section.tsx).

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-106 | Synthetic roster review | feature | Synthetic roster review | Unmounted standalone domain-review component supporting reversible ID correction and explicit exclusion with reasons on invented rows; candidates are not verified identities and no live route mounts it. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/roster-review.tsx |

### Region: Setup

Shows the primary administrator the available setup path and officer desk status.
Source: app/(admin)/admin/clearance/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-107 | ClearancePage | feature | ClearancePage | Shows the setup overview to hosted primary administrators; environment-only super administrators see that Clearance requires a hosted officer or primary administrator account. Hosted primary administrators enter the signing desk via /admin/clearance?view=desk when the desk is released; other accounts need the Clearance section and go to the desk, or to setup when it is available. The endpoint checks current permissions. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/clearance/page.tsx |
| CLR-108 | Sign in with your officer account | notice | Sign in with your officer account | Shown to environment-only super administrators on the Clearance and setup pages: explains that Clearance requires a hosted officer or primary administrator account and that the built-in administrator login can't set up or sign clearance. Lists three steps to switch accounts with the existing Sign out item: step 1 gives computer (your initial at the top right) and phone (More > Account) as alternative paths to Sign out, step 2 explains to choose Cancel and sync first if Sign out warns about unsynced attendance, and step 3 directs signing back in and opening Clearance. The notice has no sign-out control of its own. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/hosted-account-notice.tsx |
| CLR-109 | steps | feature | steps | Sets a 62ch maximum width for the account notice and spaces the switch-account steps 16px apart, including desktop and phone sign-out paths and the offline sync warning. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/hosted-account-notice.module.css |
| CLR-110 | Set up this term | notice | Set up this term | Shows the four setup steps (student roster, checklist, approval and publishing, records) and links to Set up clearance and Manage student roster. Saving a draft does not release clearance. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-setup.tsx |

### Region: Student clearance queue

Reviews requirements and saves only explicitly authorized actions for the selected student.
Source: src/components/admin/clearance/clearance-workspace.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLR-111 | Find student | input(search) | Find student | Match the exact ID, person and term. A partial list or search miss cannot establish absence. Use Reload current page where offered. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-112 | Sign off | button | Sign off | Records the internal clearance sign-off for the selected student after identity and requirement review. The signer's name is stored immutably with the sign-off; legacy sign-offs without a stored name display as Clearance officer. Legacy templates with multiple roles render one button per pending role and every role remains signable. Outstanding or uncertain evidence prevents signing; an unknown result must be checked before another action. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-113 | ClearanceRecoveryDesk | feature | ClearanceRecoveryDesk | Checks original request status before enabling each case and isolates account/session scope. Unknown outcomes do not authorize replay. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-recovery-desk.tsx |
| CLR-114 | Verify off-system | button | Verify off-system | Available only to durable primary administrators where policy allows it. Requires evidence, reason and identity confirmation; cannot replace payment under the all-payables policy. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-115 | Revoke signature | button | Revoke signature | Lets an officer revoke their own recorded sign-off with a reason and explicit confirmation. Only durable primary administrators can revoke another person's signature; a regular Clearance officer revokes only their own recorded sign-off. Revokes only the selected student's recorded sign-off; unknown outcomes remain locked for original-request recovery. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-116 | clearance-desk | feature | clearance-desk | Separates the clearance queue and detail surfaces with a 16px gap. Both columns can shrink and use the shared light and dark workspace colors. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-clearance.css |
| CLR-117 | Refresh status | button | Refresh status | Check the evidence, ID and intended role again. For missing or provisional evidence use Skip for now. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-118 | Check original save | button | Check original save | Reads the original outcome without sending another decision. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-119 | Cancel pending save | button | Cancel pending save | Primary admin only. Inspect pending save, match the request, explain and confirm. Cancellation prevents that action without signing. Inspect again if uncertain. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-120 | Save verification | button | Save verification | Choose the basis, give a minimal evidence reference and reason, then confirm identity and fulfillment. Review signatures again. Source history and balance stay unchanged. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |

## 9. CLS Clearance operator setup (`/admin/clearance/setup`)

Purpose: Prepare approved policy against the verified student roster, then initialize empty clearance cases through a separately authorized operator connection.

Source: app/(admin)/admin/clearance/setup/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Setup has its own deployment-enabled term/template scope, independent of officer desk release. Durable primary administrators and accounts with the Clearance section enter setup with a current operator session and no separate clearance access grant; only durable primary administrators hold override, another officer's revocation, manual verification and request resolution, and historical grant rows are deactivated. Environment-only super administrators cannot enter operational setup; the page explains that a hosted officer or primary administrator account is required. Use Student roster at /admin/roster. Finish any earlier save before approving the roster count.<br>ClearanceOperatorPage computes deskAvailable from isSuperAdmin or hasClearanceOfficerAccess() and passes it to ClearanceOperatorSetup. It gates the /admin/clearance parent breadcrumb and the "Open the signing desk" link to /admin/clearance?view=desk after records are ready.<br>POST /api/admin/clearance/setup rejects all retired *_roster actions (preview_roster, stage_roster, inspect_roster, confirm_roster) with HTTP 400, executes bootstrap and reload inside a single PostgreSQL operator transaction via readSetupBootstrap() (reading clearance_operator_context and clearance_configuration_lock together), exposes only non-PII rosterSummary (revision, verifiedStudentCount) in OperatorBootstrap so 0-student approval is blocked cleanly without exposing student PII, and exports explicit 405 handlers (GET, HEAD, PUT, PATCH, DELETE, OPTIONS) with operatorResponseHeaders.<br>Officer accounts requires isSuperAdmin. The intro links "Student roster" and step 1 offers "Open student roster" for super administrators and accounts with clearance access. There is no step for assigning signers: enabling the Clearance section gives durable primary administrators and officer accounts the desk, sign-off and setup without extra account approval.<br>Term rollover: after the new term is approved and published, clear the Clearance section for departing officers in Settings Officer accounts so their desk, sign-off and setup access ends with the previous term. Remaining officers keep their section, their own sign-offs stay recorded, and there is still no separate signer assignment step.<br>Check Technical details, roster and coverage. Review planning labels → Save reviewed draft leaves the desk unchanged. Confirm the saved version with Approve checklist. Select that approved version separately and Make checklist live.<br>Preview students and match the exact IDs privately. Confirm and choose Create clearance records once. Existing records stay intact. Check that the desk uses this term and version.<br>The owner controls whether a term requires all applicable payables; ordinary template configuration cannot turn that rule off. In that mode unmapped, unsupported or incomplete coverage blocks approval. An empty payable policy is currently unsupported. Attendance, manual requirements and off-system payment substitutions are not allowed.<br>Changes to applicable payable mappings, charges or versions invalidate the old approval for clearance reads and decisions. Review changed payables and approve a new template revision; do not reuse the old approval. Initializing cases does not mark payments paid or record a sign-off.<br>For an uncertain draft, approval or activation preserve edits and use Reload saved setup. For creation use Check if the last create finished. Never repeat an unknown create. Use Clear unfinished request only after an administrator reconciles existing records. Reload before proceeding. Keep the lock if storage fails.<br>Synthetic SQL and component tests are not actual desktop/mobile visual acceptance or live production operation.

Elements listed: 13 (0 dialogs)

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLS-101 | Clearance setup unavailable | notice | Clearance setup unavailable | Shows a generic fallback when term setup is unavailable. Officers can return to Clearance, open Settings, or go to the Dashboard. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/clearance/setup/not-found.tsx |

### Region: Operator workflow

Separates policy draft, policy approval gated by non-PII rosterSummary against the verified student roster, selection, initialization confirmations, and checkbox-gated unknown-initialization recovery clearance.
Source: app/(admin)/admin/clearance/setup/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLS-102 | ClearanceOperatorPage | feature | ClearanceOperatorPage | Requires enabled term setup plus hosted primary administrator or Clearance section access, then a current operator session. Environment-only super administrators see that a hosted officer or primary administrator account is required. Passes desk and roster access to ClearanceOperatorSetup and exposes Officer accounts to super administrators. The endpoint separately checks exact-term permissions before returning data or accepting an action. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/clearance/setup/page.tsx |
| CLS-103 | ClearanceOperatorSetup | feature | ClearanceOperatorSetup | Guides setup from the verified student roster through checklist review and record creation without overwriting decisions. "Approve checklist" and "Make checklist live" stay disabled while edits are unsaved. Saving restores focus to step 2. The non-PII roster summary blocks approval for an empty roster. "Check if the last create finished" checks the original result. "Clear unfinished request" only clears local recovery. Dirty drafts and uncertain writes prevent conflicting actions. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/operator-setup.tsx |
| CLS-104 | Payment source | select | Payment source | Choose a labeled authoritative source mapped to this term. Selection copies its exact mapping and charge into the draft; it neither approves policy nor verifies a student. Unavailable saved sources stay visible and block saving or approval; changed charges require deliberate review and reselection. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Choose a source for this term; Current term payment sources; Unavailable saved source<br>Source: src/components/admin/clearance/configuration-source-field.tsx |
| CLS-105 | listed term payables | button | listed term payables | The "Use all <count> listed term payables" button replaces draft requirements with one payment requirement per listed term payable. Review the result before saving. This selection cannot override coverage blockers or approve the draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Renders dynamically as "Use all {sourceCatalog.payments.length} listed term payables".<br>Options: Use all <count> listed term payables<br>Source: src/components/admin/clearance/clearance-configuration.tsx |
| CLS-106 | All applicable payables must be paid | notice | All applicable payables must be paid | Shows coverage and approval blockers for owner-controlled all-payables terms. Resolve unmapped or unsupported payables in Payments and review a new revision after catalog changes. Payment satisfaction establishes eligibility, never an automatic sign-off. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-configuration.tsx |
| CLS-107 | Setup progress | feature | Setup progress | Follow Import the student roster, Build the clearance checklist, Approve it and make it live, then Create student clearance records. Check the saved records before reopening a creation request. Manage access under Settings → Accounts. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/setup-progress.tsx |
| CLS-108 | Officer accounts | link | Officer accounts | Navigates to the Settings Officer accounts tab (/admin/settings?tab=accounts) for super administrators. Selecting the Clearance section there enables the desk, sign-off and setup without a separate clearance access grant; clear it at term rollover for departing officers. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/settings?tab=accounts<br>Source: app/(admin)/admin/clearance/setup/page.tsx |
| CLS-109 | Open student roster | link | Open student roster | Navigates to /admin/roster for term student verification and import. Opening the page does not confirm access to students. A connected setup and a current hosted session with read and configure authority for this term are required. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/roster<br>Source: src/components/admin/clearance/operator-setup.tsx |
| CLS-110 | operatorRuntime | feature | operatorRuntime | Delegates POST /api/admin/clearance/setup to the scoped operator HTTP runtime using single-transaction readSetupBootstrap() for bootstrap/reload, exports explicit 405 handlers (GET, HEAD, PUT, PATCH, DELETE, OPTIONS) with operatorResponseHeaders, and fails closed with 503 and private no-store/no-referrer/noindex headers when unavailable. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: app/api/admin/clearance/setup/route.ts |
| CLS-111 | createOperatorClient | feature | createOperatorClient | Sends non-retrying 15-second AbortController JSON POST requests and preserves HTTP status codes via OperatorRequestError so definitive 4xx/409 validation errors are separated from uncertain timeouts. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/operator-client.ts |
| CLS-112 | clearance-operator-setup | feature | clearance-operator-setup | Spaces setup columns 16px apart and lets each shrink. Setup and roster forms retain 44px touch targets, underlined links, contrasting controls and distinct alerts. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-clearance-setup.css |
| CLS-113 | Clear unfinished request | button | Clear unfinished request | When recover_initialization returns "unknown", clears the stale plan, confirmation and recovery state without repeating initialize. Requires "I checked the existing records and want to clear this unfinished request without repeating it". | On screen only | ☐ | ☐ | ☐ | ☐ | Available only with an original request ID and an unknown recovery result.<br>Source: src/components/admin/clearance/operator-setup.tsx |

## 10. CLO Clearance signing offices (compatibility redirect) (`/admin/clearance/setup/offices`)

Purpose: Sends a primary administrator who follows an old signing-offices link back to the current clearance setup page.

Source: app/(admin)/admin/clearance/setup/offices/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Compatibility redirect only. Assigning officers to signing offices was retired. Settings Officer accounts now enables the Clearance section, and durable primary administrators or accounts with the Clearance section receive desk, sign-off and setup access without a separate clearance access grant. At term rollover, remove that section from departing officers there.<br>The page still requires enabled term setup and a current primary operator session; everyone else sees not found.<br>The office administration panel, its POST /api/admin/clearance/setup/offices endpoint, its approval workflow and the clearance_office_administration function were removed. Historical office assignment and grant tables remain for audit. The migration deactivates every active legacy Clearance grant.

Elements listed: 1 (0 dialogs)

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLO-101 | LegacyClearanceSetupRedirect | feature | LegacyClearanceSetupRedirect | Requires enabled setup scope and a current primary operator session, then redirects to /admin/clearance/setup. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/clearance/setup/offices/page.tsx |

## 11. CLP Private clearance slip (`/admin/clearance/print/[caseId]`)

Purpose: Review and explicitly print a fresh authorized draft snapshot on 8.5 by 13-inch paper without changing the clearance case.

Source: app/(clearance-print)/admin/clearance/print/[caseId]/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Release-gated and officer-authenticated. The read-only endpoint rechecks case access, configuration, roster, evidence, identity, session and pending-save fencing. It never admits or saves a command.<br>Every copy remains a draft, even when system sign-offs are complete. A draft does not issue clearance. Manual verification does not erase a source balance, and unknown amounts remain Not recorded.<br>Use Refresh and print. Check every page at 100% on 8.5 × 13 inch portrait paper. Collect every sheet. Close the preview to return to the same student. Back to clearance desk requires selecting the student again. Legacy stored signoff lists and digests are unchanged, every legacy role remains signable, and each recorded sign-off shows the signer's name and time. The stored signing name is immutable; legacy sign-offs without a stored name display as Clearance officer. Browser print dialogs, device pagination, printer paper settings and institutional issuance acceptance remain separate release gates.

Elements listed: 8 (0 dialogs)

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLP-101 | Clearance print view unavailable | notice | Clearance print view unavailable | Shows a generic fallback without case or student data. Suggests returning to Clearance to check another record or asking a clearance officer for assistance. Back to home opens the Student Portal. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(clearance-print)/admin/clearance/print/[caseId]/not-found.tsx |

### Region: Private print workflow

Loads a current authorized preview and requires an explicit fresh read before opening the native print dialog.
Source: src/components/admin/clearance/installed-print.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLP-102 | ClearancePrintPage | feature | ClearancePrintPage | Checks release availability, active session and strict case/cursor identifiers; renders no admin shell or student data in the initial page. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(clearance-print)/admin/clearance/print/[caseId]/page.tsx |
| CLP-103 | InstalledClearancePrint | feature | InstalledClearancePrint | Uses the fixed private no-store endpoint without browser persistence. Failures, session changes, navigation, timeouts and page-cache restoration clear old data. Initial loading never prints. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/installed-print.tsx |
| CLP-104 | Refresh preview | button | Refresh preview | Retrieves a fresh authorized point-in-time draft without opening the print dialog or changing a case. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/installed-print.tsx |
| CLP-105 | Refresh and print | button | Refresh and print | Rechecks current authorization and snapshot before explicitly requesting the native print dialog. Repeated clicks are locked; expired or failed reads cannot print the old preview. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/installed-print.tsx |
| CLP-106 | DRAFT — NOT AN ISSUED CLEARANCE | notice | DRAFT — NOT AN ISSUED CLEARANCE | Shows exact configured term, current system and requirement statuses, the internal sign-off or legacy roles with each recorded signer name and time (legacy sign-offs without a stored name use Clearance officer), and confirmed or unknown financial amounts. Private actor IDs, reasons and source/session tokens are omitted. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-print.tsx |
| CLP-107 | Financial evidence table | feature | Financial evidence table | At widths of 520px or less, the layout provides a named, focusable region for horizontal scrolling. Confirm that all columns remain reachable in a browser. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-print.tsx |
| CLP-108 | Requirement status table | feature | Requirement status table | Uses the same narrow-screen table region; native print pagination still needs browser evidence. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-print.tsx |

## 12. F Finances (`/admin/finances`)

Purpose: Edit the current term's public funds, record council spending, and choose when expenses appear on the public ledger.

Source: app/(admin)/admin/finances/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Check term, receipt, category, date and amount. Approved counts internally while private. Log and publish attempts publication separately. Check the saved row, History and public visibility.<br>If logging succeeded but publishing is uncertain, check the receipt in Finances. Never log it again. After a correction or void recheck totals and linked evidence. Voids do not count toward spending.<br>Check the term and contents before making a file Public. Public downloads require a published term and the funds section enabled. Unpublish separately and check the portal link signed out. Earlier signed links can work for up to 90 seconds from issue. Downloaded copies remain.

Elements listed: 90 (7 dialogs)

### Region: Public funds

Lets officers with Finances access edit the figures for the current academic term and preview the public Available balance.
Source: src/components/admin/finances/public-funds-panel.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-101 | Edit public funds | button | Edit public funds | Opens the public funds editor. Close editor keeps local changes without saving them. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-102 | Opening funds, Published inflow, and Semestral Budget | text | Opening funds, Published inflow, and Semestral Budget | Enter peso amounts with up to two decimal places. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-103 | Spent mode and public note | text | Spent mode and public note | Automatic adds up published expenses. Manual amount requires a note of up to 200 characters that visitors see next to Spent. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-104 | Available balance preview | text | Available balance preview | Calculates Opening funds plus Published inflow minus Spent and Semestral Budget. A negative preview prevents saving. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-105 | Save public funds | button | Save public funds | Check the public figures after saving. If stale or uncertain, preserve your edits privately before Reload Finances. Reload and discard changes clears them. Compare the saved amounts before another save. A failed balance read can leave receipts available. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |

### Region: Top-bar title and toolbar actions

The page title lives in the top bar; the toolbar holds search, filters, sort, the CSV download, and Log expense.
Source: src/components/admin/finances/finances-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-02 | Page header ("Finances") | feature | Page header ("Finances") | Shows the Finances heading, one primary action, and one secondary action. | — | ✅ | ✅ | ✅ | ☐ | The admin sandbox renders one Finances heading, one primary Log expense action, and the Download CSV secondary action across the required viewports.<br>Source: src/components/admin/finances/finances-client.tsx |
| F-05 | Download CSV | feature | Download CSV | Downloads the expense transaction list as a CSV file. | — | ✅ | ✅ | ✅ | ☐ | Browser download matches the filtered and sorted receipt order; paging does not limit the export.<br>Source: src/components/admin/finances/finances-client.tsx |
| F-106 | Finances | heading | Finances | Shows the page title as the top-bar H1 via usePageTitle; there is no second title and no description block in the page body (v3-ART). | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-107 | Log expense | button | Log expense | Opens the Log expense dialog using local component state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-108 | Download CSV | button | Download CSV | Exports the filtered, sorted expenses across all pages. Check the term and filtered or all marker in the filename. | Download | ☐ | ☐ | ☐ | ☐ | Options: receipt; description; category; amount_php; date; status<br>Source: src/components/admin/finances/finances-client.tsx |

### Region: Key figures

Read Balance, Spent and Semestral Budget in the list header.
Source: src/components/admin/finances/finances-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-03 | Key figures line | feature | Key figures line | Shows Balance, Spent and Semestral Budget in the list header. | — | ✅ | ✅ | ✅ | ☐ | Values come from adminReader.getFundsSummary. Below 768px the header stacks result text over figures, left-aligned with an 8px gap (fix round 1 phone lock-in, geometry-locked at 390px).<br>Source: src/components/admin/finances/finances-client.tsx |
| F-109 | Balance | text | Balance | Shows summary.availableCents formatted as Philippine pesos; danger tone when negative, with a HelpTip carrying the opening-funds breakdown. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-110 | Spent | text | Spent | Includes this term’s expenses marked Not yet public. Public funds can show a different amount. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-111 | Semestral Budget | text | Semestral Budget | Shows summary.committedCents formatted as Philippine pesos, with a HelpTip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-112 | Opening funds | text | Opening funds | Look in Public funds for the opening amount. The expense list header shows Balance, Spent and Semestral Budget. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |

### Region: Expense register

Searches, filters, sorts, pages, and opens expenses from the finance list.
Source: src/components/admin/finances/finances-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-04 | Expense table: search, category filter, sort, pages | feature | Expense table: search, category filter, sort, pages | Lets the officer search, filter, sort, and page through expense transactions. | — | ✅ | ✅ | ✅ | ☐ | Search, filters, sort, page, and receipt are URL-backed; rapid filter changes preserve earlier query values and reload/back restore the selected view. Filter/search/sort commits use replace (two consecutive Backs skip them); only pagination pushes and is step-restorable.<br>Source: src/components/admin/finances/finances-client.tsx |
| F-113 | Expenses | heading | Expenses | Names the expense register card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-114 | readRawMultiParam | feature | readRawMultiParam | Preserves a known filter value containing a comma. Also accepts repeated keys and comma-separated values, dropping duplicates and unknown entries. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-lib.ts |
| F-115 | Search expenses | input(search) | Search expenses | Matches expense description or receipt number case-insensitively after trimming; updates the q URL parameter after a 300 ms debounce. | Navigates | ☐ | ☐ | ☐ | ☐ | The placeholder is Search finances below 480px and Description or receipt on wider screens.<br>Source: src/components/admin/finances/finances-client.tsx |
| F-116 | Clear search | icon button | Clear search | The former toolbar had a separate button. Delete the text in Search expenses to keep your filters. A browser may also show a clear control. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx |
| F-117 | Filter | menu | Filter | Choose one Status and any number of categories. Project appears when project links are available. | Navigates | ☐ | ☐ | ☐ | ☐ | Unchecked means no constraint. Category counts come from the query- and status-filtered base. Active filters render one short token per value and collapse to N selected past two values, capped with ellipsis (fix round 1).<br>Options: All; Approved (Not public yet); Published; Voided<br>Source: src/components/admin/finances/finances-client.tsx |
| F-118 | Status | menu | Status | Choose Approved (Not public yet) for rows marked Not yet public or Published for rows marked Public. Choose Voided for voided expenses or All for every status. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: All; Approved (Not public yet); Published; Voided<br>Source: src/components/admin/finances/finances-client.tsx |
| F-119 | Sort | menu | Sort | Orders the filtered expenses via the Sort menu and updates the sort URL parameter. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Newest; Oldest; Amount high–low; Amount low–high<br>Source: src/components/admin/finances/finances-client.tsx |
| F-120 | Expense result count | text | Expense result count | Shows the matching expense count using expense or expenses. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-121 | Filter | button | Filter | Opens a popover on wider screens or a dialog on phones. The badge counts active Status, Category and Project groups. Search is separate. | On screen only | ☐ | ☐ | ☐ | ☐ | The FilterMenu presents this control at every width.<br>Source: src/components/admin/ui/filter-menu.tsx |
| F-D201 | Filter | dialog | Filter | On phones choose Status, Category and, when available, Project. Choose Done to close the dialog. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-121.<br>Source: src/components/admin/ui/filter-menu.tsx |
| F-124 | Expenses table and mobile rows | table | Expenses table and mobile rows | Shows 25 rows per page at 768px and above, or ten divided rows on phones. A skeleton holds the list while the viewport is measured; an initial phone page never renders 25 entries. | — | ☐ | ☐ | ☐ | ☐ | Table caption: Expenses. Voided amounts are struck through; status is a StatusChip.<br>The shared list frame gives the expense table or phone list all remaining viewport height below the toolbar and figures. Rows scroll internally, with pagination below them. Short viewports allow page scrolling and preserve at least 240 px of rows.<br>Source: src/components/admin/ui/scroll-table.tsx |
| F-125 | Date | table column | Date | Shows the formatted transaction date as DD Mon YYYY. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-126 | Description | table column | Description | Shows the description with the receipt number muted under it; the row opens the detail dialog. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-127 | Category | table column | Category | Shows the expense category. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-128 | Project | table column | Project | Shows the project linked through its receipt, or a muted em dash when unlinked. Short names fit at 1280px and above; longer names have an ellipsis and title. The tablet table hides this column to keep the other cells readable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-129 | Amount | table column | Amount | Shows the formatted peso amount right-aligned and tabular, struck through when the row is voided. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-130 | Status | table column | Status | Shows Not yet public, Public, or Voided as a StatusChip. | — | ☐ | ☐ | ☐ | ☐ | Options: Not yet public; Public; Voided<br>Source: src/components/admin/finances/finances-client.tsx |
| F-131 | Mobile expense row template | list item template | Mobile expense row template | Phone rows show the description, receipt, date, category and any linked project alongside the amount and status. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-132 | No expenses yet | empty state | No expenses yet | This means the unfiltered list is empty. No matches means filters or search may be hiding expenses. Check the term and reset filters before logging another receipt. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-133 | No matches | empty state | No matches | Choose Reset filters to clear the search and filters. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/scroll-table.tsx |
| F-134 | No expenses yet | empty state | No expenses yet | When the unfiltered list is empty, choose Log expense in the toolbar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-135 | Pagination | button | Pagination | Use Previous and Next around Page n of m when results span several pages. The result count stays in the header. Changing pages adds a browser history entry. | Navigates | ☐ | ☐ | ☐ | ☐ | Previous and Next are disabled at their respective bounds.<br>Options: Previous; Page {current} of {count}; Next<br>Source: src/components/admin/ui/pagination-bar.tsx |

#### Dialog: Filter

On phones choose Status, Category and, when available, Project. Choose Done to close the dialog. (opened by `F-121`).
Source: src/components/admin/ui/filter-menu.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The footer offers Reset and Done.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-122 | Close | icon button | Close | Closes the filter dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-123 | Reset | button | Reset | Clears the search, status, categories and projects while keeping the sort order. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |

### Region: Log or edit expense

Collects expense details and invokes create or update server actions when submitted.
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-06 | Log an expense (form + receipt) | feature | Log an expense (form + receipt) | Opens a form that creates or edits expenses; the optional publish choice is applied after creation. | — | ✅ | ✅ | ✅ | ☐ | Wait for the pending action. Document uploads are separate from logging a receipt.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D202 | Log expense or Edit expense | dialog | Log expense or Edit expense | Log expense can request publication after creating the expense. Edit expense changes an existing entry. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-107.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D203 | Discard unsaved changes? | dialog | Discard unsaved changes? | Cancel opens the same warning as Close for an edited expense. Stay keeps your draft and Discard drops it. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-145.<br>Source: src/components/admin/ui/form-actions.tsx |
| F-D207 | Discard unsaved changes? | dialog | Discard unsaved changes? | Warns before Escape, backdrop, or the dialog close control closes a dirty expense form. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-136.<br>Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Log expense or Edit expense

Log expense can request publication after creating the expense. Edit expense changes an existing entry. (opened by `F-107`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Check the term before logging. After a lost reply, keep this draft open and choose Check receipt. Compare any matching entry before acting. Retry the same receipt only after a confirmed miss.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-136 | Close | icon button | Close | Closes a clean expense dialog; when dirty, opens the discard confirmation. Close requests are ignored while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-137 | Expense form error summary | error message | Expense form error summary | When validation or a server action fails, shows the shared There is a problem heading and linked errors, then focuses the first invalid field. | — | ☐ | ☐ | ☐ | ☐ | Client validation: receipt: Use a receipt number like OR-2026-041.; description: Use 3 to 160 characters.; category: Choose a listed expense category.; date: Use a real calendar date.; amount: Enter an amount greater than zero.<br>Server action failures use the message returned by the action.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-138 | Receipt number | input(text) | Receipt number | Required. Defaults to the next OR-YYYY-NNN receipt on creation. Editable before first publication. A duplicate within the term shows a field error. Saving a new number carries forward the project link and audit history. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled while a save or publish action is pending. If the sequence is exhausted, the creation field starts empty.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-139 | Description | input(text) | Description | Describe the purchase in 3 to 160 characters. The counter appears at 128. Editing pauses during a save or publication. | On screen only | ☐ | ☐ | ☐ | ☐ | Use a short line saying what the money bought.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-140 | Category | select | Category | Required. Select a configured finance category. The current value can be marked archived. Choices below are examples. Editing pauses during a save or publication. | On screen only | ☐ | ☐ | ☐ | ☐ | Required indicator: *.<br>Options: Choose a category; Learning facilities; Student support; Student engagement; Operations; Training; Communications; Student services; Community engagement<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-141 | Date of purchase | input(date) | Date of purchase | Enter the purchase date, today or earlier. Defaults to today in Manila. Editing pauses during a save or publication. | On screen only | ☐ | ☐ | ☐ | ☐ | A future date blocks submission.<br>Required indicator: *.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-142 | Amount | input(text) | Amount | Enter a positive peso amount, including centavos if needed. Check any error under Amount or in the summary. Editing pauses during a save or publication. | On screen only | ☐ | ☐ | ☐ | ☐ | Use the receipt total.<br>Required indicator: *.<br>Client validation: Enter an amount greater than zero.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-143 | Publish to the public ledger now | checkbox | Publish to the public ledger now | On new expenses only, stages a local choice to publish after creation; disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Hint: Otherwise the expense stays visible to officers only.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-144 | Unsaved changes status | text | Unsaved changes status | The form guards unsaved edits without a footer label. Cancel or Close asks before discarding edits. The browser controls the warning when leaving the page. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-145 | Cancel | button | Cancel | Closes the form when clean; opens the discard confirmation when dirty; is disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-146 | Log expense | button | Log expense | Creates an Approved entry. Log and publish also requests publication. Save changes updates an existing editable expense. | Saves to site | ☐ | ☐ | ☐ | ☐ | Rendered in the shared dialog footer, outside the independently scrollable form body; its accessible name remains explicit while loading.<br>Options: Log expense; Log and publish; Save changes<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-147 | Expense action pending | loading state | Expense action pending | Disables duplicate form submission while create, update, or optional publish is pending. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Discard unsaved changes?

Cancel opens the same warning as Close for an edited expense. Stay keeps your draft and Discard drops it. (opened by `F-145`).
Source: src/components/admin/ui/form-actions.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Choose Stay to keep editing, or Discard to close this form.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-148 | Close | icon button | Close | Closes the discard warning without confirming discard. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-149 | Stay | button | Stay | Closes the warning and keeps the form values. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| F-150 | Discard | button | Discard | Closes the form and discards unsaved values. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |

#### Dialog: Discard unsaved changes?

Warns before Escape, backdrop, or the dialog close control closes a dirty expense form. (opened by `F-136`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Choose Stay to keep editing, or Discard to close this form.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-151 | Close | icon button | Close | Closes the dialog-level discard confirmation and keeps the form open. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-152 | Stay | button | Stay | Closes the warning and keeps the form values. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-153 | Discard | button | Discard | Closes the form and discards unsaved values. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

### Region: Expense details and status actions

Shows a selected expense in a dialog and exposes actions allowed by its current status.
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-07 | Transaction details | feature | Transaction details | Shows details for a selected expense transaction. | — | ✅ | ✅ | ✅ | ☐ | The detail dialog shows an Open receipt file link that stays unadorned until hover, opens in a new tab announced as (opens in new tab), and requires a void reason of at least 10 characters disclosed upfront; its close IconButton is 44 by 44. Valid void reasons save and the detail state persists after reload.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D204 | Expense {receipt} or Expense | dialog | Expense {receipt} or Expense | Opens for a receipt URL parameter that matches an expense; closing removes the receipt parameter. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-126.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D205 | Publish {receipt}? | dialog | Publish {receipt}? | Check the receipt number. Publication exposes the description, amount, date, category and receipt number. Check the balance and public view separately. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-157.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D206 | Void {receipt}? | dialog | Void {receipt}? | Requires a reason before submitting the void action, using the shared reason dialog. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-158.<br>Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Expense {receipt} or Expense

Opens for a receipt URL parameter that matches an expense; closing removes the receipt parameter. (opened by `F-126`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-154 | Close | icon button | Close | Uses the shared 44 by 44 IconButton to close the detail dialog and remove the receipt URL parameter unless a publish or void action is pending. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-155 | Expense detail fields | list | Expense detail fields | Shows Description, Receipt number, Category, Project (the linked title or No linked project), Date of purchase, Amount, Status, and Receipt file; Open receipt file opens a supported attachment in a new tab. Published on appears only for a dated public or voided entry. Voided entries include Void reason and, when available, Voided on. | — | ☐ | ☐ | ☐ | ☐ | Receipt file falls back to No file attached; when present, its link stays unadorned until hover, opens in a new tab announced as (opens in new tab) with an external marker, and uses noreferrer; void reason falls back to No reason recorded. The table uses a dash for an unlinked project. The dialog spells out No linked project.<br>Options: Description; Receipt number; Category; Project; Date of purchase; Amount; Status; Published on (when present); Receipt file; Void reason (when voided); Voided on (when present)<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-156 | Edit | button | Edit | For an Approved (Not yet public) expense, removes the receipt URL parameter and opens the edit expense dialog using local state. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-157 | Publish | button | Publish | For an Approved expense, opens the confirmation for that receipt. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-158 | Void… | button | Void… | Opens the reason dialog for an Approved or Published expense. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-159 | Public expense editing note | text | Public expense editing note | When Correct… is available, review the changed fields, give a reason and choose Save correction. Recheck History before repeating an uncertain correction. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-160 | Voided expense information | text | Voided expense information | Shows the reason and void date when available. To replace a voided expense, log a corrected expense. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Publish {receipt}?

Check the receipt number. Publication exposes the description, amount, date, category and receipt number. Check the balance and public view separately. (opened by `F-157`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: If publication loses its reply the dialog checks the receipt. Use Check receipt if unavailable. Publish again only for the unchanged Approved version. For an existing publication, change or missing entry use Close and reload.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-161 | Close | icon button | Close | Closes the publish confirmation unless the publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-162 | Cancel | button | Cancel | Closes the publish confirmation without changing the expense; is disabled while publishing is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-163 | Publish | button | Publish | Publishes the reviewed version. Check the receipt status and History before any retry. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-164 | Publication alert | error message | Publication alert | Choose Check receipt when offered. If the term or expense changed or the receipt cannot be found, choose Close and reload. Check Finances before acting again. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Void {receipt}?

Requires a reason before submitting the void action, using the shared reason dialog. (opened by `F-158`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Voiding excludes the expense from spending totals and removes any published entry from the ledger. A manual public Spent amount can differ. The reason stays in History with your name. If the result is uncertain, choose Reload and check the receipt status before another attempt.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-165 | Close | icon button | Close | Closes the void dialog and clears its reason unless the void action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-166 | Reason | textarea | Reason | Requires 10 to 200 trimmed characters. | On screen only | ☐ | ☐ | ☐ | ☐ | Required indicator: *. Client error: Write at least 10 characters.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-167 | Void error summary | error message | Void error summary | Shows refused or unconfirmed void details in the error summary and next to the retained reason. Focus returns to the reason field; Reload is offered to check the expense status. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-168 | Cancel | button | Cancel | Returns to the expense without voiding it. Cancel has no effect during submission. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-169 | Void expense | button | Void expense | Submits voidExpenseAction; while pending, disables the button and shows a spinner; on confirmed success refreshes the route, shows the save toast and clears the reason. A refused or unconfirmed result does not refresh, call completion or clear the entered reason. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

### Region: Route loading and error states

Loads the admin finance data and exposes route recovery UI when the route fails.
Source: app/(admin)/admin/finances/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-01 | Page loads | feature | Page loads | Loads the finance page and its current balance and transaction summaries. | — | ✅ | ✅ | ✅ | ☐ | The sandbox route renders the finance page at 320, 390, 768, 1024, and 1440 pixels in both themes with one H1 and no horizontal overflow.<br>Source: app/(admin)/admin/finances/page.tsx |
| F-170 | Loading finances | loading state | Loading finances | Shows the Suspense fallback while the finances client is pending. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/finances/page.tsx |
| F-171 | Admin finance reader | text | Admin finance reader | Requires admin access, then loads expenses including voided rows, the funds summary, linked projects when visible, and the corrections flag. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/finances/page.tsx |
| F-172 | This page couldn’t load | error message | This page couldn’t load | Try again or return to Dashboard. Reload this page may discard unsaved changes. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| F-173 | Try again | button | Try again | Calls the error boundary reset function to retry the route. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| F-174 | Back to dashboard | link | Back to dashboard | Navigates to /admin from the route error state. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/error.tsx |
| F-175 | Support code | text | Support code | When an error digest exists, shows Support code: {digest}. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |

### Region: Action feedback

Shows temporary toast results for CSV download and expense mutations.
Source: src/components/admin/ui/toast.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-176 | CSV download started for | toast | CSV download started for | The message includes the matching expense count. Check your downloads for the file before reporting the export complete. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-177 | Save result | toast | Save result | After a successful create, update, publish, void, or correction, shows Expense logged, Expense updated, Expense published, Expense voided, or Correction saved, each with ' in test mode' appended when the server action ran in sandbox mode. Void failures retain the entered reason and surface as inline errors rather than success notifications. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-178 | Dismiss notification | icon button | Dismiss notification | Dismisses the visible toast notification. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toast.tsx |
| F-179 | Notifications | text | Notifications | Groups the messages. Each success uses a polite status announcement and each danger message uses an alert. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toast.tsx |

### Region: Finance page layout

Provides responsive spacing and visual presentation for the finance workspace.
Source: styles/admin-page-finances.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-180 | Legacy finance documents | feature | Legacy finance documents | Choose Show entries and verify the term and entry ID. Primary admins use Delete entry and confirm Move to Trash with the exact title and a reason. Officers use Request deletion and wait for approval. | Saves to site | ☐ | ☐ | ☐ | ☐ | Deletion also removes project links that identify the same entry. The file URL is unchanged.<br>Source: src/components/admin/shared/legacy-document-list.tsx |

### Region: Receipt checks

Keep the original form open. Never renumber a receipt because of a collision, outage or term change.
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-181 | Check receipt | button | Check receipt | After a lost create reply check the original receipt. If any row appears, even an exact match or void, compare it in Finances. Do not log or publish from recovery. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-182 | Retry and publish | button | Retry and publish | Only after Check receipt finds no entry in the original term, use Retry followed by the receipt number for a private entry or Retry and publish to request publication too. Check the two outcomes separately. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-183 | Use reviewed version | button | Use reviewed version | Compare the latest saved values with your draft. Use reviewed version accepts that version for editing. Review the draft again before Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

## 13. PAY Payments (`/admin/payments`)

Purpose: Manage council payables, reconcile receipts and record the release of goods.

Source: app/(admin)/admin/payments/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Class cash saves a separate verified payment and PAY code per successful row. After an interruption privately note the unconfirmed receipt and unattempted rows before closing the list. Unconfirmed rows are locked and excluded from retries and downloads. Search Submissions by receipt and student ID. Retry only definite failures, then handle unattempted rows separately. Never repeat the whole batch.<br>Payments access is separate from Finances. Check status, dates, price, limits, stock, accounts and privacy before opening a payable. Save draft keeps it hidden. After a lost reply check Payments before creating again.<br>For half payment verify only the installment received. Reconcile the full order separately against the original PAY code and proof. A fresh submission creates another order.<br>Closing submissions differs from final close-out. If closure is uncertain reopen the collection and inspect Closed out, totals and history. Pause on ambiguity. Reconsider only if still open with fresh totals and no pending proofs.<br>Check receipts and the report after close-out. Use available audited corrections for later changes. No Finances entry is created. Student routes stay noindex and outside the sitemap.

Elements listed: 47 (0 dialogs)

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-101 | paymentAction | feature | paymentAction | Checks returned cash receipts, submission updates and stale release counts against the request. If the result is uncertain, reload and check the records before retrying. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/api.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-102 | useCollection | feature | useCollection | Cancels superseded reads and checks the collection ID, version, report and totals before showing a refreshed snapshot. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/collection-data.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-103 | redirect | feature | redirect | Sends the old report address to the Program & year report tab. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/[id]/report/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-104 | Program & year report | feature | Program & year report | Compare pending, verified and off-roster entries. Only a roster can identify expected payers still missing. Check export filters and report scope. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-105 | OfficerReceipt | feature | OfficerReceipt | Shares the masked printable receipt with authorized officers. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/receipts/[id]/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-106 | Receipt not found | notice | Receipt not found | Shows a generic fallback without payer or receipt details and links back to Payments or the dashboard. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/receipts/[id]/not-found.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-107 | Program & year | table | Program & year | Shows verified, pending and not-yet-paid counts per section, with a roster-based paid share. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/section-report.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-108 | Check list | button | Check list | Previews the import. Confirm separately to replace expected payers. Check the resulting population after replacement or removal. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/roster-import.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-109 | Use student roster | button | Use student roster | Previews additions, removals, program and year before saving the expected payers. A student with no program or year in the student roster keeps the one already in this list. IDs match with or without dashes. Confirm Add roster or Replace roster separately. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/settings-roster-choice.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-110 | importSettingsRoster | feature | importSettingsRoster | Saves the previewed student roster as expected payers. It refuses the save if the student roster or the payable changed after the preview. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/payment-settings-roster.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-111 | loadRosterForSection | feature | loadRosterForSection | Checks Payments or Event attendance access before returning the student roster. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/settings-roster-actions.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-112 | readSettingsRoster | feature | readSettingsRoster | Reads and validates each student ID, name, program and year. Details an older database does not return are blank. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/settings-roster-reader.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-113 | Close out collection | button | Close out collection | First resolve pending proofs. Close out collection… locks new payments and roster changes after confirmation. Give a 10–1,000 character reason explaining any variance or missing turnover. Recheck changed figures and reason from scratch. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/closeout.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-114 | Payments are separate from Finances. | feature | Payments are separate from Finances. | States that payments never change public Finances. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/separation-note.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-115 | Resend receipt | feature | Resend receipt | Sends another copy for an eligible payer after checking the reviewed receipt. For a known failure use Retry sending. If delivery is unconfirmed, check the status and contact the recipient before considering Send another copy anyway. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/receipt-email.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-116 | resend_receipt_checked | feature | resend_receipt_checked | Handles collection reports, rosters, close-out and snapshot-checked manual receipt resends (rejecting legacy resend_receipt with 400, returning 409 on stale snapshots, and preserving 200 cooldown within the 1-minute protection window). | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: app/api/admin/payments/upgrade/route.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-117 | EmailSettingsPage | feature | EmailSettingsPage | For super admins, /admin/settings/email opens the Email tab in Settings. Its accessible name is Email (SMTP). The redirect itself has no SMTP controls. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/email/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-118 | Email (SMTP) | feature | Email (SMTP) | Only primary admins can configure or test receipt email. Feedback replies use a separate service. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/email-section.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-119 | Using server settings | notice | Using server settings | Distinguishes server defaults from saved settings and explicitly says when payment receipt emails are off. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/email-section.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-120 | Payables | table | Payables | Lists submitted and verified order values in separate labeled rows with aligned amounts. Actual receipts and net cash may differ. Payments remain separate from Finances. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payments-list.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-121 | PaymentsList | feature | PaymentsList | Loads authorized collection summaries. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-122 | requireAdminSection | feature | requireAdminSection | Requires Payments access for all section routes. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/layout.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-123 | PayableEditor | feature | PayableEditor | Starts a draft collection. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/new/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-124 | PayableEditor | feature | PayableEditor | Loads a payable for version-checked edits. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/[id]/edit/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-125 | PayableDetail | feature | PayableDetail | Loads submissions for reconciliation. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/[id]/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-126 | Save draft | button | Save draft | Draft stays hidden. For any other selected status the button reads Save changes and applies that status. Check dates, pricing, identity fields, methods, cover and privacy first. Finish image uploads and rebuild variants after changing options. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-editor.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-127 | Privacy action | select | Privacy action | Choose Ask for consent or Acknowledge notice. Notice acknowledgement requires an institution-approved basis other than consent. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Ask for consent; Acknowledge notice<br>Source: src/components/admin/payments/payable-editor.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-128 | The responsible institution approved why we collect this data, which fields we need, the full notice and how we supervise deletion. | checkbox | The responsible institution approved why we collect this data, which fields we need, the full notice and how we supervise deletion. | Confirms institutional approval of the collection purpose, fields, full notice and deletion oversight before opening a payable. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-editor.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-129 | PaymentOptions | feature | PaymentOptions | Edits the parent-owned custom-field and payment-method arrays, using file uploads for method QR images instead of pasted image links. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payment-options.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-130 | PaymentImageUpload | feature | PaymentImageUpload | Explains public visibility before selecting a cover or QR image and states the upload limits: JPG, PNG or WebP, up to 200 KiB and 1440 pixels wide. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payment-image-upload.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-131 | PublicImageUpload | feature | PublicImageUpload | Uploads public payment covers and method QR images through Payments authorization, with progress, cancel and retry. Keeps existing image references on failure; the payable must be saved separately to attach a successful upload. | Saves to site | ☐ | ☐ | ☐ | ☐ | JPG, PNG or WebP, at most 200 KiB. Uploaded files are public immediately, not private student payment proofs. Removing a draft reference does not delete storage. Production bucket provisioning is a separate integration gate.<br>Source: src/components/admin/public-image-upload.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-132 | Release stale holds | feature | Release stale holds | Review each proof and the actual account history. Reject selected and release stock rejects the checked claims without returning money. Reload after an interruption and check each claim before acting again. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/stale-holds.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-133 | ProofPreview | feature | ProofPreview | Lazily loads authorized image proofs into revocable object URLs; PDFs retain the download fallback. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/proof-preview.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-134 | Class cash list | button | Class cash list | Opens the class form. Choose Check list to preview. Tick only cash received, enter receipt numbers and confirm the privacy notice. Check the count before choosing Record followed by the number of cash payments. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/class-cash.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-135 | ReviewShortcuts | feature | ReviewShortcuts | Optional, off-by-default review keys (V, R, N, P, ?) that only move focus or open steps; they never decide on their own. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/review-shortcuts.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-136 | Verify payment | button | Verify payment | Match PAY code, ID, items, amount due and reported amount, reference and recipient against independent GCash or bank history. Resolve discrepancies before ticking the check. In queue mode use Verify & next. For Reject… give a reason and choose Confirm rejection. After close-out look for (correction) and supply the additional reason. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-137 | Record cash | button | Record cash | Opens the Record cash payment dialog from the collection. Recording happens only on submission. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-138 | .pay-variants table | feature | .pay-variants table | Removes the minimum table width in stacked payment-variant cards at up to 640px; larger layouts retain their normal width. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-payments.css |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-139 | Academic term for clearance | select | Academic term for clearance | Applies to the whole payable, including existing receipts. Check them before confirming. Leave unchanged if terms fail to load. Changes can block approved checklists. Only fixed-price payables qualify for automatic review. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Unassigned to clearance; Available terms<br>Source: src/components/admin/payments/payable-editor.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-140 | Record cash payment | button | Record cash payment | Creates a verified entry. Check payer, receipt number, amount and email consent. Confirm the PAY code. If uncertain search Submissions by receipt and student ID before any retry. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/payments/payment-form.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-141 | Reload submission | button | Reload submission | After an uncertain decision reload the exact submission and check History before acting again. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-142 | Open receipt | link | Open receipt | Compare validity with student lookup. For goods, Mark ready to claim and Mark claimed are separate. Confirm handoff before marking claimed. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-143 | Check email status | button | Check email status | After a lost send, check again after the one-minute protection window. Missing history cannot rule out delivery. Confirm with the recipient before sending another copy. Never reverify to send mail. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/receipt-email.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-144 | Record refund… | button | Record refund… | Under More actions check status and history first. Record refund… and Cancel submission… open separate confirmations. Give a reason before Confirm refund or Confirm cancellation. Each changes the record only and cannot be undone here. Reconcile any actual return of money separately. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-145 | Save record | button | Save record | In Remittance and close-out use Add remittance for each handover. Verify giver, recipient, time, amount and reference. If only refresh failed use Retry. Check any uncertain entry and its corrections before another write. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/closeout.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-146 | Correct record… | button | Correct record… | Review the original remittance and give a reason. Zero reverses it. The original stays in History. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/closeout.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-147 | Difference | text | Difference | Verified order value less effective remittances. Reconcile against independent cash and bank records. This figure cannot establish a bank balance. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/closeout.tsx |

## 14. R Records (`/admin/records`)

Purpose: Organise council documents and choose which records the public can see.

Source: app/(admin)/admin/records/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The shared list frame fills the remaining viewport, including when filtering to one record or no results. Only the table or phone list scrolls; short viewports retain a 240 px row region and allow page scrolling.<br>If a previous attempt appears after reopening, enter the original details to check it. Only a reference survives. Check Records by term, title, type, date and record number if recovery fails. Escalate conflicts and term changes.<br>Check History and correction availability for locked records. Retry correction settings rechecks a failed read. Never change publication to unlock editing. Check Documents signed out and inspect file links separately.<br>R-03 describes the current responsive register: record titles open the detail dialog, and the separate file link opens only a safe file URL; there are no row-selection checkboxes.<br>Add record saves details only. Verify the displayed term. If the response drops keep the form open and use Check save. A match recovers the saved draft.<br>The rebuilt page uses the shared admin UI kit and responsive Playwright checks.

Elements listed: 88 (6 dialogs)

### Region: Page heading and add record

Introduces the records workspace and opens the form for adding a council document.
Source: src/components/admin/records/records-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-01 | Page header | feature | Page header | Introduces the register. Status totals were removed: there are no stat tiles. | — | ✅ | ✅ | ✅ | ☐ | Source: app/(admin)/admin/records/page.tsx |
| R-05 | Add or edit record details | feature | Add or edit record details | Open Add record or Edit details to save the title, type and document date. | — | ✅ | ✅ | ✅ | ☐ | File selection is disabled in both forms. Existing links are separate.<br>Source: app/(admin)/admin/records/page.tsx |
| R-101 | Records | heading | Records | Names the records page. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-102 | Records page description | text | Records page description | Use Records to organise council documents and control public visibility. The toolbar follows the title without an introductory paragraph. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-103 | Add record | button | Add record | Opens the record form in add mode. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |

### Region: Status visibility

Shows each record status as a chip in its row; choose Filter to narrow the list by status. There are no stat tiles.
Source: src/components/admin/records/records-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-104 | Record status chips | chip/badge | Record status chips | Shows the public-facing status label in each row and on the detail dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-105 | Status | text | Status | Open Filter and select one status, or choose All. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |

### Region: Search and filters

Use the toolbar to search, filter and sort. Filter opens a popover on wider screens and a dialog on phones.
Source: src/components/admin/records/records-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-02 | Record type filters, status and sort filters, search, pages | feature | Record type filters, status and sort filters, search, pages | Selects any combination of record types through checkboxes in Filter; type counts reflect the current search and status. There is no type-chip row. | — | ✅ | ✅ | ✅ | ☐ | Source: app/(admin)/admin/records/page.tsx |
| R-106 | Search records | input(search) | Search records | Matches the query against record title, ID, or type after a 300 ms debounce and updates the URL. | Navigates | ☐ | ☐ | ☐ | ☐ | Placeholder: Title or record number.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-107 | Filter | button | Filter | Opens Status and Type. The badge counts active groups, even if several types are selected. | On screen only | ☐ | ☐ | ☐ | ☐ | Always rendered in the toolbar.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-D1 | Filter | dialog | Filter | Shows the status radio group and multi-select type checkboxes on all layouts. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-107.<br>Source: src/components/admin/ui/filter-menu.tsx |
| R-115 | Filtered record count | text | Filtered record count | The list header counts all matching records across pages. | — | ☐ | ☐ | ☐ | ☐ | The header uses record for one match and records otherwise. The pagination bar shows page numbers only.<br>Source: src/components/admin/records/records-explorer.tsx |

#### Dialog: Filter

Shows the status radio group and multi-select type checkboxes on all layouts. (opened by `R-107`).
Source: src/components/admin/ui/filter-menu.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Selections update the URL; sort lives in its own menu.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-108 | Filter options | text | Filter options | On wider screens this heading appears above the choices. On phones the dialog title is Filter. Selections apply immediately. Choose Done to close. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| R-109 | Type | chip/badge | Type | Selects any combination of record types; each option shows its contextual record count. | Navigates | ☐ | ☐ | ☐ | ☐ | Additional existing types remain searchable. Creation and correction offer only server-accepted types. Zero-count filters are hidden unless selected; counts reflect the current search and status.<br>Options: Executive Order; Memorandum; Minutes; Additional types found in loaded record data<br>Source: src/components/admin/records/records-explorer.tsx |
| R-110 | Record type option | list item template | Record type option | Shows one record type label and its contextual count as a checkbox filter option. | — | ☐ | ☐ | ☐ | ☐ | One option renders per built-in or loaded record type with a nonzero contextual count, plus any selected type.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-111 | Status | select | Status | Filters records by publication status and updates the URL. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: All; Draft; Waiting for review; Public; Archived<br>Source: src/components/admin/records/records-explorer.tsx |
| R-112 | Sort | select | Sort | Open Sort separately on the toolbar to order by date or title. The URL updates. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Newest; Oldest; Title A–Z<br>Source: src/components/admin/records/records-explorer.tsx |
| R-113 | Reset | button | Reset | In Filter, clears Type, restores Status to All and returns to page one. Search and sort stay in place. | Navigates | ☐ | ☐ | ☐ | ☐ | To clear the search too, choose Clear all on the toolbar. This also clears the record selection and keeps the sort order.<br>Source: src/components/admin/ui/filter-menu.tsx |
| R-114 | Close | icon button | Close | Closes the phone Filter dialog. Done works on both layouts. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

### Region: Records register and pages

Displays matching documents in a responsive table, with empty states and URL-backed pagination.
Source: src/components/admin/records/records-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-03 | Responsive records register | feature | Responsive records register | Shows each record in a responsive table; activating its title opens the details dialog, while a separate file link opens a safe attachment. | — | ✅ | ✅ | ✅ | ☐ | There are no row-selection checkboxes or select-all control.<br>Source: app/(admin)/admin/records/page.tsx |
| R-116 | Records | heading | Records | Labels the records table card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-117 | Records | table | Records | Shows the current page of filtered records and makes each row open the corresponding details dialog. | — | ☐ | ☐ | ☐ | ☐ | 25 records per page on desktop, 10 on phone widths; the responsive ScrollTable changes layout at narrow widths.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-118 | Title | table column | Title | Shows the record title and ID. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-119 | Type | table column | Type | Shows the record type. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-120 | Document date | table column | Document date | Shows the formatted document date. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-121 | Status | table column | Status | Shows the public-facing status label in a status chip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-122 | File | table column | File | Shows a PDF text link with an accessible name when a safe file URL exists, or an em dash otherwise. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-123 | Record row template | list item template | Record row template | Renders one record with title, ID, type, date, status, and file columns. | — | ☐ | ☐ | ☐ | ☐ | Up to 25 rows render on a desktop page and up to 10 on phone widths.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-124 | Open details for | row action | Open details for | Choose the row to open Record details. The accessible name ends with the title. The URL includes the record number. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-125 | PDF | link | PDF | In the File column, opens a safe attachment in a new tab. The accessible name starts with Open file and includes the title. On phones, open the row and use Open file in Record details. | Navigates | ☐ | ☐ | ☐ | ☐ | The link is omitted when the file path is missing or unsafe.<br>Options: Safe root-relative path; http:; https:<br>Source: src/components/admin/records/records-explorer.tsx |
| R-126 | No records found | empty state | No records found | Prompts the officer to add the first council record. | — | ☐ | ☐ | ☐ | ☐ | Shown when the full record list is empty; the toolbar Add record stays the single primary action.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-127 | No records found | empty state | No records found | Suggests trying another search or clearing filters. | — | ☐ | ☐ | ☐ | ☐ | Shown when records exist but the current filters return none.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-128 | Single primary Add record | text | Single primary Add record | The toolbar Add record is the only primary add action; the empty state carries no second Add button. | — | ☐ | ☐ | ☐ | ☐ | The no-matches empty state offers a secondary Clear filters action.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-129 | Clear filters | button | Clear filters | Clears the search, types, status and record selection, keeps the sort order and returns to page one. | Navigates | ☐ | ☐ | ☐ | ☐ | Shown under No records found when a search or filter is active.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-130 | Pagination | section | Pagination | Shows Previous, Page n of m and Next when results span more than one page. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-131 | Previous | button | Previous | Moves to the preceding result page or is disabled on the first page. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/pagination-bar.tsx |
| R-132 | List pages | text | List pages | The navigation region appears only when matches span multiple pages. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/pagination-bar.tsx |
| R-133 | Page indicator | text | Page indicator | Shows the current page as Page n of m with a polite live region. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/pagination-bar.tsx |
| R-134 | No numeric page links | text | No numeric page links | Use Previous and Next. The page number is text. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/pagination-bar.tsx |
| R-135 | Next | button | Next | Moves to the following result page or is disabled on the last page. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/pagination-bar.tsx |

### Region: Record details and status actions

Shows the selected record, safe file link, available status transitions, and edit action in a centered dialog with one step visible at a time: reason, history, edit, and correction steps replace each other with Back.
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-04 | Detail dialog | feature | Detail dialog | Opens the selected record's detail dialog; reason, history, edit, and correction steps replace each other inside the same dialog with Back, one modal at a time. | — | ✅ | ✅ | ✅ | ☐ | Source: app/(admin)/admin/records/page.tsx |
| R-D2 | Record details | dialog | Record details | Shows the selected record’s metadata and current status actions in one dialog; exactly one modal and one backdrop stay open. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-124.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-D3 | Confirm record status change | dialog | Confirm record status change | Confirm publication or give a reason to archive or unpublish. Back preserves the draft. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-145.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-D7 | Correct or delete a record | dialog | Correct or delete a record | Correct… opens Correct record when enabled and a version is available. Delete is separate in the detail header. A primary admin confirms Move to Trash. Officers with Records access choose Request deletion, then Submit deletion request. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-155.<br>Source: src/components/admin/records/record-detail-dialog.tsx |

#### Dialog: Record details

Shows the selected record’s metadata and current status actions in one dialog; exactly one modal and one backdrop stay open. (opened by `R-124`).
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-136 | Close | icon button | Close | From Record details, prompts before discarding unsaved work. Closing removes the selected record ID from the URL. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| R-137 | Record details | text | Record details | Find the ID under Record number in the details list. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-138 | Title | text | Title | Shows the selected record title. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-139 | Record number | text | Record number | Shows the selected record ID. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-140 | Type | text | Type | Shows the selected record type. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-141 | Document date | text | Document date | Shows the formatted document date. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-142 | Status | chip/badge | Status | Shows Public, Waiting for review, Draft, or Archived with its status tone. | — | ☐ | ☐ | ☐ | ☐ | Options: Public; Waiting for review; Draft; Archived<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-143 | Open file | link | Open file | Opens a safe record file in a new tab, or shows an em dash when no safe file URL exists. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Safe root-relative path; http:; https:<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-144 | Record status errors | error message | Record status errors | Shows form-level and field-level errors from the status server action. | — | ☐ | ☐ | ☐ | ☐ | Only displayed after a failed status action and while it is not pending; this error path was not forced in the sandbox.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-145 | Make public | button | Make public | From Draft or Waiting for review this opens a confirmation. Send for review and Back to draft take effect immediately and keep the record private. Unpublish returns Public to Draft. Archive is available from Draft or Public. Restore as draft keeps an archived record private. | Saves to site | ☐ | ☐ | ☐ | ☐ | Unsaved drafts pause status changes. Choose Resume editing or Resume correction to finish your work, or Discard draft to remove it. Archive and Unpublish need a 10–500 character reason. Each change checks the displayed version. If it is missing or stale, choose Reload record and review the saved details.<br>Options: Send for review; Make public; Unpublish; Archive; Back to draft; Restore as draft<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-146 | Edit details | button | Edit details | Opens the edit step inside the details dialog for Draft and Waiting for review records; hidden for Public and Archived records. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-147 | Saved | toast | Saved | Confirms a live status change. A test change shows Saved in test mode. | — | ☐ | ☐ | ☐ | ☐ | Conditional success toast.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-148 | Record status error toast | toast | Record status error toast | Shows the server action error message after a failed status transition. | — | ☐ | ☐ | ☐ | ☐ | Conditional danger toast; this error path was not forced in the sandbox.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-149 | Record action success notice | notice | Record action success notice | Shows an inline status notice after a successful transition that supports Undo. | — | ☐ | ☐ | ☐ | ☐ | Shown with a success toast and Undo when the transition has an undo target.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-150 | Undo | button | Undo | The button includes the action name and immediately submits the previous status. Undo unpublish can make the record public again. Recheck Documents and History after using it. | Saves to site | ☐ | ☐ | ☐ | ☐ | Only shown after a successful transition with an undo target.<br>Source: src/components/admin/records/record-detail-dialog.tsx |

#### Dialog: Confirm record status change

Confirm publication or give a reason to archive or unpublish. Back preserves the draft. (opened by `R-145`).
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The title, description, confirm label, and danger styling depend on the selected transition.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-151 | Status confirmation description | text | Status confirmation description | Public records can appear when the term is visible and Documents is enabled. Unpublishing does not delete attached files or downloaded copies. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-152 | Back | button | Back | Back and Cancel both return to Record details without saving. Reopen the same action to continue with the typed reason. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| R-153 | Confirm publish | button | Confirm publish | Check the selected record and file before publishing. Confirm archive and Confirm unpublish require a 10–500 character reason. If the reply is lost, check the saved status and History before acting again. If the status changed, review whether the action is still available. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-154 | Close | icon button | Close | Returns to Record details while no status action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

#### Dialog: Correct or delete a record

Correct… opens Correct record when enabled and a version is available. Delete is separate in the detail header. A primary admin confirms Move to Trash. Officers with Records access choose Request deletion, then Submit deletion request. (opened by `R-155`).
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Correct has edit and review stages; both fields and reason survive Back and rejection. Moving to Trash requires the exact title and a 10–500 character reason. Use Reload record for a correction conflict and compare the saved version. After an uncertain deletion check Records and have a primary admin check Approvals and Trash. Open History in the detail header. Choose Older events for up to ten more changes at a time. If that page fails, use Retry older events. Loaded entries stay visible.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-155 | Correct… | button | Correct… | Opens the record correction workflow. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-156 | Review correction | button | Review correction | Check every change and enter a reason before Save correction. If the version changed, compare the latest record before reviewing again. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-157 | Reload record | button | Reload record | Keeps drafts while requesting the latest record. Wait for a newer version and compare the fields. For conflicts, Use latest version takes the saved values. Keep my draft on latest version keeps your edits where offered. Review again before saving. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |

### Region: Add and edit record form

Creates or edits the details only. File upload is unavailable.
Source: src/components/admin/records/record-form-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-D4 | Add record or Edit record details | dialog | Add record or Edit record details | Saves details without adding or replacing a file. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-103.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-D5 | Discard changes? | dialog | Discard changes? | Asks whether to keep editing or discard when closing a dirty record form through the dialog close behavior. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-168.<br>Source: src/components/admin/records/record-form-dialog.tsx |

#### Dialog: Add record or Edit record details

Saves details without adding or replacing a file. (opened by `R-103`).
Source: src/components/admin/records/record-form-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Opened from the toolbar Add record (R-103); editing an existing record happens in the Edit details step inside the details dialog (R-146).<br>The panel clips horizontal overflow while its body remains vertically scrollable at short heights; covered at 320 x 480 by tests/e2e/admin-records.spec.ts.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-158 | Record form error summary | error message | Record form error summary | Shows client-side or server-side validation errors and focuses the first invalid field. | — | ☐ | ☐ | ☐ | ☐ | Conditional summary; field errors also render with their controls.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-159 | Title | input(text) | Title | Accepts the required council record title and reports title validation errors. | — | ☐ | ☐ | ☐ | ☐ | 3–160 characters; hint says Use 3 to 160 characters.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-160 | Type | select | Type | Selects one of the record types accepted by the records data layer. | — | ☐ | ☐ | ☐ | ☐ | Required. Choices depend on the configured document types. Add record starts with Minutes when available, otherwise the first option. Filters also include types from existing records.<br>Options: Executive Order; Memorandum; Minutes<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-161 | Document date | input(date) | Document date | Sets the required record date, initially today in the Asia/Manila time zone for a new record. | — | ☐ | ☐ | ☐ | ☐ | Uses the selected record date when editing.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-162 | uploadsSupported | feature | uploadsSupported | File selection is disabled. Save record cannot attach a file. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-163 | Chosen file | notice | Chosen file | Hidden with the file picker. No file is staged. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-164 | A file is already attached. | notice | A file is already attached. | Edit details keeps the current attachment. This form cannot replace it. | — | ☐ | ☐ | ☐ | ☐ | Only shown when editing a record that already has a file path; no such record was present in the sandbox.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-165 | Unsaved changes | notice | Unsaved changes | Shown on an unlocked Add record form when the title, type or date changes. | — | ☐ | ☐ | ☐ | ☐ | Conditional status message.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-166 | Cancel | button | Cancel | Closes an unchanged Add record form or asks whether to discard changes. In Edit record details, Cancel returns to the record with unsaved edits retained. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-167 | Save record | button | Save record | In Add record, creates a private draft. In Edit details, saves the existing record’s metadata. Neither action attaches a file. | Saves to site | ☐ | ☐ | ☐ | ☐ | Primary action; disabled with a loading state while the save is pending.<br>For an unconfirmed new record, keep the draft open and choose Check save. Use Retry save only after a confirmed miss.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-168 | Close | icon button | Close | Closes an unchanged Add record form or opens the discard step. In Edit record details, returns to the record first. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| R-169 | Saved | toast | Saved | Confirms a live save or recovery of an existing draft. A test save shows Saved in test mode. | — | ☐ | ☐ | ☐ | ☐ | Conditional success toast.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-170 | Record save error toast | toast | Record save error toast | Shows the server action error message after a failed create or update. | — | ☐ | ☐ | ☐ | ☐ | Conditional danger toast; the server error path was not forced in the sandbox.<br>Source: src/components/admin/records/record-form-dialog.tsx |

#### Dialog: Discard changes?

Asks whether to keep editing or discard when closing a dirty record form through the dialog close behavior. (opened by `R-168`).
Source: src/components/admin/records/record-form-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-171 | Close discard description | text | Close discard description | Says changes will be lost if the form is closed and explains Keep editing or Discard. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-172 | Keep editing | button | Keep editing | Closes the confirmation and leaves the form open. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-173 | Discard | button | Discard | Forgets local edits and the attempt reference. A saved record may already exist. Check before starting a new draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-174 | Close | icon button | Close | Returns to the form without discarding the draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

### Region: Loading and data error states

Shows the records loading skeleton or the page error state when records cannot be loaded.
Source: app/(admin)/admin/records/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-175 | Loading records… | loading state | Loading records… | Shows loading bars with a screen-reader message while the records are read. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-load-error.tsx |
| R-176 | Could not load records | error message | Could not load records | Shows the shared load-error message with a Retry action that refreshes the route; the Records title stays in place. | — | ☐ | ☐ | ☐ | ☐ | The reader failure path was not forced in the sandbox.<br>Source: src/components/admin/records/records-load-error.tsx |
| R-177 | Retry | button | Retry | Refreshes the records route after a load failure. | Navigates | ☐ | ☐ | ☐ | ☐ | The reader failure path was not forced in the sandbox.<br>Options: /admin/records<br>Source: src/components/admin/records/records-load-error.tsx |
| R-178 | Selected record unavailable | error message | Selected record unavailable | If the record number in a link has no match, the list stays open and the page clears the selection from the URL. Check the number and search again. | — | ☐ | ☐ | ☐ | ☐ | No separate alert is rendered for this case. The stale-ID path was not exercised.<br>Source: src/components/admin/records/records-explorer.tsx |

### Region: Records page layout

Provides responsive spacing and visual presentation for the records workspace.
Source: styles/admin-page-records.css
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Records list helpers

Builds page-size, status, type and sort options, URL-state parsing, reason validation, compare-and-swap payloads, and the safe file-link rule for the records explorer and dialogs.
Source: src/components/admin/records/records-helpers.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Records help content

Explains each field, status, action and menu in plain English, including what the public sees.
Source: src/components/admin/help/content/records.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Region: Records tour

Replays the guided tour of the records toolbar, register and detail dialog.
Source: src/components/admin/help/tours/records.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-179 | Document list layout | feature | Document list layout | Sets the shared upload list's rows, hints and drag states. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/document-list.module.css |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-180 | Reports | feature | Reports | Choose Show entries and verify the term and report ID. Primary admins use Delete entry and confirm Move to Trash with the exact title and a reason. Officers use Request deletion and wait for approval. | Saves to site | ☐ | ☐ | ☐ | ☐ | Deletion also removes project links that identify the same entry. The file URL is unchanged.<br>Source: src/components/admin/shared/legacy-document-list.tsx |

### Region: Unconfirmed creation

Reconcile the original attempt before starting a new record.
Source: src/components/admin/records/record-form-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-181 | Check save | button | Check save | Looks up the original attempt without saving again. Stop if the result is unavailable. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-182 | Retry save | button | Retry save | Only after a confirmed miss, sends the same draft again. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-183 | Retry correction settings | button | Retry correction settings | Rechecks correction availability without changing the record. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-load-error.tsx |

## 15. M Meetings (`/admin/meetings`)

Purpose: Schedule council meetings, set agendas, take attendance, and review past meetings.

Source: app/(admin)/admin/meetings/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Use Schedule meeting or Record past meeting for the current term. Verify Manila date, time and location. For a lost reply use Review meetings before creating again. Reopen the meeting if details failed to load.<br>Save details and Save agenda separately. Protect drafts before refreshing. After a partial attendance save reopen the meeting, reconcile each row and correct only the remainder. Check History and the public officer view.<br>Check the meeting, term and file before switching Public on. Public downloads require a published term, Documents enabled and a meeting date before today in Manila. After Unpublish check the portal link signed out. Earlier signed links can work for 90 seconds from issue. Downloaded copies remain.<br>List and calendar modes share the remaining viewport height. List rows scroll internally and calendar weeks fill the frame; short viewports allow page scrolling instead of clipping controls.<br>The page title lives in the top bar; the body holds only a toolbar and one list surface. Toolbar controls wrap when the sidebar leaves too little room for one row.<br>Meeting status is Today, Upcoming, or Held, derived from the Manila date.<br>Attendance marks are Present, Late, Excused, and Unexcused.<br>The authorized meeting reader supplies updatedAt. Blank officers on Held meetings accept first entries with that version and no reason. Recorded statuses stay locked unless corrections are on and a 10-500 character reason is supplied; details and agenda remain locked. A super admin can move a meeting to Trash for 7 days from its detail header. Officers with Meetings access can request deletion there.

Elements listed: 41 (2 dialogs)

### Region: Toolbar and list

Searches, filters, sorts, and pages one meetings table inside one surface.
Source: src/components/admin/meetings/meetings-page-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-101 | Calendar | feature | Calendar | Shows a Monday-first month grid, meeting chips, keyboard navigation, and compact selected-day meetings. Search and Type apply to Calendar and List. Switch to List for When, Date and Sort. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-calendar.tsx |
| M-102 | Meeting icons | feature | Meeting icons | Provides calendar, list, scheduling and month-navigation icons. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-icons.tsx |
| M-103 | Schedule meeting | button | Schedule meeting | Opens the schedule meeting dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-104 | When | chip/badge | When | In List, open Filter and choose Upcoming (the default), Past or All. The choice is stored in the URL. | — | ☐ | ☐ | ☐ | ☐ | Options: Upcoming; Past; All<br>Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-105 | Search meetings | input(search) | Search meetings | Searches title or place; the query is debounced and stored in the URL. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-106 | Sort | select | Sort | In List, choose Soonest or Latest. The URL stores the order. | — | ☐ | ☐ | ☐ | ☐ | Options: Soonest; Latest<br>Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-107 | Date | button | Date | In List, open Filter and pick a date. Remove the Date token to clear the day and return to page one. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-108 | Meeting row | list item template | Meeting row | Opens the meeting detail dialog and keeps the row target under one dialog at a time. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-109 | No meetings yet | empty state | No meetings yet | Schedule the first meeting here. If no upcoming meetings remain, choose View past meetings or Open calendar. For a filtered list with no matches, choose Clear filters. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-02 | Meeting search and filters | feature | Meeting search and filters | Filters by search text, when, type union, and one day, with contextual type counts and page state in the URL. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-01 | Responsive page header | feature | Responsive page header | Names the page once in the shell top bar; a responsive toolbar holds search, filter, sort, and the scheduling action. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-04 | Meeting list and status | feature | Meeting list and status | Shows date, title, time, place, attendance, and Today, Upcoming, or Held status. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-helpers.ts |
| M-03 | Date filter in Filter | feature | Date filter in Filter | In List, choose Filter, then Date. Pick one day in the calendar or use the phone date field. The token includes the selected date. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |

### Region: Loading, errors, and saved feedback

Shows loading and read-error states and reports Server Action results with shared toast feedback.
Source: app/(admin)/admin/meetings/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-110 | Loading meetings | loading state | Loading meetings | Shows the shared loading skeleton while the meetings list loads. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/meetings/page.tsx |
| M-111 | Could not load meetings | error message | Could not load meetings | Retry reloads the page. Preserve any unsaved work privately first. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-load-error.tsx |
| M-112 | Saved | toast | Saved | Confirms a live Details or Agenda save. Test saves show Saved in test mode. Live attendance saves show Attendance saved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-D1 | Schedule meeting | dialog | Schedule meeting | Creates a meeting after client and server validation, then shows saved feedback and opens the new meeting. | — | ☐ | ☐ | ☐ | ☐ | Opened by M-103.<br>Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |

#### Dialog: Schedule meeting

Creates a meeting after client and server validation, then shows saved feedback and opens the new meeting. (opened by `M-103`).
Source: src/components/admin/meetings/meeting-schedule-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-113 | Title | input(text) | Title | Accepts up to 120 characters and is required. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-114 | Type | select | Type | Choose a meeting type from the active options configured in Settings. These are example choices. | — | ☐ | ☐ | ☐ | ☐ | Options: Regular; Special; Committee<br>Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-115 | Date | input(date) | Date | Schedule meeting starts with today or the selected calendar day and accepts today or later. Record past meeting starts blank and accepts today or earlier within the current term. Dates use Manila time. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-116 | This date is on a weekend. Check that officers are available. | notice | This date is on a weekend. Check that officers are available. | Shown when scheduling a weekend meeting. Recording a past meeting skips this reminder. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-117 | Start time | input(text) | Start time | Scheduling starts at 16:00 and ends at 18:00 by default. Past meetings start with both fields blank. Enter both times or leave both blank. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-118 | End time | input(text) | End time | Accepts the meeting end time and requires it to be later than the start time. | — | ☐ | ☐ | ☐ | ☐ | Invalid time ranges appear in ErrorSummary and focus the End time field.<br>Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-119 | Location | input(text) | Location | Accepts up to 120 characters and may stay empty. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-120 | Schedule error summary | error message | Schedule error summary | Lists field validation and Server Action errors and links to the affected field. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-121 | Schedule meeting | button | Schedule meeting | Wait for Meeting scheduled or Past meeting recorded on a live save. If Meeting saved appears without details, choose Review meetings and reopen it. For Meeting save unconfirmed, check the list by title, date, time and location before entering anything again. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-122 | Cancel | button | Cancel | Closes an unchanged form. For unsaved changes choose Keep editing or Discard draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-05 | Schedule a meeting | feature | Schedule a meeting | Creates a meeting after validating its date, time range, title, and location. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-D2 | Meeting details | dialog | Meeting details | Open Details, Agenda, Attendance or Documents in the meeting dialog. Check History for saved changes. | — | ☐ | ☐ | ☐ | ☐ | Opened by M-108.<br>Source: src/components/admin/meetings/meeting-detail-dialog.tsx |

#### Dialog: Meeting details

Open Details, Agenda, Attendance or Documents in the meeting dialog. Check History for saved changes. (opened by `M-108`).
Source: src/components/admin/meetings/meeting-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-123 | Meeting sections | tab | Meeting sections | Switches between the meeting panels. | — | ☐ | ☐ | ☐ | ☐ | Options: Details; Agenda; Attendance; Documents<br>Source: src/components/admin/meetings/meeting-detail-dialog.tsx |
| M-124 | Save details | button | Save details | Saves Details for Today or Upcoming meetings. Save agenda separately. Copy unsaved work before Reload, which reloads the page. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-125 | Agenda items | list | Agenda items | Edits agenda time text of at most 20 characters and item text of 2 to 160 characters, up to 30 items. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-126 | Move agenda item | icon button | Move agenda item | Moves an agenda item up or down; Alt+ArrowUp and Alt+ArrowDown also reorder the focused row and keep focus on it. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-127 | Save agenda | button | Save agenda | Saves the current ordered agenda through the guarded meeting Server Action. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-128 | Officer attendance | radio group | Officer attendance | Each group names the officer. Arrows move focus only. Press Enter or Space to select a status. A first entry on a Held meeting saves immediately outside correction mode. Corrections stay staged until review and a save with a reason. | Saves to site | ☐ | ☐ | ☐ | ☐ | Options: Present; Late; Excused; Unexcused<br>Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-129 | Attendance summary | text | Attendance summary | Shows how many officers have a mark out of the total. Pending or staged changes can affect this count. Check each saved mark after a partial or unconfirmed save. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-130 | Mark everyone present | button | Mark everyone present | Check every blank row first. This immediately submits Present for officers marked Not recorded. During correction the button reads Stage everyone as present and fills blank rows in the draft only. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-131 | Recorded attendance lock | text | Recorded attendance lock | Locks recorded statuses on Held meetings while blank officers remain editable. Shows the lock note only when recorded officers are locked. With corrections on, opens a staged draft, review, and reasoned version-checked save; failures preserve the draft. A concurrent first entry shows the conflict and refreshes the roster. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-06 | Agenda editing | feature | Agenda editing | Adds, removes, reorders, validates, and saves agenda items; removing a row keeps keyboard focus in the list. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-07 | Roll call attendance | feature | Roll call attendance | Ordinary marks save immediately. A large bulk update can save only some rows. Reopen the meeting and compare each mark before acting again. In correction mode review the draft and save with a reason. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-08 | Unsupported minutes removed | feature | Unsupported minutes removed | There is no Minutes tab. Use Documents for uploads. Check visibility separately. Unpublish may require corrections on past meetings. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-detail-dialog.tsx |
| M-132 | Record past meeting | button | Record past meeting | Attendance starts as Not recorded. Earlier dates lock Details and Agenda after saving. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-133 | Correct attendance… | button | Correct attendance… | For locked attendance, stage changes, choose Review correction, enter a 10–500 character reason and choose Save correction. Check each saved status. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |

## 16. O Officers (`/admin/officers`)

Purpose: Keep the council's officer list, photos and contact details up to date.

Source: app/(admin)/admin/officers/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Check the term and search Former officers before adding anyone. Mark as former officer preserves meeting history. Profile changes and deletion leave login rights unchanged. Manage sign-in access in Settings under Accounts (Officer accounts).<br>Save an approved portrait separately with Upload photo or Replace photo → Save photo. Check the directory, portrait and public order signed out. Reload stale edits and order changes before deciding again.<br>The shared list frame keeps the page static and extends the directory surface to the bottom padding. The desktop table and phone list scroll inside it; short viewports allow page scrolling with at least 240 px of rows.<br>The page reads officers through adminReader. Meeting history and the attendance link require Meetings access. Creates, edits, photos and active-status changes use the officer server actions. The Photo field shows a 96px circular preview or initials, with Upload photo or Replace photo and Remove photo. Choose a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. In Crop photo, move and zoom the image, then choose Save photo to upload the square crop separately from the officer draft. The server checks file bytes, dimensions and officer-edit permission. Uploaded photos appear in the admin list and public officer cards after revalidation.<br>The shell supplies the top-bar title. Check Test mode in the account menu. This page renders no second heading and no stat row, so the only page title is the topbar h1 written by usePageTitle.<br>The page is one list surface: the kit PageToolbar (search, Filter, Sort, Add officer) sits directly above the single Surface that holds the ScrollTable, the phone list and the PaginationBar.

Elements listed: 70 (7 dialogs)

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-101 | .admin-officers-mobile-email | feature | .admin-officers-mobile-email | Wraps the officer table's authorized email text within the mobile row. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-page-officers.css |

### Region: Page title and primary action

Names the page once and offers the one action that adds an officer.
Source: src/components/admin/officers/officers-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-01 | Page title and primary action | feature | Page title and primary action | Shows the Officers title in the top bar and one Add officer action above the list. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-102 | Officers | heading | Officers | Names the /admin/officers page as its single h1, written by usePageTitle so the topbar owns it. | — | ☐ | ☐ | ☐ | ☐ | Options: h1<br>Source: src/components/admin/officers/officers-explorer.tsx |
| O-103 | Officer directory help | text | Officer directory help | The help entry explains the directory and public changes. For on-screen guidance, open the account menu and choose Take a tour. | — | ☐ | ☐ | ☐ | ☐ | The officers.page entry is registered, but the top bar has no page help button.<br>Source: src/components/admin/help/content/officers.ts |
| O-104 | Add officer | button | Add officer | Opens the Add officer dialog with an empty draft; it is the only primary action on the page. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-105 | Arrange public order | button | Arrange public order | Opens the current term's full ranking, including former officers. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-order-dialog.tsx |

### Region: Search, committee filter and sort

Narrows the directory with a search box, a multi-select committee filter and a former-officer toggle, and orders it with the shared sort menu.
Source: src/components/admin/officers/officers-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-02 | Search, committee filter and sort | feature | Search, committee filter and sort | Puts search, the Filter popover and the Sort menu in one row before the list surface. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/ui/page-toolbar.tsx |
| O-106 | Search officers | input(search) | Search officers | Filters by name, position, committee or email as you type. The query lives in the q URL key, so reloading keeps it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-107 | Filter | menu | Filter | Opens the shared filter panel. On a wide screen it is a popover anchored under the button; on a phone it is a dialog with the same groups. | — | ☐ | ☐ | ☐ | ☐ | The badge counts each checked committee and adds one for Former officers. The panel supplies officers.filters, which currently has no visible help tip.<br>Source: src/components/admin/ui/filter-menu.tsx |
| O-108 | Former officers | checkbox | Former officers | In Filter, check Former officers under Include to see them alongside active officers. This choice is stored in the former URL key. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-109 | Sort | menu | Sort | Shows Public order by default. The menu also offers Name A–Z, Name Z–A, Position, Attendance high to low and Attendance low to high. Alternate sorts are stored in the sort URL key. | — | ☐ | ☐ | ☐ | ☐ | The menu supplies officers.sort, which currently has no visible help tip.<br>Source: src/components/admin/ui/sort-menu.tsx |
| O-D1 | Filter | popover | Filter | Groups the committee choices and the former-officer toggle, with contextual counts and a reset. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-107.<br>Source: src/components/admin/ui/filter-menu.tsx |

#### Dialog: Filter

Groups the committee choices and the former-officer toggle, with contextual counts and a reset. (opened by `O-107`).
Source: src/components/admin/ui/filter-menu.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Phone widths render the same panel inside a modal dialog so the choices are not trapped in a narrow popover.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-110 | Filter options | text | Filter options | Titles the popover on wider screens. The phone dialog is titled Filter. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| O-111 | Committee | checkbox | Committee | One checkbox per committee. Choosing several shows officers in any of them, and each count reflects the other active groups and the search. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-112 | Former officers | checkbox | Former officers | The Include checkbox described in O-108. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-113 | Reset | button | Reset | Clears committee choices and hides former officers. Search and sort stay in place. Use Clear all on the toolbar to clear the search too. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| O-114 | Done | button | Done | Closes the filter panel and keeps every choice. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |

### Region: Officer directory and attendance

Shows the matching officers with their recorded attendance and whether they are active or former.
Source: src/components/admin/officers/officers-table.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-03 | Officer directory and attendance | feature | Officer directory and attendance | Shows officer details, recorded attendance, and active or former status in one scrollable list. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-115 | Officer directory | section | Officer directory | Holds the list and, when needed, the page controls. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-116 | Officers | table | Officers | Shows the current page of matching officers in a table or a phone list. | — | ☐ | ☐ | ☐ | ☐ | Phone rows show the name, position and status. The committee, attendance percentage and email appear when available.<br>Source: src/components/admin/officers/officers-table.tsx |
| O-117 | Officer | table column | Officer | Choose the row to open officer details. The table shows a portrait or initials beside the name, with the address or No email underneath. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-118 | Position | table column | Position | Shows the officer's position. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-119 | Committee | table column | Committee | Shows the officer's committee. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-120 | Attendance | table column | Attendance | Shows Present and Late as a share of recorded meetings with a thin track bar, or an em dash when nothing is recorded. | — | ☐ | ☐ | ☐ | ☐ | The calculation excludes unrecorded meetings. The progress bar is named for the officer. Without Meetings access, a dash does not establish that the officer has no recorded attendance.<br>Source: src/components/admin/officers/officers-table.tsx |
| O-121 | Status | table column | Status | Shows Active or Former as a shared status chip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-122 | Previous | button | Previous | Use Previous and Next to move through results, 25 at a time from 768px and 10 on phones. Both disappear when one page is enough. | — | ☐ | ☐ | ☐ | ☐ | The page number lives in the page URL key, so a reload or Back keeps the position.<br>Source: src/components/admin/ui/pagination-bar.tsx |
| O-123 | Result count | text | Result count | There is no separate match total. When results span several pages, look for Page n of m between Previous and Next. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |

### Region: Loading and error states

Explains what is happening while the directory loads and what to do when it cannot.
Source: app/(admin)/admin/officers/loading.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-04 | Loading and error states | feature | Loading and error states | Shows loading bars while officers load and a retryable error card when the read fails. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-page-states.tsx |
| O-124 | Loading officers | loading state | Loading officers | The route shows loading bars with this accessible name while the reader runs. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-page-states.tsx |
| O-125 | Loading officers | loading state | Loading officers | The directory shows the same loading bars while it measures the screen. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-126 | Could not load The officer list | error message | Could not load The officer list | Retry refreshes the page to read the directory again. This error replaces the list. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-page-states.tsx |
| O-127 | Retry | button | Retry | Re-runs the officers read after a failure. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |

### Region: Empty directory

Explains an empty result and offers the way out.
Source: src/components/admin/officers/officers-helpers.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-05 | Empty directory | feature | Empty directory | Explains why no officers match and points at the way to widen the search. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-helpers.ts |
| O-128 | No officers match these filters | empty state | No officers match these filters | Check the search and filters. An empty directory says No officers yet and invites you to add an officer. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-129 | Clear filters | button | Clear filters | Clears the search and committees and hides former officers. If only former officers remain hidden, choose Include former officers to see them. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D7 | Arrange public order | dialog | Arrange public order | Sets the order of the current term's public officer list. The active officer nearest the top appears first. New officers start at the bottom. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-105.<br>Source: src/components/admin/officers/officer-order-dialog.tsx |

#### Dialog: Arrange public order

Sets the order of the current term's public officer list. The active officer nearest the top appears first. New officers start at the bottom. (opened by `O-105`).
Source: src/components/admin/officers/officer-order-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Former officers keep their place and carry the Hidden from public tag.<br>Drag a handle or use the Move up and Move down buttons. With a handle focused, press Space or Enter to pick up or drop and use the arrow keys to move. Escape cancels the pickup.<br>Cancel asks before discarding a changed order. If another officer saved first, Reload fetches the latest order.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-130 | Public officer order | list | Public officer order | Lists all current-term officers, with rank, name, position, drag handle, and move buttons. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-order-dialog.tsx |
| O-131 | Save order | button | Save order | Saves a changed ranking for the Officers page and the public directory. After an unconfirmed save, choose Reload and check the order before trying again. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-order-dialog.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D2 | Officer details | dialog | Officer details | Shows one officer's contact details and attendance history, and is the parent view for the other officer dialogs. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-117.<br>Source: src/components/admin/officers/officer-sheet.tsx |

#### Dialog: Officer details

Shows one officer's contact details and attendance history, and is the parent view for the other officer dialogs. (opened by `O-117`).
Source: src/components/admin/officers/officer-sheet.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Only one dialog is open at a time. History, Edit, Mark as former and the discard warning replace this view through the shared stack, so a draft and the scroll position survive.<br>On phones the same dialog fills the width from 320px up.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-132 | Email | link | Email | Choose the address to open your mail app. If the officer has no address, the field reads Not added. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-133 | Photo | feature | Photo | Shows a 96px portrait or initials. Upload photo and Replace photo open Crop photo for a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. Save photo uploads the crop. Remove photo takes effect immediately. Photo changes save separately from officer details. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-photo.tsx |
| O-134 | Save photo | feature | Save photo | In Crop photo, adjust the square crop or choose Reset. Save photo uploads it separately. Cancel returns to officer details. Check the portrait before repeating a failed upload. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-photo-cropper.tsx |
| O-135 | Photo crop area | feature | Photo crop area | Move the photo by dragging or using the arrow keys. Zoom by pinching, scrolling or pressing plus and minus. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-photo-crop-stage.tsx |
| O-136 | Take attendance in Meetings | link | Take attendance in Meetings | Opens Meetings to take attendance. The link appears only with Meetings access. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-137 | Attendance history | list | Attendance history | Shows up to ten recent recorded meetings, newest first, with dates and attendance. Unexcused appears as Absent. Check Meetings access before interpreting an empty history. The list percentage uses all recorded meetings. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-138 | Edit | button | Edit | Opens the form in the same dialog. The heading reads Edit followed by the officer’s name. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-139 | Mark as former officer | button | Mark as former officer | Pushes the Mark as former officer? confirmation, where a reason is required. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-140 | Restore as active | button | Restore as active | Immediately restores a former officer’s profile without asking for a reason. Check the term and identity first. Sign-in access is separate. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-141 | Present | chip/badge | Present | The attendance outcome chip for a recorded meeting. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D3 | Mark as former officer? | dialog | Mark as former officer? | Asks for the reason before an officer leaves the active list, then keeps the history. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-139.<br>Source: src/components/admin/officers/officer-status-controls.tsx |

#### Dialog: Mark as former officer?

Asks for the reason before an officer leaves the active list, then keeps the history. (opened by `O-139`).
Source: src/components/admin/officers/officer-status-controls.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Focus moves to the dialog's first cancel control, so pressing Enter cannot submit the change by accident.<br>A rejected save keeps every typed character, moves focus to the reason field and shows the message inline.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-142 | They’ll be hidden from new attendance lists. Their history stays. | text | They’ll be hidden from new attendance lists. Their history stays. | Says what the change does to attendance lists and to the kept history before anything is saved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-143 | Reason | textarea | Reason | Why the officer is stepping down. Between 10 and 500 characters, saved with your name in the history. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-144 | Mark as former officer | button | Mark as former officer | Saves the reason and the change together. The button shows a pending state and refuses a second submit. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-145 | Cancel | button | Cancel | Asks before discarding a typed reason. Choose Keep editing to return to it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-146 | Back | button | Back | Returns to officer details without saving and retains the reason in the open dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D4 | Add officer / Edit officer | dialog | Add officer / Edit officer | Adds an officer or edits an existing one, with a committee choice that can create a new committee. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-104.<br>Source: src/components/admin/officers/officer-editor-form.tsx |

#### Dialog: Add officer / Edit officer

Adds an officer or edits an existing one, with a committee choice that can create a new committee. (opened by `O-104`).
Source: src/components/admin/officers/officer-editor-form.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: A new entry uses a creation key. An edit checks the version you opened. If someone else has saved changes, copy your draft and compare it with the latest details before trying again.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-147 | Full name | input(text) | Full name | The officer's name, 2 to 80 characters. Required. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-form.tsx |
| O-148 | Position | input(text) | Position | The officer's role, 2 to 80 characters. Required. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-form.tsx |
| O-149 | Committee (optional) | select | Committee (optional) | Leave No committee selected, pick an existing committee or choose New committee… and enter 2 to 120 characters in New committee name. | — | ☐ | ☐ | ☐ | ☐ | Options: No committee; <each existing committee>; New committee…<br>Source: src/components/admin/officers/officer-editor-form.tsx |
| O-150 | Email | input(email) | Email | The officer's email, up to 254 characters. Optional. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-form.tsx |
| O-151 | Office hours | input(text) | Office hours | Optionally enter when the officer is available, up to 80 characters. | — | ☐ | ☐ | ☐ | ☐ | This is the only field that is not paired, so it uses the full dialog width.<br>Source: src/components/admin/officers/officer-editor-form.tsx |
| O-152 | Add officer | button | Add officer | Submits a new profile. When editing, choose Save changes. If the save is uncertain, use “Check the officer directory in a new tab” before closing the form. For a missing new entry, choose “I checked. Allow retry” if offered and retry the same draft. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-153 | Cancel | button | Cancel | Asks before discarding a changed draft. Choose Keep editing to retain it. Copy any changes you need before closing. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-154 | There is a problem | error message | There is a problem | Review the errors above the form and beside the fields. A server error can replace this heading. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#ErrorSummary |
| O-155 | Back | button | Back | Returns to officer details. If you changed the draft, choose Keep editing or Discard changes first. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D5 | Officer history | dialog | Officer history | The title combines the officer’s name with history. Review the recorded actions, who made them and when. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-161.<br>Source: src/components/admin/officers/officer-sheet.tsx |

#### Dialog: Officer history

The title combines the officer’s name with history. Review the recorded actions, who made them and when. (opened by `O-161`).
Source: src/components/admin/officers/officer-sheet.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: A failure to load the history shows an unavailable state with Retry, never an empty history.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-156 | History entries | list | History entries | Each event shows an action, the actor or a fallback name, Manila time and any recorded reason. A field-by-field comparison may be unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/history.tsx |
| O-157 | History is unavailable right now. | list | History is unavailable right now. | Choose Retry if the first page fails. If older events fail, the loaded events stay visible. Choose Retry older events. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/history.tsx |
| O-158 | Retry | button | Retry | Re-runs the history read. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/history.tsx |
| O-159 | Older events | button | Older events | Loads the next page when more history is available. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/history.tsx |
| O-160 | Close | button | Close | Closes the officer dialog, with a discard prompt if a reason is pending. Choose Back to return to officer details. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| O-161 | History | button | History | Opens the history view from the officer details dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D6 | Discard unsaved changes? | dialog | Discard unsaved changes? | Asks before a dirty officer draft is thrown away. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-153.<br>Source: src/components/admin/officers/officer-editor-dialog.tsx |

#### Dialog: Discard unsaved changes?

Asks before a dirty officer draft is thrown away. (opened by `O-153`).
Source: src/components/admin/officers/officer-editor-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-162 | The officer details you changed will be lost. | text | The officer details you changed will be lost. | Discard changes removes local edits. If a save was uncertain, check the directory before starting another entry. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-163 | Keep editing | button | Keep editing | Closes the warning and returns to the draft with every field intact. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-164 | Discard changes | button | Discard changes | Discards the draft. A new entry closes. An edit returns to officer details. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-165 | Back | button | Back | Returns to the draft from the warning. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

## 17. S Settings (`/admin/settings`)

Purpose: Change the public site's words and sections, and open officer accounts and email administration when your access allows.

Source: app/(admin)/admin/settings/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The tabs read Homepage, Footer, Terms, Lists, Privacy, Accounts, Email and History. Screen readers use Attendance privacy, Officer accounts and Email (SMTP) for the shortened names. Only super admins see Terms, Accounts and Email. The student roster has its own page at /admin/roster.<br>Officer accounts and SMTP email administration render inside Settings as tabs outside the public settings form; only the active administration panel mounts. The standalone /admin/settings/accounts and /admin/settings/email routes require super-admin access and redirect to ?tab=accounts and ?tab=email; /admin/settings/roster and ?tab=roster redirect to /admin/roster. The settings page server-fetches the account list when the Officer accounts tab is active and owns its refresh action; /api/admin/settings/roster and /api/admin/settings/smtp keep their existing request contracts.<br>The old workspace administration cards are removed; the legacy #officer-accounts and #email-smtp anchors select the matching tab, and #student-roster opens /admin/roster.<br>The shell supplies the top bar, mobile navigation and Test mode indicator in the account menu; this page does not render them again.<br>Save changes covers public settings, list options and attendance privacy. Terms, accounts and email have separate actions. Check the public result signed out, including amounts in attached files.<br>Only super admins can open Terms. Add term creates a hidden draft. Check dates and school year before Publish. Set as current changes the default and leaves the previous term published. Restore publishes even a term archived as a draft. Check all public content first. To change published metadata when allowed choose Correct, Review correction and Save correction with a reason. Delete moves a non-current term to Trash with its draft and published projects, events, expenses, records, meetings, officer profiles, term messages and unshared files. Clearance setup, cases and roster memberships for that term move too. Check linked attendance events and payables before deleting. Those used by another term’s clearance templates can remain, as can shared student identities. Sign-in accounts and site settings remain. History keeps a deletion note.<br>primaryCta, secondaryCta, featuredInitiative, featuredEvent and announcementCount are not shown because the public site has no matching rendered control. The save action preserves those saved values.<br>Show the announcement on the homepage is the only announcement control. Announcements always stays in sections, so its position is kept; visibility is only showAnnouncements. The public page hides the starting title and message on purpose.<br>The public copy reader uses the sandbox admin store only in development when writes run in sandbox mode. Live public requests keep using the public settings reader.<br>End-to-end checks run against the isolated local sandbox on http://localhost:3002.

Elements listed: 154 (2 dialogs)

### Region: Amount privacy

Controls public peso amount masking from the Homepage tab after Homepage sections.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-101 | Amount privacy | feature | Amount privacy | Saves the public amount style in the shared versioned settings draft. Officers keep full amounts in the admin and public percentages stay exact. | — | ☐ | ☐ | ☐ | ☐ | amountMasking defaults to leading. Missing or unknown stored values fall back to leading; invalid writes are rejected. Server projections remove raw centavo values before serialization, including project amounts and CSV rows.<br>Options: Keep first digit; Hide last three digits; Hide all digits; Show full amounts<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Lists

Manages finance categories, document types and meeting types with stable values.
Source: src/components/admin/settings/lists-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-102 | Lists | feature | Lists | Adds, renames, archives, restores or removes unused options. Keeps at least one active option and unique labels, including archived choices. Saves through the existing audit and version check. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/lists-section.tsx |
| S-103 | Shared list labels | feature | Shared list labels | Provides the same stable values and labels to admin forms and displays. Archived current values stay selectable. Missing-column readers use built-in choices while Lists explains unavailability. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/lists-context.tsx |
| S-104 | Student detail placeholders | feature | Student detail placeholders | Configures example placeholder text for Student ID, Full name, Program / course, Year level, Email, and Mobile number across Payment and Event Attendance forms and enforces matching placeholder-derived client and server validation. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-placeholders-section.tsx |

### Region: Settings page heading and tabs

Names the page, links to the public site, and groups site settings and administration into eight access-gated tabs.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-105 | Settings | heading | Settings | Shows the single h1 in the top bar. | — | ☐ | ☐ | ☐ | ☐ | Options: h1<br>Source: src/components/admin/settings/settings-client.tsx |
| S-106 | Settings description | text | Settings description | Choose a tab to change public text, sections or other settings. | — | ☐ | ☐ | ☐ | ☐ | The page uses section headings and help instead of a single introductory sentence.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-107 | View public site | link | View public site | Opens the public site in a new tab. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses target=_blank with rel=noopener noreferrer.<br>Options: /<br>Source: src/components/admin/settings/settings-client.tsx |
| S-108 | Settings sections | list | Settings sections | Choose Homepage, Footer, Terms, Lists, Privacy, Accounts, Email or History. The address keeps the selected tab. Only super admins see Terms, Accounts and Email. Homepage contains Homepage hero, Announcements, Homepage sections, Amount privacy and Section titles. History contains recent changes and Reset public homepage & lists. An unavailable or unknown tab value falls back to Homepage. Browser Back restores the previous tab; the old #officer-accounts and #email-smtp card hashes still select their tab, and #student-roster opens /admin/roster. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: ?tab=homepage; ?tab=footer; ?tab=terms; ?tab=lists; ?tab=attendance-privacy; ?tab=accounts; ?tab=email; ?tab=history<br>Source: src/components/admin/settings/settings-tabs.tsx |
| S-109 | Responsive section navigation | feature | Responsive section navigation | Uses the shared keyboard-accessible Tabs kit. Desktop places View public site to the right; the tab strip scrolls where needed and wraps on narrow screens with 44px targets. | — | ☐ | ☐ | ☐ | ☐ | Public-site panels stay mounted and share a draft. The administration panels mount on selection. Tab panels are capped at 960px. At 1024px and above, section heading and introduction fields share a row with a 280px heading column.<br>Source: styles/admin-page-settings.css |
| S-110 | Unsaved changes save bar | feature | Unsaved changes save bar | Shows Save changes and Discard while editing. After an unconfirmed save, Review the unconfirmed save replaces Discard and Save changes is disabled. The bar hides after a successful save. Each changed site tab has a dot and an accessible unsaved-changes label; an administration tab instead shows a reminder and Return to site settings. Validation reveals the first errored tab and focuses its field; summary links also reveal hidden fields. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Region: Homepage hero

Edits the public homepage headline and introduction.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-111 | Homepage hero | section | Homepage hero | Groups the opening homepage copy in one card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-112 | Big headline | input(text) | Big headline | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: heroHeadline.<br>The editor accepts multiple lines for the headline at the top of the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-113 | Big headline character counter | text | Big headline character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-heroHeadline-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-114 | Reset to default | button | Reset to default | Restores the default for Big headline in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-115 | Short introduction | textarea | Short introduction | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: heroCopy.<br>Shown beneath the headline on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-116 | Short introduction character counter | text | Short introduction character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-heroCopy-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-117 | Reset to default | button | Reset to default | Restores the default for Short introduction in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Announcements

Edits the optional custom homepage announcement.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-118 | Announcements | section | Announcements | Edits a custom homepage announcement and chooses whether to show it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-119 | Show the announcement on the homepage | switch | Show the announcement on the homepage | Turns the homepage announcement on or off. Visitors see it where Announcements sits in Homepage sections below. | On screen only | ☐ | ☐ | ☐ | ☐ | Announcements always stays in Homepage sections, so only this switch controls visibility.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-120 | Add your own announcement title or message to show it. | notice | Add your own announcement title or message to show it. | Warns that visitors will not see the announcement until its title or message changes, shown only while the switch is on and both fields still equal the starting text. | — | ☐ | ☐ | ☐ | ☐ | The starting text is hidden on the public site on purpose.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-121 | Announcement title | input(text) | Announcement title | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: announcementTitle.<br>Shown above the announcement message.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-122 | Announcement title character counter | text | Announcement title character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-announcementTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-123 | Reset to default | button | Reset to default | Restores the default for Announcement title in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-124 | Announcement message | textarea | Announcement message | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: announcementBody.<br>Shown on the homepage when announcements are enabled.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-125 | Announcement message character counter | text | Announcement message character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-announcementBody-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-126 | Reset to default | button | Reset to default | Restores the default for Announcement message in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Section titles

Edits titles and short introductions shown on public sections.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-127 | Section titles | section | Section titles | Groups the five public title and introduction pairs. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-128 | Projects section heading (homepage) | input(text) | Projects section heading (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: projectsTitle.<br>Shown above the project list on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-129 | Projects section heading (homepage) character counter | text | Projects section heading (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-projectsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-130 | Reset to default | button | Reset to default | Restores the default for Projects section heading (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-131 | Projects section introduction (homepage) | input(text) | Projects section introduction (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: projectsSubtitle.<br>This multiline field appears below the Projects title on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-132 | Projects section introduction (homepage) character counter | text | Projects section introduction (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-projectsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-133 | Reset to default | button | Reset to default | Restores the default for Projects section introduction (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-134 | Finance section heading (homepage) | input(text) | Finance section heading (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: fundsTitle.<br>Shown above the Finances section on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-135 | Finance section heading (homepage) character counter | text | Finance section heading (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-fundsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-136 | Reset to default | button | Reset to default | Restores the default for Finance section heading (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-137 | Finance section introduction (homepage) | input(text) | Finance section introduction (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: fundsSubtitle.<br>This multiline field appears below the Finances title on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-138 | Finance section introduction (homepage) character counter | text | Finance section introduction (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-fundsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-139 | Reset to default | button | Reset to default | Restores the default for Finance section introduction (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-140 | Documents section heading (homepage) | input(text) | Documents section heading (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: documentsTitle.<br>Shown above the document list on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-141 | Documents section heading (homepage) character counter | text | Documents section heading (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-documentsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-142 | Reset to default | button | Reset to default | Restores the default for Documents section heading (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-143 | Documents section introduction (homepage) | input(text) | Documents section introduction (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: documentsSubtitle.<br>This multiline field appears below the Documents title on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-144 | Documents section introduction (homepage) character counter | text | Documents section introduction (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-documentsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-145 | Reset to default | button | Reset to default | Restores the default for Documents section introduction (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-146 | Officers section heading (homepage) | input(text) | Officers section heading (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: officersTitle.<br>Shown above the officer cards on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-147 | Officers section heading (homepage) character counter | text | Officers section heading (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-officersTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-148 | Reset to default | button | Reset to default | Restores the default for Officers section heading (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-149 | Officers section introduction (homepage) | input(text) | Officers section introduction (homepage) | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: officersSubtitle.<br>This multiline field appears below the Officers title on the homepage.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-150 | Officers section introduction (homepage) character counter | text | Officers section introduction (homepage) character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-officersSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-151 | Reset to default | button | Reset to default | Restores the default for Officers section introduction (homepage) in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-152 | Events page heading | input(text) | Events page heading | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: eventsTitle.<br>Shown at the top of the public Events page.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-153 | Events page heading character counter | text | Events page heading character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-eventsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-154 | Reset to default | button | Reset to default | Restores the default for Events page heading in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-155 | Events page introduction | input(text) | Events page introduction | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: eventsSubtitle.<br>Shown below the Events title when filled in.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-156 | Events page introduction character counter | text | Events page introduction character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-eventsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-157 | Reset to default | button | Reset to default | Restores the default for Events page introduction in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Homepage sections

Chooses which homepage sections appear and changes their display order.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-158 | Homepage section order | section | Homepage section order | Lists active sections in order followed by hidden sections. Homepage hero stays fixed. Student services has separate Show Payments in Student services and Show Attendance in Student services switches. | — | ☐ | ☐ | ☐ | ☐ | The Announcements row has no switch; use Change in Announcements to reach its switch.<br>Options: Homepage hero; Student services; Projects; Finances; Documents; Officers; Announcements<br>Source: src/components/admin/settings/settings-client.tsx |
| S-159 | Hero stays first | text | Hero stays first | Explains that Hero cannot be hidden or moved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-160 | Move sections with the arrow buttons or Alt+Arrow keys. Hero stays first. | text | Move sections with the arrow buttons or Alt+Arrow keys. Hero stays first. | Focus the move controls for a visible section and press Alt+Up or Alt+Down. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-161 | Show events in the homepage hero | switch | Show events in the homepage hero | Turns the public hero event showcase on or off. | On screen only | ☐ | ☐ | ☐ | ☐ | Public reader: AbstractHero.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-162 | Announcements visibility status | text | Announcements visibility status | Hidden means the switch is off. Awaiting text means the sample needs editing. Shown after saving still needs Save changes. Shown indicates that the saved announcement was already visible. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-163 | Change in Announcements | button | Change in Announcements | Scrolls to and focuses the announcement switch in the Announcements card. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-164 | Show Homepage hero | switch | Show Homepage hero | The hero is always visible. Its switch is disabled. | — | ☐ | ☐ | ☐ | ☐ | Hero switch is checked and disabled.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-165 | Show Projects | switch | Show Projects | Includes or hides the projects section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-166 | Show Finances | switch | Show Finances | Includes or hides the finances section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-167 | Show Documents | switch | Show Documents | Includes or hides the documents section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-168 | Show Officers | switch | Show Officers | Includes or hides the officers section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-169 | Move Homepage hero up | icon button | Move Homepage hero up | There is no up arrow for Homepage hero. The row reads Fixed first. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-170 | Move Projects up | icon button | Move Projects up | Moves Projects one place earlier in the order, below the fixed hero. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the first movable position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-171 | Move Finances up | icon button | Move Finances up | Moves Finances one place earlier in the order, below the fixed hero. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the first movable position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-172 | Move Documents up | icon button | Move Documents up | Moves Documents one place earlier in the order, below the fixed hero. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the first movable position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-173 | Move Officers up | icon button | Move Officers up | Moves Officers one place earlier in the order, below the fixed hero. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the first movable position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-174 | Move Announcements up | icon button | Move Announcements up | Moves Announcements one place earlier in the order, below the fixed hero. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the first movable position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-175 | Move Homepage hero down | icon button | Move Homepage hero down | There is no down arrow for Homepage hero. Move the other sections to change their order. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-176 | Move Projects down | icon button | Move Projects down | Moves Projects one place later in the order. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the last position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-177 | Move Finances down | icon button | Move Finances down | Moves Finances one place later in the order. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the last position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-178 | Move Documents down | icon button | Move Documents down | Moves Documents one place later in the order. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the last position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-179 | Move Officers down | icon button | Move Officers down | Moves Officers one place later in the order. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the last position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-180 | Move Announcements down | icon button | Move Announcements down | Moves Announcements one place later in the order. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled at the last position or when the section is outside the current order.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Footer

Edits the statement and contact details shown at the bottom of public pages.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-181 | Footer | section | Footer | Groups the public footer copy and board identity fields. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-182 | Footer statement | textarea | Footer statement | The former Footer quote is hidden. Edit Footer statement line 1 through Footer statement line 4. Each has its own required text box. Check the preview before Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | The form retains footerQuote for older statements. Editing any line replaces the older statement.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-183 | Footer statement character counters | text | Footer statement character counters | Each line has its own 280-character limit. Its counter appears at 224 characters and reports any excess. | — | ☐ | ☐ | ☐ | ☐ | Counter IDs run from settings-footerStatementLine1-count through settings-footerStatementLine4-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-184 | Reset to default | button | Reset to default | Resets just the changed statement line beside the button. Save changes applies the draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Shown on lines that differ from the default.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-185 | Organization name | input(text) | Organization name | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: footerOrganization.<br>Shown in the public site footer.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-186 | Organization name character counter | text | Organization name character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-footerOrganization-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-187 | Reset to default | button | Reset to default | Restores the default for Organization name in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-188 | Address line | input(text) | Address line | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: footerAddress.<br>Shown below the organization name in the footer.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-189 | Address line character counter | text | Address line character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-footerAddress-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-190 | Reset to default | button | Reset to default | Restores the default for Address line in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-191 | Tagline | input(text) | Tagline | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: tagline.<br>Used in the public site description and footer brand.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-192 | Tagline character counter | text | Tagline character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-tagline-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-193 | Reset to default | button | Reset to default | Restores the default for Tagline in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-194 | Portal title | input(text) | Portal title | Save changes submits this field with the other site settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: boardTitle.<br>Used in the public site title and footer link name.<br>The server accepts up to 280 characters. Shorten longer text before saving.<br>Source: src/components/admin/settings/public-field-map.ts |
| S-195 | Portal title character counter | text | Portal title character counter | Appears at 224 characters. Above 280 it shows how many characters to remove. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-boardTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-196 | Reset to default | button | Reset to default | Restores the default for Portal title in the draft. Choose Save changes to apply it. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Terms

Manages academic terms and the public default. Draft and archived terms stay hidden.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-197 | Add term | button | Add term | Opens the term form. Check the label, school year, semester and dates, then choose Add term to save a hidden draft. | — | ☐ | ☐ | ☐ | ☐ | Archive hides a non-current term and requires a reason. Restore publishes even an archived draft. After a lost reply use Reload term list if offered. Preserve any edits privately, close the dialog and check the list and Term history before retrying. Reopen dependent forms after rollover.<br>Source: src/components/admin/settings/terms-section.tsx |
| S-198 | Terms | text | Terms | Check the term, dates, status and Current badge. The current term is protected, even when chosen by date. To remove it, first choose Set as current on another published term. For a non-current term, choose Delete, type the exact name shown, give a one-line reason of 10–500 characters and choose Move to Trash. If protected records block deletion, stop and review them. If the reply is lost, check Terms and Trash before retrying. For recovery, open Trash and check the Manila time shown under “Restore before”. Choose Restore and confirm within that 7-day window. Check the restored items and files. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/terms-section.tsx |
| S-199 | No term fields changed. | notice | No term fields changed. | Identifies a review with no field changes. Closing a modified term offers Keep editing and Discard changes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/terms-section.tsx |
| S-200 | .admin-terms-discard-actions | feature | .admin-terms-discard-actions | Keeps the unsaved-term discard controls inside the dialog footer on narrow screens. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-page-terms.css |
| S-201 | Public field mapping | text | Public field mapping | Maps every exposed text field to its public route and element; the browser audit saves distinct values, verifies each output and restores the originals. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/public-field-map.ts |

### Region: Recent changes

Shows up to ten permitted settings changes from the latest 200 audit entries. An empty list cannot establish that nothing changed.
Source: app/(admin)/admin/settings/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-202 | Settings audit changes | list | Settings audit changes | History shows up to five recent settings changes visible to your account. Choose Show all when available to see up to ten from the latest 200 audit entries. Older changes can fall outside this list. | — | ☐ | ☐ | ☐ | ☐ | Reads adminReader.listAudit(200), filters site_settings entries and keeps the newest ten.<br>More than three changed fields reads as two labels plus a count, e.g. admin changed Big headline, Short introduction and 3 more.<br>A reset to defaults reads admin reset all settings to their starting values; audit data without a detectable difference keeps admin saved settings.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-203 | Show all | button | Show all | Reveals every loaded settings change beyond the newest five; collapses back with Show less. | On screen only | ☐ | ☐ | ☐ | ☐ | Shown only when more than five entries are loaded.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-204 | No recent settings changes visible to you | empty state | No recent settings changes visible to you | Older changes and restricted history may be absent. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-205 | Could not load recent settings changes | error message | Could not load recent settings changes | The settings form remains available. Copy unsaved edits before choosing Retry because it reloads the page. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Region: Reset public homepage & lists

Review the reset in History. It replaces unsaved site edits.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-206 | Reset public homepage & lists | button | Reset public homepage & lists | Opens a dialog that names the settings replaced by the reset. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-D1 | Discard unsaved changes? | dialog | Discard unsaved changes? | From the site settings save bar, choose Stay to keep your draft or Discard to restore the saved settings. Switching tabs with unsaved Accounts or Email edits opens a separate prompt. Discard and switch loses those edits. | — | ☐ | ☐ | ☐ | ☐ | Opened by S-214.<br>Source: src/components/admin/ui/form-actions.tsx |

#### Dialog: Discard unsaved changes?

From the site settings save bar, choose Stay to keep your draft or Discard to restore the saved settings. Switching tabs with unsaved Accounts or Email edits opens a separate prompt. Discard and switch loses those edits. (opened by `S-214`).
Source: src/components/admin/ui/form-actions.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-207 | Stay | button | Stay | Closes the discard prompt and keeps the current draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| S-208 | Discard | button | Discard | Replaces the current draft with the last saved settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-D2 | Reset public homepage & lists? | dialog | Reset public homepage & lists? | Resets homepage text, section order and visibility, amount privacy, footer and student placeholders. Saved list options and the attendance notice stay unchanged. | — | ☐ | ☐ | ☐ | ☐ | Opened by S-206.<br>Source: src/components/admin/ui/dialogs.tsx |

#### Dialog: Reset public homepage & lists?

Resets homepage text, section order and visibility, amount privacy, footer and student placeholders. Saved list options and the attendance notice stay unchanged. (opened by `S-206`).
Source: src/components/admin/ui/dialogs.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The displayed current term still comes from the published term list.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-209 | The reset replaces unsaved site edits. Select Save changes to apply it. | text | The reset replaces unsaved site edits. Select Save changes to apply it. | Copy any draft text you need before confirming the reset. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-210 | Cancel | button | Cancel | Closes the dialog and leaves the current form values unchanged. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-211 | Reset public homepage & lists | button | Reset public homepage & lists | Replaces unsaved site edits. Choose Save changes to apply the reset or Discard to abandon it. Other fields stay locked until you decide. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Region: Single settings form save

Shows dirty and pending state, blocks invalid values, and saves all supported fields with one server action.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-212 | Public settings form | feature | Public settings form | Public settings share Save changes. Terms, Officer accounts and Email have separate controls. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-213 | Unsaved changes | text | Unsaved changes | Appears in the sticky form action bar while the draft differs from its last saved baseline. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| S-214 | Discard | button | Discard | Opens the kit confirmation when the form is dirty; confirmed discard restores the saved baseline. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| S-215 | Save changes | button | Save changes | Saves public settings, lists and attendance privacy together. After a lost reply choose Review the unconfirmed save, then Reload. Compare before saving again. Use saved settings discards your edits. Copy anything you need first. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-216 | Save changes | loading state | Save changes | The button keeps its accessible name while busy. Wait for the result before leaving the page. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-217 | Settings error summary | error message | Settings error summary | Shows field errors at the start of the form and focuses the invalid field. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx |
| S-218 | Saved in test mode | toast | Saved in test mode | Confirms the sandbox store accepted the settings without claiming a live save. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-219 | Saved | toast | Saved | Confirms the live store accepted the settings. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-220 | Review the unconfirmed save | button | Review the unconfirmed save | Takes you to the review notice. Choose Reload there to compare the saved settings with your edits. A separate Reload on a version error reloads the whole page. Preserve edits privately before using it. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Region: Settings helper rules

Validates the draft, detects changes, keeps Hero first and calculates text length.
Source: src/components/admin/settings/settings-helpers.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-221 | Homepage section order helper | feature | Homepage section order helper | Rejects a hidden or displaced Hero, duplicate section names and unsupported section names. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-helpers.ts |
| S-222 | Settings draft validation | feature | Settings draft validation | Reports text values beyond 280 characters and section-order errors before the form submits. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-helpers.ts |
| S-223 | Sandbox public settings reader | feature | Sandbox public settings reader | Returns settings from the admin sandbox store in development sandbox mode and the public settings reader otherwise. | — | ☐ | ☐ | ☐ | ☐ | Does not expose secrets or call Supabase with a service-role credential.<br>Source: src/components/public/public-site-settings.ts |
| S-224 | Announcement visibility helpers | feature | Announcement visibility helpers | Keeps announcements in sections at the same position, appends it to legacy drafts, and reports shown, hidden or waiting-for-custom-text. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-helpers.ts |
| S-225 | Settings change descriptions | feature | Settings change descriptions | Names changed fields by their visible labels in form order for the Recent changes list; unknown audit shapes keep the generic saved message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-helpers.ts |
| S-226 | Sandbox corrections test control | feature | Sandbox corrections test control | For isolated tests only. Ask the primary admin to check locked corrections. Never use a test control or recreate a record to unlock it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/corrections-e2e-test-control.tsx |
| S-227 | Loading settings | loading state | Loading settings | Renders the shared loading skeleton and the Settings page title while the reader loads. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/loading.tsx |
| S-228 | Could not load settings | error message | Could not load settings | Renders the shared load error with Retry and the Settings page title when the settings reader fails. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/error.tsx |

### Region: Settings page acceptance

Tracks the key product and usability requirements for the Settings page.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-01 | Settings page heading | feature | Settings page heading | Shows one Settings heading above the tabs. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-02 | Responsive settings form | feature | Responsive settings form | Fits 320, 390, 768, 1024 and 1440 pixel viewports without horizontal document overflow. Character counters sit 20 pixels above the next field label at every width. | — | ✅ | ✅ | ⚠️ | ☐ | Source: styles/admin-page-settings.css |
| S-03 | One form saves site settings | feature | One form saves site settings | Saves public copy, visibility, lists and attendance privacy together. | — | ✅ | ✅ | ⚠️ | ☐ | Source: app/(admin)/admin/settings/actions.ts |
| S-04 | Homepage section controls | feature | Homepage section controls | Shows every allowed section, keeps Hero first and supports pointer and Alt+Arrow ordering. The Announcements row keeps its position with no switch: a visibility status and a link to the single announcement switch. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-05 | Public footer copy | feature | Public footer copy | Shows the configured statement, organization, address and tagline in the public footer. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/public/public-site-settings.ts |
| S-06 | Published current term | feature | Published current term | Check the public default against the current term in Terms. The public semester selector cannot retarget an admin form or clearance release. | — | ✅ | ✅ | ⚠️ | ☐ | Source: app/(admin)/admin/settings/page.tsx |
| S-07 | Recent settings changes | feature | Recent settings changes | History shows up to five recent changes visible to your account. Show all reveals the remaining loaded entries. An empty list cannot confirm that a change failed. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-08 | Confirmed reset | feature | Confirmed reset | Applies the reviewed public defaults only after Save changes. Saved list choices and attendance privacy survive. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-09 | Settings validation | feature | Settings validation | Shows over-limit character counts, an error summary and focus on the first invalid field. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-helpers.ts |
| S-10 | Honest save result | feature | Honest save result | Shows Saved in test mode for sandbox writes and Saved for live writes. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-11 | Public copy behavior | feature | Public copy behavior | Shows saved headline, section titles, section order and footer copy while defaults keep the existing public appearance. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/public/public-site-settings.ts |

### Region: Officer accounts and email tabs

Renders officer account management and SMTP delivery administration as Settings tabs instead of separate workspace cards.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: src/server/admin/settings-roster-access.ts resolves who may open /admin/roster and whether the session holds current roster operator access.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-229 | usePanelDraft | feature | usePanelDraft | Guards navigation while edits are unsaved or a request is pending. Reports the active panel state to Settings and clears it when the panel closes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/panel-draft.ts |
| S-230 | claimSmtpTest | feature | claimSmtpTest | Save email settings before Send test email. Tests use saved settings and your admin address, at most once per minute. Check inbox and spam before I checked the inbox if delivery is uncertain. | — | ☐ | ☐ | ☐ | ☐ | Source: app/api/admin/settings/smtp/route.ts |
| S-231 | Officer accounts tab | feature | Officer accounts tab | Choose Accounts to manage officer access. The super-admin-only tab renders AccountSetupClient with the server-fetched account list and the Settings page refreshAccounts server action; the panel mounts only while the tab is active, and a standalone /admin/settings/accounts request redirects here. | — | ☐ | ☐ | ☐ | ☐ | Tab id: accounts. Hidden from Settings editors who are not super admins.<br>Source: app/(admin)/admin/settings/page.tsx |
| S-232 | Officer account list server fetch | feature | Officer account list server fetch | Loads adminReader.for(access).listAdminAccounts() when a super admin opens the Officer accounts tab and passes initialAccounts plus the refreshAccounts server action to AccountSetupClient; an unavailable list stays null for the client refresh notice. | — | ☐ | ☐ | ☐ | ☐ | The Settings page owns account loading and the guarded refresh action.<br>Source: app/(admin)/admin/settings/page.tsx |
| S-233 | Old student roster address | feature | Old student roster address | Redirects /admin/settings/roster to /admin/roster, which checks access itself. | — | ☐ | ☐ | ☐ | ☐ | Redirect target: /admin/roster.<br>Source: app/(admin)/admin/settings/roster/page.tsx |
| S-234 | Email (SMTP) tab | feature | Email (SMTP) tab | Choose Email to configure payment receipt email as a primary admin. A host, port, security or username change requires the password again. Review saved settings after a conflict. Feedback replies use another service. | — | ☐ | ☐ | ☐ | ☐ | Tab id: email. Hidden from Settings editors who are not super admins.<br>Source: app/(admin)/admin/settings/page.tsx |
| S-235 | AdminAccountsPage | feature | AdminAccountsPage | Requires super-admin access, then redirects /admin/settings/accounts to /admin/settings?tab=accounts without rendering account controls. | — | ☐ | ☐ | ☐ | ☐ | Redirect target: /admin/settings?tab=accounts.<br>Source: app/(admin)/admin/settings/accounts/page.tsx |
| S-236 | EmailSettingsPage | feature | EmailSettingsPage | Requires super-admin access, then redirects /admin/settings/email to /admin/settings?tab=email without rendering SMTP controls. | — | ☐ | ☐ | ☐ | ☐ | Redirect target: /admin/settings?tab=email.<br>Source: app/(admin)/admin/settings/email/page.tsx |
| S-237 | Legacy workspace anchors | feature | Legacy workspace anchors | Selects the matching Settings tab from the old #officer-accounts and #email-smtp card anchors, then scrolls to the panel wrapper that now carries the anchor; an unavailable tab is ignored. | — | ☐ | ☐ | ☐ | ☐ | Anchors: #officer-accounts, #email-smtp. #student-roster opens /admin/roster.<br>Source: src/components/admin/settings/settings-tab-state.ts |
| S-238 | getRosterAccess | feature | getRosterAccess | getRosterAccess(access) returns canView for council admins, officers with Clearance and roster operators, plus the connected, operatorAuthorized and canManageAccounts props. Only operators receive student data. | — | ☐ | ☐ | ☐ | ☐ | Used by /admin/roster.<br>Source: src/server/admin/settings-roster-access.ts |

### Region: Student services and settings review

Check the public destination after saving. Visibility changes do not create a collection or open registration.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-239 | Show Payments in Student services | switch | Show Payments in Student services | Controls the payment link in Student services. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-240 | Show Attendance in Student services | switch | Show Attendance in Student services | Controls the attendance link in Student services. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-241 | Attendance privacy | section | Attendance privacy | Sets the starting notice for new attendance events. Check wording and version for each event. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-242 | Keep my edits | button | Keep my edits | Offered when edits remain and none conflict with the saved settings. Check the resulting draft before saving. If someone changed the same fields, copy your edits privately before choosing Use saved settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-243 | Use saved settings | button | Use saved settings | Discards local edits and adopts the saved version. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

## 18. ACC Officer accounts (`/admin/settings?tab=accounts`)

Purpose: Invite council officers, choose the sections they can use, and manage their sign-in access and setup links in the Settings Officer accounts tab.

Source: app/(admin)/admin/settings/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The standalone /admin/settings/accounts address requires super-admin access and redirects to /admin/settings?tab=accounts. Choose Accounts in Settings. Its accessible name is Officer accounts.<br>The Settings page server-fetches the account list when this tab is active and owns the refreshAccounts server action; AccountSetupClient receives initialAccounts and refreshAccounts from that page and renders without a duplicate page title.<br>Only primary admins manage accounts. An officer profile and a sign-in account are separate. Marking someone as former or deleting the profile leaves sign-in access unchanged. Only hosted primary admins can verify off-system, override, revoke another signer or cancel a pending save.<br>Creating an invitation or regenerating a setup link may send email. Mail server acceptance does not confirm delivery. Ask the officer privately whether it arrived.<br>A setup link is a credential. Share only with its intended owner through a trusted channel; do not put it in help records or screenshots.<br>If the result is unclear, choose Refresh list. Check the email address, access, sections and setup status before choosing I reviewed the refreshed accounts. Stop if refresh fails. A duplicate invitation cannot replace a setup link.<br>Open the latest private invitation at /access/setup. Under Set your password enter the same unique 12–128 character password twice, different from your email. Choose Set password. If uncertain check Dashboard or try signing in before requesting a replacement.

Elements listed: 8 (0 dialogs)

### Region: Account access

Separates invitation, access changes, credential regeneration and uncertain-result review.
Source:
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ACC-101 | AdminAccountsPage | feature | AdminAccountsPage | Requires super-admin access, then redirects to /admin/settings?tab=accounts; it renders no account controls itself and the Settings page owns the account fetch. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/accounts/page.tsx |
| ACC-102 | Officer email | input(email) | Officer email | Check for an existing account. Enter the intended officer’s email. Dashboard is always included. Select only needed sections. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-103 | Create invitation | button | Create invitation | After explicit confirmation of possible email, creates the invitation with the selected sections. Review Clearance carefully. In the enabled term it gives hosted officers access to student records, setup and signing without a separate office assignment. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-104 | Save account access | button | Save account access | Reconcile pending and rejected scans on every device first. Changing sections or turning access off signs the officer out. Turning access off requires a reason of at least 10 characters and cancels the setup link. If another admin changes sections at the same time, those changes can survive even when access is off. Choose Refresh list and review each saved section before re-enabling access. Select Account access enabled and save. This sends no link. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-105 | Regenerate setup link | button | Regenerate setup link | Links expire after 72 hours. Choose Refresh list to check the status. If the first invitation expired before setup, “Password setup required” means the officer needs a new link. An expired replacement can show “Access enabled — no outstanding setup link” because expiry leaves the existing password in place. Verify the account and confirm access is enabled. Save or discard edits before regenerating. Confirm only if a replacement is needed. This invalidates the previous link, signs the officer out and may email a new link. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-106 | Refresh list | button | Refresh list | Refresh replaces edits to existing accounts and keeps the invitation draft. Check email delivery separately. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-107 | Account list unavailable. Refresh to continue. | notice | Account list unavailable. Refresh to continue. | Shows when the account list could not be loaded and directs the administrator to Refresh list before continuing. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-108 | Copy setup link | button | Copy setup link | Share the one-time link privately with its intended owner, then choose Dismiss setup link. When the tab is hidden, the link disappears. Returning won’t reveal it, even if the request finished while you were away. Check whether the officer received it before regenerating it. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |

## 19. RST Student roster (`/admin/roster`)

Purpose: Find students, add or correct their term details and review exactly what will change before saving.

Source: app/(admin)/admin/roster/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Settings access alone does not grant access to student records. The server verifies the setup scope, signed operator session and current term read and configure authority. A durable primary administrator or an active officer with the Clearance section needs no separate import grant.<br>Old Settings links open Student roster. A visible link can lead to a disconnected or restricted screen. Read-only mode allows search and export. Saves to site applies only to a connected, writable roster.<br>With term profiles, the name, program, year and archive status apply to this term. Clearance keeps the verified identity. New attendance and payment lists use the active directory. Existing lists and history stay intact. An older database supports additions only.<br>Check the term and exact IDs before Save. Confirm Changes saved and the refreshed list. If only refresh failed, use Retry refresh or More actions → Refresh list. Never resubmit to refresh.

Elements listed: 60 (4 dialogs)

### Region: Access and navigation

Shows the access state, any unsaved or unfinished save, and a quiet link to clearance setup below the table.
Source: src/components/admin/settings/student-roster-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-101 | StudentRosterPage | feature | StudentRosterPage | Primary admins and officers with Clearance can open this page. In the development sandbox, /admin/roster can show Practice roster. Use fictional details only. Leaving or reloading clears practice saves. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/roster/page.tsx |
| RST-102 | StudentRosterSection | feature | StudentRosterSection | Only connected, authorized operators receive student data. On a stale revision compare changes and review again. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-103 | Officer accounts | link | Officer accounts | Opens Officer accounts for council admins when the roster is not connected. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/settings?tab=accounts<br>Source: src/components/admin/settings/student-roster-section.tsx |
| RST-104 | Open clearance setup | link | Open clearance setup | Opens policy review and initialization for authorized operators. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-105 | Refresh list | button | Refresh list | In More actions. Refreshes the saved term directory and looks up unresolved operations without discarding local edits. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-106 | Student roster management is not connected yet for this term. | notice | Student roster management is not connected yet for this term. | Explains how to request access to a disconnected roster. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-107 | Compare with latest list | button | Compare with latest list | Reapplies only changed fields to the latest saved students. If a student left, discard that edit first. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-D4 | Compare changes | dialog | Compare changes | When two editors changed the same name, program or year differently, shows both values one field at a time. The last choice updates the draft in one undoable step. | — | ☐ | ☐ | ☐ | ☐ | Opened by RST-107.<br>Source: src/components/admin/settings/roster/compare-draft.tsx |

#### Dialog: Compare changes

When two editors changed the same name, program or year differently, shows both values one field at a time. The last choice updates the draft in one undoable step. (opened by `RST-107`).
Source: src/components/admin/settings/roster/compare-draft.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-108 | Cancel | button | Cancel | Discards all choices and leaves the draft unchanged. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/compare-draft.tsx |
| RST-109 | Use latest | button | Use latest | Takes the saved value for this field and preserves unrelated edits. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/compare-draft.tsx |
| RST-110 | Keep mine | button | Keep mine | Keeps the local value for this field in the draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/compare-draft.tsx |

### Region: Find and edit students

Keeps one list of saved students and pending changes. A filter or sort stays stable while the officer edits a column.
Source: src/components/admin/settings/roster/directory.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-111 | Search students | input(search) | Search students | Matches names without case or accents, and IDs with or without dashes. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-112 | Filter | select | Filter | Shows active, unsaved, archived or all students. Adds program and year on rosters with term profiles, and the sort order on phones. The button counts active filters. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Active; Unsaved changes; Archived; All students<br>Source: src/components/admin/settings/roster/directory.tsx |
| RST-113 | Sort | select | Sort | Chooses a field and direction without changing saved order. Column headings sort too and show an arrow. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Student ID; Name; Program; Year<br>Source: src/components/admin/settings/roster/directory.tsx |
| RST-114 | Student roster | table | Student roster | The first row starts a student, and Add student opens it. Icons, words and a bar mark added, edited, archived and problem rows. Click a row number or press Shift + Space to select the row. Type to replace a cell, use F2 or double-click to edit, Enter or Tab to move and Escape to cancel. Shift extends a selection. Saved IDs are fixed. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/grid.tsx |
| RST-115 | Select all | button | Select all | In More actions. Selects all filtered students, including those outside the visible window. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-116 | Apply | button | Apply | Under Edit details. Sets a program or year on the selected students as one undoable change. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-117 | Archive | button | Archive | Marks saved students for removal from the active directory. Restore reverses an archive without deleting history. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-118 | Discard selected changes | button | Discard selected changes | In the menu for selected students. Drops pending additions and reverts selected edits locally. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-119 | Undo | button | Undo | Reverses one edit, paste, fill, clear or bulk change. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-120 | Redo | button | Redo | Reapplies the last undone change. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-121 | Next problem | button | Next problem | Shows pending changes and focuses the next flagged field. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-122 | Copy | button | Copy | In the menu for selected students. Copies selected cells as tab-separated text for a spreadsheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-123 | Download saved CSV | button | Download saved CSV | Use the refreshed saved list for handoff. Check filters and protect the export. Draft, selection and unverified snapshot downloads can differ from saved rows. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-124 | Download draft CSV | button | Download draft CSV | When there are pending changes, exports the visible list including those edits. Both CSV downloads escape formula prefixes. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-125 | MoreMenu | feature | MoreMenu | Holds less common actions, and supplies the icons and row states shared by the table and the phone list. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/parts.tsx |
| RST-126 | rg-grid | feature | rg-grid | Styles the windowed grid, focus indicator, problem states and touch controls. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-page-roster.css |

### Region: Phone and touch list

Shows 40 students per page below 768 pixels or with a coarse primary pointer. Tap a name to edit or inspect a read-only record.
Source: src/components/admin/settings/roster/phone.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-127 | Add student | button | Add student | Opens a blank student sheet. On a computer it opens the first row of the table. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/phone.tsx |
| RST-128 | Edit student | row action | Edit student | Opens the selected record with labeled fields and any problems. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/phone.tsx |
| RST-D1 | Add student | sheet | Add student | Collects ID and name, plus program and year where supported. Editing an existing student uses the same sheet. | — | ☐ | ☐ | ☐ | ☐ | Opened by RST-127.<br>Source: src/components/admin/settings/roster/phone.tsx |

#### Dialog: Add student

Collects ID and name, plus program and year where supported. Editing an existing student uses the same sheet. (opened by `RST-127`).
Source: src/components/admin/settings/roster/phone.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-129 | Add another | button | Add another | Adds the student to the local draft and opens a fresh sheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/phone.tsx |
| RST-130 | Keep changes | button | Keep changes | Returns to the list with the draft updated. New students show Add to list. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/phone.tsx |

### Region: Spreadsheet import

Compares pasted or uploaded students with the whole roster by ID before anything is loaded. Students missing from the list stay on the roster, and duplicate IDs need fixing.
Source: src/components/admin/settings/roster/import-file.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Files can contain up to 5,000 students and 10 MB. Choose batches of up to 2,000 rows. The term limit includes archived students.<br>The preview lists the rows to fix first, then added, edited and unchanged students, 25 at a time. IDs appear as they will be saved. Any column that is not used is named.<br>Finish a grid edit with Enter before pasting. Load stages changes and may replace unsaved details if you agree. Undo reverses the load.<br>New students need the school format 23-1-00241. Other shapes are flagged in the cell, in Next problem and in Review. Students saved with an older ID style stay valid and can be re-imported.<br>A block pasted directly into the grid uses its ID header or the ID starting column to match students. One ID pasted into an unsaved student's ID cell corrects that student. Blank details preserve existing values. Blocks without IDs follow the visible row order.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-131 | Import Excel (.xlsx) or CSV file | input(file) | Import Excel (.xlsx) or CSV file | Reads a chosen or dropped XLSX, CSV or TSV file in the browser, then opens the preview. On older databases, saved students that cannot be changed yet are listed with the rows to fix. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/import-file.tsx |
| RST-132 | Adjust sheet or columns | feature | Adjust sheet or columns | Selects a worksheet, header row, and the ID, name, program and year columns. Common headings are recognized. Without them, columns are suggested only when the cells leave one clear choice. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/import-file.tsx |
| RST-133 | Batch | select | Batch | Chooses a range from a file larger than one batch. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Batch 1; Batch 2; Batch 3<br>Source: src/components/admin/settings/roster/import-file.tsx |
| RST-134 | Replace my unsaved details with this list | checkbox | Replace my unsaved details with this list | Appears when the list differs from details typed but not saved. Those details are kept unless this is ticked. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/import-file.tsx |
| RST-135 | Download template | button | Download template | Under Need a template? Downloads example rows with Student ID, Name, Program and Year. Older databases get the student_id, name and source_note version. Files with a source note still work. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/csv-import-guide.tsx |
| RST-136 | Import list | button | Import list | Opens one dialog for a file or a list pasted from a spreadsheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
| RST-D2 | Import list | dialog | Import list | Finds the columns, compares the rows and shows what will happen to each student before loading. | — | ☐ | ☐ | ☐ | ☐ | Opened by RST-136.<br>Source: src/components/admin/settings/roster/import-file.tsx |
| RST-138 | reconcile | feature | reconcile | Matches IDs across saved and pending records, preserving leading zeros and reporting duplicate source rows. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/grid-state.ts |
| RST-139 | readStudentId | feature | readStudentId | Reads a school ID as year, semester and number, such as 23-1-00241. New IDs with eight digits get their dashes when the cell, paste or file is entered, unless existing separators split the digits another way, as in 2020-0241 or a date. An exact match with a saved or pending student is kept. A missing digit is never guessed. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/domain/student-id.ts |
| RST-140 | mapChanges | feature | mapChanges | Keeps the verified name separate from term details and binds edits to the original revision. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/draft.ts |

#### Dialog: Import list

Finds the columns, compares the rows and shows what will happen to each student before loading. (opened by `RST-136`).
Source: src/components/admin/settings/roster/import-file.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-137 | Load | button | Load | Check the count, columns and batch. Load stages added and edited students. Nothing to load means there are no changes to stage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/import-file.tsx |

### Region: Review changes

Previews only the pending rows. Unresolved students can be corrected or excluded while the rest proceed.
Source: src/components/admin/settings/roster/review.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-141 | Review and save | button | Review and save | Appears with the number of unsaved changes, in a bar above the tab bar on phones. Opens a read-only server preview with totals and before-and-after values in groups of 50. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-D3 | Review and save | dialog | Review and save | Check the source note, exact IDs, additions, edits, archives, restorations and exclusions before confirming once. Revisit excluded students separately. | — | ☐ | ☐ | ☐ | ☐ | Opened by RST-141.<br>Source: src/components/admin/settings/roster/review.tsx |
| RST-150 | matchesReview | feature | matchesReview | Rejects an unexpected staged result so the officer can inspect the original operation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/request.ts |

#### Dialog: Review and save

Check the source note, exact IDs, additions, edits, archives, restorations and exclusions before confirming once. Revisit excluded students separately. (opened by `RST-141`).
Source: src/components/admin/settings/roster/review.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-142 | Back to roster | button | Back to roster | Keeps exclusions, corrections and reasons in the draft for the next preview. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-143 | Source note | input(text) | Source note | Identifies the batch source. Individual file evidence takes priority for each row. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-144 | Correct student ID | input(text) | Correct student ID | Changes a proposed ID for this review while preserving the original source row. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-145 | Same student, use this name | checkbox | Same student, use this name | Only a primary admin may confirm a cross-term name conflict with evidence and a reason. Otherwise exclude the row and refer it privately. Never create another identity. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-146 | Exclude from this save | checkbox | Exclude from this save | Leaves the row out of the save, clears its correction and requires a reason. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-147 | Check corrections | button | Check corrections | Revalidates decisions and retained rows. A stale review clears obsolete decisions and keeps the source rows. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-148 | I checked the exact student IDs and approve these changes | checkbox | I checked the exact student IDs and approve these changes | Enables Save only after the preview and source checks pass. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-149 | Save | button | Save | Stages an audited plan. Confirms only when the returned IDs, names, source positions and profiles match the approved changes. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |

### Region: Unfinished saves and receipts

Stay in the same tab. For Still saving or Not confirmed check again later. Leave the lock intact on storage or check failure. Never clear site data.
Source: src/components/admin/settings/roster/confirmation.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The server discovers up to 4,999 active handles in one scoped read. Overflow, malformed claims or conflicting receipts stop discovery.<br>Browser storage holds operation identifiers and recovery state only. Invalid legacy recovery entries stay untouched and block writes.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-151 | Check save result | button | Check save result | Reads the original handle without replay. An applied result opens its historical receipt. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-152 | Dismiss expired save | button | Dismiss expired save | Dismisses a server-confirmed expired handle and checks for another outstanding operation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-153 | Dismiss unfinished save | button | Dismiss unfinished save | Use only for Not saved. Check for another unfinished save before editing. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-154 | Save these changes | button | Save these changes | For Ready to save, inspect the exact staged students and any separate draft warning. Confirm only the recognized list. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-155 | Done | button | Done | Closes the historical receipt and preserves unrelated draft work. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-156 | Go back to editing | button | Go back to editing | Keeps the draft after an unapplied review. On a migrated database it expires that exact plan under lock. Legacy dismissal affects this tab only. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-157 | Search these students | input(search) | Search these students | Finds a staged name or ID when the review exceeds 50 rows. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-158 | useRosterSave | feature | useRosterSave | Records the handle before sending a mutation and locks uncertain outcomes until inspection. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/use-roster-save.ts |
| RST-159 | migrateLegacyClearanceRosterRecovery | feature | migrateLegacyClearanceRosterRecovery | Moves valid roster handles into session-scoped recovery and keeps up to 50 dismissed handles. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/recovery.ts |
| RST-160 | rosterSettingsRuntime | feature | rosterSettingsRuntime | Accepts bounded same-origin POST requests and checks session, term, permissions and revision. Clients without profile support cannot confirm profile-bearing reviews. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: app/api/admin/settings/roster/route.ts |

## 20. X Admin implementation map (`Behind the scenes`)

Purpose: Find the routes, sign-in, data stores, migrations, and checks that support the admin workspace.

Source: docs/ADMIN-CHECKLIST.md

Status: [ ☐ ☐ ☐ ☐ ]

Notes: This map records source paths and current code contracts; it does not confirm deployment or migration application state.<br>Only source and test files were inspected for this page. No credentials or environment values were read, and no screenshots were interpreted.

Elements listed: 87 (0 dialogs)

### Region: Admin APIs and server actions

Maps the current admin write endpoints and the message status server action.
Source: app/api/admin/projects/route.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-101 | documentScope | list item template | documentScope | Rechecks the term after finding a project or meeting and rejects a changed project address. Public downloads recheck publication. Unpublish blocks fresh portal requests. Existing signed links can remain usable for 90 seconds from issue. Downloaded copies remain. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/document-uploads.ts |
| X-102 | Document link lifetime | list item template | Document link lifetime | Signs an eligible download for 90 seconds and rechecks publication before issuing it. Withdrawal blocks new requests while earlier signed links can remain usable until they expire. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/document-storage.ts |
| X-01 | Admin code split into per-page modules | feature | Admin code split into per-page modules | Tracks the split of admin routes and page modules. | — | ✅ | ✅ | — | ✅ | 5a32a65.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-103 | Admin HTTP route inventory | list | Admin HTTP route inventory | Covers admin endpoints including projects (PATCH), documents (GET/POST), site-settings (GET/PUT), media (POST), settings/smtp (GET/POST), settings/roster (POST), payments/* (route, proof, upgrade), event-attendance/* (route, excuses, scanner), clearance/setup (POST), clearance/desk (POST), and clearance/print (POST), alongside public API routes such as POST /api/feedback. The retired clearance/setup/offices endpoint is gone. | — | ☐ | ☐ | ☐ | ☐ | Officers, messages, records, expenses, meetings, terms, and account access continue using guarded Next.js server actions rather than app/api/admin HTTP routes.<br>POST /api/admin/clearance/setup rejects retired *_roster actions with HTTP 400; student roster operations live exclusively at POST /api/admin/settings/roster.<br>The Student roster page and the Settings Email (SMTP) tab use the existing Settings HTTP endpoints. Officer account management uses guarded server actions; selecting the Clearance section enables desk, sign-off and setup without a separate clearance access grant, and term rollover clears that section for departing officers. Environment-only super administrators cannot open operational Clearance; the direct page explains that a hosted officer or primary administrator account is required.<br>The clearance_office_administration function was removed, including its execute grants. Historical office assignment and grant tables remain for audit. The migration deactivates every active legacy Clearance grant. The old setup URL remains as a compatibility redirect.<br>Options: PATCH /api/admin/projects; GET, POST /api/admin/documents; GET, PUT /api/admin/site-settings; POST /api/admin/media; GET, POST /api/admin/settings/smtp; POST /api/admin/settings/roster; GET, POST /api/admin/payments (+ /proof GET, /upgrade GET/POST); GET, POST /api/admin/event-attendance (+ /excuses, /scanner); POST /api/admin/clearance/setup; POST /api/admin/clearance/desk; POST /api/admin/clearance/print<br>Source: app/api/admin/projects/route.ts |
| X-104 | Project visibility PATCH | list item template | Project visibility PATCH | Checks a guarded admin mutation, reads a bounded JSON body, strips and forwards an optional reason in MutationCtx (hiding public details needs at least 10 characters in the store), validates project visibility, and delegates to AdminStore; live mode returns saved project visibility and sandbox mode returns preview=true. | — | ☐ | ☐ | ☐ | ☐ | Reason forwarding added in DAL3b; covered by tests/api-admin-errors.test.ts.<br>Source: app/api/admin/projects/route.ts |
| X-105 | Site settings GET and PUT | list item template | Site settings GET and PUT | GET requires an admin session and reads site settings. PUT guards and validates the request, calls AdminStore, then reports either a live save or a sandbox preview. | — | ☐ | ☐ | ☐ | ☐ | The Settings form calls saveSiteSettingsAction in app/(admin)/admin/settings/actions.ts. The PUT endpoint is a separate interface.<br>Source: app/api/admin/site-settings/route.ts |
| X-106 | Message status server action | list item template | Message status server action | Validates a message ID and status, guards the mutation, calls AdminStore.setMessageStatus, and revalidates /admin/messages and /admin on success. | — | ☐ | ☐ | ☐ | ☐ | message-detail.tsx calls setMessageStatusAction; the result uses the configured sandbox or live admin store.<br>Source: src/server/admin/actions/messages.ts |
| X-107 | Officer create and edit actions | list item template | Officer create and edit actions | The Officers page reads through adminReader.for(access). The form calls createOfficerAction with a creation key or updateOfficerAction with the saved version. Both actions check permission and use the configured admin store. A test save stays in the sandbox. | — | ☐ | ☐ | ☐ | ☐ | See src/components/admin/officers/officer-editor-form.tsx for form submission and src/server/admin/actions/officers.ts for the writes.<br>Source: app/(admin)/admin/officers/page.tsx |

### Region: Authentication and request guard

Documents sign-in, session checks, origin checks, mutation throttling, actor identity, and bounded request parsing.
Source: app/(site)/(public)/access/actions.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-108 | Access login and logout server actions | list item template | Access login and logout server actions | Checks request origin and sign-in limits, verifies the account and sets the session cookie. If sign-out clears local cookies but cannot confirm that other sessions ended, /access?signout=partial asks the officer to sign in and sign out again or contact a council admin. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(site)/(public)/access/actions.ts |
| X-109 | Local admin account and session implementation | list item template | Local admin account and session implementation | Validates configured account shapes; verifies credentials with scrypt and timing-safe comparison; signs sessions; checks expiry, origin binding, and per-process login/write throttles. | — | ☐ | ☐ | ☐ | ☐ | Session lifetime is one hour with a 30-minute idle window for version-2 account sessions.<br>Source: src/lib/auth/local-auth.ts |
| X-110 | Page session guard | list item template | Page session guard | Checks the account session and request host; redirects unauthenticated page requests to /access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/lib/auth/require-admin.ts |
| X-111 | Mutation guard and actor context | list item template | Mutation guard and actor context | Requires an admin actor (env super admin or officer session), checks same-origin, enforces the single namespace-to-section table with unknown namespaces failing closed, applies a namespaced write throttle, and returns actor and request ID context. | — | ☐ | ☐ | ☐ | ☐ | Guard namespaces: admin-expenses, admin-records, admin-meetings, admin-messages, admin-projects, admin-officers map to their sections; admin-settings and site-settings require Settings. admin-terms and admin-access require a primary admin.<br>Source: src/server/admin/guard.ts |
| X-112 | Bounded JSON reader | list item template | Bounded JSON reader | Rejects missing, malformed, or oversized JSON request bodies; default maximum is 65,536 bytes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/lib/auth/api-input.ts |

### Region: Admin data layer and repositories

Maps the shared store interface, sandbox and Supabase adapters, and fixture-backed page data.
Source: src/server/admin/store.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-113 | AdminStore contract and result types | list item template | AdminStore contract and result types | Defines message notes/status, public feedback submission, audit appends, project create/update/visibility, expense, record, meeting/attendance and officer commands, site settings, audit reads, terms, private admin settings, corrections, deletes, entity history, and typed live/sandbox results. MutationCtx carries an optional reason saved on sandbox audit entries and sent as x-admin-reason-b64 to Supabase. | — | ☐ | ☐ | ☐ | ☐ | HistoryKind includes account for the officer-access ledger.<br>Source: src/server/admin/store.ts |
| X-114 | Store mode selection | list item template | Store mode selection | getAdminStore() returns SupabaseAdminStore when Supabase configuration and the service-role key are present; otherwise it returns SandboxAdminStore only when the explicit sandbox gate permits it (NODE_ENV=test, or NODE_ENV=development with FTE_DATA_MODE=sandbox and no Supabase configuration), and fails closed by throwing database unavailable on missing or partial configuration. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/get-store.ts |
| X-115 | Sandbox admin store | list item template | Sandbox admin store | Seeds cloned messages, projects, expenses, records, meetings, officers, settings, and audit state in process memory; command writes update this sandbox state and append before/after audit entries. | — | ☐ | ☐ | ☐ | ☐ | Process-memory sandbox data is not the live site database.<br>Source: src/server/admin/sandbox-store.ts |
| X-116 | Supabase admin store | list item template | Supabase admin store | Uses server-side service-role REST requests for projects, expenses, records, meetings, attendance, officers, messages, settings and audit reads; mutation requests include actor and request IDs for the database audit triggers. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/supabase-store.ts |
| X-117 | Admin reader | list item template | Admin reader | Exposes messages, projects with merged detail data, expenses and funds, records, meetings with derived status and attendance, officers with attendance counts, settings, and audit reads. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/reader.ts |
| X-118 | Fixture repository and page data | list item template | Fixture repository and page data | The fixture repository supplies sample data. Officers and Messages read through the access-scoped admin reader. The Officers page requests meetings only with Meetings access. | — | ☐ | ☐ | ☐ | ☐ | src/domain/supabase-board-repository.ts selects live, sandbox or unavailable public data. A live read failure does not authorize a fallback to sample records.<br>Source: src/domain/repository.ts |
| X-07 | Project admin commands | feature | Project admin commands | Validates project create and partial update input, generates sequential IDs using current-year lookup and unique slugs scoped to the current term, validates SDGs, atomically merges live detail JSON, and records guarded sandbox or trigger-backed live writes. | — | ✅ | ✅ | — | ☐ | Includes slug and ID generation plus SDG validation. Live ID lookup is limited to the current year; slug collision checks follow the database's current-term uniqueness.<br>Source: src/server/admin/actions/projects.ts |
| X-08 | Expense and funds commands | feature | Expense and funds commands | Creates and edits Approved expenses, publishes or voids entries, parses peso values at the action boundary, and excludes voided entries from funds spent totals. | — | ✅ | ✅ | — | ☐ | Ordinary edits are limited to Approved expenses. When enabled, Correct… allows a reviewed correction to a Published expense. Voiding requires a 10–200 character reason. Check the current term’s opening funds.<br>Source: src/server/admin/actions/expenses.ts |
| X-09 | Official record commands | feature | Official record commands | Creates Draft records, edits record metadata, and enforces the allowed status transition graph. | — | ✅ | ✅ | — | ☐ | File bytes are not uploaded; filePath is optional metadata.<br>Source: src/server/admin/actions/records.ts |
| X-10 | Meeting and attendance commands | feature | Meeting and attendance commands | Creates and updates meetings and derives Upcoming, Today or Held from the Manila date. Attendance saves cover explicitly marked active officers. The panel sends at most 100 changes per batch. Earlier batches can succeed before a later one fails. | — | ✅ | ✅ | — | ☐ | Unmarked officers display as Not recorded; inactive officers are not attendance options. A saved live change with an unreadable representation or failed roster refresh is marked mutationApplied and revalidated.<br>Source: src/server/admin/actions/meetings.ts |
| X-11 | Officer admin commands | feature | Officer admin commands | Creates and edits officers, retains their meeting history when deactivated, and excludes inactive officers from new attendance options. | — | ✅ | ✅ | — | ☐ | Email is optional and validated when provided.<br>Source: src/server/admin/actions/officers.ts |
| X-12 | Internal message notes | feature | Internal message notes | Adds validated internal notes through a guarded action, returns them in admin message reads, and appends them atomically in the trigger-audited live store. | — | ✅ | ✅ | — | ☐ | Notes are internal and are not included in public messages. Live appends use the service-role-only admin_add_message_note RPC to avoid lost concurrent updates; it locks the message and rejects malformed stored note arrays before appending. Malformed arrays also make reads unavailable. Retries after an ambiguous network failure may append a duplicate because the RPC has no idempotency key.<br>Source: src/server/admin/actions/messages.ts |
| X-119 | Academic term commands | feature | Academic term commands | Lists terms, resolves the current term from the stored flag with a date-rule fallback, creates terms with year and overlap checks, edits dates and opening funds, and swaps the current flag with an audit entry. Only super admins can change terms. Creation, editing, publication, setting the current term, archiving and restoring an archive use admin-terms. Moving a non-current term to Trash uses admin-hard-delete. The server also protects a term selected by today’s Manila date when no published term is marked current. | — | ☐ | ☐ | ☐ | ☐ | The sandbox seeds fixture terms with the fixture current term flagged. The finances opening comes from the current term. Term ids and slugs follow the fixture pattern. Covered by tests/admin-dal3c.test.ts (officer with settings is denied admin-terms).<br>Source: src/domain/terms.ts |
| X-120 | Admin section permissions | feature | Admin section permissions | Primary admins have all sections. Officers receive their assigned sections. Page and action guards enforce access separately. | — | ☐ | ☐ | ☐ | ☐ | The shell uses the verified identity and sections. Clearance and roster data also require an authorized operator session and enabled scope.<br>Source: src/server/admin/permissions.ts |
| X-121 | Correction and deletion commands | feature | Correction and deletion commands | Applies a correction patch, reason, and history event in one operation. Super admins can move supported items to Trash for 7 days. Officers with the relevant section use Request deletion on the item. Only super admins can open the Approvals queue. | — | ☐ | ☐ | ☐ | ☐ | Corrections are off by default. The shared deletion form requires the displayed name and a one-line reason of 10–500 characters for moves and requests. The approval decision checks the captured version, scope, and confirmation.<br>Source: src/server/admin/actions/corrections.ts |
| X-122 | Entity history | feature | Entity history | Maps audit entries to the latest critical events per item, hides routine edits, and serves them through a read-only action that needs a session and section permission. listEntityHistoryPage returns newest-first pages of 10 with a before cursor and hasOlder; events carry actorDisplayName (Unknown admin fallback) and ISO time for Asia/Manila formatting; the settings kind records coalesced public-site text saves and current-term changes. | — | ☐ | ☐ | ☐ | ☐ | Shows created, published, unpublished, status changes, voids, corrections, deletes and deactivations with the saved reason. Audit entries also carry the reason. Covered by tests/admin-dal3c.test.ts (23-event paging).<br>Source: src/server/admin/history.ts |
| X-123 | Private admin settings and corrections switch | feature | Private admin settings and corrections switch | Reads and saves the private admin settings row through a super-admin-only action; the corrections switch stays off by default. | — | ☐ | ☐ | ☐ | ☐ | The admin_settings table has no public policies and is service-role only. Sandbox defaults to corrections off.<br>Source: src/server/admin/actions/admin-settings.ts |
| X-124 | Correction conflicts and deletion versions | feature | Correction conflicts and deletion versions | Corrections and moves to Trash compare the expected version with the current item. An approval keeps its captured version and term when it runs the deletion. | — | ☐ | ☐ | ☐ | ☐ | Versions are per-item ISO stamps bumped on every write; the UI passes the rendered version back.<br>Source: src/server/admin/delete-policy.ts |
| X-125 | Term finance and public finance readers | feature | Term finance and public finance readers | Internal spending includes Approved and Published expenses. Public Spent uses Published expenses in Automatic mode or the saved manual amount. Reconcile payments separately. | — | ☐ | ☐ | ☐ | ☐ | Spent sums non-voided expenses (Approved counts); voided never counts; committed is disjoint from spent.<br>Source: src/server/admin/finance.ts |
| X-126 | Permission-filtered dashboard data | feature | Permission-filtered dashboard data | The dashboard route checks section access for messages, review records, expenses, meetings, pending payments and event excuses. Activity is filtered by role across terms. | — | ☐ | ☐ | ☐ | ☐ | Activity entries map to sections by action and entity type; unmapped entries are super-admin-only.<br>Source: src/server/admin/dashboard.ts |
| X-127 | Access lifecycle states and invite expiry | feature | Access lifecycle states and invite expiry | Disabled accounts are off. An enabled account with a valid setup link is invited. Links expire after 72 hours. Without a valid link, an enabled account is setup_required if it has no password or active if a password already exists. A duplicate invitation leaves the account unchanged. | — | ☐ | ☐ | ☐ | ☐ | Officer email edits warn when a login account uses a different email.<br>Source: src/server/admin/admin-accounts.ts |
| X-128 | Email test status and saved-key removal | feature | Email test status and saved-key removal | Tracks not configured, configured but not tested, last test succeeded and last test failed with time and detail; test sends use saved values with an explicit recipient; removing the saved key needs confirmation. | — | ☐ | ☐ | ☐ | ☐ | Test mode never calls the provider for tests, invites, replies or notifications.<br>Source: src/server/admin/email.ts |
| X-129 | Paged history with display names and settings events | feature | Paged history with display names and settings events | Lists the newest history first, 10 per page with a before cursor and an older-events flag; resolves actor display names with an Unknown admin fallback; records public-site text saves and current-term changes. | — | ☐ | ☐ | ☐ | ☐ | Times stay ISO; the UI formats them in Asia/Manila.<br>Source: src/server/admin/history.ts |
| X-130 | Canonical site settings contract | list item template | Canonical site settings contract | Defines the council ID, defaults, allowed sections, field limits, parsing, validation, and database row mapping. | — | ☐ | ☐ | ☐ | ☐ | Settings page values are constrained to the fte-ssc council contract.<br>Source: src/domain/site-settings.ts |
| X-131 | Public site settings reader | list item template | Public site settings reader | Reads the public site_settings row through the anon REST client and falls back to built-in defaults when unavailable or invalid. | — | ☐ | ☐ | ☐ | ☐ | Source: src/domain/supabase-board-repository.ts |
| X-132 | Supabase credentials boundary | list item template | Supabase credentials boundary | Separates public anon REST client setup from the server-only service-role key reader used for admin writes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/lib/supabase/env.ts |

### Region: Database migrations and audit records

Tracks the listed 20260928 table grants, audit schema and triggers, and meeting-management fields.
Source: supabase/migrations/20260928000001_explicit_table_grants.sql
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-02 | Database migrations 20260928000001–5 | feature | Database migrations 20260928000001–5 | Tracks the admin-related database migrations for table grants, audit records, meeting fields and DAL-2 write support. | — | ⚠️ | ☐ | — | ☐ | 00001–00003 are authored, not applied; 00004 application state is unknown; 00005 is authored, not applied.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-03 | Audit log of admin changes | feature | Audit log of admin changes | Tracks the append-only admin audit table and its mutation writers. | — | ⚠️ | ☐ | — | ☐ | The database trigger audits DAL-1 and DAL-2 writes in the same transaction; migration application state remains separate from code state.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-133 | Explicit table grants | list item template | Explicit table grants | Revokes broad table privileges, leaves public read grants on selected tables, and grants server service_role DML; messages are not granted to anon or authenticated roles. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000001_explicit_table_grants.sql |
| X-134 | Append-only admin audit table | list item template | Append-only admin audit table | Creates admin_audit_log, enables row-level security, grants server service_role select/insert, and rejects update/delete operations. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000002_admin_audit_log.sql |
| X-135 | Meeting fields and attendance table | list item template | Meeting fields and attendance table | Adds meeting title, time, location, type, agenda, and minutes path fields plus term-scoped meeting_attendance rows and service-role grants. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000003_meeting_management_fields.sql |
| X-136 | Audit triggers | list item template | Audit triggers | Adds triggers for covered admin tables; each trigger records actor, action, entity, before/after values, and request ID from PostgREST request headers. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000004_admin_audit_triggers.sql |
| X-137 | DAL-2 write support migration | list item template | DAL-2 write support migration | Dynamically replaces expense, record and attendance status checks; adds expense void metadata, officer active state and service-role-only RPCs for atomic project-detail merges, active attendance writes and internal note appends. | — | ☐ | ☐ | ☐ | ☐ | The source cannot confirm migration application. Check that public reads exclude voided expenses and inactive officers.<br>Source: supabase/migrations/20260928000005_admin_write_support.sql |
| X-138 | Term current-flag and opening-funds migration | list item template | Term current-flag and opening-funds migration | Adds the current-term flag with one-current-per-council enforcement and the term opening funds column; backfills the flag from the date rule only when no term is flagged. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. The unique partial index keeps exactly one current term per council.<br>Source: supabase/migrations/20260929000001_term_current_opening.sql |
| X-139 | Private admin settings migration | list item template | Private admin settings migration | Creates the service-role-only admin settings table holding the corrections switch. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. No public policies; anon and authenticated roles have no grants.<br>Source: supabase/migrations/20260929000002_admin_settings.sql |
| X-140 | Audit reason migration | list item template | Audit reason migration | Adds the audit reason column and teaches the audit trigger to decode the base64 reason header; adds the academic-terms audit trigger. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. The reason header is trimmed and stored as null when empty.<br>Source: supabase/migrations/20260929000003_audit_reason.sql |
| X-141 | Officer accounts migration | list item template | Officer accounts migration | Creates the service-role-only admin_accounts table for officer logins, setup token hashes and session epochs. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied.<br>Source: supabase/migrations/20260929000004_admin_accounts.sql |
| X-142 | Council email settings migration | list item template | Council email settings migration | Adds council email columns to admin_settings plus the encrypted provider-key vault in admin_secrets. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied.<br>Source: supabase/migrations/20260929000005_admin_email.sql |
| X-143 | Message sender email migration | list item template | Message sender email migration | Adds the sender email column to messages for council replies. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied.<br>Source: supabase/migrations/20260929000006_messages_sender_email.sql |
| X-144 | Email test-status migration (DAL3c #17) | list item template | Email test-status migration (DAL3c #17) | Adds the email delivery test state, timestamp and detail columns to admin_settings. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. Service role only.<br>Source: supabase/migrations/20260929000007_admin_email_test_status.sql |

### Region: Checks and public visual lock

Maps the listed behavior, security, migration, end-to-end, and public-interface regression checks.
Source: docs/ADMIN-CHECKLIST.md
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-04 | End-to-end tests run only against the safe sandbox | feature | End-to-end tests run only against the safe sandbox | Tracks the sandbox boundary for authenticated admin review tests. | — | ✅ | ✅ | — | ✅ | 2deed40.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-05 | Per-page performance budget | feature | Per-page performance budget | Tracks the per-page performance budget requirement. | — | ☐ | ☐ | — | ☐ | Source: docs/ADMIN-CHECKLIST.md |
| X-06 | Public site unchanged (pixel lock on 13 pages) | feature | Public site unchanged (pixel lock on 13 pages) | Tracks public-page visual regression coverage across the 13 public route templates. | — | ✅ | — | — | ⚠️ | Re-run after every wave.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-145 | Officer and message behavior checks | list item template | Officer and message behavior checks | Covers unrecorded attendance, attendance counts, long names, empty directory states, message status-cycle behavior, empty states, date values, focus return, and error retry. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/admin-officers-page.test.ts |
| X-146 | Auth and request security checks | list item template | Auth and request security checks | Contains focused coverage for local authentication, request security, migration policies, and security boundaries. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/local-auth.test.ts |
| X-147 | DAL commands and site-settings checks | list item template | DAL commands and site-settings checks | Covers DAL-2 sandbox/live commands and actor/request headers, guarded action checks in tests/admin-dal-actions.test.ts, API behavior, validated setting writes, and settings round trips. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/admin-dal-commands.test.ts |
| X-148 | Authenticated admin review E2E | list item template | Authenticated admin review E2E | Reviews authenticated admin routes at 1440px and 390px, captures screenshots, and checks page overflow; screenshot capture is disabled when the injected test credentials are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/e2e/local-admin-review.spec.ts |
| X-149 | Public route templates in the 13-page lock | list | Public route templates in the 13-page lock | Lists the public route templates named by the visual-lock checklist. | — | ☐ | ☐ | ☐ | ☐ | Options: /; /board-team; /contact; /events; /events/[slug]; /feedback; /funds; /privacy; /projects; /projects/[slug]; /records; /reports; /terms<br>Source: app/(site)/(public)/page.tsx |
| X-150 | Public visual and theme checks | list item template | Public visual and theme checks | Provides reference-shell CSS assertions, theme parity coverage, and public experience route/viewports checks as existing non-regression sources. | — | ☐ | ☐ | ☐ | ☐ | This source inventory does not verify rendered pixel equality or execute a screenshot comparison.<br>Source: docs/public-ui-design-contract.md |

### Region: Reusable admin UI modules

Documents shared UI component modules present under the admin component tree, including their direct or UI-barrel usage.
Source: src/components/admin/admin-dismissible.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The admin UI barrel is src/components/admin/ui/index.tsx; entries distinguish direct imports from use through that barrel.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-151 | Dismissible admin surface module | feature | Dismissible admin surface module | Keeps a surface mounted through its exit transition, supports a keyed active item, and calls the close callback after unmounting. | — | ☐ | ☐ | ☐ | ☐ | No current admin route or component imports useDismissible from this module.<br>Source: src/components/admin/admin-dismissible.tsx#AdminDismissible |
| X-152 | Interactive primitives module | feature | Interactive primitives module | Exports keyboard-navigable tabs, a confirmation dialog, a sheet, and a toast button. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/interactive.tsx |
| X-153 | Button components module | feature | Button components module | Exports Button, ButtonLink and IconButton. Button has five variants including danger-ghost, two sizes, a loading state and a full-width option. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by admin routes and the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/buttons.tsx |
| X-154 | Shared display components module | feature | Shared display components module | Exports page headers, cards, sections, stat displays, badges, a basic table, empty state, skeleton, preview banner, test notice, and error summary. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by admin routes and the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/core.tsx |
| X-155 | Responsive data table module | feature | Responsive data table module | Defines a sortable desktop table and a mobile card-list renderer with optional row links and an empty state. | — | ☐ | ☐ | ☐ | ☐ | The UI kit uses DataTable for Sample projects. Records uses ScrollTable from src/components/admin/ui/scroll-table.tsx.<br>Source: src/components/admin/ui/data-table.tsx |
| X-156 | Dialog and sheet module | feature | Dialog and sheet module | Defines native modal dialogs, sheets, and a confirmation dialog with cancel and confirm controls, backdrop closing, and focus restoration. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, forms, and /admin/ui-kit showcase; imports Button and IconButton from ui/buttons.tsx.<br>Source: src/components/admin/ui/dialogs.tsx |
| X-157 | Unsaved changes link guard module | feature | Unsaved changes link guard module | Defines a link guard and a beforeunload prompt for navigation while edits are dirty. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, project editor, and /admin/ui-kit showcase.<br>Source: src/components/admin/ui/guarded-link.tsx |
| X-158 | Toast wrapper module | feature | Toast wrapper module | Defines the admin ToastProvider and useToast. The hook falls back to the shared toast hook outside the admin provider. Danger messages are alerts. Other messages use status. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, forms, and /admin/ui-kit showcase; the shell also wraps it with the shared provider from src/components/ui/toast.tsx.<br>Source: src/components/admin/ui/toast.tsx |
| X-159 | Toolbar and pagination module | feature | Toolbar and pagination module | Defines list search, filter chips, a responsive mobile filters sheet, result text, and pagination controls. | — | ☐ | ☐ | ☐ | ☐ | This is the legacy toolbar. Records and the paged showcase list use PageToolbar, FilterMenu and PaginationBar.<br>Source: src/components/admin/ui/toolbar.tsx |
| X-160 | Field primitives module | feature | Field primitives module | Exports labeled text, textarea, select, number, date, file, money, checkbox, switch, and radio fields with optional hints, errors, and character counts. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by admin forms and the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/fields.tsx |
| X-161 | Form action controls module | feature | Form action controls module | Defines cancel and submit controls, optional unsaved-change status, and confirmation before cancelling dirty form changes. | — | ☐ | ☐ | ☐ | ☐ | Settings and the UI kit use FormActions. New project uses discardConfirmationView from this module.<br>Source: src/components/admin/ui/form-actions.tsx |
| X-162 | Download template | button | Download template | Downloads the displayed header and two example rows for class cash and Student roster imports. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/csv-import-guide.tsx |
| X-163 | Paste or upload a CSV instead | feature | Paste or upload a CSV instead | Opens the attendance and payable CSV fields with a copyable header, one example row, field rules, and a downloadable template. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/roster-csv-fallback.tsx |

### Region: Meetings route and retained modules

Maps the active Meetings route and lists shared-component source files retained from earlier admin UI work but not currently imported.
Source: app/(admin)/admin/meetings/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-164 | (source) Meetings server route | list item template | (source) Meetings server route | Requires an admin session, reads meetings and attendance options, derives the current Manila date, and mounts the Meetings page client. | — | ☐ | ☐ | ☐ | ☐ | The page-specific data loader and error state are also mapped in the Meetings page.<br>Source: app/(admin)/admin/meetings/page.tsx |
| X-165 | (source module) Admin drawer | list item template | (source module) Admin drawer | Wraps the shared responsive dialog with admin drawer styling and an optional footer. | — | ☐ | ☐ | ☐ | ☐ | No current admin component imports this module.<br>Source: src/components/admin/shared/drawer.tsx |

### Region: Officer access, email, and public feedback

Maps the DAL3b officer accounts, per-section permissions, council email, and real feedback submission.
Source: src/server/admin/admin-accounts.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-166 | Officer session tokens and cookie policy | list item template | Officer session tokens and cookie policy | Signs and verifies officer sessions carrying account id and session epoch under the shared session secret; the cookie name follows the primary env account policy (Secure __Host- on HTTPS, plain only for loopback dev), and sign-in, setup, and logout set and clear the same name. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/admin-dal3c.test.ts (B1 cookie names, B3 setup clearing).<br>Source: src/lib/auth/officer-session.ts |
| X-167 | Officer account store and access lifecycle | list item template | Officer account store and access lifecycle | Invites, re-invites, updates access, completes password setup, and verifies officer credentials with scrypt and per-email lockout. Duplicate invites leave the account unchanged. Use Regenerate setup link to replace a setup link. You cannot turn off your own access. Turning off another account requires a reason and clears its setup link. If another admin saves new sections while you turn access off, the server can retry the revocation alone and keep the newer sections. Review them before restoring access. Invitation delivery reports sent, failed, not_configured or test_mode. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/admin-officer-access.test.ts, tests/admin-officer-guard.test.ts, and tests/admin-dal3c.test.ts (#16 lifecycle).<br>Source: src/server/admin/admin-accounts.ts |
| X-168 | Access management and setup actions | list item template | Access management and setup actions | Super-admin-only invite, access update, and re-invite actions plus the rate-limited public password-setup completion. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/access.ts |
| X-169 | Password setup page and form | list item template | Password setup page and form | Serves /access/setup with password fields reusing the sign-in card, or the expired-link message for bad tokens. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/e2e/admin-access-setup.spec.ts.<br>Source: app/(site)/(public)/access/setup/page.tsx |
| X-170 | Council email settings, test status, and outbox | list item template | Council email settings, test status, and outbox | Separate from payment receipt SMTP. Stores council email settings and the encrypted provider key, tracks the delivery test status (not_configured, configured_untested, test_succeeded, test_failed with time and detail), sends test mail through saved settings to an explicit recipient, removes the saved key only with confirmation, sends through Resend, and records sandbox mail in memory. Sandbox and test mode never call the provider. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/admin-email-settings.test.ts and tests/admin-dal3c.test.ts (#17).<br>Source: src/server/admin/email.ts |
| X-171 | Email management, test, key-removal, and reply actions | list item template | Email management, test, key-removal, and reply actions | Super-admin-only settings save, saved-settings test send to an explicit recipient, key removal with confirmation, and message reply actions with reply history entries. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/email.ts |
| X-172 | getMessageContact | list item template | getMessageContact | Only super admins with Messages access can retrieve a validated reply address for one message. The inbox can distinguish an unavailable lookup from an anonymous sender without exposing upstream errors. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/message-contacts.ts |
| X-173 | Public feedback submission | list item template | Public feedback submission | Validates public feedback with a honeypot and per-address throttles, stores it as New, and notifies the council. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/api-feedback.test.ts. The public dialog keeps one request pending across close/reopen, preserves a newer edited draft when an earlier request completes, and reports sent versus unconfirmed status without automatic retry. Client lifecycle coverage is in tests/feedback-double-submit.test.ts and tests/feedback-mounted-lifecycle.test.ts; native-browser acceptance is separate.<br>Source: app/api/feedback/route.ts |
| X-174 | Admin input validation | list item template | Admin input validation | Parses inputs for projects, expenses, records, meetings, officers, messages and settings. Other workflows have their own validators. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/validation.ts |
| X-175 | DAL3b migrations | list item template | DAL3b migrations | Adds admin accounts, council email settings and secrets, and the message sender email column with service-role-only access. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260929000004_admin_accounts.sql |

## 21. K UI kit (`/admin/ui-kit`)

Purpose: Preview shared controls in development with Dashboard access. Production returns Page not found.

Source: app/(admin)/admin/ui-kit/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The roster harness requires dashboard access and the non-production E2E sandbox. Production returns notFound().

Elements listed: 45 (0 dialogs)

### Region: Student roster sandbox

Open /admin/ui-kit?rosterHarness=1 to try the roster with 240 invented students. Add sample=5000 or sample=empty to change the size, or readOnly=1 to hide edits.
Source: app/(admin)/admin/ui-kit/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-101 | RosterHarness | feature | RosterHarness | Runs the sample directory in memory. Reload resets changes. Use fictional details only. A practice save cannot confirm a live change. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/harness.tsx |
| K-102 | StudentRosterSection | feature | StudentRosterSection | The transport=http option mounts the connected client for browser tests that intercept roster requests. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/ui-kit/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-103 | lookupStatus | feature | lookupStatus | Resolves a registered domain and state to its shared label and tone. Unknown states use the caller's fallback. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/status-registry.ts |

### Region: List toolbar demo

Demonstrates the v2 list-page toolbar: search, filter popover, sort menu, actions, and active-filter tokens.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-104 | Search projects | input(search) | Search projects | Searches the paged list and the tall table by project name. The separate Data table stays unchanged. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-105 | Filter | button | Filter | Opens the filter popover on desktop and a centered Filter dialog on phones; the badge counts groups differing from defaults. Reset clears both groups and keeps the search. Done closes the panel. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Status; Updated after; Reset; Done<br>Source: src/components/admin/ui/filter-menu.tsx |
| K-106 | Sort | button | Sort | Orders the paged list and tall table by Newest, Oldest or Name. A compact button can show only the active choice. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Sort: Newest; Sort: Oldest; Sort: Name<br>Source: src/components/admin/ui/sort-menu.tsx |
| K-107 | Add project | button | Add project | Opens Add project. Save project and Cancel both close the demo without creating a project. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-108 | Download CSV | button | Download CSV | Look under More actions on narrow screens. This demo only shows Saved. It produces no file. Use Finances for an actual expense export. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-109 | Remove filter | button | Remove filter | The button name includes the filter and its current value. Status shows how many choices are selected. Remove it to clear just that group. Reset in Filter clears Status and Updated after. Clear all on the toolbar also clears the search. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Status: 1 selected; Clear all<br>Source: src/components/admin/ui/page-toolbar.tsx |
| K-110 | Updated after | input(date) | Updated after | Choose a date on the desktop calendar or in the phone date field. The example shows a removable date and returns to page one. The date does not narrow the sample rows. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-111 | Filter calendar | calendar | Filter calendar | Use arrows for days and weeks, Home or End for the week boundaries and Page Up or Page Down for months. Enter or Space selects the focused day. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| K-112 | Popover | menu | Popover | Anchored popover with no backdrop used by FilterMenu, SortMenu, HelpTip, and shell menus; Escape and outside click close it and return focus. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/popover.tsx |

### Region: Tables demo

Demonstrates the scrolling table on desktop and the divided button list on phones, with key figures and pagination.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-113 | Showcase projects | table | Showcase projects | Shows up to 25 matches per page. Choosing a row displays an Opening notification only. The tall table shows all matches from the same 80 projects. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-114 | 80 projects | text | 80 projects | The list header counts matches for the search and status choices. Updated after leaves the count unchanged. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/surface.tsx |
| K-115 | Balance, Spent, Semestral budget | text | Balance, Spent, Semestral budget | The header shows fixed sample figures of ₱145,000.00, ₱89,400.00 and ₱21,300.00 respectively. Filtering leaves them unchanged. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/key-figures.tsx |
| K-116 | Previous | button | Previous | Previous and Next surround Page x of y. The bar disappears when one page is enough. The result count is in the list header. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Previous; Page 1 of 4; Next<br>Source: src/components/admin/ui/pagination-bar.tsx |
| K-117 | Status chips | chip/badge | Status chips | Shows sample work, publication and visibility states. The last two describe project page visibility. | — | ☐ | ☐ | ☐ | ☐ | Options: Published; Proposed; Voided; Draft; Ongoing; Shown; Hidden<br>Source: src/components/admin/ui/kit-showcase.tsx |
| K-118 | Phone row | list item template | Phone row | One link, button, or static row per item on phones with a primary line, a distinct meta line, and an exposed trailing slot; rows with no opener render no button. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/scroll-table.tsx |
| K-119 | No matching projects | empty state | No matching projects | Shown inside the paged list when nothing matches. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |

### Region: Dialogs demo

Demonstrates the centered dialog, the one-modal view stack, the correction flow, the reason dialog, and the history dialog.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-120 | Open dialog | button | Open dialog | Opens the centered Add project demo dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-121 | Open detail dialog | button | Open detail dialog | Opens a detail view. Choose History, then Back to return within the same dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-122 | Correct a project | button | Correct a project | Enters the correction flow: edit, Review correction, reason, one save. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-123 | Correcting a locked item | notice | Correcting a locked item | Banner shown while a locked item is being corrected, with Cancel. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/correction.tsx |
| K-124 | Save correction | button | Save correction | Validates a 10–500 character reason before passing the reason to the caller; the caller owns persistence and pending state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/correction.tsx |
| K-125 | Correct a record | button | Correct a record | Opens Correct this expense. The separate Correct a record (save refuses) example opens Correct a locked record and deliberately rejects the save. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-126 | Reason | textarea | Reason | Required reason of at least 10 characters; shorter text shows an error and never confirms. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/reason-dialog.tsx |
| K-127 | History | button | History | Shows sample events and reasons. Open older history retry demonstrates Retry older events. In Open initial history retry, choose Restore history availability before Retry. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/history.tsx |

### Region: Help and tour demo

Reviews help availability and the guided tour on the showcase page.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-128 | Help tip | icon button | Help tip | Only entries with concise help show a question mark. The showcase’s Status chips example has no matching short text, so it displays no tip. | — | ☐ | ☐ | ☐ | ☐ | Options: About followed by the help title<br>Source: src/components/admin/help/help-tip.tsx |
| K-129 | Take a tour | button | Take a tour | Replay from the account menu. The tour defines four steps and skips unavailable targets. Use Close to leave early. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Back; Next; Done; Close<br>Source: src/components/admin/help/tour.tsx |
| K-130 | Per-account tour identity | feature | Per-account tour identity | Supplies the signed-in account subject to consumers and derives a shortened SHA-256 storage key without using email or display name. Officer ids and environment usernames occupy separate account realms; missing identity or secure hashing disables automatic persistence. | — | ☐ | ☐ | ☐ | ☐ | Unit tests cover stable identity through email changes and account separation. Browser tour persistence passed before identity wiring; browser account switching remains unverified.<br>Source: src/components/admin/ui/admin-identity.tsx |

### Region: Shared states demo

Demonstrates the shared loading, empty, failure, access, pending, conflict, and announcement states.
Source: src/components/admin/ui/states.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-131 | Loading projects | loading state | Loading projects | Accessible name on the example loading bars under Loading and refresh. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-132 | No projects yet | empty state | No projects yet | Choose Add sample project to open the Add project demo. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-133 | No matches | empty state | No matches | Choose Reset filters to clear the demo search, status and date. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-134 | Could not load projects | error message | Could not load projects | In the example Retry displays Retrying… without loading data. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-135 | Access denied | notice | Access denied | Permission-denied explanation with a safe next step. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-136 | Someone else changed this first | notice | Someone else changed this first | The example asks for Reload before trying again. Reload only displays a notification here. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-137 | Save project | button | Save project | Compare the two Save project buttons. The busy one keeps its name, shows a spinner and ignores clicks. Neither example saves a project. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-138 | FormGrid and FieldGroup | feature | FormGrid and FieldGroup | Groups form controls in a responsive grid and semantic fieldsets with legends and optional hints. | — | ☐ | ☐ | ☐ | ☐ | Layout behavior requires browser verification.<br>Source: src/components/admin/ui/form-grid.tsx |

### Region: Navigation guard demo

Demonstrates the leave-without-saving prompt on dirty forms.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-139 | Mark dirty | button | Mark dirty | Turns on the leave warning. The same button then reads Mark saved. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-140 | Leave this page | link | Leave this page | After Mark dirty, this link asks before leaving the example. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |

### Region: Deprecated shelf

These former examples are absent from the showcase. The rows below identify their replacements.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-141 | PageHeader | text | PageHeader | Deprecated page hero; the title now lives in the top bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx |
| K-142 | StatStrip | text | StatStrip | Deprecated summary tiles; Finances uses KeyFigures instead. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx |
| K-143 | FilterChips | text | FilterChips | Deprecated chip filter row; FilterMenu replaces it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx |
| K-144 | Sheet | text | Sheet | Deprecated side sheet; forms use the centered Dialog, menus use variant menu. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| K-145 | TestModeNotice | text | TestModeNotice | Deprecated banner; test mode lives in the account menu first row plus the avatar dot, never the top bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx |

## 22. APR Approvals (`/admin/approvals`)

Purpose: Review officers’ requests to move items to Trash for up to 7 days.

Source: app/(admin)/admin/approvals/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Officers choose Request deletion on the item, type the displayed text exactly, give a one-line reason of 10–500 characters and choose Submit deletion request. The item stays in place until approval. Only primary admins can open Approvals under Overview or More.<br>After an uncertain decision choose Refresh requests, then Clear filters if needed. Match the request ID and original item before checking Trash and any file warning. Do not repeat the decision on a namesake. Processing requests remain pending. After 15 minutes, a super admin can review the item and audit history and record a reconciliation. Approved, declined, failed, and reconciled requests appear under Reviewed requests.

Elements listed: 22 (3 dialogs)

### Region: Request queue

Separates requests awaiting an outcome from the review history.
Source: src/components/admin/approvals/approvals-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-101 | Loading approval requests | loading state | Loading approval requests | Shows while the page loads the request list. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/approvals/page.tsx |
| APR-102 | Could not load approval requests | error message | Could not load approval requests | Use Refresh requests after a failed read. If a decision was just submitted, check its outcome and the item before trying again. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-103 | Refresh requests | button | Refresh requests | Reloads the current requests and their statuses. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-104 | Pending requests | heading | Pending requests | Shows pending and processing requests. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-105 | No pending requests | empty state | No pending requests | With filters applied, an empty list can mean no matches. Choose Clear filters to check the full queue. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-106 | Reviewed requests | heading | Reviewed requests | Shows approved, declined, failed, and reconciled requests with their review details. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-107 | No reviewed requests | empty state | No reviewed requests | Clear filters before treating an empty result as an empty review history. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-108 | Request card layout | feature | Request card layout | Sets the queue spacing, card frame and text sizes in both themes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals.module.css |
| APR-109 | Requested by | list item template | Requested by | Check the Request snapshot, title, type, ID, captured version, term, attachments and reason. Stop on missing or conflicting identity. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
| APR-110 | Item details | button | Item details | Reveals the stable item ID, linked item ID when applicable, and captured term. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
| APR-111 | Open source in a new tab | link | Open source in a new tab | When offered, a source link can open the current-term list. Match the original term and ID. Never substitute a namesake. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
| APR-112 | Approve | button | Approve | Opens the deletion confirmation for this pending request. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
| APR-113 | Decline | button | Decline | Opens the decline dialog for this pending request. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
| APR-114 | Reconcile request | button | Reconcile request | Opens reconciliation for a request that has been in Processing for at least 15 minutes. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-D1 | Approve and move to Trash | dialog | Approve and move to Trash | Shows who requested the deletion and why, then explains what the deletion removes and that super admins can restore it from Trash for up to 7 days. For catalog entries, it explains that identifiable project links are removed and the existing file URL stays the same. | — | ☐ | ☐ | ☐ | ☐ | Opened by APR-112.<br>Source: src/components/admin/approvals/approval-decision-dialog.tsx |

#### Dialog: Approve and move to Trash

Shows who requested the deletion and why, then explains what the deletion removes and that super admins can restore it from Trash for up to 7 days. For catalog entries, it explains that identifiable project links are removed and the existing file URL stays the same. (opened by `APR-112`).
Source: src/components/admin/approvals/approval-decision-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-115 | Type the exact title to confirm | input(text) | Type the exact title to confirm | Enables approval when the input exactly matches the displayed title. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-decision-dialog.tsx |
| APR-116 | Move to Trash | button | Move to Trash | Attempts the approved move. Check Reviewed requests, Trash and any storage warning after refresh. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-decision-dialog.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-D2 | Decline deletion request | dialog | Decline deletion request | Shows who requested the deletion and why. Declining keeps the item, saves the note under Reviewed requests, and lets officers request deletion again. | — | ☐ | ☐ | ☐ | ☐ | Opened by APR-113.<br>Source: src/components/admin/approvals/approval-decision-dialog.tsx |

#### Dialog: Decline deletion request

Shows who requested the deletion and why. Declining keeps the item, saves the note under Reviewed requests, and lets officers request deletion again. (opened by `APR-113`).
Source: src/components/admin/approvals/approval-decision-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-117 | Decline note | input(text) | Decline note | Requires a single-line reason of up to 500 characters before the request can be declined. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-decision-dialog.tsx |
| APR-118 | Decline request | button | Decline request | Saves the note and moves the request to Reviewed requests. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-decision-dialog.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-D3 | Reconcile deletion request | dialog | Reconcile deletion request | Records the super admin's findings after checking the item and its audit history. | — | ☐ | ☐ | ☐ | ☐ | Opened by APR-114.<br>Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |

#### Dialog: Reconcile deletion request

Records the super admin's findings after checking the item and its audit history. (opened by `APR-114`).
Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-119 | Disposition | select | Disposition | Check the item, History and storage. Absence alone cannot prove deletion. Choose Item deletion observed only with evidence of deletion, otherwise choose Outcome unresolved. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Choose a disposition; Outcome unresolved; Item deletion observed<br>Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |
| APR-120 | Type the exact title to confirm | input(text) | Type the exact title to confirm | Requires the displayed title to match exactly. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |
| APR-121 | Operator note | input(text) | Operator note | Records what the reviewer found in the item and audit history. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |
| APR-122 | Save reconciliation | button | Save reconciliation | Moves the request to Reviewed requests and keeps new requests blocked for this item. It cannot replay or stop a deletion already in progress. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |

## 23. TRS Trash (`/admin/trash`)

Purpose: Restore deleted items or remove them for good. Check the exact seven-day restore deadline.

Source: app/(admin)/admin/trash/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Only super admins can open Trash and see its link under Setup on desktop and More on phones. The navigation count can be incomplete. Load more items extends the search. Filters never limit an Empty Trash batch.<br>Restore eligible items before the displayed Manila deadline. Expired items can await cleanup even after restoration closes.<br>After restoring a term, check its dependent items and files. Restore stops with a message when a newer item now uses the same name or code, or when the item's term is gone.

Elements listed: 22 (3 dialogs)

### Region: Deleted items

Lists items in Trash with when they will be removed for good.
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-101 | Loading Trash | loading state | Loading Trash | Shows while the page loads deleted items. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/trash/page.tsx |
| TRS-102 | Could not load Trash | error message | Could not load Trash | Choose Retry to reload the list. A failed read tells you nothing about whether a restore or permanent deletion finished. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-103 | Search Trash | input(search) | Search Trash | Searches loaded items by name, reason, the person who deleted it, term or type. Use Load more items before treating a missing match as absent. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-104 | Filter | button | Filter | Filters by item type and term. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-105 | Empty Trash | button | Empty Trash | Opens a review of up to 200 of the newest eligible items across all terms, including filtered and unloaded items. Expand Review items in this batch before confirming. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-106 | Deleted item | list item template | Deleted item | Shows the name, type, term, who deleted it, when, and the reason. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-107 | Restore before | text | Restore before | Check the Manila date and time for this item. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-108 | Restore | button | Restore | Opens the restore confirmation for this item. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-109 | Delete forever… | menu item | Delete forever… | Opens the confirmation to remove this item for good. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-110 | Trash is empty | empty state | Trash is empty | Shows “Deleted items will appear here.” when Trash is empty. The introduction explains the seven-day retention period. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-111 | Nothing in Trash matches | empty state | Nothing in Trash matches | Shows when no item matches after the whole list has loaded. Earlier searches report only on loaded items. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-112 | Load more items | button | Load more items | Fetches older items so the search and filters can include them. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-113 | .moreItems | feature | .moreItems | Lets the loaded count and the button wrap onto separate lines in narrow views. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash.module.css |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-D1 | Restore item | dialog | Restore item | Review the item and what will return. After an uncertain restore check Trash and the original section. | — | ☐ | ☐ | ☐ | ☐ | Opened by TRS-108.<br>Source: src/components/admin/trash/trash-client.tsx |

#### Dialog: Restore item

Review the item and what will return. After an uncertain restore check Trash and the original section. (opened by `TRS-108`).
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-114 | Restore | button | Restore | Restores the item and refreshes the affected pages. Errors appear inside the dialog. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-115 | restoreNotice | feature | restoreNotice | Warns when changed links were skipped, files are unavailable or files are still moving back. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-helpers.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-D2 | Delete forever | dialog | Delete forever | Permanently removes the item. Check the result for pending file cleanup. | — | ☐ | ☐ | ☐ | ☐ | Opened by TRS-109.<br>Source: src/components/admin/trash/trash-client.tsx |

#### Dialog: Delete forever

Permanently removes the item. Check the result for pending file cleanup. (opened by `TRS-109`).
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-116 | Type the exact name to confirm | input(text) | Type the exact name to confirm | Enables Delete forever when the input matches the item name. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-117 | Delete forever | button | Delete forever | Cannot be undone. Confirm the exact item first. If uncertain check Trash before acting again. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-D3 | Empty Trash | dialog | Empty Trash | Emptying the batch permanently deletes its items. If the list changed or expired, choose Review updated list and check every item again before typing EMPTY. | — | ☐ | ☐ | ☐ | ☐ | Opened by TRS-105.<br>Source: src/components/admin/trash/trash-client.tsx |

#### Dialog: Empty Trash

Emptying the batch permanently deletes its items. If the list changed or expired, choose Review updated list and check every item again before typing EMPTY. (opened by `TRS-105`).
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-118 | Type EMPTY to confirm | input(text) | Type EMPTY to confirm | Enables Empty Trash when the input is EMPTY. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-119 | Empty Trash | button | Empty Trash | Removes the confirmed batch. Files still used by live items are kept. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-120 | prepareEmptyTrashAction | feature | prepareEmptyTrashAction | Prepares up to 200 items for the current operator. The confirmation ID identifies which batch to check again if cleanup is incomplete. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/trash.ts |
| TRS-121 | Review last batch | button | Review last batch | When offered, inspect the original batch in this tab. If that option is missing after an interruption, stop and check the original outcome with an administrator. Never start another batch to check the last one. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-122 | Retry this batch | button | Retry this batch | Can finish irreversible deletion and cleanup on that original batch. Use only for an authorized removal. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
