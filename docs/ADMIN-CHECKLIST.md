# Admin checklist

GENERATED from docs/admin_kb — edit the Python, then run python3 docs/admin_kb markdown --write

## How to read it

Each row has four status columns:

| Column | Meaning |
| --- | --- |
| **Rev** | Reviewed: someone looked at it (screenshots at phone and desktop size, light and dark) and wrote down its problems. |
| **Fix** | Fixed or upgraded: the problems in the row were addressed in code. |
| **Easy** | Passes the "easy for everyone" bar below. |
| **Ver** | Verified: checked again after the fix, with screenshots and tests. The commit is noted in Notes. |

Marks: ✅ done · ⚠️ partly · ☐ not yet · — not applicable.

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
Dashboard                                          | /admin                          | 39       | 0       | 9/54    | 9/54    | 9/54    | 7/54
Messages                                           | /admin/messages                 | 28       | 0       | 3/32    | 3/32    | 0/32    | 0/32
Projects                                           | /admin/projects                 | 84       | 3       | 6/101   | 6/101   | 6/101   | 6/101
Edit Project                                       | /admin/projects/[slug]/edit     | 145      | 2       | 13/162  | 2/162   | 2/162   | 0/162
Events                                             | /admin/events                   | 21       | 1       | 0/26    | 0/26    | 0/26    | 0/26
Event attendance                                   | /admin/event-attendance         | 23       | 0       | 0/24    | 0/24    | 0/24    | 0/24
Clearance                                          | /admin/clearance                | 16       | 0       | 0/25    | 0/25    | 0/25    | 0/25
Clearance operator setup                           | /admin/clearance/setup          | 13       | 0       | 0/15    | 0/15    | 0/15    | 0/15
Clearance signing offices (compatibility redirect) | /admin/clearance/setup/offices  | 1        | 0       | 0/2     | 0/2     | 0/2     | 0/2
Private clearance slip                             | /admin/clearance/print/[caseId] | 8        | 0       | 0/10    | 0/10    | 0/10    | 0/10
Finances                                           | /admin/finances                 | 87       | 7       | 7/104   | 7/104   | 7/104   | 0/104
Payments                                           | /admin/payments                 | 38       | 0       | 0/39    | 0/39    | 0/39    | 0/39
Records                                            | /admin/records                  | 85       | 6       | 5/103   | 5/103   | 5/103   | 0/103
Meetings                                           | /admin/meetings                 | 39       | 2       | 8/44    | 8/44    | 8/44    | 0/44
Officers                                           | /admin/officers                 | 70       | 7       | 5/83    | 5/83    | 0/83    | 0/83
Settings                                           | /admin/settings                 | 149      | 2       | 11/167  | 11/167  | 0/167   | 0/167
Officer accounts                                   | /admin/settings?tab=accounts    | 8        | 0       | 0/10    | 0/10    | 0/10    | 0/10
Student roster                                     | /admin/roster                   | 60       | 4       | 0/71    | 0/71    | 0/71    | 0/71
Admin implementation map                           | Behind the scenes               | 86       | 0       | 9/95    | 8/95    | 0/95    | 2/95
UI kit                                             | /admin/ui-kit                   | 45       | 0       | 0/54    | 0/54    | 0/54    | 0/54
Approvals                                          | /admin/approvals                | 22       | 3       | 0/27    | 0/27    | 0/27    | 0/27
Trash                                              | /admin/trash                    | 20       | 3       | 0/25    | 0/25    | 0/25    | 0/25
Total                                              | —                               | 1338     | 50      | 94/1556 | 73/1556 | 44/1556 | 17/1556
```

Progress fractions count DONE marks over every page, region, dialog, and element; the Elements and Dialogs columns count only those node types.

## Terminal commands

Run `python3 docs/admin_kb` for the progress table. Use `tree [PAGE_ID]` for the outline, `show ID` for every field and its path, `todo` for unfinished status checks, `find TEXT` for text search, `saves` for persistence groups, `check` for structural validation, `drift [--strict]` for changed-source and label checks, `check --drift [--strict]` for both checks, and `markdown --write` to regenerate this file. Its changed-file checks cover staged and unstaged edits relative to `HEAD` plus nonignored untracked files; run them before committing, because `drift` does not compare a committed branch with `main`.

## 1. G Everywhere (`Everywhere`)

Purpose: Navigate the council workspace and sign in as an administrator.

Source: app/(admin)/admin/layout.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Elements listed: 251 (10 dialogs)

### Region: Shared admin shell

Provides the rail and tab-bar navigation, the top bar with the page title, help, test-mode and term chips, and the account menu shared across admin routes.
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
| G-116 | Breadcrumb | link | Breadcrumb | Shows path labels such as Dashboard, Projects, Finances, Records, Meetings, Officers, Settings, Messages, and Edit; parent crumbs link to their route. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: Dashboard; Projects; Finances; Records; Meetings; Officers; Settings; Messages; Edit<br>Source: src/components/admin/admin-breadcrumb.tsx#AdminBreadcrumb |
| G-117 | Page title | heading | Page title | Shows the current page name as the single top-bar heading; nested pages show a muted parent link first. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/page-title.tsx#usePageTitle |
| G-118 | Parent page link | link | Parent page link | Returns to the parent list from a nested page title. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-119 | Help | icon button | Help | Opens the page help menu with the tour replay, the page purpose, the menu collapse control, and the tours switch. | — | ☐ | ☐ | ☐ | ☐ | Options: Take the tour of this page; What this page is for; Collapse or expand the menu; Turn tours off; Turn tours on<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-120 | Test mode | chip/badge | Test mode | Marks sandbox writes with the first account-menu row; the top bar carries no Test mode text. | — | ☐ | ☐ | ☐ | ☐ | Options: These changes don't affect the public site.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-121 | Term | button | Term | A ghost button with a calendar icon and the short term label; links to the Settings Terms tab when the user may open Settings, otherwise plain text. Phones keep only the semester part visually while the year stays screen-reader-only and the full label sits on the control's accessible name. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/settings?tab=terms<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-122 | Switch theme | icon button | Switch theme | Toggles the resolved theme; the accessible name describes the next theme. | — | ☐ | ☐ | ☐ | ☐ | Options: Switch to light theme; Switch to dark theme<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-123 | Council account menu | button | Council account menu | Opens the account menu from the avatar and name button and displays the current identity, or Council admin when no account identity is present. Focus starts on the first visible action, and arrow keys move between visible actions. | — | ☐ | ☐ | ☐ | ☐ | Options: Signed-in identity; aria-haspopup=menu; aria-expanded<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-124 | Dashboard | link | Dashboard | Mobile bottom navigation link to /admin. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-125 | Projects | link | Projects | Mobile bottom navigation link to /admin/projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/projects<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-126 | Finances | link | Finances | Mobile label for the /admin/finances route. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/finances<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-127 | Records | link | Records | Mobile bottom navigation link to /admin/records. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/records<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-128 | More | button | More | Opens the More navigation sheet; it is marked active when a secondary route is current. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-label=More navigation; Meetings; Officers; Messages; Approvals; Settings; View public site; Sign out<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-04 | Page layout scrolls normally, nothing clipped | feature | Page layout scrolls normally, nothing clipped | Keeps the shared admin layout scrollable without clipping its page content. | — | ✅ | ✅ | ✅ | ☐ | At phone and tablet widths, the page content scrolls in its own area that ends above the navigation; desktop keeps document scrolling.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-05 | Top bar: breadcrumb, term, theme toggle, "View public site", account menu | feature | Top bar: breadcrumb, term, theme toggle, "View public site", account menu | Shows the breadcrumb, term, theme control, public-site link, and account menu in the top bar. | — | ✅ | ✅ | ✅ | ☐ | The account menu shows the identity supplied by the verified admin layout.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-06 | Sidebar navigation (desktop) | feature | Sidebar navigation (desktop) | Provides the desktop sidebar links to admin pages. | — | ✅ | ✅ | ✅ | ☐ | The sidebar footer link was removed; at 1024–1279px the 72px icon rail has accessible labels and a saved expand preference. The 44px kit IconButton sits at the sidebar bottom; its Collapse/Expand tooltip opens beside the rail. If storage rejects a write, the selected rail state still updates for this session.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-07 | Mobile navigation (bottom bar + More) | feature | Mobile navigation (bottom bar + More) | Provides the mobile bottom navigation and More menu. | — | ✅ | ✅ | ✅ | ☐ | One bottom navigation system remains below 1024px; More contains the secondary routes and shell actions. The content scroll area ends above the navigation so it does not cover the page. If the viewport expands to desktop while More is open, the sheet closes and focus moves to the page content.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-08 | Test-mode notice | feature | Test-mode notice | Displays the test-mode notice explaining that preview actions do not reach the live site. | — | ✅ | ✅ | ✅ | ☐ | The top bar carries no "Test mode" text. The exact "Test mode" wording plus the explanation line is the first row of the account menu, with an avatar dot, in both themes.<br>Source: src/components/admin/admin-shell.tsx#AccountMenu |
| G-09 | "(preview)" added to button labels | feature | "(preview)" added to button labels | Marks preview-only actions with a preview label. | — | ✅ | ☐ | ☐ | ☐ | Remove from every button; the single notice explains it.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| G-10 | Page titles: one title per page, no repeated hero banner | feature | Page titles: one title per page, no repeated hero banner | Shows one page title on each admin page without repeating the hero banner. | — | ✅ | ☐ | ☐ | ☐ | The dashboard, projects and settings pages repeat the title in a big gradient hero.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| G-11 | Admin dark mode | feature | Admin dark mode | Applies the selected dark appearance across the admin interface. | — | ✅ | ⚠️ | ☐ | ☐ | Shell done. Page bodies are partly light-only; editor cards have poor contrast in dark.<br>Source: src/components/public/theme-provider.tsx#PublicThemeProvider |
| G-15 | Shared UI parts (buttons, fields, tables, tabs, dialogs, toasts) | feature | Shared UI parts (buttons, fields, tables, tabs, dialogs, toasts) | Uses shared admin buttons, fields, tables, tabs, dialogs, and toasts. | — | ✅ | ✅ | ✅ | ☐ | Shared components, responsive states, dark tokens, field errors, dialog focus, and mobile table cards are implemented in src/components/admin/ui.<br>Source: src/components/admin/ui/index.tsx |
| G-16 | Saving really works (data layer) | feature | Saving really works (data layer) | Uses admin API routes for the project-visibility and site-settings changes that persist. | — | ✅ | ☐ | — | ☐ | Only project visibility and one settings form save today. Everything else is on-screen only. DAL-1 is in progress.<br>Source: src/domain/repository.ts |
| G-17 | Unsaved-changes warning | feature | Unsaved-changes warning | Warns about local unsaved edits in the project editor. | — | ✅ | ⚠️ | ⚠️ | ☐ | The reusable guard registers dirty state and shell links request confirmation. Page forms still need to call useUnsavedChangesGuard(dirty).<br>Source: src/components/admin/ui/guarded-link.tsx#useUnsavedChangesGuard |
| G-18 | Search engines kept out of admin pages | feature | Search engines kept out of admin pages | Keeps admin routes out of search-engine indexing. | — | ✅ | ✅ | — | ✅ | noindex headers (2deed40).<br>Source: app/robots.ts#robots |
| G-19 | Help for first-time officers | feature | Help for first-time officers | Provides help text for officers using the admin for the first time. | — | ☐ | ☐ | ☐ | ☐ | Dashboard "Getting started" card, plus a short "What is this page for?" line on each page.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D1 | More navigation | sheet | More navigation | Shows secondary navigation in a bottom sheet on phones. Approvals appears for super admins only. When the desktop layout opens, the sheet closes and focus returns to the page content. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-128.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: More navigation

Shows secondary navigation in a bottom sheet on phones. Approvals appears for super admins only. When the desktop layout opens, the sheet closes and focus returns to the page content. (opened by `G-128`).
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-129 | Close dialog | icon button | Close dialog | Closes the More navigation sheet. | — | ☐ | ☐ | ☐ | ☐ | Options: type=button<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-130 | Meetings | link | Meetings | Opens /admin/meetings and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/meetings<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-131 | Officers | link | Officers | Opens /admin/officers and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/officers<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-132 | Messages | link | Messages | Opens /admin/messages and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/messages<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-133 | Settings | link | Settings | Opens /admin/settings and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /admin/settings<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-134 | View public site | link | View public site | Opens the Student Portal and closes the sheet after navigation is accepted. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-135 | Sign out | button | Sign out | Uses the same offline attendance safeguards as the account menu before submitting sign-out. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: app/(site)/(public)/access/actions.ts#logout<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D2 | Council account | menu | Council account | Shows the signed-in identity, public-board link, and sign-out action. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-123.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: Council account

Shows the signed-in identity, public-board link, and sign-out action. (opened by `G-123`).
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-136 | Signed in as {email or username} | text | Signed in as {email or username} | Shows the email from the verified session when present, otherwise the username. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-137 | View public site | link | View public site | Opens the Student Portal. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink and asks before client-side navigation when a page has registered unsaved changes.<br>Options: /<br>Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-138 | Sign out | button | Sign out | Asks for explicit confirmation before discarding unsynced or review-needed attendance. If offline data cannot be cleared, sign-out stops so the administrator can retry. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: app/(site)/(public)/access/actions.ts#logout<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D9 | Help | menu | Help | Offers the page tour, the page-purpose dialog, and the tours on/off switch. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-119.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: Help

Offers the page tour, the page-purpose dialog, and the tours on/off switch. (opened by `G-119`).
Source: src/components/admin/admin-shell.tsx#AdminShell
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-139 | Take the tour of this page | menu item | Take the tour of this page | Replays the guided tour for the current page. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-140 | What this page is for | menu item | What this page is for | Opens a dialog with the page purpose and its help topics. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx#AdminShell |
| G-141 | Turn tours off | menu item | Turn tours off | Switches first-visit guided tours off or on for this browser. | — | ☐ | ☐ | ☐ | ☐ | Options: Turn tours off; Turn tours on<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D10 | What this page is for | dialog | What this page is for | Explains the current page in two to three sentences and lists its help topics. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-140.<br>Source: src/components/admin/admin-shell.tsx#AdminShell |

#### Dialog: What this page is for

Explains the current page in two to three sentences and lists its help topics. (opened by `G-140`).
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
| G-02 | "Admin login" pop-up on the public header | feature | "Admin login" pop-up on the public header | Opens the administrator login dialog from the public header. | — | ✅ | ⚠️ | ☐ | ☐ | Centred, no flicker. The field still says "Username" and is capped at 64 characters, so it blocks email sign-in.<br>Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-D3 | Administrator sign in | dialog | Administrator sign in | Uses a centered public-header dialog with a close control, AccessForm, and authorization note. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-142.<br>Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |

#### Dialog: Administrator sign in

Uses a centered public-header dialog with a close control, AccessForm, and authorization note. (opened by `G-142`).
Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The public-header trigger uses AccessForm with emailConfigured=false, so the identifier label is "Email or username" and its maximum length is 254 characters.<br>The embedded form implementation is src/components/public/access-form.tsx#AccessForm.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-144 | Close admin login | button | Close admin login | Closes the public-header administrator sign-in dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |
| G-145 | Council access | text | Council access | Dialog eyebrow. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |
| G-146 | Administrator sign in | heading | Administrator sign in | Names the public-header sign-in dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |
| G-147 | Manage council records and publications. | text | Manage council records and publications. | Explains the sign-in dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |
| G-148 | Email or username | input(text) | Email or username | Required sign-in identifier; the public-header trigger uses AccessForm's default emailConfigured=false, so it accepts an email or username up to 254 characters. | — | ☐ | ☐ | ☐ | ☐ | Options: type=text; inputMode=email; autoComplete=username; autoCapitalize=none; spellCheck=false; required; maxLength=254<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-149 | Enter your email or username | error message | Enter your email or username | Appears with role=alert when the sign-in identifier is empty. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-150 | Password | input(password) | Password | Required password field with autocomplete=current-password and a 256-character maximum; its input type changes between password and text. | — | ☐ | ☐ | ☐ | ☐ | Options: type=password\|text; autoComplete=current-password; required; maxLength=256<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-151 | Show password | button | Show password | Toggles password visibility; the visible label and accessible name change to Hide password when shown. | — | ☐ | ☐ | ☐ | ☐ | Options: Show; Hide; Show password; Hide password<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-152 | Enter your password | error message | Enter your password | Appears with role=alert when the password is empty. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-153 | Sign-in error | error message | Sign-in error | Shows the returned login message with role=status and aria-live=polite when present and not pending. | — | ☐ | ☐ | ☐ | ☐ | Options: Sign-in is unavailable on this address.; Too many attempts. Wait a minute, then try again.; Check your email or username and password.; Sign-in is unavailable. Try again later.<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-154 | Sign in | button | Sign in | Submits credentials; while pending the button says Signing in… and is disabled. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Sign in; Signing in…; disabled while pending<br>Source: src/components/public/access-form.tsx#AccessForm |
| G-155 | Only council administrators can sign in. Forgot your password? Ask the council's technical lead. | text | Only council administrators can sign in. Forgot your password? Ask the council's technical lead. | Explains who can sign in and where to ask for help. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/admin-login-dialog.tsx#AdminLoginTrigger |

### Region: Sign-in page /access

Lets an authorized council administrator sign in using an email address or username and password.
Source: src/components/public/access-entry.tsx#AccessEntry
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The identifier label depends on the configured administrator account data; the live setting was not inspected.<br>G1's initial capture reported a 69-word local credential-handling paragraph, but the current AccessEntry source renders the administrator-help note instead.<br>The form flows from fields and conditional field errors to Sign in, the help note, then any returned sign-in message; the normal button gap is 24px and its gap to the help note is 16px.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-156 | Administrator sign in | heading | Administrator sign in | Page heading on /access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/access-entry.tsx#AccessEntry |
| G-157 | Manage publications, officers, funds, and council records. | text | Manage publications, officers, funds, and council records. | Sign-in page description. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/access-entry.tsx#AccessEntry |
| G-158 | Email or username | input(text) | Email or username | Required sign-in identifier sent to the login action; the label changes to Email when an administrator account has a configured email address. | — | ☐ | ☐ | ☐ | ☐ | emailConfigured depends on whether a local administrator account has an email address; the live configuration was not inspected.<br>Options: type=text; inputMode=email; autoComplete=username; autoCapitalize=none; spellCheck=false; required; maxLength=254; label=Email or username when emailConfigured=false; label=Email when emailConfigured=true<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-159 | Enter your email or username | error message | Enter your email or username | Appears with role=alert when the identifier is empty and emailConfigured is false. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-160 | Enter your email | error message | Enter your email | Appears with role=alert when the identifier is empty and emailConfigured is true. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-161 | Password | input(password) | Password | Required password input capped at 256 characters; its visibility is controlled by Show/Hide. | — | ☐ | ☐ | ☐ | ☐ | Options: type=password\|text; required; maxLength=256; autoComplete=current-password<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-162 | Show password | button | Show password | Toggles password visibility; the label changes between Show and Hide. | — | ☐ | ☐ | ☐ | ☐ | Options: Show; Hide<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-163 | Enter your password | error message | Enter your password | Appears with role=alert when the password is empty. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-164 | Sign in | button | Sign in | Submits the login action; while pending the button is disabled and displays its loading state. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Sign in; pending spinner; disabled while pending; aria-busy=true while pending<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-165 | Only council administrators can sign in. Forgot your password? Ask the council's technical lead. | text | Only council administrators can sign in. Forgot your password? Ask the council's technical lead. | Explains who can sign in and where to ask for help. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/public/access-entry.tsx#AccessEntry |
| G-166 | Sign-in error | error message | Sign-in error | Shows the returned login message with role=status and aria-live=polite when present and not pending. | — | ☐ | ☐ | ☐ | ☐ | Appears after the help note so the submit button remains directly followed by that note.<br>Options: Sign-in is unavailable on this address.; Too many attempts. Wait a minute, then try again.; Check your email and password.; Check your email or username and password.; Sign-in is unavailable. Try again later.<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-01 | Sign-in page `/access` | feature | Sign-in page `/access` | Provides the administrator sign-in page at /access. | — | ✅ | ☐ | ☐ | ☐ | Mobile header broken at 390px (links crammed, theme button drops below the header). The long technical paragraph about cookies and throttling should be replaced by one friendly line. The field says "Email or username" (2deed40).<br>Source: src/components/public/access-entry.tsx#AccessEntry |
| G-03 | Sign-in security (email, lockout, session expiry, sign out) | feature | Sign-in security (email, lockout, session expiry, sign out) | Handles administrator sign-in, lockout, session expiry, and sign-out. | — | ✅ | ✅ | — | ✅ | 2deed40. Per-process limits need a shared store before multi-server deployment.<br>Source: app/(site)/(public)/access/actions.ts#login |

### Region: Admin loading, error, and not-found states

Describes the route-level skeleton and retryable errors, plus admin and public not-found screens.
Source: app/(admin)/admin/loading.tsx#AdminLoading
Status: [ ☐ ☐ ☐ ☐ ]
Notes: An unknown project edit slug and an unmatched admin address use the admin not-found screen. The app-level not-found.tsx remains the public fallback. Recheck signed-in and signed-out behavior in the approved browser.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-167 | Council workspace is loading. | loading state | Council workspace is loading. | Shows a heading skeleton, three card skeletons, one panel skeleton, and an accessible loading status. | — | ☐ | ☐ | ☐ | ☐ | Options: 3 card skeletons; 1 panel skeleton; aria-busy=true; Council workspace is loading.<br>Source: app/(admin)/admin/loading.tsx#AdminLoading |
| G-168 | Something went wrong | text | Something went wrong | Error-state label. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-169 | This page couldn’t load | heading | This page couldn’t load | Error-state heading. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-170 | Your work elsewhere in the council workspace is unaffected. You can retry or return to the dashboard. | text | Your work elsewhere in the council workspace is unaffected. You can retry or return to the dashboard. | Error-state explanation. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-171 | Try again | button | Try again | Calls the route reset handler. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-172 | Back to dashboard | link | Back to dashboard | Opens /admin. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/error.tsx#AdminError |
| G-173 | Support code: {error.digest} | text | Support code: {error.digest} | Appears only when the error has a digest. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| G-174 | Not found | text | Not found | Admin not-found state label. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-175 | This admin page isn’t here | heading | This admin page isn’t here | Admin not-found heading. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-176 | Check the address or return to the dashboard. | text | Check the address or return to the dashboard. | Admin not-found explanation. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-177 | Go to dashboard | link | Go to dashboard | Opens /admin from the admin not-found state. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/not-found.tsx#AdminNotFound |
| G-178 | 404 | text | 404 | Not-found page eyebrow. | — | ☐ | ☐ | ☐ | ☐ | Source: app/not-found.tsx#NotFound |
| G-179 | That page is not published. | heading | That page is not published. | Public-site not-found page heading for unmatched public routes. | — | ☐ | ☐ | ☐ | ☐ | Unknown admin project-edit slugs use the admin route-segment not-found page instead.<br>Source: app/not-found.tsx#NotFound |
| G-180 | The link may be outdated, or the publication was archived. Start from the Student Portal or browse all projects and events. | text | The link may be outdated, or the publication was archived. Start from the Student Portal or browse all projects and events. | Shared not-found page explanation. | — | ☐ | ☐ | ☐ | ☐ | Source: app/not-found.tsx#NotFound |
| G-181 | Back to home | link | Back to home | Opens /. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /<br>Source: app/not-found.tsx#NotFound |
| G-182 | All projects | link | All projects | Opens /projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /projects<br>Source: app/not-found.tsx#NotFound |
| G-183 | All events | link | All events | Opens /events. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /events<br>Source: app/not-found.tsx#NotFound |
| G-12 | Loading screen (skeleton) | feature | Loading screen (skeleton) | Shows the shared loading skeleton while an admin page is loading. | — | ✅ | ⚠️ | ☐ | ☐ | 5471eec added a skeleton. Check that it matches each page.<br>Source: app/(admin)/admin/loading.tsx#AdminLoading |
| G-13 | Error screen | feature | Error screen | Shows an admin error screen with retry and dashboard navigation. | — | ✅ | ✅ | ✅ | ☐ | The screen uses a plain message, Retry, and a link back to the dashboard.<br>Source: app/(admin)/admin/error.tsx#AdminError |
| G-14 | "Page not found" inside the admin | feature | "Page not found" inside the admin | Shows the page-not-found fallback for unavailable routes. | — | ✅ | ⚠️ | ☐ | ☐ | The admin route-segment fallback is implemented. A dynamic route check still depends on the project-editor page lane.<br>Source: app/(admin)/admin/not-found.tsx#AdminNotFound |

### Region: Development-only route /admin/ui-kit

Previews the shared admin controls, forms, tables, and feedback states for development review.
Source: app/(admin)/admin/ui-kit/page.tsx#AdminUIKitPage
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The route calls notFound() in production.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-184 | UI kit | heading | UI kit | Names the development showcase page. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/ui-kit/page.tsx#AdminUIKitPage |
| G-185 | Preview the shared admin controls, forms, tables, and feedback states. | text | Preview the shared admin controls, forms, tables, and feedback states. | Explains what the development showcase previews. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcase |

### Region: Buttons and cards

Previews the shared button variants, sizes, loading state, disabled state, and card surface.
Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-186 | Buttons | heading | Buttons | Names the button examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-187 | Primary | button | Primary | Shows a primary button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=primary; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-188 | Secondary | button | Secondary | Shows a secondary button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=secondary; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-189 | Ghost | button | Ghost | Shows a ghost button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=ghost; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-190 | Danger | button | Danger | Shows a danger button. | — | ☐ | ☐ | ☐ | ☐ | Options: variant=danger; size=md<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-191 | Small | button | Small | Shows the small button size. | — | ☐ | ☐ | ☐ | ☐ | Options: size=sm<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-192 | With icon | button | With icon | Shows a button with a decorative plus icon. | — | ☐ | ☐ | ☐ | ☐ | Options: icon=＋<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-193 | Saving | button | Saving | Shows the loading button state. | — | ☐ | ☐ | ☐ | ☐ | Options: loading=true; disabled=true; aria-busy=true<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-194 | Disabled | button | Disabled | Shows a disabled button. | — | ☐ | ☐ | ☐ | ☐ | Options: disabled=true<br>Source: src/components/admin/ui/buttons.tsx#Button |
| G-195 | Button link | link | Button link | Navigates to the admin dashboard and asks before leaving a dirty page. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses GuardedLink; clicking while a page has unsaved changes opens the Stay/Leave dialog.<br>Options: href=/admin; variant=secondary<br>Source: src/components/admin/ui/buttons.tsx#ButtonLink |
| G-196 | More actions | icon button | More actions | Shows an icon-only button with an accessible label. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-label=More actions; icon=⋯; type=button<br>Source: src/components/admin/ui/buttons.tsx#IconButton |
| G-197 | Card | heading | Card | Names the shared card example. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-198 | Card title | section | Card title | Shows a bordered card with a title, description, action, and body. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#Card |

### Region: Fields

Previews the shared text, selection, number, money, date, file, checkbox, switch, and radio controls.
Source: src/components/admin/ui/fields.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-199 | Fields | heading | Fields | Names the field examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-200 | Project title | input(text) | Project title | Edits a required project title. | On screen only | ☐ | ☐ | ☐ | ☐ | Initially empty.<br>Options: required; placeholder=Enter a project title; maxLength=80<br>Source: src/components/admin/ui/fields.tsx#TextField |
| G-201 | Filled title | input(text) | Filled title | Edits a project title with a sample value. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=Campus reading corners; maxLength=80<br>Source: src/components/admin/ui/fields.tsx#TextField |
| G-202 | Contact email | input(email) | Contact email | Edits an email field containing an invalid sample value. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=not-an-email; error=Enter a valid email address.<br>Source: src/components/admin/ui/fields.tsx#TextField |
| G-203 | Enter a valid email address. | error message | Enter a valid email address. | Shows the email field's supplied error message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#TextField |
| G-204 | Disabled field | input(text) | Disabled field | Shows a read-only sample value in a disabled text field. | — | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=Read only value; disabled=true<br>Source: src/components/admin/ui/fields.tsx#TextField |
| G-205 | Project summary | textarea | Project summary | Edits a sample project summary with helper text and a live character counter. | On screen only | ☐ | ☐ | ☐ | ☐ | defaultValue=A quiet place to read between classes.<br>Options: hint=Share a short public description.; maxLength=180<br>Source: src/components/admin/ui/fields.tsx#TextareaField |
| G-206 | Internal note | textarea | Internal note | Edits an internal note with an error state. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: error=Add a note before saving.<br>Source: src/components/admin/ui/fields.tsx#TextareaField |
| G-207 | Add a note before saving. | error message | Add a note before saving. | Shows the internal-note field's supplied error message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#TextareaField |
| G-208 | Character counters | text | Character counters | Show the current character count beside fields with a maximum length. | — | ☐ | ☐ | ☐ | ☐ | Rendered for both 80-character title fields and the 180-character project summary.<br>Source: src/components/admin/ui/fields.tsx#CopyAndCounter |
| G-209 | Academic term | select | Academic term | Chooses one of the sample academic terms. | On screen only | ☐ | ☐ | ☐ | ☐ | The first semester is selected initially.<br>Rendered with src/components/admin/ui/fields.tsx#SelectField.<br>Options: 2026–2027 First Semester; 2026–2027 Second Semester<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-210 | Status with error | select | Status with error | Chooses a sample status while showing an error. | On screen only | ☐ | ☐ | ☐ | ☐ | The placeholder option is selected initially.<br>Rendered with src/components/admin/ui/fields.tsx#SelectField.<br>Options: Choose status; Published<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-211 | Choose a status. | error message | Choose a status. | Shows the status select's supplied error message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#SelectField |
| G-212 | Participant count | input(number) | Participant count | Edits a non-negative participant count. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: min=0; placeholder=0<br>Source: src/components/admin/ui/fields.tsx#NumberField |
| G-213 | Budget | input(number) | Budget | Edits a peso amount and converts the displayed decimal amount to whole cents. | On screen only | ☐ | ☐ | ☐ | ☐ | The initial displayed amount is ₱84,500.00; the hint says Stored as whole cents. Controlled values refresh while idle and the displayed value is copied into the draft when editing starts.<br>Options: valueCents=8450000; step=0.01<br>Source: src/components/admin/ui/fields.tsx#MoneyField |
| G-214 | Set budget to ₱75,000 | button | Set budget to ₱75,000 | Updates the controlled money field value while it is idle. | On screen only | ☐ | ☐ | ☐ | ☐ | The control demonstrates an external value update; its browser test could not complete after the sandbox health endpoint returned HTTP 500.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-215 | Review date | input(date) | Review date | Edits a sample review date. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: defaultValue=2026-10-15<br>Source: src/components/admin/ui/fields.tsx#DateField |
| G-216 | Supporting document | input(file) | Supporting document | Selects a PDF or image file for the preview form and rejects other types or files over 1024 bytes. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: accept=application/pdf,image/*; maxBytes=1024; input cleared on rejection; drop files are validated<br>Source: src/components/admin/ui/fields.tsx#FileField |
| G-217 | Drop a file here or choose from this device. | text | Drop a file here or choose from this device. | Explains the file drop area and file picker. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#FileField |
| G-218 | Choose file | button | Choose file | Opens the native file picker for the supporting document field. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#FileField |
| G-219 | Selected file name — formatted size | list item template | Selected file name — formatted size | Shows the attempted file name and formatted size after a file is chosen or dropped. | — | ☐ | ☐ | ☐ | ☐ | No item appears before selection. Rejected files remain visible for feedback but are removed from the native input and are not passed to the accepted-files callback.<br>Source: src/components/admin/ui/fields.tsx#FileField |
| G-220 | File acceptance status | notice | File acceptance status | Announces how many selected files passed both the type and size checks. | — | ☐ | ☐ | ☐ | ☐ | The initial status is No file selected; a matching file within the limit changes it to 1 accepted, while rejected selections report 0 accepted.<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-221 | File size or type error | error message | File size or type error | Explains why the selected or dropped file was rejected. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/fields.tsx#FileField |
| G-222 | Keep as draft | checkbox | Keep as draft | Toggles the sample draft checkbox. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: hint=Only admins can see drafts.<br>Source: src/components/admin/ui/fields.tsx#CheckboxField |
| G-223 | Show on the Student Portal | switch | Show on the Student Portal | Shows the sample public-visibility switch in its checked state. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: checked=true<br>Source: src/components/admin/ui/fields.tsx#SwitchField |
| G-224 | Visibility | radio group | Visibility | Shows the two sample visibility choices with descriptions. | On screen only | ☐ | ☐ | ☐ | ☐ | Public is selected initially.<br>Rendered with src/components/admin/ui/fields.tsx#RadioGroupField.<br>Options: Public — Visible to visitors.; Admin only — Visible to board officers.; tabIndex=-1 on the group error target<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-225 | Custom form submit controls disabled while saving | loading state | Custom form submit controls disabled while saving | Marks the form actions as busy and disables a supplied submit control while a save is pending. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-busy=true; disabled fieldset<br>Source: src/components/admin/ui/form-actions.tsx#FormActions |

### Region: Stat strips

Shows one-, two-, three-, and four-item summaries using the shared stat tiles.
Source: src/components/admin/ui/core.tsx#StatStrip
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-226 | Stat strips | heading | Stat strips | Names the stat-strip examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-227 | One item | heading | One item | Names the one-item stat strip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-228 | Projects: 12 | tile | Projects: 12 | Shows the project count and the detail Current semester. | Navigates | ☐ | ☐ | ☐ | ☐ | One tile in the one-item strip.<br>Uses GuardedLink when a page has registered unsaved changes.<br>Options: href=/admin/projects<br>Source: src/components/admin/ui/core.tsx#StatStrip |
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

Shows the sample project rows as sortable desktop tables and responsive mobile cards.
Source: src/components/admin/ui/data-table.tsx#DataTable
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-241 | Data table | heading | Data table | Names the table examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-242 | Sample projects | table | Sample projects | Shows twenty sample projects with a responsive mobile-card view. | — | ☐ | ☐ | ☐ | ☐ | The Project and Updated columns are sortable; the initial sort is Updated descending. Project names link to /admin/projects/{id} through GuardedLink when a page has registered unsaved changes.<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-243 | Project | table column | Project | Shows the project name and links it to its project route. | — | ☐ | ☐ | ☐ | ☐ | Options: primary; sortable<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-244 | Project ↕ | button | Project ↕ | Sorts the sample table by project name. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: sort direction toggles between ascending and descending<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-245 | Status | table column | Status | Shows each project's status badge. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-246 | Budget | table column | Budget | Shows each project's peso amount aligned to the end. | — | ☐ | ☐ | ☐ | ☐ | Options: align=right<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-247 | Updated | table column | Updated | Shows each project's last-updated date. | — | ☐ | ☐ | ☐ | ☐ | Options: sortable<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-248 | Updated ↓ | button | Updated ↓ | Sorts the sample table by its updated date. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: initial direction=descending; sort direction toggles between ascending and descending<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-249 | Sample project row | list item template | Sample project row | Shows one project row with its name, status, budget, and updated date. | Navigates | ☐ | ☐ | ☐ | ☐ | Renders 20 hard-coded rows; the project name links to /admin/projects/{id}.<br>Source: src/components/admin/ui/kit-showcase.tsx#showcaseRows |
| G-250 | Published / Ongoing / Proposed status badge | chip/badge | Published / Ongoing / Proposed status badge | Displays the row status as a status chip. | — | ☐ | ☐ | ☐ | ☐ | The sample has 20 row statuses across its desktop and mobile render paths.<br>Options: Published; Ongoing; Proposed<br>Source: src/components/admin/ui/core.tsx#StatusChip |
| G-251 | Forced mobile preview | text | Forced mobile preview | Labels the compact sample table. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-252 | Mobile sample projects | table | Mobile sample projects | Shows the first two sample projects in a forced compact preview. | — | ☐ | ☐ | ☐ | ☐ | The responsive card view uses the same four columns; project names link to /admin/projects/{id}.<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-253 | Project | table column | Project | Shows the project name as the mobile card title. | — | ☐ | ☐ | ☐ | ☐ | Options: primary<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-254 | Status | table column | Status | Shows each sample project's status in the mobile card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-255 | Budget | table column | Budget | Shows each sample project's budget in the mobile card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-256 | Updated | table column | Updated | Shows each sample project's update date in the mobile card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-257 | Mobile sample project card | list item template | Mobile sample project card | Shows one of the first two sample projects as a linked mobile card. | Navigates | ☐ | ☐ | ☐ | ☐ | Renders 2 cards.<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-258 | No results | empty state | No results | Shows the default empty-table message when a data table receives no rows. | — | ☐ | ☐ | ☐ | ☐ | The showcase tables each receive rows, so this branch is not shown initially.<br>Source: src/components/admin/ui/data-table.tsx#DataTable |
| G-259 | There is nothing to show yet. | text | There is nothing to show yet. | Explains the default empty-table state. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/data-table.tsx#DataTable |

### Region: Filters and pagination

Filters the sample project list on screen and links between its four sample pages.
Source: src/components/admin/ui/toolbar.tsx#Toolbar
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-260 | Filters and pagination | heading | Filters and pagination | Names the filter and pagination examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-261 | All filter chip | button | All filter chip | Shows all sample project statuses and selects the all filter. | On screen only | ☐ | ☐ | ☐ | ☐ | One chip is in the standalone group; one responsive toolbar instance moves between the desktop row and mobile sheet.<br>Options: aria-pressed; value=all<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-262 | Published filter chip | button | Published filter chip | Filters the sample projects to Published status. | On screen only | ☐ | ☐ | ☐ | ☐ | One chip is in the standalone group; one responsive toolbar instance moves between the desktop row and mobile sheet.<br>Options: aria-pressed; value=published<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-263 | Draft filter chip | button | Draft filter chip | Filters the sample projects to Draft status. | On screen only | ☐ | ☐ | ☐ | ☐ | One chip is in the standalone group; one responsive toolbar instance moves between the desktop row and mobile sheet.<br>Options: aria-pressed; value=draft<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-264 | Search projects | input(search) | Search projects | Filters the sample projects by the entered search text. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: placeholder=Name or status<br>Source: src/components/admin/ui/toolbar.tsx#SearchControl |
| G-265 | Clear search | button | Clear search | Clears the sample project search text. | On screen only | ☐ | ☐ | ☐ | ☐ | Appears beside the toolbar search only while that field contains text.<br>Source: src/components/admin/ui/toolbar.tsx#SearchControl |
| G-266 | Filters | button | Filters | Opens the mobile filter sheet and shows the active filter count when nonzero. | On screen only | ☐ | ☐ | ☐ | ☐ | The button is the mobile filter trigger; status starts at All, so the initial active count is 0.<br>Options: aria-haspopup=dialog<br>Source: src/components/admin/ui/toolbar.tsx#Toolbar |
| G-267 | Active filter count | chip/badge | Active filter count | Shows the number of active filters beside Filters when the count is greater than zero. | — | ☐ | ☐ | ☐ | ☐ | Initially absent because activeFilterCount is 0.<br>Source: src/components/admin/ui/toolbar.tsx#Toolbar |
| G-268 | Add project | button | Add project | Shows a primary sample action button without a click handler. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-269 | Showing 1–3 of 12 projects | notice | Showing 1–3 of 12 projects | Announces the sample result range politely. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx#Toolbar |
| G-270 | Previous | link | Previous | Navigates to sample page 1. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Previous page; href=?page=1<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-271 | 1 | link | 1 | Navigates to sample page 1. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Page 1; href=?page=1<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-272 | 2 | text | 2 | Marks sample page 2 as the current page. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-current=page<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-273 | 3 | link | 3 | Navigates to sample page 3. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Page 3; href=?page=3<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-274 | 4 | link | 4 | Navigates to sample page 4. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Page 4; href=?page=4<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-275 | Next | link | Next | Navigates to sample page 3. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: aria-label=Next page; href=?page=3<br>Source: src/components/admin/ui/toolbar.tsx#Pagination |
| G-276 | Previous | button | Previous | Shows a disabled previous-page control when page 1 is current. | — | ☐ | ☐ | ☐ | ☐ | Disabled at the first page.<br>Source: src/components/admin/ui/toolbar.tsx#PageControl |
| G-277 | Next | button | Next | Shows a disabled next-page control when the last page is current. | — | ☐ | ☐ | ☐ | ☐ | Disabled at pageCount.<br>Source: src/components/admin/ui/toolbar.tsx#PageControl |
| G-D4 | Filters | sheet | Filters | Shows the responsive filter controls in a mobile bottom sheet, closes it when resizing to desktop, and keeps search in the toolbar. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-266.<br>Source: src/components/admin/ui/toolbar.tsx#Toolbar |

#### Dialog: Filters

Shows the responsive filter controls in a mobile bottom sheet, closes it when resizing to desktop, and keeps search in the toolbar. (opened by `G-266`).
Source: src/components/admin/ui/toolbar.tsx#Toolbar
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-278 | Close dialog | icon button | Close dialog | Closes the mobile filter sheet. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx#Sheet |
| G-279 | Refine the results shown below. | text | Refine the results shown below. | Explains the filter sheet. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx#Toolbar |
| G-280 | Project category | select | Project category | Chooses a project category from the mobile filter sheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: All categories; Community service<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-281 | All filter chip | button | All filter chip | Selects all sample project statuses inside the sheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: aria-pressed; value=all<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-282 | Published filter chip | button | Published filter chip | Filters the sample projects to Published status inside the sheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: aria-pressed; value=published<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-283 | Draft filter chip | button | Draft filter chip | Filters the sample projects to Draft status inside the sheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: aria-pressed; value=draft<br>Source: src/components/admin/ui/toolbar.tsx#FilterChips |
| G-284 | Clear filters | button | Clear filters | Resets the sample status filter to All. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx#Toolbar |

### Region: Dialog and sheet examples

Opens one centered example dialog and one bottom sheet using the shared native-modal component.
Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-285 | Dialog | heading | Dialog | Names the example dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-286 | Open dialog | button | Open dialog | Opens the example dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-D5 | Example dialog | dialog | Example dialog | Shows a native modal dialog with a description, body text, close control, and Done action. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-286.<br>Source: src/components/admin/ui/dialogs.tsx#Dialog |
| G-292 | Sheet | heading | Sheet | Names the example sheet. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-293 | Open sheet | button | Open sheet | Opens the bottom-sheet example. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-D6 | Example sheet | sheet | Example sheet | Shows a bottom sheet with a close control, explanatory copy, and Apply action. | — | ☐ | ☐ | ☐ | ☐ | Opened by G-293.<br>Source: src/components/admin/ui/dialogs.tsx#Sheet |

#### Dialog: Example dialog

Shows a native modal dialog with a description, body text, close control, and Done action. (opened by `G-286`).
Source: src/components/admin/ui/dialogs.tsx#Dialog
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Escape and backdrop clicks close the modal; focus returns to the trigger when it closes.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-287 | The native dialog keeps keyboard focus inside while it is open. | text | The native dialog keeps keyboard focus inside while it is open. | Describes the example dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-288 | Close dialog | icon button | Close dialog | Closes the example dialog and returns focus to its trigger. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: type=button<br>Source: src/components/admin/ui/dialogs.tsx#Dialog |
| G-289 | This dialog restores focus to its trigger after closing. | text | This dialog restores focus to its trigger after closing. | Explains the dialog's focus restoration behavior. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-290 | More dialog details | text | More dialog details | Shows a keyboard-reachable details summary in the dialog body. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-291 | Done | button | Done | Closes the example dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |

#### Dialog: Example sheet

Shows a bottom sheet with a close control, explanatory copy, and Apply action. (opened by `G-293`).
Source: src/components/admin/ui/dialogs.tsx#Sheet
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The sheet is positioned at the bottom; Escape and backdrop clicks close it, and focus returns to the trigger. Resizing above 639px closes the sheet and returns focus to the visible toolbar search or filter control.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-294 | A mobile-friendly panel for secondary controls. | text | A mobile-friendly panel for secondary controls. | Describes the example sheet. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-295 | Close dialog | icon button | Close dialog | Closes the example sheet and returns focus to its trigger. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx#Sheet |
| G-296 | Sheets retain a close control and a sticky action area. | text | Sheets retain a close control and a sticky action area. | Explains the sheet's close control and action area. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-297 | Apply | button | Apply | Closes the example sheet. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |

### Region: Feedback states

Shows example notifications, a status chip, an empty state, a loading skeleton, and a form-error summary.
Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G-298 | Other states | heading | Other states | Names the feedback-state examples. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-299 | Show toast | button | Show toast | Shows the sample save notification. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: message=Saved in the preview workspace<br>Source: src/components/admin/ui/interactive.tsx#ToastButton |
| G-300 | Trigger toast hook | button | Trigger toast hook | Shows a toast with the message Kit notification. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-301 | Published | chip/badge | Published | Shows the positive Published status chip. | — | ☐ | ☐ | ☐ | ☐ | Options: tone=positive<br>Source: src/components/admin/ui/core.tsx#StatusChip |
| G-302 | No matching records | empty state | No matching records | Explains when search and filters return no records. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#EmptyState |
| G-303 | Try changing the filters or search terms. | text | Try changing the filters or search terms. | Suggests how to leave the empty state. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#EmptyState |
| G-304 | Clear filters | button | Clear filters | Shows the empty-state action button. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-305 | Loading project summary | loading state | Loading project summary | Shows an accessible loading skeleton. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status; aria-label=Loading project summary<br>Source: src/components/admin/ui/core.tsx#Skeleton |
| G-306 | There is a problem | error message | There is a problem | Shows an assertive summary for the invalid Contact email and Visibility fields. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: src/components/admin/ui/core.tsx#ErrorSummary |
| G-307 | Contact email | link | Contact email | Moves to the invalid Contact email field. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: href=#kit-error-email<br>Source: src/components/admin/ui/core.tsx#ErrorSummary |
| G-308 | Visibility | link | Visibility | Moves focus to the invalid Visibility radio group. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: href=#kit-radio<br>Source: src/components/admin/ui/core.tsx#ErrorSummary |
| G-309 | Enter a valid email address. | error message | Enter a valid email address. | Shows the email validation message in the error summary. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx#ErrorSummary |
| G-310 | Notifications | notice | Notifications | Provides the polite live region that contains toast messages. | — | ☐ | ☐ | ☐ | ☐ | At 640–1023px, the bottom-right toast is offset above the fixed bottom navigation.<br>Options: role=region; position=bottom-right at 640px and wider; position=bottom-center below 640px<br>Source: src/components/admin/ui/toast.tsx#ToastProvider |
| G-311 | Saved in the preview workspace | toast | Saved in the preview workspace | Announces the sample save notification and dismisses it after its timeout. | — | ☐ | ☐ | ☐ | ☐ | In dark theme, uses the raised admin surface with ink text.<br>Appears after Show toast is activated.<br>Options: role=status; aria-live=polite; default duration=5000ms<br>Source: src/components/admin/ui/toast.tsx#Toast |
| G-312 | Kit notification | toast | Kit notification | Announces the sample hook notification and dismisses it after its timeout. | — | ☐ | ☐ | ☐ | ☐ | In dark theme, uses the raised admin surface with ink text.<br>Appears after Trigger toast hook is activated.<br>Options: role=status; aria-live=polite; default duration=5000ms<br>Source: src/components/admin/ui/toast.tsx#Toast |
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
| G-317 | Mark saved / Mark dirty | button | Mark saved / Mark dirty | Toggles the sample dirty state and changes its button label. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Mark saved; Mark dirty<br>Source: src/components/admin/ui/kit-showcase.tsx#KitShowcaseContent |
| G-318 | Leave this page | link | Leave this page | Navigates to the sample destination after confirmation when the form is dirty. | Navigates | ☐ | ☐ | ☐ | ☐ | The beforeunload warning, shell links, kit-generated PageHeader/StatStrip/DataTable/Pagination/ButtonLink links, and browser Back/Forward are guarded while the sample is dirty. Repeated Back presses remain blocked while the confirmation is open.<br>Options: href=/admin/ui-kit?destination=example<br>Source: src/components/admin/ui/guarded-link.tsx#GuardedLink |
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
| G-323 | Close dialog | icon button | Close dialog | Closes the navigation warning. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx#Dialog |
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
| G-328 | Close dialog | icon button | Close dialog | Closes the discard confirmation. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: type=button<br>Source: src/components/admin/ui/dialogs.tsx#Dialog |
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

Notes: The shell top bar carries the only page title; the body starts with the greeting line.<br>Every block is a kit Surface with equal heights per row and 24px gaps.<br>The page has no search, filter, sort or pagination state of its own.

Elements listed: 39 (0 dialogs)

### Region: Dashboard greeting

Names the page in the top bar and greets the signed-in officer.
Source: app/(admin)/admin/page.tsx#AdminDashboardPage
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-101 | Dashboard | heading | Dashboard | Names the /admin page in the shell top bar. | — | ☐ | ☐ | ☐ | ☐ | DashboardTitle calls usePageTitle so the shell top bar shows the single h1; the page body carries no duplicate title or introduction.<br>Options: h1<br>Source: src/components/admin/dashboard/dashboard-title.tsx#DashboardTitle |
| D-102 | Time-aware greeting with the signed-in name | text | Time-aware greeting with the signed-in name | Greets the signed-in officer above the grid, outside any surface. | — | ☐ | ☐ | ☐ | ☐ | Rendered by app/(admin)/admin/page.tsx#AdminDashboardPage from dashboard-data#greetingLine using the Asia/Manila time of day and the first name from requireAdminSection displayName.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-103 | Manila date and current term line | text | Manila date and current term line | Shows the weekday, day, month and current term under the greeting. | — | ☐ | ☐ | ☐ | ☐ | Rendered by app/(admin)/admin/page.tsx#AdminDashboardPage from dashboard-data#formatDashboardDateLine and the scoped current term, e.g. Thursday, 1 October · 1st Semester 2026–27. If the term cannot be read or changes during loading, the dashboard hides term-specific tasks, meetings and figures. Permitted messages and activity remain available. Reload dashboard retries the reads.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-104 | dashboard-welcome | notice | dashboard-welcome | Anchors the first-visit guided tour to the greeting paragraph. | — | ☐ | ☐ | ☐ | ☐ | The six tour steps are configured in src/components/admin/help/tours/dashboard.ts; this anchor is the first stop.<br>Options: data-tour=dashboard-welcome; carries the dash-greeting paragraph<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-01 | Page title | feature | Page title | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The shell top bar names the page Dashboard with no duplicate title in the body.<br>Names the page in the top bar and greets the signed-in officer.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-06 | Welcome tour | feature | Welcome tour | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The desktop tour walks Welcome, To do, Spending, Recent activity, Menu and Help in six steps. On phones the hidden Menu target is safely skipped, leaving five steps.<br>Welcomes first-time officers with the six-step guided tour.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-09 | Legacy sections removed | feature | Legacy sections removed | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | Stat tiles, Getting started and duplicate headings are gone.<br>Keeps removed legacy sections out of the page.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Region: To do

Shows attention links or the empty state.
Source: src/components/admin/dashboard/attention-list.tsx#AttentionList
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-105 | To do | heading | To do | Names the to-do block. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/ui/surface.tsx#Surface renders the block title as an h2 with a HelpTip.<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-106 | To do | list | To do | Shows at most six attention links: new messages, records waiting for review and expenses not public yet. | — | ☐ | ☐ | ☐ | ☐ | Items come from src/components/admin/dashboard/dashboard-data.ts#buildAttention. Schedules and missing contact emails alone do not establish actionable tasks. The reader has no intended-access-grant or due-meeting-action DTO.<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-107 | dash-todo-row | list item template | dash-todo-row | Shows a 20px icon, the text with a meta line, and a trailing chevron; the whole 48px row is the link. | — | ☐ | ☐ | ☐ | ☐ | Options: row min-height=48px; icon=20px; whole row is the link<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-108 | Nothing needs your attention. | empty state | Nothing needs your attention. | Shown centered and muted when no item needs attention. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/admin/dashboard/attention-list.tsx#AttentionList |
| D-02 | To do | feature | To do | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ☐ | At most six attention links cover actionable messages, review records and unpublished expenses; overflow opens the relevant list. Schedule-only meetings and officers with no intended grant are excluded. Records links use the supported Waiting for review alias.<br>Lists actionable work without inventing meeting or access tasks.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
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
| D-112 | dash-meeting-item | list item template | dash-meeting-item | Shows a 40px date badge with the month over the day, the meeting title, and only the time and venue parts that are set. | — | ☐ | ☐ | ☐ | ☐ | Options: badge=40x40; meta example=4:00 PM, SSC Conference Hall<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |
| D-113 | No meetings scheduled. | empty state | No meetings scheduled. | Shown as a status message when no meeting is upcoming. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/admin/dashboard/upcoming-meetings.tsx#UpcomingMeetings |
| D-04 | Next meetings | feature | Next meetings | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The next three meetings show month-over-day badges with time and venue.<br>Shows the next three meetings with date badges.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Region: Spending and recent activity

Shows term spending beside readable audit entries.
Source: app/(admin)/admin/page.tsx#AdminDashboardPage
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-03 | Balance figure | feature | Balance figure | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The term balance appears exactly once, as the Spending block header figure.<br>Shows the term balance once, in the Spending block header.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-05 | Spending this term | feature | Spending this term | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | The top five categories plus Other render with aligned columns and animated bars.<br>Shows the top five spending categories plus Other.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |
| D-07 | Responsive grid | feature | Responsive grid | Tracks the existing review status for this dashboard feature. | — | ✅ | ✅ | ✅ | ✅ | Row pairs keep equal heights with 24px gaps at desktop and stack below 768px.<br>Keeps row pairs at equal heights with 24px gaps.<br>Source: app/(admin)/admin/page.tsx#AdminDashboardPage |

### Region: Spending this term

Shows the balance figure and the category rows.
Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-114 | Spending this term | heading | Spending this term | Names the term-spending block. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/ui/surface.tsx#Surface renders the block title as an h2 with a HelpTip.<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-115 | Available balance | text | Available balance | Shows the term balance once, as the Spending block header figure; it is the only balance on the page. | — | ☐ | ☐ | ☐ | ☐ | Balance is funds.availableCents formatted as money. Admin balance includes Approved unpublished expenses; public balance includes Published expenses only. Negative balance means spending and commitments exceed funds.<br>Options: figure=20/28/600 tabular; label=12/16 muted Available balance<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-116 | Open finances | link | Open finances | Opens the finances register. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/finances<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-117 | dash-spend-list | list | dash-spend-list | Shows the top five categories ordered by amount, followed by an Other aggregate of the remainder. | — | ☐ | ☐ | ☐ | ☐ | Categories are calculated by src/components/admin/dashboard/dashboard-data.ts#spendingByCategory with exact integer-cent sums; voided expenses are excluded.<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-118 | dash-spend-row | list item template | dash-spend-row | Shows the category label, an 8px primary bar on a sunken track, the right-aligned amount and the muted percent; columns align across rows. | — | ☐ | ☐ | ☐ | ☐ | Bars grow from zero in 400ms with a 40ms stagger; static under reduced motion. Bar width matches the printed percentage; percentages sum to 100.<br>Options: amount uses src/components/admin/dashboard/dashboard-data.ts#formatCategoryMoney; bar width uses row.share; percentage uses row.percent<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |
| D-119 | No spending recorded yet. | empty state | No spending recorded yet. | Shown as a status message when nothing is logged. Logged zero or negative amounts instead say No positive spending to chart and direct the officer to Finances. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status<br>Source: src/components/admin/dashboard/spending-bars.tsx#SpendingBars |

### Region: Recent activity

Shows audit entries with names, plus the View-all dialog.
Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-120 | Recent activity | heading | Recent activity | Names the recent-activity block. | — | ☐ | ☐ | ☐ | ☐ | src/components/admin/ui/surface.tsx#Surface renders the block title as an h2 with a HelpTip.<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-121 | Recent activity | list | Recent activity | Shows up to four recent readable activity groups with relative times; View all shows up to 50 readable entries from the newest 200 audit entries, with consecutive repeats grouped. | — | ☐ | ☐ | ☐ | ☐ | Rows are resolved by src/components/admin/dashboard/dashboard-data.ts#resolveRecentRows: entity ids map to names through reader data, unknown references fall back to a plain noun, and consecutive identical rows collapse with xN.<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-122 | dash-scroll | list | dash-scroll | Wraps the recent-activity rows and becomes a labelled, keyboard-focusable region only while it really scrolls. | — | ☐ | ☐ | ☐ | ☐ | Satisfies scrollable-region-focusable without adding a phantom tab stop when the list fits. In the activity dialog, dash-dialog-content measures the shared dialog body and becomes its keyboard target without adding another scroller.<br>Options: tabindex and role=region are added after measurement<br>Source: src/components/admin/dashboard/scroll-region.tsx#ScrollRegion |
| D-123 | dash-activity-row | list item template | dash-activity-row | Shows the actor, a readable action and the entity name, with a relative-time meta line; rows are not links. | — | ☐ | ☐ | ☐ | ☐ | Action, entity and time formatting use src/components/admin/dashboard/dashboard-data.ts.<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-124 | No recent activity to show you. | empty state | No recent activity to show you. | Shown when no entries in the dashboard’s recent window are readable for this officer; older entries may exist. | — | ☐ | ☐ | ☐ | ☐ | Options: role=status; initial rendering is not proof of a live announcement<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |
| D-125 | View all | button | View all | Opens the recent-activity dialog for up to 50 readable entries from the newest 200 audit entries. | — | ☐ | ☐ | ☐ | ☐ | Options: dialog size=md; keyboard: focuses the dialog title on open<br>Source: src/components/admin/dashboard/recent-changes.tsx#RecentChanges |

### Region: Loading state

Shows the admin route skeleton while the page loads.
Source: app/(admin)/admin/loading.tsx#AdminLoading
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-126 | Loading council workspace | loading state | Loading council workspace | Shows a heading skeleton, three card skeletons, one panel skeleton, and the screen-reader status Council workspace is loading. | — | ☐ | ☐ | ☐ | ☐ | Options: aria-busy=true; aria-label=Loading council workspace; role=status<br>Source: app/(admin)/admin/loading.tsx#AdminLoading |

### Region: Error state

Shows an alert and recovery controls if the admin route fails.
Source: app/(admin)/admin/error.tsx#AdminError
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D-127 | Something went wrong | error message | Something went wrong | Shows the label above the admin route error heading inside a role=alert section. | — | ☐ | ☐ | ☐ | ☐ | Options: role=alert<br>Source: app/(admin)/admin/error.tsx#AdminError |
| D-128 | This page could not load | heading | This page could not load | Names the admin route error state. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| D-129 | Try again | button | Try again | Retries rendering the dashboard route. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx#AdminError |
| D-130 | Back to dashboard | link | Back to dashboard | Returns to the dashboard route. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/error.tsx#AdminError |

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

Guides first-time officers through visible permitted blocks, then the menu and Help button.
Source: src/components/admin/help/tours/dashboard.ts#tour
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| — | — | — | — | — | — | — | — | — | — | — |

## 3. MS Messages (`/admin/messages`)

Purpose: Read feedback and keep track of what the council did about it.

Source: app/(admin)/admin/messages/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The shared viewport frame extends the message surface to the bottom padding. The table or phone list owns scrolling; short viewports allow the page to scroll and keep at least 240 px of rows.<br>Messages are read through adminReader.listMessages, so test-mode saves appear after revalidation and reload.<br>Search text, status, topic, sort, page and the selected message live in the URL query (?q=&status=&topic=&sort=&page=&id=); reload and Back restore the exact view.<br>The page is protected by requireAdminSection('messages'). A page-specific error state is defined in app/(admin)/admin/messages/error.tsx.<br>The five-step tour targets the visible desktop table or phone list; hidden desktop anchors must not skip phone steps.

Elements listed: 28 (0 dialogs)

### Region: Page header

Names the page in the top bar; page guidance lives in Help.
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
| MS-103 | Status filter | radio group | Status filter | STATUS radio group inside the Filter popover: All, New, In review, Resolved, each with a contextual count. The choice lives in ?status=; there are no chip rows. | — | ☐ | ☐ | ☐ | ☐ | Options: All; New; In review; Resolved<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-104 | Topic | select | Topic | TOPIC checkbox group inside Filter. Ticking two topics shows their union. One ?topic= value stores comma-separated topics, or a JSON array when a topic itself contains a comma. On phones Filter is a centered dialog. | — | ☐ | ☐ | ☐ | ☐ | At runtime, options include every distinct non-empty topic in the loaded messages, sorted alphabetically; current topics are Funds, Projects, and Records.<br>Options: All topics; Funds; Projects; Records<br>Source: src/components/admin/messages/messages-view.tsx |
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
| MS-111 | Close message | link | Close message | Close and Escape clear ?id= and keep filters. Opening a row pushes a history entry, so browser Back closes the dialog and Forward reopens it. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-112 | Message topic | heading | Message topic | The dialog header carries the topic with the History button beside it. The body is divided into: the message with line breaks kept, From (a mailto link only when the sender left an address) with the received time, the Status control, and Internal notes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-03 | Change status (New → In review → Resolved) | feature | Change status (New → In review → Resolved) | Tracks changing a message through its council review statuses. | — | ✅ | ✅ | ⚠️ | ☐ | Legacy note unknown; the pre-W5 checklist snapshot was unavailable.<br>Source: src/components/admin/messages/messages-view.tsx |
| MS-113 | Status | radio group | Status | Segmented New / In review / Resolved control. Selecting an option changes only the draft. Save applies status and a new note in sequence, then shows Saved and closes. Opening a New thread never changes its status. | On screen only | ☐ | ☐ | ☐ | ☐ | The control disables with a “Saving…” notice while the save is in flight, so it cannot double-submit.<br>Options: New; In review; Resolved<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-114 | Status could not be saved | error message | Status could not be saved | A save error stays in the dialog. A conflict offers Reload; unsaved status and note drafts remain available. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-115 | Internal notes | list | Internal notes | Council-only notes, oldest first, with a textarea and a small secondary + Add note action that stages notes locally. The footer Save persists staged notes and the current note with any status change. No author or time is invented. | — | ☐ | ☐ | ☐ | ☐ | Stored notes contain text only. Neither old nor newly added notes display invented author or time metadata.<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-116 | No notes yet. | text | No notes yet. | Shows when the message has no internal notes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/message-detail.tsx |
| MS-117 | Add an internal note | textarea | Add an internal note | Internal note draft, up to 1000 characters. Its counter appears at 800 characters. Save persists it; failed saves keep the draft. | — | ☐ | ☐ | ☐ | ☐ | The native character limit remains active even while the counter is hidden.<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-118 | Save | button | Save | Disabled when unchanged. Applies the status first and then the note. On success, shows Saved and closes. If the note fails after the status succeeds, keeps the note and retries only that part. | Saves to site | ☐ | ☐ | ☐ | ☐ | A synchronous busy guard prevents duplicate writes while a request is pending.<br>Options: primary button with loading state<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-119 | Note could not be saved | error message | Note could not be saved | Shows save errors in the message dialog and keeps the unsaved note. | — | ☐ | ☐ | ☐ | ☐ | If only the note fails, the successfully saved status is retained.<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-120 | Save confirmation | toast | Save confirmation | Saved appears only after every requested change succeeds. Save errors remain in the dialog. | — | ☐ | ☐ | ☐ | ☐ | The dialog closes only after all requested changes succeed.<br>The success message is the same in fixture and live modes.<br>Options: Saved<br>Source: src/components/admin/messages/message-detail.tsx |
| MS-121 | Invalid message selection | feature | Invalid message selection | Unknown, empty and oversized ?id= values are removed without opening an empty dialog. No detail placeholder remains on the list. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/messages/messages-view.tsx |
| MS-122 | Council workspace loading skeleton | loading state | Council workspace loading skeleton | Shows the shared admin loading skeleton while the route loads. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/loading.tsx |
| MS-123 | Messages could not load | error message | Messages could not load | The route-level error boundary shows the shared admin error state. When the reader itself fails, MessagesLoadError renders the same shared LoadError state with a Try again that refreshes this route, and the top-bar title still reads Messages. | — | ☐ | ☐ | ☐ | ☐ | Try again retries this route; Back to dashboard opens /admin.<br>Source: src/components/admin/messages/message-load-error.tsx |
| MS-124 | Try again | button | Try again | Retries loading the messages route. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/messages/error.tsx |
| MS-125 | Back to dashboard | link | Back to dashboard | Opens the admin dashboard from the messages error state. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/messages/error.tsx |

## 4. P Projects (`/admin/projects`)

Purpose: Review council projects and choose which ones appear on the Student Portal.

Source: app/(admin)/admin/projects/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The shared list frame fills the viewport below the top bar. Only the table or phone list scrolls; short viewports allow page scrolling and retain at least 240 px of rows. Tablet table spacing keeps the Budget column in view beside the collapsed sidebar.<br>G2 initial capture groups report no horizontal overflow at 390x844 (4 captures per theme), 768x1024 (2 per theme), and 1440x900 (2 per theme).

Elements listed: 84 (3 dialogs)

### Region: Administration sidebar

Council administration links open the dashboard and management pages.
Source: src/components/admin/admin-shell.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-101 | Skip to main content | link | Skip to main content | Skip to main content. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-102 | FTE SSC Student Portal | link | FTE SSC Student Portal | Open the Dashboard. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-103 | Overview | heading | Overview | Group the dashboard and message links. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-104 | Dashboard | link | Dashboard | Open the Dashboard. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-105 | Messages | link | Messages | Open Messages. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-106 | Manage | heading | Manage | Group the project, finance, records, and meeting links. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-107 | Projects | link | Projects | Open Projects. | Navigates | ☐ | ☐ | ☐ | ☐ | Active on this route.<br>Source: src/components/admin/admin-shell.tsx |
| P-108 | Finances | link | Finances | Open Finances. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-109 | Records | link | Records | Open Records. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-110 | Meetings | link | Meetings | Open Meetings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-111 | Setup | heading | Setup | Group the officers and settings links. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-112 | Officers | link | Officers | Open Officers. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-113 | Settings | link | Settings | Open Settings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-114 | Expand navigation rail | button | Expand navigation rail | Expand or collapse the 72px icon rail; remember the choice in local storage. | — | ☐ | ☐ | ☐ | ☐ | Options: Expand navigation rail; Collapse navigation rail; fte-admin-rail<br>Source: src/components/admin/admin-shell.tsx |

### Region: Top bar

The top bar shows the breadcrumb, academic period, theme control, public-site link, and account controls.
Source: src/components/admin/admin-shell.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-115 | Breadcrumb | list | Breadcrumb | Show Dashboard and the current Projects page. | Navigates | ☐ | ☐ | ☐ | ☐ | Dashboard links to /admin; Projects is the current page.<br>Options: Dashboard; Projects<br>Source: src/components/admin/admin-breadcrumb.tsx#AdminBreadcrumb |
| P-116 | AY 2026–2027 · First Semester | chip/badge | AY 2026–2027 · First Semester | Show the current academic period. | — | ☐ | ☐ | ☐ | ☐ | Source: src/domain/fixture.ts#ORG |
| P-117 | Switch theme | button | Switch theme | Switch to the other theme. | On screen only | ☐ | ☐ | ☐ | ☐ | Accessible name and title are Switch to light theme or Switch to dark theme, based on the resolved theme.<br>Options: light; dark<br>Source: src/components/admin/admin-shell.tsx |
| P-118 | View public site | link | View public site | Open the public site from the desktop top bar. | Navigates | ☐ | ☐ | ☐ | ☐ | The same link is available in the mobile More sheet.<br>Source: src/components/admin/admin-shell.tsx |
| P-119 | Council account | button | Council account | Open the Council account dialog. | — | ☐ | ☐ | ☐ | ☐ | The verified session email is shown when present, otherwise the username.<br>Source: src/components/admin/admin-shell.tsx |
| P-120 | FTE-SSC administration, Dashboard | link | FTE-SSC administration, Dashboard | Open Dashboard from the mobile brand mark. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |

### Region: Test mode notice

Explains that changes stay on this computer and do not reach the live site.
Source: src/components/admin/ui/core.tsx#TestModeNotice
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-121 | Test mode: changes stay on this computer and don't reach the live site. | notice | Test mode: changes stay on this computer and don't reach the live site. | Shows the exact test-mode message and a disclosure explaining the missing database connection or write key. | — | ☐ | ☐ | ☐ | ☐ | Options: Learn more; No database connection or write key is configured.<br>Source: src/components/admin/ui/core.tsx#TestModeNotice |

### Region: Page title and primary action

Names the page in the top bar and offers one primary New project action in the toolbar.
Source: src/components/admin/projects/list/projects-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-01 | Page title | feature | Page title | Shows the Projects title in the top bar through usePageTitle; the toolbar carries the single New project action. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-122 | Projects | heading | Projects | Show the page title in the top bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-123 | New project | button | New project | Open the New project dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |

### Region: Removed: project summary tiles

The four stat tiles are gone; the result count in the list surface header replaces them.
Source: src/components/admin/projects/list/projects-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-02 | Summary tiles (All / Ongoing / Completed / Proposed) | feature | Summary tiles (All / Ongoing / Completed / Proposed) | Four counts used to sit above the list and link to the filtered project list; the v3 rebuild removes every stat tile, so the result count in the list surface header is the only count above the table. | — | ✅ | ✅ | ✅ | ✅ | The v3 art direction forbids stat-tile rows on list pages; the Filter menu still offers the same status choices, and the result count tells the officer how many projects match.<br>Source: app/(admin)/admin/projects/page.tsx |
| P-124 | Removed summary tiles | text | Removed summary tiles | No stat tiles render on the projects list. | — | ☐ | ☐ | ☐ | ☐ | Removed in the v3 rebuild; see the result count element P-134.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |

### Region: Project list

Search, filter, sort, and page the projects; each row links once to its editor.
Source: src/components/admin/projects/list/projects-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-125 | Projects | section | Projects | Group the project list controls and table. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-03 | Search, status filter, sort | feature | Search, status filter, sort | Keep project search, status filtering, sorting, and page number in the page address. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-126 | Project name | input(search) | Project name | Search projects by name or ID. | On screen only | ☐ | ☐ | ☐ | ☐ | Debounced 300 ms; kept in ?q=.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-127 | Status and public-page filters | menu | Status and public-page filters | Filter the list by project status or public-page visibility through the Filter menu. | On screen only | ☐ | ☐ | ☐ | ☐ | Kept in ?status= and ?visibility=. Counts are contextual to the search and the other group.<br>Options: All; Proposed; Ongoing; Completed; Any; Public; Hidden<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-128 | Sort | button | Sort | Sort the list by name, newest, or status through the Sort menu. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Name A–Z; Newest; Status<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-129 | {n} projects | text | {n} projects | Show how many projects match. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-06 | New project | feature | New project | Create a project through the DAL and open its editor. | — | ✅ | ✅ | ✅ | ✅ | The sandbox accepts the generated project form, shows the result toast, redirects to its editor, and keeps the project in the list after reload.<br>Source: app/(admin)/admin/projects/page.tsx |
| P-D1 | New project | dialog | New project | Create a project through the DAL, then open its editor. | — | ☐ | ☐ | ☐ | ☐ | Opened by P-123.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-04 | Project table | feature | Project table | List the projects with name, status, public page, budget used and updated; rows become compact rows on phones. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-140 | Projects | table | Projects | List the projects from the admin reader. | — | ☐ | ☐ | ☐ | ☐ | Desktop columns: Name, Status, Public page, Budget used, Updated. Twenty-five rows per page on desktop, ten on phones. The Card details column is removed; the list DTO carries an optional updated stamp that renders the Updated column.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-141 | Council projects: status, public page, budget used and updated | text | Council projects: status, public page, budget used and updated | Provide the table caption. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-142 | Name | table column | Name | Show the project name with its muted /projects/{slug} address; the whole row opens the editor. | Navigates | ☐ | ☐ | ☐ | ☐ | Route: /admin/projects/{project.slug}/edit. No underlined links sit inside rows.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-143 | Status | table column | Status | Show the project status chip. | — | ☐ | ☐ | ☐ | ☐ | Options: Completed; Ongoing; Proposed<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-144 | Public page | table column | Public page | Show Shown or Hidden exactly as the public site resolves it. | — | ☐ | ☐ | ☐ | ☐ | Options: Shown; Hidden<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-145 | Removed: Card details column | text | Removed: Card details column | The bare Card details column is gone. | — | ☐ | ☐ | ☐ | ☐ | Removed in the v3 rebuild.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-146 | Budget used | table column | Budget used | Show the spent and planned peso amounts, right-aligned, with a thin 4px bar underneath. | — | ☐ | ☐ | ☐ | ☐ | Projects without a planned budget show No budget set.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-05 | One way to edit | feature | One way to edit | Give each row exactly one link to its editor. | — | ✅ | ✅ | ✅ | ✅ | Source: app/(admin)/admin/projects/page.tsx |
| P-147 | Project row | list item template | Project row | Show each project with status, visibility, and budget. | — | ☐ | ☐ | ☐ | ☐ | Current rows: PROJ-2026-001 Project Basa (Completed); PROJ-2026-002 Teaching Laboratory Revitalization (Ongoing); PROJ-2026-003 Peer Mentoring Hub (Proposed); PROJ-2026-004 Learning Access Toolkit (Completed); PROJ-2026-005 Digital Portfolio Lab (Ongoing); PROJ-2026-006 Community Teaching Clinic (Proposed); PROJ-2026-007 Student Accessibility Wayfinding (Completed); PROJ-2026-008 Practice Teaching Exchange (Ongoing).<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-148 | Project pages | section | Project pages | Move between result pages. | On screen only | ☐ | ☐ | ☐ | ☐ | Twenty-five rows per page on desktop, ten on phones; page number kept in ?page= and paged with push.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-149 | No projects yet | empty state | No projects yet | Explain there are no projects; use the toolbar New project action to add one. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-150 | No projects match | empty state | No projects match | Offer to clear the search and filters. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/projects-explorer.tsx |
| P-151 | Removed: helper footer | text | Removed: helper footer | The Open-a-project helper sentence is gone. | — | ☐ | ☐ | ☐ | ☐ | Removed in the v3 rebuild.<br>Source: src/components/admin/projects/list/projects-explorer.tsx |

#### Dialog: New project

Create a project through the DAL, then open its editor. (opened by `P-123`).
Source: src/components/admin/projects/list/new-project-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: IDs are generated by the DAL and never typed. The dialog stays mounted closed so its native modal opens reliably in React Strict Mode. Closing remounts the form to clear draft and server errors. If a name has no ASCII slug-safe characters, submission opens a custom web address field. Escape and backdrop dismissal are ignored while the create action is pending. A valid sandbox submission shows the create result toast, opens the new project's editor, and persists in the sandbox store after reload.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-130 | Project name | input(text) | Project name | Enter the project name shown on the Student Portal. | Saves to site | ☐ | ☐ | ☐ | ☐ | Required, 3–120 characters.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-131 | Web address: /projects/{auto-slug} | text | Web address: /projects/{auto-slug} | Preview the address generated from the name. | — | ☐ | ☐ | ☐ | ☐ | If no lowercase letters or numbers remain in the generated address, form validation reveals the custom address field.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-132 | Change | button | Change | Reveal the editable web address field. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-133 | Web address | input(text) | Web address | Enter a custom address with lowercase letters, numbers, and hyphens. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-134 | Status | radio group | Status | Choose the project status. | Saves to site | ☐ | ☐ | ☐ | ☐ | Options: Completed; Ongoing; Proposed<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-135 | Summary | textarea | Summary | Enter one or two sentences for the project card. | Saves to site | ☐ | ☐ | ☐ | ☐ | 280 characters max with a counter.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-136 | Draft by default | text | Draft by default | New projects start as drafts. Review and publish the saved version from the editor. | — | ☐ | ☐ | ☐ | ☐ | Creation sends published=false.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-137 | Cancel | button | Cancel | Close the dialog without saving. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-138 | Create project | button | Create project | Submit the new project. | Saves to site | ☐ | ☐ | ☐ | ☐ | Keeps its accessible name while showing loading; it cannot double-submit. The dialog remains open until the result arrives.<br>Source: src/components/admin/projects/list/new-project-dialog.tsx |
| P-139 | Error summary | error message | Error summary | List validation problems and move focus to the summary. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/list/new-project-dialog.tsx |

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
| P-158 | More navigation | button | More navigation | Open the Admin navigation dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-D3 | Admin navigation | dialog | Admin navigation | Show admin links omitted from the mobile navigation bar. | — | ☐ | ☐ | ☐ | ☐ | Opened by P-120.<br>Source: src/components/ui/responsive-dialog.tsx |
| P-D4 | Council account | dialog | Council account | Show the signed-in account and its actions. | — | ☐ | ☐ | ☐ | ☐ | Opened by P-119.<br>Source: src/components/ui/responsive-dialog.tsx |

#### Dialog: Admin navigation

Show admin links omitted from the mobile navigation bar. (opened by `P-120`).
Source: src/components/ui/responsive-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The top-bar button and mobile More button open the same dialog. Close label: Close menu.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-159 | Overview | heading | Overview | Group the remaining overview link. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-160 | Messages | link | Messages | Open Messages. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-161 | Manage | heading | Manage | Group the remaining management link. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-162 | Meetings | link | Meetings | Open Meetings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-163 | Setup | heading | Setup | Group the setup links. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-164 | Officers | link | Officers | Open Officers. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-165 | Settings | link | Settings | Open Settings. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-166 | View public site ↗ | link | View public site ↗ | Open the public site. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-167 | Sign out | button | Sign out | Sign out of the Council account and open /access. | Navigates | ☐ | ☐ | ☐ | ☐ | The form calls the logout server action, which revokes the session and redirects to /access.<br>Source: src/components/admin/admin-shell.tsx |
| P-168 | Close menu | button | Close menu | Close the Admin navigation dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/ui/responsive-dialog.tsx |

#### Dialog: Council account

Show the signed-in account and its actions. (opened by `P-119`).
Source: src/components/ui/responsive-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Close label: Close account menu.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-169 | Signed in as {identity} | text | Signed in as {identity} | Show the current account identity. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-170 | View public site ↗ | link | View public site ↗ | Open the public site. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/admin-shell.tsx |
| P-171 | Sign out | button | Sign out | Sign out of the Council account and open /access. | Navigates | ☐ | ☐ | ☐ | ☐ | The form calls the logout server action, which revokes the session and redirects to /access.<br>Source: src/components/admin/admin-shell.tsx |
| P-172 | Close account menu | button | Close account menu | Close the Council account dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/ui/responsive-dialog.tsx |

### Region: Loading and error states

Show a skeleton while the council workspace is loading and an error message if the page fails.
Source: app/(admin)/admin/loading.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P-173 | Loading council workspace | loading state | Loading council workspace | Council workspace is loading. | — | ☐ | ☐ | ☐ | ☐ | The skeleton has a heading, three summary cards, one panel, and screen-reader status text.<br>Source: app/(admin)/admin/loading.tsx |
| P-174 | This page couldn’t load | error message | This page couldn’t load | Your work elsewhere in the council workspace is unaffected. You can retry or go back to the dashboard. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-175 | Try again | button | Try again | Retry loading the page. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-176 | Back to dashboard | link | Back to dashboard | Open the Dashboard. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-177 | Support code: {digest} | text | Support code: {digest} | Show the error digest when one is available. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| P-178 | Projects could not load | error message | Projects could not load | When the projects reader fails, ProjectsLoadError renders the shared LoadError state with a Retry that refreshes the route; the top-bar title still reads Projects (Project in the editor). | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/projects-load-error.tsx |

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

Notes: The route reads the project, project list, officers, expenses, and records before rendering the editor.<br>Historical G2 crawl: Project Basa showed 540 visible main words at 390x844 with no horizontal overflow; at 768x1024 and 1440x900 its scroll width was 1487px and overflowed. Captures reported console errors; runtime was not rechecked for this package.<br>During current EDIT verification, the 3002 sandbox route loaded the editor and /access returned 200. Browser captures at 320, 390, 768, 1024 and 1440 reported document width equal to the viewport; the page was not checked against the owner server.

Elements listed: 145 (2 dialogs)

### Region: Project heading and section navigation

Names the project, provides route actions, and links to each editor section.
Source: src/components/admin/projects/project-editor-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-101 | Project name | heading | Project name | Shows the current project name in the top bar with a Projects parent breadcrumb, set through usePageTitle; no second title renders in the page body. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-102 | View public page | link | View public page | Opens the public route in a new tab from the shared project and event toolbar, alongside publication status and History. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/editor-toolbar.tsx |
| E-103 | Editor route | section | Editor route | Loads the project and its pickers on the server. The editor sends the rendered version with changes and deletion requests. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/projects/[slug]/edit/page.tsx |
| E-104 | Project history | button | Project history | Opens the project change history with reasons. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-105 | Editor section | section | Editor section | Wraps one editor section with its heading and the in-page link target that the section rail and the tour jump to. | On screen only | ☐ | ☐ | ☐ | ☐ | Every section renders through this component, so its heading level and help tip stay identical.<br>Source: src/components/admin/projects/editor/section.tsx |
| E-106 | Correct… | button | Correct… | Opens the correction workflow for authorized edits to public projects. | On screen only | ☐ | ☐ | ☐ | ☐ | The action is visible in the editor toolbar when corrections are allowed.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-107 | Delete or Request deletion | button | Delete or Request deletion | A super admin who confirms the exact name and gives a reason moves the project to Trash for 7 days. Officers with Projects access can request deletion. | Saves to site | ☐ | ☐ | ☐ | ☐ | Deletion keeps a one-line audit note and retains linked expenses.<br>Source: src/components/admin/ui/permanent-delete-button.tsx |
| E-108 | Edit sections navigation | list | Edit sections navigation | Lists in-page links for all nine editor sections. | — | ☐ | ☐ | ☐ | ☐ | Rendered in a navigation landmark labelled Edit sections.<br>Source: src/components/admin/projects/editor/section-nav.tsx |
| E-109 | Basics | link | Basics | Moves to the Basics section and becomes the current link while that section is in view. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-110 | Who can see it | link | Who can see it | Moves to the visibility section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-111 | UN Sustainable Development Goals (SDGs) | link | UN Sustainable Development Goals (SDGs) | Moves to the UN Sustainable Development Goals (SDGs) section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-112 | Objectives | link | Objectives | Moves to the objectives section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-113 | Timeline | link | Timeline | Moves to the timeline section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-114 | Budget | link | Budget | Moves to the budget section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-115 | Photos | link | Photos | Moves to the photos section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-116 | Documents | link | Documents | Moves to the documents section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
| E-117 | Public page sections | link | Public page sections | Moves to the public-page-sections visibility section. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/section-nav.tsx |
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
| E-121 | Change / Close | button | Change / Close | Toggles the project web-address field between read-only and editable modes. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/basics-section.tsx |
| E-122 | Status | radio group | Status | Chooses the project's status. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Proposed; Ongoing; Completed<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-123 | Responsible committee | select | Responsible committee | Chooses a committee value supplied from officer committees and existing project owners. | On screen only | ☐ | ☐ | ☐ | ☐ | Additional option labels are populated at runtime by the route from committeesFrom(...); their current data values are not fixed in this module.<br>Options: Choose a committee<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-124 | Card summary | textarea | Card summary | Edits the short summary used on the project card. | On screen only | ☐ | ☐ | ☐ | ☐ | Maximum 280 characters; three rows.<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-125 | Full description | textarea | Full description | Edits the project's full description. | On screen only | ☐ | ☐ | ☐ | ☐ | Maximum 4,000 characters; seven rows.<br>Source: src/components/admin/projects/editor/basics-section.tsx |
| E-126 | Project name validation | error message | Project name validation | When invalid, says the name must be 3 to 120 characters. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-127 | Web address validation | error message | Web address validation | When an edited address is invalid, requires lowercase letters, numbers, and single hyphens, up to 60 characters. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-128 | Status validation | error message | Status validation | When the submitted status is not one of the three choices, asks the officer to choose Proposed, Ongoing, or Completed. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-129 | Committee validation | error message | Committee validation | When the committee exceeds 120 characters, shows a length error. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-130 | Card summary validation | error message | Card summary validation | When the summary exceeds 280 characters, shows a length error. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-131 | Full description validation | error message | Full description validation | When the description exceeds 4,000 characters, shows a length error. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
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
| E-140 | Reason for hiding public details | textarea | Reason for hiding public details | Appears when hiding the public page or card details; requires 10 to 500 characters and is saved with the visibility change. | Saves to site | ☐ | ☐ | ☐ | ☐ | The reason travels with the visibility write; the store refuses to hide a public page without one.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-141 | Public page hidden history | text | Public page hidden history | Shows Public page hidden with the saved reason in the project history after hiding. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/history.ts |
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

Selects UN Sustainable Development Goals (SDGs) and stages custom tags.
Source: src/components/admin/projects/editor/sdg-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-142 | UN Sustainable Development Goals (SDGs) | heading | UN Sustainable Development Goals (SDGs) | Labels the goal picker. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-143 | Pick up to 5 goals this project supports. | text | Pick up to 5 goals this project supports. | Explains the goal selection limit. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-144 | UN Sustainable Development Goals (SDGs) | checkbox | UN Sustainable Development Goals (SDGs) | Shows a checkbox grid; an officer may select up to five of the listed goals. | On screen only | ☐ | ☐ | ☐ | ☐ | The source offers 17 of the 17 UN Sustainable Development Goals; this control is a checkbox grid, not a select. Each label shows its goal number and short name; goal names and numbers come from src/components/admin/projects/sdgs.ts.<br>Options: 1 No Poverty; 2 Zero Hunger; 3 Good Health and Well-Being; 4 Quality Education; 5 Gender Equality; 6 Clean Water and Sanitation; 7 Affordable and Clean Energy; 8 Decent Work and Economic Growth; 9 Industry, Innovation and Infrastructure; 10 Reduced Inequalities; 11 Sustainable Cities and Communities; 12 Responsible Consumption and Production; 13 Climate Action; 14 Life Below Water; 15 Life on Land; 16 Peace, Justice and Strong Institutions; 17 Partnerships for the Goals<br>Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-145 | Selected goal count | text | Selected goal count | Shows the current number selected out of five. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-146 | SDG selection limit | error message | SDG selection limit | When a sixth goal is selected, says "You can pick up to 5 goals." | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-147 | Custom tags | input(text) | Custom tags | Stages a tag locally; Enter adds it when it is non-empty, no longer than 24 characters, unique, and below the eight-tag limit. | On screen only | ☐ | ☐ | ☐ | ☐ | Hint: Press Enter to add a tag. Use up to 8 tags, 24 characters each.<br>Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-148 | Tag length validation | error message | Tag length validation | When a tag is longer than 24 characters, asks the officer to shorten it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-149 | Tag count validation | error message | Tag count validation | When eight tags already exist, says no more than eight can be added. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-150 | Duplicate tag validation | error message | Duplicate tag validation | When a case-insensitive duplicate is added, says that the tag is already added. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-151 | Added tags | list | Added tags | Lists tags currently staged in the editor; the list is absent when empty. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-152 | Added tag template | list item template | Added tag template | Shows one staged tag with a remove button. | On screen only | ☐ | ☐ | ☐ | ☐ | Renders once per staged tag, up to 8.<br>Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-153 | Remove tag | icon button | Remove tag | Removes the named tag from local editor state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/sdg-section.tsx |
| E-06 | UN Sustainable Development Goals and custom tags | feature | UN Sustainable Development Goals and custom tags | Offers all 17 official numbered goal names, blocks a sixth selection, and lets officers stage up to eight removable tags. | — | ✅ | ⚠️ | ⚠️ | ☐ | The grid uses official UN colors and short names and changes from two columns below 768px, to three columns at 768–1023px, to four columns at 1024px and wider. Browser interaction verified all 17 labels, a five-goal cap, the inline limit message and tag removal. The current DAL does not persist custom tags; the form warns that tags cannot yet be saved.<br>Source: src/components/admin/projects/project-editor-client.tsx |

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

Edits project start and end dates, milestones, and progress.
Source: src/components/admin/projects/editor/timeline-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-164 | Timeline | heading | Timeline | Labels the schedule section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-165 | Start date | input(date) | Start date | Edits the project start date. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-166 | End date | input(date) | End date | Edits the project end date. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-167 | Start date validation | error message | Start date validation | When a non-empty start date is not a real calendar date, says to use a valid date. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-168 | End date validation | error message | End date validation | When the end date is invalid or earlier than the start date, shows the corresponding date error. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-169 | Milestones | heading | Milestones | Subheading that introduces the ordered milestone list. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-170 | No milestones yet. | empty state | No milestones yet. | Shows when no milestones are staged. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-171 | Project milestones | list | Project milestones | Lists milestone label and date pairs. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-172 | Milestone row template | list item template | Milestone row template | Shows a milestone name, date, and remove button; date blur sorts milestones by date. | On screen only | ☐ | ☐ | ☐ | ☐ | Renders once per milestone, up to 20.<br>Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-173 | Milestone | input(text) | Milestone | Edits a milestone label, up to 120 characters. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-174 | Milestone date | input(date) | Milestone date | Edits a milestone date. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-175 | Remove milestone | icon button | Remove milestone | Removes that milestone from local editor state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-176 | Add milestone | button | Add milestone | Adds a blank milestone while fewer than 20 milestones exist. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-177 | Milestone validation | error message | Milestone validation | For each milestone row, requires a 3 to 120 character label and valid calendar date; a newly added blank row must be completed or removed. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-178 | Progress | heading | Progress | Subheading that introduces the percent-complete control. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-179 | Progress | input(number) | Progress | Edits a whole-number progress value from 0 to 100. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-180 | Progress preview | image | Progress preview | Shows a visual bar for the entered percentage or an empty bar when no progress is entered. | — | ☐ | ☐ | ☐ | ☐ | Accessible label says No progress entered or Progress <number> percent.<br>Source: src/components/admin/projects/editor/timeline-section.tsx |
| E-181 | Progress validation | error message | Progress validation | When entered progress is not a whole number from 0 to 100, shows a validation message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-08 | Timeline, milestones and progress | feature | Timeline, milestones and progress | Edits dates, auto-sorts up to 20 milestones by date on blur, and previews a whole-number progress value from 0 to 100. | — | ✅ | ⚠️ | ⚠️ | ☐ | End date must be on or after start date; browser validation linked and focused End date. Progress is editor-only because the current DAL has no progress field; the form warns that this change cannot be saved.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Budget

Edits the planned budget and links expense receipts to track spending.
Source: src/components/admin/projects/editor/budget-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-182 | Budget | heading | Budget | Labels the budget section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-183 | Planned budget | input(number) | Planned budget | Edits the planned amount in Philippine pesos. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-184 | Spent so far | input(number) | Spent so far | Shows the sum of linked receipts and allows manual entry when no receipts are linked. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-185 | Budget amount validation | error message | Budget amount validation | When either amount is not a non-negative safe cent value at or below ₱100,000,000.00, shows a validation message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-186 | Budget usage summary | text | Budget usage summary | Shows the amount spent compared with the planned budget, or says no planned budget is set. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-187 | Budget usage preview | image | Budget usage preview | Shows the budget percentage bar and an over-budget label, or says no planned budget is set. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/budget-section.tsx |
| E-188 | Linked receipts | checkbox | Linked receipts | Searches the term’s expense ledger, selects up to 50 receipts, and removes selections from their chips. | On screen only | ☐ | ☐ | ☐ | ☐ | Each ledger option shows the receipt number, description and amount.<br>Source: src/components/admin/projects/editor/budget-section.tsx |
| E-09 | Budget | feature | Budget | Edits the planned budget, shows a usage line and bar, and links expense receipts. | Saves to site | ✅ | ⚠️ | ⚠️ | ☐ | Removing the last linked receipt resets spending to ₱0.00. Blank previously-set manual amounts must be explicitly changed to ₱0.00.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Photos

Shows the cover photo, stages a replacement filename, and edits local evidence-photo captions.
Source: src/components/admin/projects/editor/photos-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-189 | Photos | heading | Photos | Labels the photos section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-190 | Cover | heading | Cover | Subheading that introduces the cover preview and replacement control. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-191 | Cover photo | image | Cover photo | Displays the project cover image with project-specific alternative text. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-192 | No cover photo found | empty state | No cover photo found | When the cover image fails to load, shows a fallback naming the project and says no cover photo yet. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-193 | Replace cover (upload coming soon) | input(file) | Replace cover (upload coming soon) | Selects one image and keeps its filename in local state; it does not upload the file. | On screen only | ☐ | ☐ | ☐ | ☐ | accept=image/*; maxBytes=10,000,000.<br>Source: src/components/admin/projects/editor/photos-section.tsx |
| E-194 | Cover file error | error message | Cover file error | Shows the file-field error when the selected cover file is invalid. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-195 | Evidence gallery | heading | Evidence gallery | Subheading that introduces staged evidence photos and their captions. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-196 | No evidence photos yet. | empty state | No evidence photos yet. | Shows when the project has no evidence-photo rows. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-197 | Evidence photos | list | Evidence photos | Shows the project's evidence-photo cards when any exist. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-198 | Evidence photo template | list item template | Evidence photo template | Shows one preview, caption field, and remove control. | On screen only | ☐ | ☐ | ☐ | ☐ | Renders once per evidence photo; there is no source-level maximum row count.<br>Source: src/components/admin/projects/editor/photos-section.tsx |
| E-199 | Evidence photo preview | image | Evidence photo preview | Shows an image with its caption as alternative text when the source path is supported; otherwise shows an empty thumbnail placeholder. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-200 | Caption for photo | input(text) | Caption for photo | Edits one evidence photo caption, up to 80 characters. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-201 | Remove photo | icon button | Remove photo | Removes the evidence photo from local editor state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-202 | Attach file (upload coming soon) | input(file) | Attach file (upload coming soon) | Selects multiple images and stores their filenames in local state; it does not upload files. | On screen only | ☐ | ☐ | ☐ | ☐ | accept=image/*; each file limit is 10,000,000 bytes.<br>Source: src/components/admin/projects/editor/photos-section.tsx |
| E-203 | Evidence file error | error message | Evidence file error | Shows the file-field error for an invalid selected evidence file. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/photos-section.tsx |
| E-204 | Photo caption validation | error message | Photo caption validation | When a caption exceeds 80 characters, shows a length error. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-helpers.ts |
| E-05 | Cover photo | feature | Cover photo | Displays the current project cover image or a neutral fallback and accepts one replacement filename for a later upload. | On screen only | ✅ | ⚠️ | ⚠️ | ☐ | The browser scrolled to Photos and confirmed the project cover image loaded. The FileField accepts a filename only; it does not upload the image.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-10 | Evidence photos | feature | Evidence photos | Shows project photo paths as thumbnails, resolves caption-only fixture entries to the public project's matching image assets, uses a neutral placeholder when an image is missing, and stages caption edits and file selections. | On screen only | ✅ | ⚠️ | ⚠️ | ☐ | Browser review confirmed six real Project Basa thumbnails loaded from the matching image paths. Provided image paths are used directly; caption-only fixture photos follow the public page's naming rules while the data model lacks photo paths. Photo captions and chosen files are not persisted by the current DAL.<br>Source: src/components/admin/projects/project-editor-client.tsx |

### Region: Documents

Manages uploaded documents and shows existing linked council records.
Source: src/components/admin/projects/editor/documents-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-205 | Documents | heading | Documents | Labels the documents section inside the single editor surface. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/documents-section.tsx |
| E-206 | No documents yet. | empty state | No documents yet. | Shows when there are no uploads or linked records. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/document-list.tsx |
| E-207 | Linked records | list | Linked records | Lists existing council records with their type and date. Council admins can open a matching entry in Records. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/document-list.tsx |
| E-208 | Uploaded files | list | Uploaded files | Lists uploaded files, their visibility switches, and download and deletion actions. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/document-list.tsx |
| E-11 | Documents | feature | Documents | Uploads multiple files and saves each file's public switch immediately. The same list supports term finances and meetings. | Saves to site | ☐ | ☐ | ☐ | ☐ | Uploads start private. Visitors can download a file when the file, project and Documents section are public. Existing linked council records are listed separately.<br>Delete moves the uploaded file and its row to Trash for 7 days.<br>Source: src/components/admin/shared/document-list.tsx |

### Region: Public page sections

Controls which content sections appear on the project's public page.
Source: src/components/admin/projects/editor/visibility-sections.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-209 | Public page sections | heading | Public page sections | Labels the list of public-content visibility switches. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-210 | Rationale and objectives | switch | Rationale and objectives | Controls whether the public project page shows the Rationale and Objectives chapters. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-211 | Results | switch | Results | Controls whether the public project page shows status notes, progress and reported results. When off, the Status chapter still shows the project status and owner. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-212 | Evidence | switch | Evidence | Controls whether evidence photos appear on the public project page. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
| E-213 | Documents | switch | Documents | Controls whether linked council records appear on the public project page. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/editor/visibility-sections.tsx |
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
| E-217 | Unsupported changes notice | notice | Unsupported changes notice | When only unsupported data changed, says that tags, progress, photo edits, linked records, or selected files cannot yet be saved while other project details can still be saved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-218 | One editor surface | text | One editor surface | All nine sections render inside a single Surface separated by dividers; no section renders its own card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-219 | Unsaved changes | text | Unsaved changes | Appears while the form differs from its saved baseline. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-220 | Discard | button | Discard | When clean, resets to the saved baseline; when dirty, opens a confirmation dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-D1 | Discard your changes? | dialog | Discard your changes? | Asks whether to keep editing or discard changes; the dialog says the changes will be lost. | — | ☐ | ☐ | ☐ | ☐ | Opened by E-220.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-224 | Save changes | button | Save changes | Submits supported project fields through the updateProjectAction server action and saves visibility switches through the admin projects API when changed. | Saves to site | ☐ | ☐ | ☐ | ☐ | Disabled when no supported field is dirty or field errors exist; shows a loading state while the action is pending.<br>Source: src/components/admin/projects/project-editor-client.tsx |
| E-225 | Saving project changes | loading state | Saving project changes | Shows the save button's loading indicator and marks the editor fieldset disabled while the action is pending. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-226 | Save failure toast | error message | Save failure toast | On an unsuccessful server-action result, announces that changes could not be saved and includes the server message. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-227 | Visibility save failure | error message | Visibility save failure | If project details save but the visibility request fails or returns an unconfirmed body, says visibility could not be saved and asks the officer to retry. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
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
| E-221 | Choose Stay to keep editing, or Discard to close this form. | text | Choose Stay to keep editing, or Discard to close this form. | Explains the confirmation choices. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
| E-222 | Stay | button | Stay | Closes the dialog and keeps the current draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/projects/project-editor-client.tsx |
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

Notes: The events list fills the shared viewport frame and scrolls internally on desktop and phone. Short viewports permit page scrolling while retaining at least 240 px of rows. Tablet table spacing keeps the Status column in view beside the collapsed sidebar. Event editors keep normal page scrolling.<br>New events start as drafts. Public readers see only published events in published or archived terms.<br>Every update, publication change and deletion sends the version loaded by the authorized reader.<br>Published event edits require corrections mode and a recorded reason. A super admin who confirms the exact title and gives a reason moves the event to Trash for 7 days. Officers with Events access can request deletion.<br>Events support 0–12 ordered photographs; a non-empty gallery has exactly one cover and every image needs alt text.<br>Image selection uploads JPG, PNG or WebP files up to 200 KiB through the Events-authorized media endpoint. Uploaded media is public immediately; saving the event separately attaches it. Existing HTTPS and local image references remain readable.

Elements listed: 21 (1 dialogs)

### Region: Toolbar and list

Searches, filters, sorts and pages events with URL state.
Source: src/components/admin/events/events-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EVT-101 | Add event | button | Add event | Opens the event editor with an empty draft. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-explorer.tsx |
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
| EVT-109 | Save draft | button | Save draft | Creates a validated draft event with its entire story and image list. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-110 | Save changes | button | Save changes | Saves with the rendered version. Refused saves preserve the draft and offer Reload. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-111 | Add image | button | Add image | Adds an image slot with a file picker, required alt text, optional caption, ordering and one cover. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-112 | PublicImageUpload | feature | PublicImageUpload | Uploads public event images with progress, cancel and retry; retains the previous image on failure and blocks record saves while uploading. | Saves to site | ☐ | ☐ | ☐ | ☐ | Upload and event save are separate. Removing a draft image does not delete its uploaded object. Never use this public uploader for student proofs or excuses. Production bucket provisioning is a separate integration gate.<br>Source: src/components/admin/public-image-upload.tsx |
| EVT-113 | Publish event | button | Publish event | Makes the event public when its term is published or archived. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-114 | History | button | History | Loads critical changes, reasons and actor names with paged older events. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |
| EVT-D1 | Confirm event deletion | dialog | Confirm event deletion | Collects the exact title and deletion reason. The outcome depends on the signed-in role. | — | ☐ | ☐ | ☐ | ☐ | Opened by EVT-116.<br>Source: src/components/admin/events/event-editor-client.tsx |
| EVT-116 | Delete or Request deletion | button | Delete or Request deletion | Opens the event deletion confirmation for the signed-in role. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |

#### Dialog: Confirm event deletion

Collects the exact title and deletion reason. The outcome depends on the signed-in role. (opened by `EVT-116`).
Source: src/components/admin/events/event-editor-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EVT-115 | Delete permanently or Submit deletion request | button | Delete permanently or Submit deletion request | Moves the event to Trash for 7 days for a super admin or queues an officer request for review. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-client.tsx |

### Region: Routes and recovery

Checks Events section access before loading scoped data.
Source:
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EVT-117 | EventRecoveryState | feature | EventRecoveryState | For an unconfirmed creation, keeps the attempted title, address and term so the officer can check the Events list before retrying. An uncertain update or publication calls for a reload. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/event-editor-helpers.ts |
| EVT-118 | Events page | feature | Events page | Loads the council-scoped event list. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/events/page.tsx |
| EVT-119 | New event page | feature | New event page | Loads authorized terms for a new draft. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/events/new/page.tsx |
| EVT-120 | Edit event page | feature | Edit event page | Loads the event version before rendering the editor. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/events/[id]/edit/page.tsx |
| EVT-121 | Events unavailable | error message | Events unavailable | Shows the shared load error and Retry when data cannot load. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/events/events-load-error.tsx |

## 7. ATT Event attendance (`/admin/event-attendance`)

Purpose: Run student event check-ins and review attendance privately.

Source: app/(admin)/admin/event-attendance/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Uses the independent Event attendance permission; officer meeting attendance stays separate.<br>Open registrations can appear in Student services and associated public event pages. Links stay noindex; draft links return not found.<br>Registration issues a private QR pass, never attendance. Officer scans record attendance.<br>Optional PIN self check-in is lower assurance and off by default.<br>Prepared identities expire 24 hours after the last session; unresolved attempts remain for reconciliation. Sync batches contain at most 50.<br>Rosters, exports and attendance records require administrator access.<br>Required roster filters and approved excuses determine absence reports and configurable fines exports. No payment is collected; migrations remain unapplied.

Elements listed: 23 (0 dialogs)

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
| ATT-104 | Save event | button | Save event | Creates or saves a versioned event configuration. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-105 | Display PIN | button | Display PIN | Shows the current session PIN in a projector-friendly view. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-106 | Open officer scanner | link | Open officer scanner | Opens the dedicated camera scanner and typed exception desk. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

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
| ATT-109 | Manual correction | button | Manual correction | Adds or removes attendance with an audited reason. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-attendance-admin.tsx |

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
| ATT-115 | Start camera | button | Start camera | Starts one rear camera and shows identity and immediate attendance with ten-second undo. The active phone preview leaves room for the result card below the scanner controls. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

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
| ATT-118 | Save policy | button | Save policy | Saves required-roster filters, policy authority, deadline, attachment retention and fine amounts in integer centavos. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/required-attendees.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-119 | Approve excuse | button | Approve excuse | Audits excuse and one-time appeal decisions; rejections need a reason; warns when the original decider resolves the appeal. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/excuse-detail.tsx |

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
| ATT-122 | Remove expired files | button | Remove expired files | Removes excuse attachments past the retention period; decisions and history stay. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/attendance-upgrade.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ATT-123 | Captured locally. | notice | Captured locally. | Distinguishes a local scan capture from pending and reconciliation totals; it does not promise a later upload. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/event-attendance/event-scanner.tsx |

## 8. CLR Clearance (`/admin/clearance`)

Purpose: Prepare an officer workspace to review one student's requirements and sign-off before moving to the next.

Source: app/(admin)/admin/clearance/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Hosted primary administrators see a term setup overview when setup is enabled. Accounts with the Clearance section go directly to the desk, or to setup when it is available. The Signing desk card offers Open signing desk when the desk release is enabled. Durable primary administrators and accounts with the Clearance section derive clearance access without separate clearance access grants. Environment-only super administrators cannot open operational Clearance; the page explains that a hosted officer or primary administrator account is required. At term rollover, remove the Clearance section from departing officers' accounts in Settings Officer accounts so their desk, sign-off and setup access ends with their term.<br>The gated officer application composes session-scoped permissions, authoritative source mapping, durable command admission and read-only recovery. One internal "FTE SSC" sign-off replaces per-office sign-offs for new templates; legacy stored signoff lists and digests are unchanged, every legacy role remains signable, and the recorded signer name and time appear in the desk and print view. An officer can revoke their own recorded sign-off with a reason and confirmation. Only durable primary administrators can override a requirement, revoke another officer's recorded sign-off, verify off-system or resolve an abandoned request; regular Clearance officers sign off and revoke only their own recorded sign-off, and historical clearance grant rows are deactivated. Provider provisioning, migrations and actual database/browser acceptance remain release gates.<br>For terms under the owner-controlled all-payables policy, every applicable payable must be satisfied; manual verification and waivers cannot substitute for payments. Payment eligibility never signs automatically.<br>Uncertain saves retain the original request and stay locked until read-only recovery confirms it committed and a fresh authorized projection is loaded. Missing or unknown receipts do not authorize retry.<br>Source/DOM tests are not desktop/mobile visual acceptance. Real browser validation remains outstanding.

Elements listed: 16 (0 dialogs)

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
| CLR-111 | Find student | input(search) | Find student | Filters the supplied authorized roster by ID, name or program without joining identities. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-112 | Sign off | button | Sign off | Records the internal clearance sign-off for the selected student after identity and requirement review. The signer's name is stored immutably with the sign-off; legacy sign-offs without a stored name display as Clearance officer. Legacy templates with multiple roles render one button per pending role and every role remains signable. Outstanding or uncertain evidence prevents signing; an unknown result must be checked before another action. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-113 | ClearanceRecoveryDesk | feature | ClearanceRecoveryDesk | Checks original request status before enabling each case and isolates account/session scope. Unknown outcomes do not authorize replay. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-recovery-desk.tsx |
| CLR-114 | Verify off-system | button | Verify off-system | Available only to durable primary administrators where policy allows it. Requires evidence, reason and identity confirmation; cannot replace payment under the all-payables policy. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-115 | Revoke sign-off | button | Revoke sign-off | Lets an officer revoke their own recorded sign-off with a reason and explicit confirmation. Only durable primary administrators can revoke another person's signature; a regular Clearance officer revokes only their own recorded sign-off. Revokes only the selected student's recorded sign-off; unknown outcomes remain locked for original-request recovery. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-workspace.tsx |
| CLR-116 | clearance-desk | feature | clearance-desk | Separates the clearance queue and detail surfaces with a 16px gap. Both columns can shrink and use the shared light and dark workspace colors. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-clearance.css |

## 9. CLS Clearance operator setup (`/admin/clearance/setup`)

Purpose: Prepare approved policy against the verified student roster, then initialize empty clearance cases through a separately authorized operator connection.

Source: app/(admin)/admin/clearance/setup/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Setup has its own deployment-enabled term/template scope, independent of officer desk release. Durable primary administrators and accounts with the Clearance section enter setup with a current operator session and no separate clearance access grant; only durable primary administrators hold override, another officer's revocation, manual verification and request resolution, and historical grant rows are deactivated. Environment-only super administrators cannot enter operational setup; the page explains that a hosted officer or primary administrator account is required. Student roster administration uses the Settings Student roster tab or the standalone operator route and keeps its explicit import confirmation.<br>ClearanceOperatorPage computes deskAvailable from isSuperAdmin or hasClearanceOfficerAccess() and passes it to ClearanceOperatorSetup. It gates the /admin/clearance parent breadcrumb and the "Open the signing desk" link to /admin/clearance?view=desk after records are ready.<br>POST /api/admin/clearance/setup rejects all retired *_roster actions (preview_roster, stage_roster, inspect_roster, confirm_roster) with HTTP 400, executes bootstrap and reload inside a single PostgreSQL operator transaction via readSetupBootstrap() (reading clearance_operator_context and clearance_configuration_lock together), exposes only non-PII rosterSummary (revision, verifiedStudentCount) in OperatorBootstrap so 0-student approval is blocked cleanly without exposing student PII, and exports explicit 405 handlers (GET, HEAD, PUT, PATCH, DELETE, OPTIONS) with operatorResponseHeaders.<br>Officer accounts requires isSuperAdmin. The intro links "Student roster" and step 1 offers "Open student roster" for super administrators and accounts with clearance access. There is no step for assigning signers: enabling the Clearance section gives durable primary administrators and officer accounts the desk, sign-off and setup without extra account approval.<br>Term rollover: after the new term is approved and published, clear the Clearance section for departing officers in Settings Officer accounts so their desk, sign-off and setup access ends with the previous term. Remaining officers keep their section, their own sign-offs stay recorded, and there is still no separate signer assignment step.<br>Work through four steps: verify student IDs in Student roster, save a draft checklist, approve it and make it live, then preview students and create clearance records. Saving a draft restores focus to "Step 2 Build the clearance checklist". "Approve checklist" and "Make checklist live" stay disabled while draft edits are unsaved. New drafts use the single internal "FTE SSC" sign-off; legacy stored signoff lists and digests are unchanged.<br>The owner controls whether a term requires all applicable payables; ordinary template configuration cannot turn that rule off. In that mode unmapped, unsupported or incomplete coverage blocks approval. An empty payable policy is currently unsupported. Attendance, manual requirements and off-system payment substitutions are not allowed.<br>Changes to applicable payable mappings, charges or versions invalidate the old approval for clearance reads and decisions. Review changed payables and approve a new template revision; do not reuse the old approval. Initializing cases does not mark payments paid or record a sign-off.<br>Recovery stores only session-scoped operation handles in the browser, never student payloads. "Check if the last create finished" reconciles the original request without repeating it. When recover_initialization returns "unknown", operators may confirm they checked existing records and use "Clear unfinished request" to clear the stale plan, confirmation, and recovery state. Legacy setup roster handles link to Settings.<br>Synthetic SQL and component tests are not actual desktop/mobile visual acceptance or live production operation.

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
| CLS-103 | ClearanceOperatorSetup | feature | ClearanceOperatorSetup | Guides setup from the verified student roster through checklist review and record creation without overwriting decisions. "Approve checklist" and "Make checklist live" stay disabled while edits are unsaved. Saving restores focus to step 2. The non-PII roster summary blocks approval for an empty roster. "Check if the last create finished" and checkbox-gated "Clear unfinished request" reconcile unresolved initialization. Dirty drafts and uncertain writes prevent conflicting actions. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/operator-setup.tsx |
| CLS-104 | Payment source | select | Payment source | Choose a labeled authoritative source mapped to this term. Selection copies its exact mapping and charge into the draft; it neither approves policy nor verifies a student. Unavailable saved sources stay visible and block saving or approval; changed charges require deliberate review and reselection. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Choose a source for this term; Current term payment sources; Unavailable saved source<br>Source: src/components/admin/clearance/configuration-source-field.tsx |
| CLS-105 | listed term payables | button | listed term payables | The "Use all <count> listed term payables" button replaces draft requirements with one payment requirement per listed term payable. Review the result before saving. This selection cannot override coverage blockers or approve the draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Renders dynamically as "Use all {sourceCatalog.payments.length} listed term payables".<br>Options: Use all <count> listed term payables<br>Source: src/components/admin/clearance/clearance-configuration.tsx |
| CLS-106 | All applicable payables must be paid | notice | All applicable payables must be paid | Shows coverage and approval blockers for owner-controlled all-payables terms. Resolve unmapped or unsupported payables in Payments and review a new revision after catalog changes. Payment satisfaction establishes eligibility, never an automatic sign-off. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/clearance-configuration.tsx |
| CLS-107 | Clearance setup progress | feature | Clearance setup progress | Shows four tracked setup steps: student roster, checklist, approval and publishing, and records. Office assignment is not a step; Settings Officer accounts controls clearance access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/clearance/setup-progress.tsx |
| CLS-108 | Officer accounts | link | Officer accounts | Navigates to the Settings Officer accounts tab (/admin/settings?tab=accounts) for super administrators. Selecting the Clearance section there enables the desk, sign-off and setup without a separate clearance access grant; clear it at term rollover for departing officers. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/settings?tab=accounts<br>Source: app/(admin)/admin/clearance/setup/page.tsx |
| CLS-109 | Open student roster | link | Open student roster | Navigates to /admin/roster for term student verification and import. Access requires a super administrator or an account with clearance access; clearance and primary accounts need no added roster grant. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin/roster<br>Source: src/components/admin/clearance/operator-setup.tsx |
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

Notes: Release-gated and officer-authenticated. The read-only endpoint rechecks case access, configuration, roster, evidence, identity, session and pending-save fencing. It never admits or saves a command.<br>Every copy remains a draft, even when system sign-offs are complete. A draft does not issue clearance. Manual verification does not erase a source balance, and unknown amounts remain Not recorded.<br>The internal sign-off and all requirements are retained; long content can span sheets. Legacy stored signoff lists and digests are unchanged, every legacy role remains signable, and each recorded sign-off shows the signer's name and time. The stored signing name is immutable; legacy sign-offs without a stored name display as Clearance officer. Browser print dialogs, device pagination, printer paper settings and institutional issuance acceptance remain separate release gates.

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

Elements listed: 87 (7 dialogs)

### Region: Public funds

Lets officers with Finances access edit the figures for the current academic term and preview the public Available balance.
Source: src/components/admin/finances/public-funds-panel.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-101 | Edit public funds | button | Edit public funds | Opens the public funds editor. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-102 | Opening funds, Published inflow, and Semestral Budget | text | Opening funds, Published inflow, and Semestral Budget | Enter peso amounts with up to two decimal places. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-103 | Spent mode and public note | text | Spent mode and public note | Automatic adds up published expenses. Manual amount requires a note of up to 200 characters that visitors see next to Spent. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-104 | Available balance preview | text | Available balance preview | Calculates Opening funds plus Published inflow minus Spent and Semestral Budget. A negative preview prevents saving. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |
| F-105 | Save public funds | button | Save public funds | Saves the figures and refreshes the public board. If another officer saved first, reload Finances and review the latest figures. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/public-funds-panel.tsx |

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
| F-108 | Download CSV | button | Download CSV | Downloads finances-expenses.csv for the currently searched, category-filtered, status-filtered, and sorted expenses; paging does not limit the export. | Download | ☐ | ☐ | ☐ | ☐ | Options: receipt; description; category; amount_php; date; status<br>Source: src/components/admin/finances/finances-client.tsx |

### Region: Key figures

Shows balance, spent, and committed as one inline figures line in the list surface header.
Source: src/components/admin/finances/finances-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-03 | Key figures line | feature | Key figures line | Shows balance, spent, and committed inline in the list surface header. | — | ✅ | ✅ | ✅ | ☐ | Values come from adminReader.getFundsSummary. Below 768px the header stacks result text over figures, left-aligned with an 8px gap (fix round 1 phone lock-in, geometry-locked at 390px).<br>Source: src/components/admin/finances/finances-client.tsx |
| F-109 | Balance | text | Balance | Shows summary.availableCents formatted as Philippine pesos; danger tone when negative, with a HelpTip carrying the opening-funds breakdown. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-110 | Spent | text | Spent | Shows summary.spentCents formatted as Philippine pesos, with a HelpTip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-111 | Semestral Budget | text | Semestral Budget | Shows summary.committedCents formatted as Philippine pesos, with a HelpTip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-112 | Opening funds | text | Opening funds | Shown only inside the Balance HelpTip text, never as its own figure. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |

### Region: Expense register

Searches, filters, sorts, pages, and opens expenses from the finance list.
Source: src/components/admin/finances/finances-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-04 | Expense table: search, category filter, sort, pages | feature | Expense table: search, category filter, sort, pages | Lets the officer search, filter, sort, and page through expense transactions. | — | ✅ | ✅ | ✅ | ☐ | Search, filters, sort, page, and receipt are URL-backed; rapid filter changes preserve earlier query values and reload/back restore the selected view. Filter/search/sort commits use replace (two consecutive Backs skip them); only pagination pushes and is step-restorable.<br>Source: src/components/admin/finances/finances-client.tsx |
| F-113 | Expenses | heading | Expenses | Names the expense register card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-114 | readRawMultiParam | feature | readRawMultiParam | Preserves a known filter value containing a comma. Also accepts repeated keys and comma-separated values, dropping duplicates and unknown entries. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-lib.ts |
| F-115 | Search expenses | input(search) | Search expenses | Matches expense description or receipt number case-insensitively after trimming; updates the q URL parameter after a 300 ms debounce. | Navigates | ☐ | ☐ | ☐ | ☐ | Placeholder: Description or receipt.<br>Source: src/components/admin/finances/finances-client.tsx |
| F-116 | Clear search | icon button | Clear search | Appears when search has text and clears the search input. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx |
| F-117 | Filter by status, category, and project | menu | Filter by status, category, and project | Filters the expense rows from one Filter menu: Status radio, Category checkboxes with counts, and Project checkboxes limited to projects that have expenses. | Navigates | ☐ | ☐ | ☐ | ☐ | Unchecked means no constraint. Category counts come from the query- and status-filtered base. Active filters render one short token per value and collapse to N selected past two values, capped with ellipsis (fix round 1).<br>Options: All; Approved (Not public yet); Published; Voided<br>Source: src/components/admin/finances/finances-client.tsx |
| F-118 | Status filter group | menu | Status filter group | Radio group with All, Approved (Not public yet), Published, and Voided; updates the status URL parameter. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: All; Approved (Not public yet); Published; Voided<br>Source: src/components/admin/finances/finances-client.tsx |
| F-119 | Sort | menu | Sort | Orders the filtered expenses via the Sort menu and updates the sort URL parameter. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Newest; Oldest; Amount high–low; Amount low–high<br>Source: src/components/admin/finances/finances-client.tsx |
| F-120 | Expense result count | text | Expense result count | Shows the matching expense count using expense or expenses. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-121 | Filter | button | Filter | Opens the Filter menu as a popover, or as a centered dialog on phones; shows a count badge for active search, status, category, and project filters. | On screen only | ☐ | ☐ | ☐ | ☐ | The FilterMenu presents this control at every width.<br>Source: src/components/admin/ui/toolbar.tsx |
| F-D201 | Filter | dialog | Filter | Shows the status, category, and project groups in a centered dialog on phones; Reset filters restores the defaults. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-121.<br>Source: src/components/admin/ui/toolbar.tsx |
| F-124 | Expenses table and mobile rows | table | Expenses table and mobile rows | Shows 25 rows per page at 768px and above, or ten divided rows on phones. A skeleton holds the list while the viewport is measured; an initial phone page never renders 25 entries. | — | ☐ | ☐ | ☐ | ☐ | Table caption: Expenses. Voided amounts are struck through; status is a StatusChip.<br>The shared list frame gives the expense table or phone list all remaining viewport height below the toolbar and figures. Rows scroll internally, with pagination below them. Short viewports allow page scrolling and preserve at least 240 px of rows.<br>Source: src/components/admin/ui/scroll-table.tsx |
| F-125 | Date | table column | Date | Shows the formatted transaction date as DD Mon YYYY. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-126 | Description | table column | Description | Shows the description with the receipt number muted under it; the row opens the detail dialog. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-127 | Category | table column | Category | Shows the expense category. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-128 | Project | table column | Project | Shows the project linked through its receipt, or a muted em dash when unlinked. Short names fit at 1280px and above; longer names have an ellipsis and title. The tablet table hides this column to keep the other cells readable. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-129 | Amount | table column | Amount | Shows the formatted peso amount right-aligned and tabular, struck through when the row is voided. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-130 | Status | table column | Status | Shows Not yet public, Public, or Voided as a StatusChip. | — | ☐ | ☐ | ☐ | ☐ | Options: Not yet public; Public; Voided<br>Source: src/components/admin/finances/finances-client.tsx |
| F-131 | Mobile expense row template | list item template | Mobile expense row template | Shows the description as primary, receipt, short date, and category as the meta line, and the amount plus status chip stacked trailing. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/scroll-table.tsx |
| F-132 | No results | empty state | No results | When there are no page rows, the scroll table embeds the route empty state inside the stable list region. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/scroll-table.tsx |
| F-133 | No matching expenses | empty state | No matching expenses | Shows when filters match nothing; offers Reset filters. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-134 | No expenses yet. | empty state | No expenses yet. | Shows when no page rows exist and filters are at their defaults; offers Log expense. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-135 | Pagination | button | Pagination | Shows the Showing range with Previous and Next around Page current of count; page navigation pushes a history entry for the page URL parameter. | Navigates | ☐ | ☐ | ☐ | ☐ | Previous and Next are disabled at their respective bounds.<br>Options: Previous; Page {current} of {count}; Next<br>Source: src/components/admin/ui/toolbar.tsx |

#### Dialog: Filter

Shows the status, category, and project groups in a centered dialog on phones; Reset filters restores the defaults. (opened by `F-121`).
Source: src/components/admin/ui/toolbar.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Footer: Reset filters and Close.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-122 | Close dialog | icon button | Close dialog | Closes the filter dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-123 | Reset filters | button | Reset filters | Restores every filter group to its default. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toolbar.tsx |

### Region: Log or edit expense

Collects expense details and invokes create or update server actions when submitted.
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-06 | Log an expense (form + receipt) | feature | Log an expense (form + receipt) | Opens a form that creates or edits expenses; the optional publish choice is applied after creation. | — | ✅ | ✅ | ✅ | ☐ | Create and edit saves show the test-mode result and remain visible after reload; fields and submit lock while a save is pending. Files stay in form state and are not uploaded.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D202 | Log expense or Edit expense | dialog | Log expense or Edit expense | Shows Log expense or Edit expense with its mode-specific description; a new expense can be created, then optionally published. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-107.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D203 | Discard unsaved changes? | dialog | Discard unsaved changes? | Warns before closing a dirty form; Stay keeps values and Discard closes the form and drops them. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-145.<br>Source: src/components/admin/ui/form-actions.tsx |
| F-D207 | Discard unsaved changes? | dialog | Discard unsaved changes? | Warns before Escape, backdrop, or the dialog close control closes a dirty expense form. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-136.<br>Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Log expense or Edit expense

Shows Log expense or Edit expense with its mode-specific description; a new expense can be created, then optionally published. (opened by `F-107`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Log expense description: Add a new council expense to the ledger.<br>Edit expense description: Change the details before it goes public.<br>The dialog footer holds Cancel, the dirty status, and the submit action.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-136 | Close dialog | icon button | Close dialog | Closes a clean expense dialog; when dirty, opens the discard confirmation. Close requests are ignored while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-137 | Expense form error summary | error message | Expense form error summary | When validation or a server action fails, shows the shared There is a problem heading and linked errors, then focuses the first invalid field. | — | ☐ | ☐ | ☐ | ☐ | Client validation: receipt: Use a receipt number like OR-2026-041.; description: Use 3 to 160 characters.; category: Choose a listed expense category.; date: Use a real calendar date.; amount: Enter an amount greater than zero.<br>Server action failures use the message returned by the action.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-138 | Receipt number | input(text) | Receipt number | Required. Defaults to the next OR-YYYY-NNN receipt on creation. Editable before first publication. A duplicate within the term shows a field error. Saving a new number carries forward the project link and audit history. | On screen only | ☐ | ☐ | ☐ | ☐ | Disabled while a save or publish action is pending. If the sequence is exhausted, the creation field starts empty.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-139 | Description | input(text) | Description | Required; accepts at most 160 characters, shows a live character count, and is disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Hint: A short line saying what the money bought.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-140 | Category | select | Category | Required; starts at Choose a category, offers the finance categories, and is disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Required indicator: *.<br>Options: Choose a category; Learning facilities; Student support; Student engagement; Operations; Training; Communications; Student services; Community engagement<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-141 | Date of purchase | input(date) | Date of purchase | Required; defaults to today's date in Asia/Manila, validates an actual ISO calendar date, and is disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Hint: The day the money was spent.<br>Required indicator: *.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-142 | Amount | input(text) | Amount | Required; kit peso field (number input) that rounds entries to whole centavos and reports whole-peso validation through the shared error summary; disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Hint: Type the receipt total in pesos.<br>Required indicator: *.<br>Client validation: Enter an amount greater than zero.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-143 | Publish to the public ledger now | checkbox | Publish to the public ledger now | On new expenses only, stages a local choice to publish after creation; disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Hint: Otherwise the expense stays visible to officers only.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-144 | Unsaved changes status | text | Unsaved changes status | Shows Unsaved changes in the dialog footer while the form is dirty and registers a browser beforeunload warning; browser-controlled prompt text is not specified by the component. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| F-145 | Cancel | button | Cancel | Closes the form when clean; opens the discard confirmation when dirty; is disabled while a save or publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-146 | Save expense or Try publishing again | button | Save expense or Try publishing again | Submits the create/update server action; after a created expense fails optional publishing, offers Try publishing again. Pending submissions disable the button and show a spinner. | Saves to site | ☐ | ☐ | ☐ | ☐ | Rendered in the shared dialog footer, outside the independently scrollable form body; its accessible name remains explicit while loading.<br>Options: Save expense; Try publishing again<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-147 | Expense action pending | loading state | Expense action pending | Disables duplicate form submission while create, update, or optional publish is pending. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Discard unsaved changes?

Warns before closing a dirty form; Stay keeps values and Discard closes the form and drops them. (opened by `F-145`).
Source: src/components/admin/ui/form-actions.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Description: Your changes will be lost if you discard them.<br>Body: Choose Stay to keep editing, or Discard to close this form.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-148 | Close dialog | icon button | Close dialog | Closes the discard warning without confirming discard. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-149 | Stay | button | Stay | Closes the warning and keeps the form values. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| F-150 | Discard | button | Discard | Closes the form and discards unsaved values. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |

#### Dialog: Discard unsaved changes?

Warns before Escape, backdrop, or the dialog close control closes a dirty expense form. (opened by `F-136`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Description: Your changes will be lost if you close this form.<br>Body: Choose Stay to keep editing, or Discard to close this form.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-151 | Close dialog | icon button | Close dialog | Closes the dialog-level discard confirmation and keeps the form open. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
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
| F-D205 | Publish to the public ledger? | dialog | Publish to the public ledger? | Confirms publishing the selected receipt; description says visitors will see it. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-157.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-D206 | Void {receipt}? | dialog | Void {receipt}? | Requires a reason before submitting the void action, using the shared reason dialog. | — | ☐ | ☐ | ☐ | ☐ | Opened by F-158.<br>Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Expense {receipt} or Expense

Opens for a receipt URL parameter that matches an expense; closing removes the receipt parameter. (opened by `F-126`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-154 | Close dialog | icon button | Close dialog | Uses the shared 44 by 44 IconButton to close the detail dialog and remove the receipt URL parameter unless a publish or void action is pending. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-155 | Expense detail fields | list | Expense detail fields | Shows Description, Receipt number, Category, Project (derived from project linked receipts, or an em dash when unlinked), Date of purchase, Amount, Status, and Receipt file; when a file path exists it renders an Open receipt file link in a new tab instead of displaying the raw path; conditionally shows Published on and, for Voided expenses, Void reason and Voided on. | — | ☐ | ☐ | ☐ | ☐ | Receipt file falls back to No file attached; when present, its link stays unadorned until hover, opens in a new tab announced as (opens in new tab) with an external marker, and uses noreferrer; void reason falls back to No reason recorded. Absence strings (unlinked-project em dash, No linked project, No reason recorded) render muted.<br>Options: Description; Receipt number; Category; Project; Date of purchase; Amount; Status; Published on (when present); Receipt file; Void reason (when voided); Voided on (when present)<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-156 | Edit | button | Edit | For an Approved (Not yet public) expense, removes the receipt URL parameter and opens the edit expense dialog using local state. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-157 | Publish to ledger | button | Publish to ledger | For an Approved expense, opens the publish confirmation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-158 | Void… | button | Void… | For an Approved or Published expense, closes the detail dialog and opens the required-reason void dialog (fix round 1: Approved gains the void path; the server allows void from any non-voided status). | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-159 | Public expense editing note | text | Public expense editing note | For a Published expense shows: Public expenses can't be edited. Void it and log a corrected one. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-160 | Voided expense information | text | Voided expense information | Shows the reason and void date when available. To replace a voided expense, log a corrected expense. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Publish to the public ledger?

Confirms publishing the selected receipt; description says visitors will see it. (opened by `F-157`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Dynamic description: Publish {receipt} to the public ledger? Visitors will see it.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-161 | Close dialog | icon button | Close dialog | Closes the publish confirmation unless the publish action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-162 | Cancel | button | Cancel | Closes the publish confirmation without changing the expense; is disabled while publishing is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-163 | Publish | button | Publish | Submits publishExpenseAction; while pending, disables the button and shows a spinner; on success refreshes the route and shows the save toast. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-164 | Publish error summary | error message | Publish error summary | Shows the returned publish action error under There is a problem and focuses the summary. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |

#### Dialog: Void {receipt}?

Requires a reason before submitting the void action, using the shared reason dialog. (opened by `F-158`).
Source: src/components/admin/finances/expense-sheets.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Summary: Voiding removes {receipt} from the public ledger and the balance. Only officers can see the reason. Refused or unconfirmed voids preserve the entered reason and show an inline error with Reload; an uncertain outcome requires checking the expense status before another attempt.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-165 | Close dialog | icon button | Close dialog | Closes the void dialog and clears its reason unless the void action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| F-166 | Reason | textarea | Reason | Requires 10 to 200 trimmed characters. | On screen only | ☐ | ☐ | ☐ | ☐ | Required indicator: *. Client error: Write at least 10 characters.<br>Source: src/components/admin/finances/expense-sheets.tsx |
| F-167 | Void error summary | error message | Void error summary | Shows refused or unconfirmed void details in the error summary and next to the retained reason. Focus returns to the reason field; Reload is offered to check the expense status. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-168 | Cancel | button | Cancel | Closes the void confirmation without voiding the expense; is disabled while voiding is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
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
| F-172 | This page couldn’t load | error message | This page couldn’t load | The admin route error state shows Something went wrong, This page couldn’t load, and Your work elsewhere in the council workspace is unaffected. You can retry or return to the dashboard. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| F-173 | Try again | button | Try again | Calls the error boundary reset function to retry the route. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |
| F-174 | Back to dashboard | link | Back to dashboard | Navigates to /admin from the route error state. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: /admin<br>Source: app/(admin)/admin/error.tsx |
| F-175 | Support code | text | Support code | When an error digest exists, shows Support code: {digest}. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/error.tsx |

### Region: Action feedback

Shows temporary toast results for CSV download and expense mutations.
Source: src/components/admin/ui/toast.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F-176 | Download result | toast | Download result | Shows Downloaded {count} expense or expenses after the CSV download. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/finances-client.tsx |
| F-177 | Save result | toast | Save result | After a successful create, update, publish, void, or correction, shows Expense logged, Expense updated, Expense published, Expense voided, or Correction saved, each with ' in test mode' appended when the server action ran in sandbox mode. Void failures retain the entered reason and surface as inline errors rather than success notifications. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/finances/expense-sheets.tsx |
| F-178 | Dismiss notification | icon button | Dismiss notification | Dismisses the visible toast notification. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toast.tsx |
| F-179 | Notifications region | text | Notifications region | Places visible toasts in the Notifications live region; success uses a status announcement. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toast.tsx |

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
| F-180 | Legacy finance documents | feature | Legacy finance documents | Lists the current term's legacy finance document entries. A council admin who confirms the exact title and gives a reason moves the entry to Trash for 7 days. | Saves to site | ☐ | ☐ | ☐ | ☐ | Deletion also removes project links that identify the same entry. The file URL is unchanged.<br>Source: src/components/admin/shared/legacy-document-list.tsx |

## 13. PAY Payments (`/admin/payments`)

Purpose: Manage council payables, reconcile receipts and record the release of goods.

Source: app/(admin)/admin/payments/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Implementation lane only. No hosted migrations or release approval. Student services links to open collections and payment status; routes stay noindex and outside the sitemap.

Elements listed: 38 (0 dialogs)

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
| PAY-103 | redirect | feature | redirect | Sends the old report address to the Section report tab. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/payments/[id]/report/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-104 | Section report | feature | Section report | Imports expected-payer rosters, exports formula-safe reports and records remittances before closing. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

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
| PAY-107 | Sections | table | Sections | Shows verified, pending and not-yet-paid counts per section, with a roster-based paid share. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/section-report.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-108 | Check list | button | Check list | Previews a pasted or uploaded roster before it replaces the expected payers. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/roster-import.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-109 | Use student roster | button | Use student roster | Previews additions, removals, program and year before saving the expected payers. A student with no program or year in the student roster keeps the one already in this list. IDs match with or without dashes. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/settings-roster-choice.tsx |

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
| PAY-113 | Close out collection | button | Close out collection | Records remittances and locks the collection after a reason is given. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/closeout.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-114 | Payments are separate from Finances. | feature | Payments are separate from Finances. | States that payments never change public Finances. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/separation-note.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-115 | Resend receipt | feature | Resend receipt | Shows delivery status and sends snapshot-checked manual resends for eligible, opted-in payers. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/receipt-email.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-116 | resend_receipt_checked | feature | resend_receipt_checked | Handles collection reports, rosters, close-out and snapshot-checked manual receipt resends (rejecting legacy resend_receipt with 400, returning 409 on stale snapshots, and preserving 200 cooldown within the 1-minute protection window). | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: app/api/admin/payments/upgrade/route.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-117 | EmailSettingsSection | feature | EmailSettingsSection | Requires super-admin access and redirects /admin/settings/email to the Settings Email (SMTP) tab; renders no SMTP controls itself. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/email/page.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-118 | Email (SMTP) | feature | Email (SMTP) | Edits SMTP settings in the super-admin Email (SMTP) Settings tab with a write-only password and sends a test email; /api/admin/settings/smtp keeps its existing Settings-section guard and request contract. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/email-section.tsx |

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
| PAY-126 | Save draft / Save changes | button | Save draft / Save changes | Saves dates, pricing, variants, identity fields, payment methods, the uploaded cover reference and privacy notice. Waits for image uploads and requires rebuilding variants after option-group changes. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-editor.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-127 | Acknowledge notice | select | Acknowledge notice | Offers Ask for consent and Acknowledge notice. Notice acknowledgement requires an institution-approved basis other than consent. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Ask for consent; Acknowledge notice<br>Source: src/components/admin/payments/payable-editor.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-128 | The responsible institution approved why we collect this data | checkbox | The responsible institution approved why we collect this data | Confirms institutional approval of the collection purpose, fields, full notice and deletion oversight before opening a payable. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-editor.tsx |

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
| PAY-132 | StaleHolds | feature | StaleHolds | Officer selects aged pending claims for version-checked rejection with audit evidence; no automatic expiry. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/stale-holds.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-133 | ProofPreview | feature | ProofPreview | Lazily loads authorized image proofs into revocable object URLs; PDFs retain the download fallback. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/proof-preview.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-134 | Class cash list | button | Class cash list | Class treasurers paste a class list, tick cash payers with OR numbers and record each as a verified cash payment with its own PAY code. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/class-cash.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-135 | ReviewShortcuts | feature | ReviewShortcuts | Optional, off-by-default review keys (V, R, N, P, ?) that only move focus or open steps; they never decide on their own. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/review-shortcuts.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-136 | Verify payment | button | Verify payment | Checks receipts, records cash, exports CSV and tracks goods with an audit history. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-137 | Record cash | button | Record cash | Opens the Record cash payment dialog from the collection. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/payments/payable-detail.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PAY-138 | .pay-variants table | feature | .pay-variants table | Removes the minimum table width in stacked payment-variant cards at up to 640px; larger layouts retain their normal width. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-payments.css |

## 14. R Records (`/admin/records`)

Purpose: Organise council documents and choose which records the public can see.

Source: app/(admin)/admin/records/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The shared list frame fills the remaining viewport, including when filtering to one record or no results. Only the table or phone list scrolls; short viewports retain a 240 px row region and allow page scrolling.<br>The route loads records through adminReader; record metadata and status changes submit through server actions.<br>R-03 describes the current responsive register: record titles open the detail dialog, and the separate file link opens only a safe file URL; there are no row-selection checkboxes.<br>R-05 now describes adding or editing record metadata through a server action. The selected file is checked locally but is not uploaded.<br>The rebuilt page uses the shared admin UI kit and responsive Playwright checks.

Elements listed: 85 (6 dialogs)

### Region: Page heading and add record

Introduces the records workspace and opens the form for adding a council document.
Source: src/components/admin/records/records-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-01 | Page header | feature | Page header | Introduces the register. Status totals were removed: there are no stat tiles. | — | ✅ | ✅ | ✅ | ☐ | Source: app/(admin)/admin/records/page.tsx |
| R-05 | Add or edit record details | feature | Add or edit record details | Opens a form that saves record metadata through a server action; an attached file is validated locally and is not uploaded. | — | ✅ | ✅ | ✅ | ☐ | The current file field says upload is coming soon and does not upload the selected file.<br>Source: app/(admin)/admin/records/page.tsx |
| R-101 | Records | heading | Records | Names the records page. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-102 | Records page description | text | Records page description | Explains that the workspace organises council documents and controls public visibility. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-103 | Add record | button | Add record | Opens the record form in add mode. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |

### Region: Status visibility

Shows each record status as a chip in its row; filtering by status lives in the Filter dialog. There are no stat tiles.
Source: src/components/admin/records/records-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-104 | Record status chips | chip/badge | Record status chips | Shows the public-facing status label in each row and on the detail dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-105 | Status filter | text | Status filter | Filters the list to one status from the Filter dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |

### Region: Search and filters

Searches and filters the register through the toolbar and the Filter dialog on all widths, with sort in its own menu.
Source: src/components/admin/records/records-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-02 | Record type filters, status and sort filters, search, pages | feature | Record type filters, status and sort filters, search, pages | Selects any combination of record types through checkboxes in the Filter dialog; type counts reflect the current search and status. There is no type-chip row. | — | ✅ | ✅ | ✅ | ☐ | Source: app/(admin)/admin/records/page.tsx |
| R-106 | Search records | input(search) | Search records | Matches the query against record title, ID, or type after a 300 ms debounce and updates the URL. | Navigates | ☐ | ☐ | ☐ | ☐ | Placeholder: Title or record number.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-107 | Filters | button | Filters | Opens the Filter dialog and shows a count when filters are active. | On screen only | ☐ | ☐ | ☐ | ☐ | Always rendered in the toolbar.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-D1 | Filters | dialog | Filters | Shows the status radio group and multi-select type checkboxes on all layouts. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-107.<br>Source: src/components/admin/ui/filter-menu.tsx |
| R-115 | Filtered result range | text | Filtered result range | Shows the filtered record count in the list header and the displayed range in the pagination bar. | — | ☐ | ☐ | ☐ | ☐ | Header text format: N records. Pagination text format: Showing start–end of total.<br>Source: src/components/admin/records/records-explorer.tsx |

#### Dialog: Filters

Shows the status radio group and multi-select type checkboxes on all layouts. (opened by `R-107`).
Source: src/components/admin/ui/filter-menu.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Selections update the URL; sort lives in its own menu.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-108 | Filter sheet description | text | Filter sheet description | Asks the officer to refine the results shown below. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| R-109 | Record type filters | chip/badge | Record type filters | Selects any combination of record types; each option shows its contextual record count. | Navigates | ☐ | ☐ | ☐ | ☐ | Additional existing types remain searchable. Creation and correction offer only server-accepted types. Zero-count filters are hidden unless selected; counts reflect the current search and status.<br>Options: Executive Order; Memorandum; Minutes; Additional types found in loaded record data<br>Source: src/components/admin/records/records-explorer.tsx |
| R-110 | Record type option | list item template | Record type option | Shows one record type label and its contextual count as a checkbox filter option. | — | ☐ | ☐ | ☐ | ☐ | One option renders per built-in or loaded record type with a nonzero contextual count, plus any selected type.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-111 | Status | select | Status | Filters records by publication status and updates the URL. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: All; Public; Draft; Waiting for review; Archived<br>Source: src/components/admin/records/records-explorer.tsx |
| R-112 | Sort | select | Sort | Orders records by date or title and updates the URL. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Newest first; Oldest first; Title A–Z<br>Source: src/components/admin/records/records-explorer.tsx |
| R-113 | Clear filters | button | Clear filters | Clears query, type, status, sort, page, and selected record values. | Navigates | ☐ | ☐ | ☐ | ☐ | Shown in the Filter dialog footer.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-114 | Close filters sheet | icon button | Close filters sheet | Closes the Filter dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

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
| R-120 | Date | table column | Date | Shows the formatted document date. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-121 | Status | table column | Status | Shows the public-facing status label in a status chip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-122 | File | table column | File | Shows a PDF text link with an accessible name when a safe file URL exists, or an em dash otherwise. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-123 | Record row template | list item template | Record row template | Renders one record with title, ID, type, date, status, and file columns. | — | ☐ | ☐ | ☐ | ☐ | Up to 25 rows render on a desktop page and up to 10 on phone widths.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-124 | Open record details | row action | Open record details | Adds the record ID to the URL and opens its details dialog. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-125 | Open record file | link | Open record file | Opens the record file in a new tab when the file path is a safe local path or HTTP(S) URL. | Navigates | ☐ | ☐ | ☐ | ☐ | The link is omitted when the file path is missing or unsafe.<br>Options: Safe root-relative path; http:; https:<br>Source: src/components/admin/records/records-explorer.tsx |
| R-126 | No records found | empty state | No records found | Prompts the officer to add the first council record. | — | ☐ | ☐ | ☐ | ☐ | Shown when the full record list is empty; the toolbar Add record stays the single primary action.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-127 | No records found | empty state | No records found | Suggests trying another search or clearing filters. | — | ☐ | ☐ | ☐ | ☐ | Shown when records exist but the current filters return none.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-128 | Single primary Add record | text | Single primary Add record | The toolbar Add record is the only primary add action; the empty state carries no second Add button. | — | ☐ | ☐ | ☐ | ☐ | The no-matches empty state offers a secondary Clear filters action.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-129 | Clear filters from empty state | button | Clear filters from empty state | Clears filters when the current query returns no records. | Navigates | ☐ | ☐ | ☐ | ☐ | Only rendered with the No records match these filters state.<br>Source: src/components/admin/records/records-explorer.tsx |
| R-130 | Pagination | section | Pagination | Shows Previous, Page n of m, and Next controls with the displayed range. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-131 | Previous page | button | Previous page | Moves to the preceding result page or is disabled on the first page. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-132 | Current page and total | text | Current page and total | Announces Page n of total pages. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-133 | Page indicator | text | Page indicator | Shows the current page as Page n of m with a polite live region. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-134 | No numeric page links | text | No numeric page links | The pagination bar offers Previous/Next links only; there are no numeric page buttons or ellipses. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |
| R-135 | Next page | button | Next page | Moves to the following result page or is disabled on the last page. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/records-explorer.tsx |

### Region: Record details and status actions

Shows the selected record, safe file link, available status transitions, and edit action in a centered dialog with one step visible at a time: reason, history, edit, and correction steps replace each other with Back.
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-04 | Detail dialog | feature | Detail dialog | Opens the selected record's detail dialog; reason, history, edit, and correction steps replace each other inside the same dialog with Back, one modal at a time. | — | ✅ | ✅ | ✅ | ☐ | Source: app/(admin)/admin/records/page.tsx |
| R-D2 | Record details | dialog | Record details | Shows the selected record’s metadata and current status actions in one dialog; exactly one modal and one backdrop stay open. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-124.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-D3 | Confirm record status change | dialog | Confirm record status change | Collects the Publish, Archive, or Unpublish reason inside the same details dialog, with Back preserving the draft and scroll position. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-145.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-D7 | Correct or delete a record | dialog | Correct or delete a record | Shows a correction action when corrections are enabled. A super admin can move a record to Trash for 7 days from its detail header. Officers with Records access can request deletion. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-145.<br>Source: src/components/admin/records/record-detail-dialog.tsx |

#### Dialog: Record details

Shows the selected record’s metadata and current status actions in one dialog; exactly one modal and one backdrop stay open. (opened by `R-124`).
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-136 | Close record details | icon button | Close record details | Closes the dialog and removes the selected record ID from the URL. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| R-137 | Record details heading | text | Record details heading | The dialog is titled Record details; the record ID appears once in the definition list, not in the dialog description. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-138 | Record title | text | Record title | Shows the selected record title. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-139 | Record ID | text | Record ID | Shows the selected record ID. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-140 | Record type | text | Record type | Shows the selected record type. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-141 | Record date | text | Record date | Shows the formatted document date. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-142 | Record status | chip/badge | Record status | Shows Public, Waiting for review, Draft, or Archived with its status tone. | — | ☐ | ☐ | ☐ | ☐ | Options: Public; Waiting for review; Draft; Archived<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-143 | Open file from details | link | Open file from details | Opens a safe record file in a new tab, or shows an em dash when no safe file URL exists. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: Safe root-relative path; http:; https:<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-144 | Record status errors | error message | Record status errors | Shows form-level and field-level errors from the status server action. | — | ☐ | ☐ | ☐ | ☐ | Only displayed after a failed status action and while it is not pending; this error path was not forced in the sandbox.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-145 | Record status transition | button | Record status transition | Changes the record status directly or opens a reason step inside the same dialog for Publish, Archive, and Unpublish transitions. | Saves to site | ☐ | ☐ | ☐ | ☐ | Available buttons depend on the record’s current status. Published records offer Archive and Unpublish, both needing a 10–500 character reason. Every status change sends the rendered updatedAt version; a missing or stale version keeps the draft and asks for Reload and review.<br>Options: Send for review; Publish; Unpublish; Archive; Move back to draft; Restore as draft<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-146 | Edit details | button | Edit details | Opens the edit step inside the details dialog for Draft and Needs review records; hidden for Public and Archived records. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-147 | Record status saved toast | toast | Record status saved toast | Shows Saved or Saved in test mode after a successful status transition. | — | ☐ | ☐ | ☐ | ☐ | Conditional success toast.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-148 | Record status error toast | toast | Record status error toast | Shows the server action error message after a failed status transition. | — | ☐ | ☐ | ☐ | ☐ | Conditional danger toast; this error path was not forced in the sandbox.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-149 | Record action success notice | notice | Record action success notice | Shows an inline status notice after a successful transition that supports Undo. | — | ☐ | ☐ | ☐ | ☐ | Shown with a success toast and Undo when the transition has an undo target.<br>Source: src/components/admin/records/record-detail-dialog.tsx |
| R-150 | Undo record status change | button | Undo record status change | Submits the previous status through setRecordStatusAction. | Saves to site | ☐ | ☐ | ☐ | ☐ | Only shown after a successful transition with an undo target.<br>Source: src/components/admin/records/record-detail-dialog.tsx |

#### Dialog: Confirm record status change

Collects the Publish, Archive, or Unpublish reason inside the same details dialog, with Back preserving the draft and scroll position. (opened by `R-145`).
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The title, description, confirm label, and danger styling depend on the selected transition.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-151 | Status confirmation description | text | Status confirmation description | For Publish, says students will see the record in Documents; for Archive, says students will no longer see it, it becomes Archived, and it can be restored as a Draft; for Unpublish, says students will no longer see it and it becomes a Draft again. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-152 | Back from status confirmation | button | Back from status confirmation | Returns to the record details without changing the record and keeps the typed reason, because it is the dialog stack's own Back and the confirmation shows no second dismiss control. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-153 | Confirm status change | button | Confirm status change | Submits the selected status through setRecordStatusAction. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-154 | Close status confirmation | icon button | Close status confirmation | Closes the confirmation while no status action is pending. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

#### Dialog: Correct or delete a record

Shows a correction action when corrections are enabled. A super admin can move a record to Trash for 7 days from its detail header. Officers with Records access can request deletion. (opened by `R-145`).
Source: src/components/admin/records/record-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Correct has edit and review stages; both fields and reason survive Back and rejection. Permanent deletion requires the exact title and a 10–500 character reason. Both send the rendered updatedAt version and offer Reload on conflict. History is in the detail header and pages ten events from the authorized snapshot. The server action caps that snapshot at fifty events and exposes no cursor.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-155 | Correct… | button | Correct… | Opens the record correction workflow. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-156 | Review correction | button | Review correction | Moves a correction draft to the review stage after validating the fields. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |
| R-157 | Reload record | button | Reload record | Refreshes the reader data under the open dialog after a version conflict, keeping every draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-detail-dialog.tsx |

### Region: Add and edit record form

Creates or edits record metadata and validates a selected attachment without uploading it.
Source: src/components/admin/records/record-form-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-D4 | Add record or Edit record details | dialog | Add record or Edit record details | Creates or edits a record through a server action; the selected file is not uploaded. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-103.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-D5 | Discard changes? | dialog | Discard changes? | Asks whether to keep editing or discard when closing a dirty record form through the dialog close behavior. | — | ☐ | ☐ | ☐ | ☐ | Opened by R-168.<br>Source: src/components/admin/records/record-form-dialog.tsx |

#### Dialog: Add record or Edit record details

Creates or edits a record through a server action; the selected file is not uploaded. (opened by `R-103`).
Source: src/components/admin/records/record-form-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Opened from the toolbar Add record (R-103); editing an existing record happens in the Edit details step inside the details dialog (R-148).<br>The panel clips horizontal overflow while its body remains vertically scrollable at short heights; covered at 320 x 480 by tests/e2e/admin-records.spec.ts.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-158 | Record form error summary | error message | Record form error summary | Shows client-side, server-side, or file validation errors and focuses the first invalid field. | — | ☐ | ☐ | ☐ | ☐ | Conditional summary; field errors also render with their controls.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-159 | Title | input(text) | Title | Accepts the required council record title and reports title validation errors. | — | ☐ | ☐ | ☐ | ☐ | 3–160 characters; hint says Use 3 to 160 characters.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-160 | Type | select | Type | Selects one of the record types accepted by the records data layer. | — | ☐ | ☐ | ☐ | ☐ | Required; add mode starts at Minutes. Filters also offer types found in authorized reader data.<br>Options: Executive Order; Memorandum; Minutes<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-161 | Document date | input(date) | Document date | Sets the required record date, initially today in the Asia/Manila time zone for a new record. | — | ☐ | ☐ | ☐ | ☐ | Uses the selected record date when editing.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-162 | Attach file (upload coming soon) | input(file) | Attach file (upload coming soon) | Selects a PDF or photo for local validation; this version does not upload it. | On screen only | ☐ | ☐ | ☐ | ☐ | Maximum 20 MB; the hint says the file is not uploaded yet, and SVG files are refused because they can carry script.<br>Options: .pdf; image/*<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-163 | Chosen file name | notice | Chosen file name | Shows Chosen file and the selected file name after a file is picked. | — | ☐ | ☐ | ☐ | ☐ | Conditional local status notice.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-164 | Existing attachment notice | notice | Existing attachment notice | Says an existing file is attached and this form does not upload a replacement yet. | — | ☐ | ☐ | ☐ | ☐ | Only shown when editing a record that already has a file path; no such record was present in the sandbox.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-165 | Unsaved changes status | notice | Unsaved changes status | Shows Unsaved changes while title, type, date, or an attachment selection differs from the initial values. | — | ☐ | ☐ | ☐ | ☐ | Conditional status message.<br>Source: src/components/admin/ui/form-actions.tsx |
| R-166 | Cancel record form | button | Cancel record form | Closes a clean form or opens the FormActions discard confirmation when the form is dirty. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| R-167 | Save record | button | Save record | Submits createRecordAction or updateRecordAction for record metadata. | Saves to site | ☐ | ☐ | ☐ | ☐ | Primary action; disabled with a loading state while the save is pending.<br>The selected file is not uploaded by this action.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-168 | Close record form | icon button | Close record form | Closes a clean form or replaces it with the discard step inside the same modal when dirty. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| R-169 | Record saved toast | toast | Record saved toast | Shows Saved or Saved in test mode after a successful create or update. | — | ☐ | ☐ | ☐ | ☐ | Conditional success toast.<br>Source: src/components/admin/records/record-form-dialog.tsx |
| R-170 | Record save error toast | toast | Record save error toast | Shows the server action error message after a failed create or update. | — | ☐ | ☐ | ☐ | ☐ | Conditional danger toast; the server error path was not forced in the sandbox.<br>Source: src/components/admin/records/record-form-dialog.tsx |

#### Dialog: Discard changes?

Asks whether to keep editing or discard when closing a dirty record form through the dialog close behavior. (opened by `R-168`).
Source: src/components/admin/records/record-form-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-171 | Close discard description | text | Close discard description | Says changes will be lost if the form is closed and explains Keep editing or Discard. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-172 | Keep editing record | button | Keep editing record | Closes the confirmation and leaves the form open. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-173 | Discard record changes | button | Discard record changes | Closes the confirmation and record form, discarding local changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/records/record-form-dialog.tsx |
| R-174 | Close discard changes confirmation | icon button | Close discard changes confirmation | Closes the dirty-form confirmation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

### Region: Loading and data error states

Shows the records loading skeleton or the page error state when records cannot be loaded.
Source: app/(admin)/admin/records/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R-175 | Loading records | loading state | Loading records | Shows the labeled skeleton matching the list layout while the records load beneath the Suspense boundary. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/records/page.tsx |
| R-176 | Records could not load | error message | Records could not load | Shows the shared load-error message with a Retry action that refreshes the route; the Records title stays in place. | — | ☐ | ☐ | ☐ | ☐ | The reader failure path was not forced in the sandbox.<br>Source: src/components/admin/records/records-load-error.tsx |
| R-177 | Retry | button | Retry | Refreshes the records route after a load failure. | Navigates | ☐ | ☐ | ☐ | ☐ | The reader failure path was not forced in the sandbox.<br>Options: /admin/records<br>Source: src/components/admin/records/records-load-error.tsx |
| R-178 | Selected record unavailable | error message | Selected record unavailable | Announces that the selected record is unavailable when the URL ID has no matching record. | — | ☐ | ☐ | ☐ | ☐ | Screen-reader live-region message; the stale-ID path was not exercised.<br>Source: src/components/admin/records/records-explorer.tsx |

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
| R-180 | Reports | feature | Reports | Lists the current term's standalone report entries. A council admin who confirms the exact title and gives a reason moves the entry to Trash for 7 days. | Saves to site | ☐ | ☐ | ☐ | ☐ | Deletion also removes project links that identify the same entry. The file URL is unchanged.<br>Source: src/components/admin/shared/legacy-document-list.tsx |

## 15. M Meetings (`/admin/meetings`)

Purpose: Schedule council meetings, set agendas, take attendance, and review past meetings.

Source: app/(admin)/admin/meetings/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: List and calendar modes share the remaining viewport height. List rows scroll internally and calendar weeks fill the frame; short viewports allow page scrolling instead of clipping controls.<br>The page title lives in the top bar; the body holds only a toolbar and one list surface. Toolbar controls wrap when the sidebar leaves too little room for one row.<br>Meeting status is Today, Upcoming, or Held, derived from the Manila date.<br>Attendance marks are Present, Late, Excused, and Unexcused.<br>The authorized meeting reader supplies updatedAt. Blank officers on Held meetings accept first entries with that version and no reason. Recorded statuses stay locked unless corrections are on and a 10-500 character reason is supplied; details and agenda remain locked. A super admin can move a meeting to Trash for 7 days from its detail header. Officers with Meetings access can request deletion there.

Elements listed: 39 (2 dialogs)

### Region: Toolbar and list

Searches, filters, sorts, and pages one meetings table inside one surface.
Source: src/components/admin/meetings/meetings-page-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-101 | Calendar | feature | Calendar | Shows a Monday-first month grid, meeting chips, keyboard navigation, and compact selected-day meetings. Search and filters apply to both Calendar and List. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-calendar.tsx |
| M-102 | Meeting icons | feature | Meeting icons | Provides calendar, list, scheduling and month-navigation icons. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-icons.tsx |
| M-103 | Schedule meeting | button | Schedule meeting | Opens the schedule meeting dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-104 | When filter | chip/badge | When filter | Shows Upcoming by default, or Past, or All; stored in the URL. | — | ☐ | ☐ | ☐ | ☐ | Options: Upcoming; Past; All<br>Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-105 | Search meetings | input(search) | Search meetings | Searches title or place; the query is debounced and stored in the URL. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-106 | Sort | select | Sort | Orders by soonest or latest; stored in the URL. | — | ☐ | ☐ | ☐ | ☐ | Options: Soonest; Latest<br>Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-107 | Date token | button | Date token | Shows the chosen day as Date: 28 Sep and clears it on remove. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-108 | Meeting row | list item template | Meeting row | Opens the meeting detail dialog and keeps the row target under one dialog at a time. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-109 | No meetings | empty state | No meetings | Explains empty results and offers one secondary scheduling action. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-02 | Meeting search and filters | feature | Meeting search and filters | Filters by search text, when, type union, and one day, with contextual type counts and page state in the URL. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-01 | Responsive page header | feature | Responsive page header | Names the page once in the shell top bar; a responsive toolbar holds search, filter, sort, and the scheduling action. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |
| M-04 | Meeting list and status | feature | Meeting list and status | Shows date, title, time, place, attendance, and Today, Upcoming, or Held status. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-helpers.ts |
| M-03 | Date filter in Filter | feature | Date filter in Filter | Chooses one day from the calendar inside the Filter popover; the token reads Date: 28 Sep. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meetings-page-client.tsx |

### Region: Loading, errors, and saved feedback

Shows loading and read-error states and reports Server Action results with shared toast feedback.
Source: app/(admin)/admin/meetings/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-110 | Loading meetings | loading state | Loading meetings | Shows the shared loading skeleton while the meetings list loads. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/meetings/page.tsx |
| M-111 | Meetings could not load | error message | Meetings could not load | Explains that meetings could not be loaded and offers Retry. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meetings-load-error.tsx |
| M-112 | Saved in test mode or Saved | toast | Saved in test mode or Saved | Shows honest success feedback from meeting Server Actions; action errors use their returned message and ErrorSummary. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |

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
| M-114 | Type | select | Type | Sets the meeting type. | — | ☐ | ☐ | ☐ | ☐ | Options: Regular; Special; Committee<br>Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-115 | Date | input(date) | Date | Defaults to today and rejects dates before today. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-116 | Weekend date notice | notice | Weekend date notice | Warns when the selected date falls on a weekend. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-117 | Start time | input(text) | Start time | Accepts the meeting start time. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-118 | End time | input(text) | End time | Accepts the meeting end time and requires it to be later than the start time. | — | ☐ | ☐ | ☐ | ☐ | Invalid time ranges appear in ErrorSummary and focus the End time field.<br>Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-119 | Location | input(text) | Location | Accepts up to 120 characters and may stay empty. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-120 | Schedule error summary | error message | Schedule error summary | Lists field validation and Server Action errors and links to the affected field. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-121 | Schedule meeting | button | Schedule meeting | Creates a meeting through the guarded create meeting Server Action and disables while pending. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-122 | Cancel | button | Cancel | Closes the dialog when there are no unsaved changes and confirms before discarding changed values. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |
| M-05 | Schedule a meeting | feature | Schedule a meeting | Creates a meeting after validating its date, time range, title, and location. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-schedule-dialog.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-D2 | Meeting details | dialog | Meeting details | Shows one meeting's details, agenda, and attendance in one dialog with history. There is no Minutes tab. | — | ☐ | ☐ | ☐ | ☐ | Opened by M-108.<br>Source: src/components/admin/meetings/meeting-detail-dialog.tsx |

#### Dialog: Meeting details

Shows one meeting's details, agenda, and attendance in one dialog with history. There is no Minutes tab. (opened by `M-108`).
Source: src/components/admin/meetings/meeting-detail-dialog.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M-123 | Meeting sections | tab | Meeting sections | Switches between Details, Agenda, and Attendance. | — | ☐ | ☐ | ☐ | ☐ | Options: Details; Agenda; Attendance<br>Source: src/components/admin/meetings/meeting-detail-dialog.tsx |
| M-124 | Save details | button | Save details | Updates upcoming meeting details through the guarded meeting Server Action. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-125 | Agenda items | list | Agenda items | Edits agenda time text of at most 20 characters and item text of 2 to 160 characters, up to 30 items. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-126 | Move agenda item | icon button | Move agenda item | Moves an agenda item up or down; Alt+ArrowUp and Alt+ArrowDown also reorder the focused row and keep focus on it. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-127 | Save agenda | button | Save agenda | Saves the current ordered agenda through the guarded meeting Server Action. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-128 | Officer attendance | radio group | Officer attendance | Sets each officer to Present, Late, Excused, or Unexcused; controls are 32px on fine pointers and at least 44px on phones. Blank officers on Held meetings use normal immediate entry controls without a reason. Held corrections stay staged until a reasoned save. | Saves to site | ☐ | ☐ | ☐ | ☐ | Options: Present; Late; Excused; Unexcused<br>Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-129 | Attendance summary | text | Attendance summary | Counts present, late, excused, unexcused, and not-recorded officers. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-130 | Mark everyone present | button | Mark everyone present | Submits Present only for officers whose status is Not recorded; stages the change into the draft while correcting. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-131 | Recorded attendance lock | text | Recorded attendance lock | Locks recorded statuses on Held meetings while blank officers remain editable. Shows the lock note only when recorded officers are locked. With corrections on, opens a staged draft, review, and reasoned version-checked save; failures preserve the draft. A concurrent first entry shows the conflict and refreshes the roster. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-06 | Agenda editing | feature | Agenda editing | Adds, removes, reorders, validates, and saves agenda items; removing a row keeps keyboard focus in the list. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-detail-forms.tsx |
| M-07 | Roll call attendance | feature | Roll call attendance | Records one officer's status immediately and provides a bulk fill for unrecorded rows. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-attendance-panel.tsx |
| M-08 | Unsupported minutes removed | feature | Unsupported minutes removed | Removes the unsupported Minutes tab and upload placeholder under the v3 art contract; no attachment capability is claimed. | — | ✅ | ✅ | ✅ | ☐ | Source: src/components/admin/meetings/meeting-detail-dialog.tsx |

## 16. O Officers (`/admin/officers`)

Purpose: Keep the council's officer list, photos and contact details up to date.

Source: app/(admin)/admin/officers/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The shared list frame keeps the page static and extends the directory surface to the bottom padding. The desktop table and phone list scroll inside it; short viewports allow page scrolling with at least 240 px of rows.<br>The page reads officers and meetings through adminReader. Creates, edits, photos and active-status changes use the officer server actions. The Photo field shows a 96px circular preview or initials, with Upload photo or Replace photo and Remove photo. Choose a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. In Crop photo, move and zoom the image, then choose Save photo to upload the square crop separately from the officer draft. The server checks file bytes, dimensions and officer-edit permission. Uploaded photos appear in the admin list and public officer cards after revalidation.<br>The shell supplies the topbar title and Test mode notice. This page renders no second heading and no stat row, so the only page title is the topbar h1 written by usePageTitle.<br>The page is one list surface: the kit PageToolbar (search, Filter, Sort, Add officer) sits directly above the single Surface that holds the ScrollTable, the phone list and the PaginationBar.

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
| O-01 | Page title and primary action | feature | Page title and primary action | Shows the topbar title, the page help, and one Add officer action above the list. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-102 | Officers | heading | Officers | Names the /admin/officers page as its single h1, written by usePageTitle so the topbar owns it. | — | ☐ | ☐ | ☐ | ☐ | Options: h1<br>Source: src/components/admin/officers/officers-explorer.tsx |
| O-103 | Officer directory help | text | Officer directory help | Explains what the directory is, what changing an officer changes, and what the public sees, from the page help tip beside the title. | — | ☐ | ☐ | ☐ | ☐ | Registry id officers.page. Filter and sort help lives inside its own popover, never as a loose toolbar icon.<br>Source: src/components/admin/help/content/officers.ts |
| O-104 | Add officer | button | Add officer | Opens the Add officer dialog with an empty draft; it is the only primary action on the page. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-105 | Arrange public order | button | Arrange public order | Opens the current term's full ranking, including former officers. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-order-dialog.tsx |

### Region: Search, committee filter and sort

Narrows the directory with a search box, a multi-select committee filter and a former-officer toggle, and orders it with the shared sort menu.
Source: src/components/admin/officers/officers-explorer.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-02 | Search, committee filter and sort | feature | Search, committee filter and sort | Puts search, the Filter popover and the Sort menu in one row before the list surface. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/ui/page-toolbar.tsx |
| O-106 | Search officers | input(search) | Search officers | Filters by name, position, committee or email as you type. The query lives in the q URL key, so a reload or Back keeps it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/page-toolbar.tsx |
| O-107 | Filter officers | menu | Filter officers | Opens the shared filter panel. On a wide screen it is a popover anchored under the button; on a phone it is a dialog with the same groups. | — | ☐ | ☐ | ☐ | ☐ | The trigger label shows the number of active filters. The panel help tip is registry id officers.filters.<br>Source: src/components/admin/ui/filter-menu.tsx |
| O-108 | Former officers | switch | Former officers | A toggle inside the filter panel. Off hides former officers; on includes them. It shares the former URL key with the table toggle. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-109 | Sort officers | menu | Sort officers | Shows Public order by default. The menu also offers Name A–Z, Name Z–A, Position, and both directions of Attendance. Alternate sorts are stored in the sort URL key. | — | ☐ | ☐ | ☐ | ☐ | The menu help tip is registry id officers.sort.<br>Source: src/components/admin/ui/sort-menu.tsx |
| O-D1 | Filter officers | popover | Filter officers | Groups the committee choices and the former-officer toggle, with contextual counts and a reset. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-107.<br>Source: src/components/admin/ui/filter-menu.tsx |

#### Dialog: Filter officers

Groups the committee choices and the former-officer toggle, with contextual counts and a reset. (opened by `O-107`).
Source: src/components/admin/ui/filter-menu.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Phone widths render the same panel inside a modal dialog so the choices are not trapped in a narrow popover.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-110 | Filter options | text | Filter options | Titles the panel and carries the filter help tip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| O-111 | Committee | checkbox | Committee | One checkbox per committee. Choosing several shows officers in any of them, and each count reflects the other active groups and the search. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-112 | Former officers | switch | Former officers | The former-officer toggle inside the panel, described in O-109. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |
| O-113 | Reset filters | button | Reset filters | Clears the committee choices and the former-officer toggle, leaving the search and sort untouched. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| O-114 | Close | button | Close | Closes the filter panel and keeps every choice. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |

### Region: Officer directory and attendance

Shows the matching officers with their recorded attendance and whether they are active or former.
Source: src/components/admin/officers/officers-table.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-03 | Officer directory and attendance | feature | Officer directory and attendance | Shows officer details, recorded attendance, and active or former status in one scrollable list. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-115 | Officer list | section | Officer list | The single surface card that holds the result summary, the list and the pagination bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/surface.tsx |
| O-116 | Officers | table | Officers | Renders the current page of matching officers as a ScrollTable from 768px and a complete list below 768px. | — | ☐ | ☐ | ☐ | ☐ | Phone rows keep every column: name and email, position, committee, attendance and status.<br>Source: src/components/admin/ui/scroll-table.tsx |
| O-117 | Officer | table column | Officer | Shows a 40px initials avatar, the officer name and the email below it; the name opens the detail dialog. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-118 | Position | table column | Position | Shows the officer's position. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-119 | Committee | table column | Committee | Shows the officer's committee. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-120 | Attendance | table column | Attendance | Shows Present and Late as a share of recorded meetings with a thin track bar, or an em dash when nothing is recorded. | — | ☐ | ☐ | ☐ | ☐ | Not recorded meetings do not increase the denominator. The bar is decorative; the percentage carries the value for assistive technology.<br>Source: src/components/admin/officers/officers-table.tsx |
| O-121 | Status | table column | Status | Shows Active or Former as a shared status chip. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-table.tsx |
| O-122 | Previous page / Next page | button | Previous page / Next page | Moves through results 25 at a time from 768px and 10 at a time on phones, and is hidden when everything fits on one page. | — | ☐ | ☐ | ☐ | ☐ | The page number lives in the page URL key, so a reload or Back keeps the position.<br>Source: src/components/admin/ui/pagination-bar.tsx |
| O-123 | Result count | text | Result count | Says how many officers the current filters match, for example 4 officers active. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-explorer.tsx |

### Region: Loading and error states

Explains what is happening while the directory loads and what to do when it cannot.
Source: src/components/admin/officers/officers-page-states.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-04 | Loading and error states | feature | Loading and error states | Shows a loading line while officers load and a retryable error card when the read fails. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-page-states.tsx |
| O-124 | Loading officers | loading state | Loading officers | A titled loading line shown by the route while the reader runs. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/officers/loading.tsx |
| O-125 | Loading officers | loading state | Loading officers | The same titled loading line shown inside the page when officers are read on the client. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-page-states.tsx |
| O-126 | We could not load the officers | error message | We could not load the officers | Says what failed and offers Retry, which re-runs the read. It replaces the list rather than showing an empty directory. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/officers/page.tsx |
| O-127 | Retry | button | Retry | Re-runs the officers read after a failure. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/officers/page.tsx |

### Region: Empty directory

Explains an empty result and offers the way out.
Source: src/components/admin/officers/officers-helpers.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-05 | Empty directory | feature | Empty directory | Explains why no officers match and points at the way to widen the search. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/officers/officers-helpers.ts |
| O-128 | No officers found | empty state | No officers found | Says that no officer matches the current search and filters. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-helpers.ts |
| O-129 | Clear search and filters | button | Clear search and filters | A secondary action that resets the search, the committee choices and the former-officer toggle so the full list returns. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officers-helpers.ts |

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
| O-131 | Save order | button | Save order | Saves a changed ranking for the Officers page and the public directory. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-order-dialog.tsx |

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
| O-132 | mara.calder@fte-ssc.example | link | mara.calder@fte-ssc.example | Opens the officer's email address in the mail app. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-133 | Photo | feature | Photo | Shows a 96px portrait or initials. Upload photo and Replace photo open Crop photo for a JPG, PNG or WebP up to 15 MB and at least 200 × 200 pixels. Save photo uploads the crop. Remove photo takes effect immediately. Photo changes save separately from officer details. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-photo.tsx |
| O-134 | Crop photo | feature | Crop photo | Zoom or reset the square crop. Save photo uploads it and Cancel returns to the officer details. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-photo-cropper.tsx |
| O-135 | Photo crop area | feature | Photo crop area | Move the photo by dragging or using the arrow keys. Zoom by pinching, scrolling or pressing plus and minus. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-photo-crop-stage.tsx |
| O-136 | Take attendance in Meetings | link | Take attendance in Meetings | Opens Meetings for the attendance record. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-137 | Attendance history | list | Attendance history | Lists the officer's recorded meetings newest first with a Present, Late or Absent chip and the meeting date. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-138 | Edit | button | Edit | Pushes the Edit officer view onto the same dialog. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-139 | Mark as former officer | button | Mark as former officer | Pushes the Mark as former officer? confirmation, where a reason is required. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-140 | Restore as active | button | Restore as active | Returns a former officer to active without a reason. Only shown for a former officer. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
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
| O-142 | They'll be hidden from new attendance lists. Their history stays. | text | They'll be hidden from new attendance lists. Their history stays. | Says what the change does to attendance lists and to the kept history before anything is saved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-143 | Reason | textarea | Reason | Why the officer is stepping down. Between 10 and 500 characters, saved with the officer's name in the history. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-144 | Mark as former officer | button | Mark as former officer | Saves the reason and the change together. The button shows a pending state and refuses a second submit. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-145 | Cancel | button | Cancel | Leaves the officer active and keeps the typed reason. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-status-controls.tsx |
| O-146 | Back | button | Back | Returns to the officer details view without saving. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D4 | Add officer / Edit officer | dialog | Add officer / Edit officer | Adds an officer or edits an existing one, with a committee choice that can create a new committee. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-104.<br>Source: src/components/admin/officers/officer-editor-form.tsx |

#### Dialog: Add officer / Edit officer

Adds an officer or edits an existing one, with a committee choice that can create a new committee. (opened by `O-104`).
Source: src/components/admin/officers/officer-editor-form.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: Every write sends the officer version the reader supplied, so a stale edit is refused with a message instead of overwriting someone else's change.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-147 | Full name | input(text) | Full name | The officer's name, 2 to 80 characters. Required. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-form.tsx |
| O-148 | Position | input(text) | Position | The officer's role, 2 to 80 characters. Required. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-form.tsx |
| O-149 | Committee | select | Committee | Chooses an existing committee or a new committee name, up to 80 characters. Required. | — | ☐ | ☐ | ☐ | ☐ | Options: New committee…; <each existing committee><br>Source: src/components/admin/officers/officer-editor-form.tsx |
| O-150 | Email | input(email) | Email | The officer's email, up to 254 characters. Optional. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-form.tsx |
| O-151 | Office hours | input(text) | Office hours | When the officer can be found, up to 80 characters, with an example hint. Optional. | — | ☐ | ☐ | ☐ | ☐ | This is the only field that is not paired, so it uses the full dialog width.<br>Source: src/components/admin/officers/officer-editor-form.tsx |
| O-152 | Add officer / Save changes | button | Add officer / Save changes | Saves the officer. The button shows a pending state and refuses a second submit. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-153 | Cancel | button | Cancel | Closes the dialog and keeps the typed values for the next visit. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-154 | Check the highlighted fields | error message | Check the highlighted fields | Lists what needs fixing above the form; each message is repeated under its own field. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-form.tsx |
| O-155 | Back | button | Back | Returns from Edit officer to the officer details view. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-D5 | Mara Calder history | dialog | Mara Calder history | Lists every recorded change to one officer with its field, previous and new value, author and time. | — | ☐ | ☐ | ☐ | ☐ | Opened by O-161.<br>Source: src/components/admin/officers/officer-sheet.tsx |

#### Dialog: Mara Calder history

Lists every recorded change to one officer with its field, previous and new value, author and time. (opened by `O-161`).
Source: src/components/admin/officers/officer-sheet.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: A failure to load the history shows an unavailable state with Retry, never an empty history.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| O-156 | History entries | list | History entries | One row per recorded change, newest first, with the field name, the old and new value, who made it and when. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-157 | History unavailable | list | History unavailable | Shown with Retry when the history read fails. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-158 | Retry | button | Retry | Re-runs the history read. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-159 | Older changes | button | Older changes | Loads the next page of history entries. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-sheet.tsx |
| O-160 | Close | button | Close | Closes the history and returns focus to the row that opened it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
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
| O-162 | You'll lose the changes you made | text | You'll lose the changes you made | Says what will be lost and that nothing was saved yet. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-163 | Keep editing | button | Keep editing | Closes the warning and returns to the draft with every field intact. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-164 | Discard changes | button | Discard changes | Closes the dialog and throws the draft away. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/officers/officer-editor-dialog.tsx |
| O-165 | Back | button | Back | Returns to the draft from the warning. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |

## 17. S Settings (`/admin/settings`)

Purpose: Change the public site's words and sections, and open officer accounts and email administration when your access allows.

Source: app/(admin)/admin/settings/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Settings owns eight tabs in this order: Homepage, Footer, Terms, Lists, Attendance privacy, Officer accounts, Email (SMTP) and History. Terms, Officer accounts and Email (SMTP) are super-admin only. The student roster has its own page at /admin/roster.<br>Officer accounts and SMTP email administration render inside Settings as tabs outside the public settings form; only the active administration panel mounts. The standalone /admin/settings/accounts and /admin/settings/email routes require super-admin access and redirect to ?tab=accounts and ?tab=email; /admin/settings/roster and ?tab=roster redirect to /admin/roster. The settings page server-fetches the account list when the Officer accounts tab is active and owns its refresh action; /api/admin/settings/roster and /api/admin/settings/smtp keep their existing request contracts.<br>The old workspace administration cards are removed; the legacy #officer-accounts and #email-smtp anchors select the matching tab, and #student-roster opens /admin/roster.<br>The shell supplies the top bar, mobile navigation and Test mode notice; this page does not render them again.<br>One form submits all editable settings through saveSiteSettingsAction. The action validates the request, checks the admin session and origin, saves through the admin store and revalidates the public routes.<br>Council admins manage Terms here: add a draft, edit versioned metadata, publish, switch current, archive with a reason, and restore. Published metadata uses the corrections review flow. A council admin who types the name and gives a reason moves a non-current term to Trash for 7 days. Everything that belongs only to that term moves with it, including projects, finances, records, meetings, officers, messages and clearance setup. Students, accounts and settings shared with other terms stay. History retains a deletion note.<br>primaryCta, secondaryCta, featuredInitiative, featuredEvent and announcementCount are not shown because the public site has no matching rendered control. The save action preserves those saved values; Reset everything restores their shared defaults.<br>Show the announcement on the homepage is the only announcement control. Announcements always stays in sections, so its position is kept; visibility is only showAnnouncements. The public page hides the starting title and message on purpose.<br>The public copy reader uses the sandbox admin store only in development when writes run in sandbox mode. Live public requests keep using the public settings reader.<br>End-to-end checks run against the isolated local sandbox on http://localhost:3002.

Elements listed: 149 (2 dialogs)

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
| S-105 | Settings | heading | Settings | Shows the single h1 for the page. | — | ☐ | ☐ | ☐ | ☐ | Options: h1<br>Source: src/components/admin/ui/core.tsx |
| S-106 | Settings description | text | Settings description | Explains in plain words that the form changes words and sections on the public site. | — | ☐ | ☐ | ☐ | ☐ | The sentence is 12 words.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-107 | View public site | link | View public site | Opens the public site in a new tab. | Navigates | ☐ | ☐ | ☐ | ☐ | Uses target=_blank with rel=noopener noreferrer.<br>Options: /<br>Source: src/components/admin/settings/settings-client.tsx |
| S-108 | Settings sections | list | Settings sections | Selects Homepage, Footer, Terms, Lists, Attendance privacy, Officer accounts, Email (SMTP) or History through the URL. Terms, Officer accounts and Email (SMTP) are available only to super admins. Homepage contains hero, announcements, homepage sections, then section titles. History contains recent changes and Reset everything. An unavailable or unknown tab value falls back to Homepage. Browser Back restores the previous tab; the old #officer-accounts and #email-smtp card hashes still select their tab, and #student-roster opens /admin/roster. | Navigates | ☐ | ☐ | ☐ | ☐ | Options: ?tab=homepage; ?tab=footer; ?tab=terms; ?tab=lists; ?tab=accounts; ?tab=email; ?tab=history<br>Source: src/components/admin/settings/settings-tabs.tsx |
| S-109 | Responsive section navigation | feature | Responsive section navigation | Uses the shared keyboard-accessible Tabs kit. Desktop places View public site to the right; the tab strip scrolls where needed and wraps on narrow screens with 44px targets. | — | ☐ | ☐ | ☐ | ☐ | Public-site panels stay mounted and share a draft. The administration panels mount on selection. Tab panels are capped at 960px. At 1024px and above, section heading and introduction fields share a row with a 280px heading column.<br>Source: styles/admin-page-settings.css |
| S-110 | Unsaved changes save bar | feature | Unsaved changes save bar | Shows Save changes and Discard on the site settings tabs while settings are unsaved, then hides after a successful save. Each changed site tab has a dot and an accessible unsaved-changes label; an administration tab instead shows a reminder and Return to site settings. Validation reveals the first errored tab and focuses its field; summary links also reveal hidden fields. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Region: Homepage hero

Edits the public homepage headline and introduction.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-111 | Homepage hero settings | section | Homepage hero settings | Groups the opening homepage copy in one card. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-112 | Big headline | input(text) | Big headline | Edits big headline in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: heroHeadline.<br>Shown at the top of the homepage.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-113 | Big headline character counter | text | Big headline character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-heroHeadline-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-114 | Reset Big headline to default | button | Reset Big headline to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-115 | Short introduction | textarea | Short introduction | Edits short introduction in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: heroCopy.<br>Shown beneath the headline on the homepage.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-116 | Short introduction character counter | text | Short introduction character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-heroCopy-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-117 | Reset Short introduction to default | button | Reset Short introduction to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Announcements

Edits the optional custom homepage announcement.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-118 | Announcements settings | section | Announcements settings | Edits a custom homepage announcement and chooses whether to show it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-119 | Show the announcement on the homepage | switch | Show the announcement on the homepage | Turns the homepage announcement on or off. Visitors see it where Announcements sits in Homepage sections below. | On screen only | ☐ | ☐ | ☐ | ☐ | Announcements always stays in Homepage sections, so only this switch controls visibility.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-120 | Starting announcement text note | notice | Starting announcement text note | Warns that visitors will not see the announcement until its title or message changes, shown only while the switch is on and both fields still equal the starting text. | — | ☐ | ☐ | ☐ | ☐ | The starting text is hidden on the public site on purpose.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-121 | Announcement title | input(text) | Announcement title | Edits announcement title in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: announcementTitle.<br>Shown above the announcement message.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-122 | Announcement title character counter | text | Announcement title character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-announcementTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-123 | Reset Announcement title to default | button | Reset Announcement title to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-124 | Announcement message | textarea | Announcement message | Edits announcement message in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: announcementBody.<br>Shown on the homepage when announcements are enabled.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-125 | Announcement message character counter | text | Announcement message character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-announcementBody-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-126 | Reset Announcement message to default | button | Reset Announcement message to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Section titles

Edits titles and short introductions shown on public sections.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-127 | Public section titles | section | Public section titles | Groups the five public title and introduction pairs. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-128 | Projects title | input(text) | Projects title | Edits projects title in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: projectsTitle.<br>Shown above the project list on the homepage.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-129 | Projects title character counter | text | Projects title character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-projectsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-130 | Reset Projects title to default | button | Reset Projects title to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-131 | Projects introduction | input(text) | Projects introduction | Edits projects introduction in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: projectsSubtitle.<br>Shown below the Projects title.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-132 | Projects introduction character counter | text | Projects introduction character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-projectsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-133 | Reset Projects introduction to default | button | Reset Projects introduction to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-134 | Finances title | input(text) | Finances title | Edits finances title in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: fundsTitle.<br>Shown above the Finances section on the homepage.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-135 | Finances title character counter | text | Finances title character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-fundsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-136 | Reset Finances title to default | button | Reset Finances title to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-137 | Finances introduction | input(text) | Finances introduction | Edits finances introduction in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: fundsSubtitle.<br>Shown below the Finances title.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-138 | Finances introduction character counter | text | Finances introduction character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-fundsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-139 | Reset Finances introduction to default | button | Reset Finances introduction to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-140 | Documents title | input(text) | Documents title | Edits documents title in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: documentsTitle.<br>Shown above the document list on the homepage.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-141 | Documents title character counter | text | Documents title character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-documentsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-142 | Reset Documents title to default | button | Reset Documents title to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-143 | Documents introduction | input(text) | Documents introduction | Edits documents introduction in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: documentsSubtitle.<br>Shown below the Documents title.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-144 | Documents introduction character counter | text | Documents introduction character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-documentsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-145 | Reset Documents introduction to default | button | Reset Documents introduction to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-146 | Officers title | input(text) | Officers title | Edits officers title in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: officersTitle.<br>Shown above the officer cards on the homepage.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-147 | Officers title character counter | text | Officers title character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-officersTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-148 | Reset Officers title to default | button | Reset Officers title to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-149 | Officers introduction | input(text) | Officers introduction | Edits officers introduction in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: officersSubtitle.<br>Shown below the Officers title.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-150 | Officers introduction character counter | text | Officers introduction character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-officersSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-151 | Reset Officers introduction to default | button | Reset Officers introduction to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-152 | Events title | input(text) | Events title | Edits events title in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: eventsTitle.<br>Shown at the top of the public Events page.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-153 | Events title character counter | text | Events title character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-eventsTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-154 | Reset Events title to default | button | Reset Events title to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-155 | Events introduction | input(text) | Events introduction | Edits events introduction in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: eventsSubtitle.<br>Shown below the Events title when filled in.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-156 | Events introduction character counter | text | Events introduction character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-eventsSubtitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-157 | Reset Events introduction to default | button | Reset Events introduction to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Homepage sections

Chooses which homepage sections appear and changes their display order.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-158 | Homepage section order | section | Homepage section order | Lists every allowed section, including hidden ones, in position order with move controls. | — | ☐ | ☐ | ☐ | ☐ | The Announcements row has no switch; it shows Shown or Hidden and a Change in Announcements link instead.<br>Options: Homepage hero; Projects; Finances; Documents; Officers; Announcements<br>Source: src/components/admin/settings/settings-client.tsx |
| S-159 | Hero stays first | text | Hero stays first | Explains that Hero cannot be hidden or moved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-160 | Section keyboard help | text | Section keyboard help | Shows that Alt+Arrow keys move a focused visible section. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-161 | Show events in the homepage hero | switch | Show events in the homepage hero | Turns the public hero event showcase on or off. | On screen only | ☐ | ☐ | ☐ | ☐ | Public reader: AbstractHero.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-162 | Announcements visibility status | text | Announcements visibility status | Shows Shown or Hidden after the Announcements name, following the single announcement switch. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-163 | Change in Announcements | button | Change in Announcements | Scrolls to and focuses the announcement switch in the Announcements card. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-164 | Show Homepage hero | switch | Show Homepage hero | Includes or hides the homepage hero section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Hero switch is checked and disabled.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-165 | Show Projects | switch | Show Projects | Includes or hides the projects section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-166 | Show Finances | switch | Show Finances | Includes or hides the finances section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-167 | Show Documents | switch | Show Documents | Includes or hides the documents section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-168 | Show Officers | switch | Show Officers | Includes or hides the officers section on the public homepage. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-169 | Move Homepage hero up | icon button | Move Homepage hero up | Moves the visible homepage hero section one place earlier, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the first movable position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-170 | Move Projects up | icon button | Move Projects up | Moves the visible projects section one place earlier, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the first movable position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-171 | Move Finances up | icon button | Move Finances up | Moves the visible finances section one place earlier, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the first movable position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-172 | Move Documents up | icon button | Move Documents up | Moves the visible documents section one place earlier, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the first movable position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-173 | Move Officers up | icon button | Move Officers up | Moves the visible officers section one place earlier, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the first movable position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-174 | Move Announcements up | icon button | Move Announcements up | Moves the visible announcements section one place earlier, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the first movable position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-175 | Move Homepage hero down | icon button | Move Homepage hero down | Moves the visible homepage hero section one place later, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the last position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-176 | Move Projects down | icon button | Move Projects down | Moves the visible projects section one place later, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the last position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-177 | Move Finances down | icon button | Move Finances down | Moves the visible finances section one place later, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the last position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-178 | Move Documents down | icon button | Move Documents down | Moves the visible documents section one place later, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the last position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-179 | Move Officers down | icon button | Move Officers down | Moves the visible officers section one place later, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the last position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |
| S-180 | Move Announcements down | icon button | Move Announcements down | Moves the visible announcements section one place later, while keeping Hero fixed first. | On screen only | ☐ | ☐ | ☐ | ☐ | 44 by 44 pixel target; disabled at the last position or when the row is hidden.<br>Source: src/components/admin/ui/fields.tsx |

### Region: Footer

Edits the statement and contact details shown at the bottom of public pages.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-181 | Footer settings | section | Footer settings | Groups the public footer copy and board identity fields. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-182 | Footer quote | textarea | Footer quote | Edits footer quote in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: footerQuote.<br>Shown at the bottom of every public page.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-183 | Footer quote character counter | text | Footer quote character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-footerQuote-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-184 | Reset Footer quote to default | button | Reset Footer quote to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-185 | Organization name | input(text) | Organization name | Edits organization name in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: footerOrganization.<br>Shown in the public site footer.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-186 | Organization name character counter | text | Organization name character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-footerOrganization-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-187 | Reset Organization name to default | button | Reset Organization name to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-188 | Address line | input(text) | Address line | Edits address line in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: footerAddress.<br>Shown below the organization name in the footer.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-189 | Address line character counter | text | Address line character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-footerAddress-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-190 | Reset Address line to default | button | Reset Address line to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-191 | Tagline | input(text) | Tagline | Edits tagline in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: tagline.<br>Used in the public site description and footer brand.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-192 | Tagline character counter | text | Tagline character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-tagline-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-193 | Reset Tagline to default | button | Reset Tagline to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-194 | Portal title | input(text) | Portal title | Edits portal title in the shared settings form; Save changes submits it with every other setting. | On screen only | ☐ | ☐ | ☐ | ☐ | Setting key: boardTitle.<br>Used in the public site title and footer link name.<br>Input stays limited to 280 characters by server validation; the visible counter reports overflow.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-195 | Portal title character counter | text | Portal title character counter | Shows the current character count or the exact number of characters over the 280-character limit. | — | ☐ | ☐ | ☐ | ☐ | Counter id: settings-boardTitle-count.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-196 | Reset Portal title to default | button | Reset Portal title to default | Fills the field with its shared default; the value is applied only after Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Visible only when this value differs from DEFAULT_SITE_SETTINGS.<br>Source: src/components/admin/settings/settings-client.tsx |

### Region: Terms

Manages academic terms and the public default. Draft and archived terms stay hidden.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-197 | Add term | button | Add term | Creates a draft with a label, school year, semester and dates. Versions protect edits and lifecycle changes; History pages the audit log. | — | ☐ | ☐ | ☐ | ☐ | Only published terms can be current. Choose another current term before archiving. Archive requires a reason; Restore publishes again.<br>Source: src/components/admin/settings/terms-section.tsx |
| S-198 | Terms | text | Terms | Lists each term with dates, publication status and the Current badge. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/page.tsx |
| S-199 | No term fields changed. | notice | No term fields changed. | Identifies a review with no field changes. Closing a modified term offers Keep editing and Discard changes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/terms-section.tsx |
| S-200 | .admin-terms-discard-actions | feature | .admin-terms-discard-actions | Keeps the unsaved-term discard controls inside the dialog footer on narrow screens. | — | ☐ | ☐ | ☐ | ☐ | Source: styles/admin-page-terms.css |
| S-201 | Public field mapping | text | Public field mapping | Maps every exposed text field to its public route and element; the browser audit saves distinct values, verifies each output and restores the originals. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/public-field-map.ts |

### Region: Recent changes

Lists up to ten saved settings changes from the admin audit reader.
Source: app/(admin)/admin/settings/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-202 | Settings audit changes | list | Settings audit changes | Shows the newest five saved settings changes, each naming the changed field labels with its saved time on the right; a Show all disclosure reveals the rest. | — | ☐ | ☐ | ☐ | ☐ | Reads adminReader.listAudit(200), filters site_settings entries and keeps the newest ten.<br>More than three changed fields reads as two labels plus a count, e.g. admin changed Big headline, Short introduction and 3 more.<br>A reset to defaults reads admin reset all settings to their starting values; audit data without a detectable difference keeps admin saved settings.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-203 | Show all changes | button | Show all changes | Reveals every loaded settings change beyond the newest five; collapses back with Show less. | On screen only | ☐ | ☐ | ☐ | ☐ | Shown only when more than five entries are loaded.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-204 | No settings changes yet | empty state | No settings changes yet | Explains that saved site setting changes will appear here. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-205 | Recent changes are unavailable | error message | Recent changes are unavailable | Shows a plain status when the audit reader fails without hiding the settings form. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Region: Reset everything

Confirms replacing every site setting with the shared defaults before saving.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-206 | Reset all settings to default | button | Reset all settings to default | Opens a dialog that names the settings replaced by the reset. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-D1 | Discard unsaved changes? | dialog | Discard unsaved changes? | Asks whether to discard the current settings draft before replacing it with the saved baseline. | — | ☐ | ☐ | ☐ | ☐ | Opened by S-214.<br>Source: src/components/admin/ui/form-actions.tsx |

#### Dialog: Discard unsaved changes?

Asks whether to discard the current settings draft before replacing it with the saved baseline. (opened by `S-214`).
Source: src/components/admin/ui/form-actions.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-207 | Stay | button | Stay | Closes the discard prompt and keeps the current draft. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| S-208 | Discard | button | Discard | Replaces the current draft with the last saved settings. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-D2 | Reset all settings to default? | dialog | Reset all settings to default? | Names the homepage words, section order, announcements, footer details and saved term labels that the reset replaces. | — | ☐ | ☐ | ☐ | ☐ | Opened by S-206.<br>Source: src/components/admin/ui/dialogs.tsx |

#### Dialog: Reset all settings to default?

Names the homepage words, section order, announcements, footer details and saved term labels that the reset replaces. (opened by `S-206`).
Source: src/components/admin/ui/dialogs.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The displayed current term still comes from the published term list.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-209 | Reset confirmation details | text | Reset confirmation details | Explains that the reset fills the form and must still be saved. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-210 | Keep current settings | button | Keep current settings | Closes the dialog and leaves the current form values unchanged. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-211 | Reset all settings to default | button | Reset all settings to default | Fills all site settings with DEFAULT_SITE_SETTINGS; no write occurs until Save changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/settings-client.tsx |

### Region: Single settings form save

Shows dirty and pending state, blocks invalid values, and saves all supported fields with one server action.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-212 | One form for all settings | feature | One form for all settings | Keeps all page inputs in one form and one submit action. | — | ☐ | ☐ | ☐ | ☐ | There is no separate save form.<br>Source: src/components/admin/settings/settings-client.tsx |
| S-213 | Unsaved changes | text | Unsaved changes | Appears in the sticky form action bar while the draft differs from its last saved baseline. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| S-214 | Discard | button | Discard | Opens the kit confirmation when the form is dirty; confirmed discard restores the saved baseline. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| S-215 | Save changes | button | Save changes | Submits the entire form once through saveSiteSettingsAction. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/actions.ts |
| S-216 | Saving settings | loading state | Saving settings | Shows the Save changes button as busy and prevents a second submit while the action is pending. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/form-actions.tsx |
| S-217 | Settings error summary | error message | Settings error summary | Shows field errors at the start of the form and focuses the invalid field. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/core.tsx |
| S-218 | Saved in test mode | toast | Saved in test mode | Confirms the sandbox store accepted the settings without claiming a live save. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toast.tsx |
| S-219 | Saved | toast | Saved | Confirms the live store accepted the settings. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/toast.tsx |
| S-220 | Settings save failure | error message | Settings save failure | Shows the DAL error message and field errors when settings cannot be saved. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/actions.ts |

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
| S-226 | Sandbox corrections test control | feature | Sandbox corrections test control | Provides a hidden, super-admin-only control for the local e2e sandbox and preserves the exact setting value around each test. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/corrections-e2e-test-control.tsx |
| S-227 | Loading settings | loading state | Loading settings | Renders the shared loading skeleton and the Settings page title while the reader loads. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/loading.tsx |
| S-228 | Settings could not load | error message | Settings could not load | Renders the shared load error with Retry and the Settings page title when the settings reader fails. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/error.tsx |

### Region: Settings page acceptance

Tracks the key product and usability requirements for the Settings page.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-01 | Settings page heading | feature | Settings page heading | Shows one Settings h1 and a plain sentence describing the page. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-02 | Responsive settings form | feature | Responsive settings form | Fits 320, 390, 768, 1024 and 1440 pixel viewports without horizontal document overflow. Character counters sit 20 pixels above the next field label at every width. | — | ✅ | ✅ | ⚠️ | ☐ | Source: styles/admin-page-settings.css |
| S-03 | One form saves all settings | feature | One form saves all settings | Saves the Big headline, Footer quote and all other visible values with one settings action. | — | ✅ | ✅ | ⚠️ | ☐ | Source: app/(admin)/admin/settings/actions.ts |
| S-04 | Homepage section controls | feature | Homepage section controls | Shows every allowed section, keeps Hero first and supports pointer and Alt+Arrow ordering. The Announcements row keeps its position with no switch: a Shown or Hidden status plus a link that focuses the single announcement switch. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-05 | Public footer copy | feature | Public footer copy | Shows the configured statement, organization, address and tagline in the public footer. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/public/public-site-settings.ts |
| S-06 | Published current term | feature | Published current term | Shows the term list result as read-only and explains its source. | — | ✅ | ✅ | ⚠️ | ☐ | Source: app/(admin)/admin/settings/page.tsx |
| S-07 | Recent settings changes | feature | Recent settings changes | Shows the newest five audit entries naming the changed field labels, with a Show all disclosure for the rest, plus an empty state and an unavailable state. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/server/admin/reader.ts |
| S-08 | Confirmed reset | feature | Confirmed reset | Confirms a full reset and applies the shared defaults only after Save changes. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-client.tsx |
| S-09 | Settings validation | feature | Settings validation | Shows over-limit character counts, an error summary and focus on the first invalid field. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/settings/settings-helpers.ts |
| S-10 | Honest save result | feature | Honest save result | Shows Saved in test mode for sandbox writes and Saved for live writes. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/admin/ui/toast.tsx |
| S-11 | Public copy behavior | feature | Public copy behavior | Shows saved headline, section titles, section order and footer copy while defaults keep the existing public appearance. | — | ✅ | ✅ | ⚠️ | ☐ | Source: src/components/public/public-site-settings.ts |

### Region: Officer accounts and email tabs

Renders officer account management and SMTP delivery administration as Settings tabs instead of separate workspace cards.
Source: src/components/admin/settings/settings-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: src/server/admin/settings-roster-access.ts resolves who may open /admin/roster and whether the session holds current roster operator access.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S-229 | usePanelDraft | feature | usePanelDraft | Guards navigation while edits are unsaved or a request is pending. Reports the active panel state to Settings and clears it when the panel closes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/panel-draft.ts |
| S-230 | claimSmtpTest | feature | claimSmtpTest | Limits test email requests to one per minute. Reports an unconfirmed delivery separately from a known failure or successful send. | — | ☐ | ☐ | ☐ | ☐ | Source: app/api/admin/settings/smtp/route.ts |
| S-231 | Officer accounts tab | feature | Officer accounts tab | Renders AccountSetupClient in the super-admin-only Officer accounts tab with the server-fetched account list and the Settings page refreshAccounts server action; the panel mounts only while the tab is active, and a standalone /admin/settings/accounts request redirects here. | — | ☐ | ☐ | ☐ | ☐ | Tab id: accounts. Hidden from Settings editors who are not super admins.<br>Source: app/(admin)/admin/settings/page.tsx |
| S-232 | Officer account list server fetch | feature | Officer account list server fetch | Loads adminReader.for(access).listAdminAccounts() when a super admin opens the Officer accounts tab and passes initialAccounts plus the refreshAccounts server action to AccountSetupClient; an unavailable list stays null for the client refresh notice. | — | ☐ | ☐ | ☐ | ☐ | The Settings page owns account loading and the guarded refresh action.<br>Source: app/(admin)/admin/settings/page.tsx |
| S-233 | Old student roster address | feature | Old student roster address | Redirects /admin/settings/roster to /admin/roster, which checks access itself. | — | ☐ | ☐ | ☐ | ☐ | Redirect target: /admin/roster.<br>Source: app/(admin)/admin/settings/roster/page.tsx |
| S-234 | Email (SMTP) tab | feature | Email (SMTP) tab | Renders EmailSettingsSection in the super-admin-only Email (SMTP) tab; the panel mounts only while the tab is active and /api/admin/settings/smtp keeps its existing Settings-section guard and request contract. | — | ☐ | ☐ | ☐ | ☐ | Tab id: email. Hidden from Settings editors who are not super admins.<br>Source: app/(admin)/admin/settings/page.tsx |
| S-235 | Officer accounts URL redirect | feature | Officer accounts URL redirect | Requires super-admin access, then redirects /admin/settings/accounts to /admin/settings?tab=accounts without rendering account controls. | — | ☐ | ☐ | ☐ | ☐ | Redirect target: /admin/settings?tab=accounts.<br>Source: app/(admin)/admin/settings/accounts/page.tsx |
| S-236 | Email settings URL redirect | feature | Email settings URL redirect | Requires super-admin access, then redirects /admin/settings/email to /admin/settings?tab=email without rendering SMTP controls. | — | ☐ | ☐ | ☐ | ☐ | Redirect target: /admin/settings?tab=email.<br>Source: app/(admin)/admin/settings/email/page.tsx |
| S-237 | Legacy workspace anchors | feature | Legacy workspace anchors | Selects the matching Settings tab from the old #officer-accounts and #email-smtp card anchors, then scrolls to the panel wrapper that now carries the anchor; an unavailable tab is ignored. | — | ☐ | ☐ | ☐ | ☐ | Anchors: #officer-accounts, #email-smtp. #student-roster opens /admin/roster.<br>Source: src/components/admin/settings/settings-tab-state.ts |
| S-238 | Roster access helper | feature | Roster access helper | getRosterAccess(access) returns canView for council admins, officers with Clearance and roster operators, plus the connected, operatorAuthorized and canManageAccounts props. Only operators receive student data. | — | ☐ | ☐ | ☐ | ☐ | Used by /admin/roster.<br>Source: src/server/admin/settings-roster-access.ts |

## 18. ACC Officer accounts (`/admin/settings?tab=accounts`)

Purpose: Invite council officers, choose the sections they can use, and manage their sign-in access and setup links in the Settings Officer accounts tab.

Source: app/(admin)/admin/settings/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: The standalone /admin/settings/accounts address requires super-admin access and redirects to /admin/settings?tab=accounts. Account management opens in the Officer accounts tab.<br>The Settings page server-fetches the account list when this tab is active and owns the refreshAccounts server action; AccountSetupClient receives initialAccounts and refreshAccounts from that page and renders without a duplicate page title.<br>Primary-administrator access is required. Enabling the Clearance section gives a durable primary administrator or officer account the clearance desk, sign-off and setup without a separate clearance access grant or office assignment. Selecting Clearance is the clearance account approval; no extra approval step is required. Legacy stored permissions still govern another person's signature, override, manual verification and abandoned-case recovery.<br>Invitations and regenerated setup links may email the intended person if email is configured. The UI does not establish email delivery.<br>A setup link is a credential. Share only with its intended owner through a trusted channel; do not put it in help records or screenshots.<br>After an unknown result, refresh and review the account list before another explicit action. Repeating an invitation can rotate its setup link; no automatic retry is authorized.

Elements listed: 8 (0 dialogs)

### Region: Account access

Separates invitation, access changes, credential regeneration and uncertain-result review.
Source:
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ACC-101 | AdminAccountsPage redirect | feature | AdminAccountsPage redirect | Requires super-admin access, then redirects to /admin/settings?tab=accounts; it renders no account controls itself and the Settings page owns the account fetch. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/settings/accounts/page.tsx |
| ACC-102 | Officer email | input(email) | Officer email | Enter the real council officer's email. Choose needed sections explicitly; no sections are selected for a new invitation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-103 | Create invitation | button | Create invitation | After explicit confirmation of possible email, creates the invitation with the selected sections. Choosing Clearance enables the clearance desk, sign-off and setup without a separate clearance access grant or office assignment. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-104 | Save account access | button | Save account access | Explicitly saves selected sections and enabled status. Disabling requires a reason; access changes sign the person out. Review the result before making another change. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-105 | Regenerate setup link | button | Regenerate setup link | Requires confirmation: invalidates the previous setup link, signs the account out and may email the person if email is configured. Use only after reviewing the current account state. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-106 | Refresh accounts for review | button | Refresh accounts for review | Reloads the current account list through the Settings page refreshAccounts server action after an uncertain outcome. Review it and explicitly confirm the review before another change; refreshing does not prove email delivery. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-107 | Account list unavailable. Refresh to continue. | notice | Account list unavailable. Refresh to continue. | Shows when the account list could not be loaded and directs the administrator to Refresh list before continuing. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |
| ACC-108 | Copy setup link | button | Copy setup link | Copies the displayed one-time credential for secure sharing with its intended owner. Dismiss it when finished; leaving this page clears the displayed link. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/account-setup-client.tsx |

## 19. RST Student roster (`/admin/roster`)

Purpose: Find students, add or correct their term details and review exactly what will change before saving.

Source: app/(admin)/admin/roster/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Settings access alone does not grant access to student records. The server verifies the setup scope, signed operator session and current term read and configure authority. A durable primary administrator or an active officer with the Clearance section needs no separate import grant.<br>The page has its own menu item below Officers, shown to council admins and officers with Clearance. Old Settings links redirect to it. The local sandbox opens an in-memory sample. Read-only mode keeps search and export available. Disconnected and unauthorized screens return no student list.<br>With term profiles, the name, program, year and archive status apply to this term. Clearance keeps the verified identity. New attendance and payment lists use the active directory. Existing lists and history stay intact. An older database supports additions only.<br>Changes remain local until Save. Leaving with a draft opens the navigation guard. A source note alone does not trigger it.

Elements listed: 60 (4 dialogs)

### Region: Access and navigation

Shows the access state, any unsaved or unfinished save, and a quiet link to clearance setup below the table.
Source: src/components/admin/settings/student-roster-section.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-101 | StudentRosterPage | feature | StudentRosterPage | Opens for council admins and officers with Clearance. Other requests fail closed. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/roster/page.tsx |
| RST-102 | StudentRosterSection | feature | StudentRosterSection | Shows the roster only when connected and authorized. A stale revision requires a fresh comparison before saving. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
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
| RST-123 | Download saved CSV | button | Download saved CSV | Exports filtered saved records without pending edits. Unavailable in the Unsaved changes view. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/directory.tsx |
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
Notes: Files can contain up to 5,000 students and 10 MB. Choose batches of up to 2,000 rows. The term limit includes archived students.<br>The preview lists the rows to fix first, then added, edited and unchanged students, 25 at a time. IDs appear as they will be saved. Any column that is not used is named.<br>Loading adds to the unsaved changes and never removes one. Undo reverses the whole load.<br>New students need the school format 23-1-00241. Other shapes are flagged in the cell, in Next problem and in Review. Students saved with an older ID style stay valid and can be re-imported.<br>A block pasted directly into the grid uses its ID header or the ID starting column to match students. One ID pasted into an unsaved student's ID cell corrects that student. Blank details preserve existing values. Blocks without IDs follow the visible row order.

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
| RST-137 | Load changes | button | Load changes | Shows the number of added and edited students, or Nothing to load. Puts them in the table as unsaved changes. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/import-file.tsx |

### Region: Review changes

Previews only the pending rows. Unresolved students can be corrected or excluded while the rest proceed.
Source: src/components/admin/settings/roster/review.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-141 | Review and save | button | Review and save | Appears with the number of unsaved changes, in a bar above the tab bar on phones. Opens a read-only server preview with totals and before-and-after values in groups of 50. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/student-roster-section.tsx |
| RST-D3 | Review and save | dialog | Review and save | Requires a source note and explicit approval of the exact IDs. The server checks the source digest again before staging. | — | ☐ | ☐ | ☐ | ☐ | Opened by RST-141.<br>Source: src/components/admin/settings/roster/review.tsx |
| RST-150 | matchesReview | feature | matchesReview | Rejects an unexpected staged result so the officer can inspect the original operation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/request.ts |

#### Dialog: Review and save

Requires a source note and explicit approval of the exact IDs. The server checks the source digest again before staging. (opened by `RST-141`).
Source: src/components/admin/settings/roster/review.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-142 | Back to roster | button | Back to roster | Keeps exclusions, corrections and reasons in the draft for the next preview. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-143 | Source note | input(text) | Source note | Identifies the batch source. Individual file evidence takes priority for each row. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-144 | Correct student ID | input(text) | Correct student ID | Changes a proposed ID for this review while preserving the original source row. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-145 | Same student, use this name | checkbox | Same student, use this name | Council admins only; other officers are asked to go to one. Acknowledges a verified ID with a different name in another term. Requires a reason and term profiles. The earlier name stays private. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-146 | Exclude from this save | checkbox | Exclude from this save | Leaves the row out of the save, clears its correction and requires a reason. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-147 | Check corrections | button | Check corrections | Revalidates decisions and retained rows. A stale review clears obsolete decisions and keeps the source rows. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-148 | I checked the exact student IDs and approve these changes | checkbox | I checked the exact student IDs and approve these changes | Enables Save only after the preview and source checks pass. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |
| RST-149 | Save | button | Save | Stages an audited plan. Confirms only when the returned IDs, names, source positions and profiles match the approved changes. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/review.tsx |

### Region: Unfinished saves and receipts

Keeps pending and unconfirmed operations locked. Check the original handle before taking another action.
Source: src/components/admin/settings/roster/confirmation.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The server discovers up to 4,999 active handles in one scoped read. Overflow, malformed claims or conflicting receipts stop discovery.<br>Browser storage holds operation identifiers and recovery state only. Invalid legacy recovery entries stay untouched and block writes.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RST-151 | Check save result | button | Check save result | Reads the original handle without replay. An applied result opens its historical receipt. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-152 | Dismiss expired save | button | Dismiss expired save | Dismisses a server-confirmed expired handle and checks for another outstanding operation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-153 | Dismiss unfinished save | button | Dismiss unfinished save | Dismisses a handle the server reports as unknown. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
| RST-154 | Save these changes | button | Save these changes | Requires fresh approval of a recovered review before claiming and applying the original plan. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/confirmation.tsx |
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

Elements listed: 86 (0 dialogs)

### Region: Admin APIs and server actions

Maps the current admin write endpoints and the message status server action.
Source: app/api/admin/projects/route.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-101 | documentScope | list item template | documentScope | Rechecks the term after finding a project or meeting and rejects a changed project address. Public downloads check the requested file again and exclude hidden project documents. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/document-uploads.ts |
| X-01 | Admin code split into per-page modules | feature | Admin code split into per-page modules | Tracks the split of admin routes and page modules. | — | ✅ | ✅ | — | ✅ | 5a32a65.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-102 | Admin HTTP route inventory | list | Admin HTTP route inventory | Lists all current app/api/admin/* endpoints: projects (PATCH), site-settings (GET/PUT), media (POST), settings/smtp (GET/POST), settings/roster (POST), payments/* (route, proof, upgrade), event-attendance/* (route, excuses, scanner), clearance/setup (POST), clearance/desk (POST), and clearance/print (POST), alongside public API routes such as POST /api/feedback. The retired clearance/setup/offices endpoint is gone. | — | ☐ | ☐ | ☐ | ☐ | Officers, messages, records, expenses, meetings, terms, and account access continue using guarded Next.js server actions rather than app/api/admin HTTP routes.<br>POST /api/admin/clearance/setup rejects retired *_roster actions with HTTP 400; student roster operations live exclusively at POST /api/admin/settings/roster.<br>The Student roster page and the Settings Email (SMTP) tab use the existing Settings HTTP endpoints. Officer account management uses guarded server actions; selecting the Clearance section enables desk, sign-off and setup without a separate clearance access grant, and term rollover clears that section for departing officers. Environment-only super administrators cannot open operational Clearance; the direct page explains that a hosted officer or primary administrator account is required.<br>The clearance_office_administration function was removed, including its execute grants. Historical office assignment and grant tables remain for audit. The migration deactivates every active legacy Clearance grant. The old setup URL remains as a compatibility redirect.<br>Options: PATCH /api/admin/projects; GET, PUT /api/admin/site-settings; POST /api/admin/media; GET, POST /api/admin/settings/smtp; POST /api/admin/settings/roster; GET, POST /api/admin/payments (+ /proof GET, /upgrade GET/POST); GET, POST /api/admin/event-attendance (+ /excuses, /scanner); POST /api/admin/clearance/setup; POST /api/admin/clearance/desk; POST /api/admin/clearance/print<br>Source: app/api/admin/projects/route.ts |
| X-103 | Project visibility PATCH | list item template | Project visibility PATCH | Checks a guarded admin mutation, reads a bounded JSON body, strips and forwards an optional reason in MutationCtx (hiding public details needs at least 10 characters in the store), validates project visibility, and delegates to AdminStore; live mode returns saved project visibility and sandbox mode returns preview=true. | — | ☐ | ☐ | ☐ | ☐ | Reason forwarding added in DAL3b; covered by tests/api-admin-errors.test.ts.<br>Source: app/api/admin/projects/route.ts |
| X-104 | Site settings GET and PUT | list item template | Site settings GET and PUT | GET requires an admin session and reads site settings. PUT guards and validates the request, calls AdminStore, then reports either a live save or a sandbox preview. | — | ☐ | ☐ | ☐ | ☐ | PersistentSettingsForm submits PUT to this route.<br>Source: app/api/admin/site-settings/route.ts |
| X-105 | Message status server action | list item template | Message status server action | Validates a message ID and status, guards the mutation, calls AdminStore.setMessageStatus, and revalidates /admin/messages and /admin on success. | — | ☐ | ☐ | ☐ | ☐ | message-detail.tsx calls setMessageStatusAction; the result uses the configured sandbox or live admin store.<br>Source: src/server/admin/actions/messages.ts |
| X-106 | Officer create and edit preview boundary | list item template | Officer create and edit preview boundary | The officers page still reads fixtureRepository and uses PrototypeFormDialog; guarded officer Server Actions now write through the shared admin store, but this UI does not call them yet. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/officers/page.tsx |

### Region: Authentication and request guard

Documents sign-in, session checks, origin checks, mutation throttling, actor identity, and bounded request parsing.
Source: app/(site)/(public)/access/actions.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-107 | Access login and logout server actions | list item template | Access login and logout server actions | Authenticates an account, checks request origin and throttling, creates or revokes a signed session cookie, and redirects between /access and /admin. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(site)/(public)/access/actions.ts |
| X-108 | Local admin account and session implementation | list item template | Local admin account and session implementation | Validates configured account shapes; verifies credentials with scrypt and timing-safe comparison; signs sessions; checks expiry, origin binding, and per-process login/write throttles. | — | ☐ | ☐ | ☐ | ☐ | Session lifetime is one hour with a 30-minute idle window for version-2 account sessions.<br>Source: src/lib/auth/local-auth.ts |
| X-109 | Page session guard | list item template | Page session guard | Checks the account session and request host; redirects unauthenticated page requests to /access. | — | ☐ | ☐ | ☐ | ☐ | Source: src/lib/auth/require-admin.ts |
| X-110 | Mutation guard and actor context | list item template | Mutation guard and actor context | Requires an admin actor (env super admin or officer session), checks same-origin, enforces the single namespace-to-section table with unknown namespaces failing closed, applies a namespaced write throttle, and returns actor and request ID context. | — | ☐ | ☐ | ☐ | ☐ | Guard namespaces: admin-expenses, admin-records, admin-meetings, admin-messages, admin-projects, admin-officers map to their sections; admin-terms, admin-settings and site-settings map to settings; admin-access is super admin only.<br>Source: src/server/admin/guard.ts |
| X-111 | Bounded JSON reader | list item template | Bounded JSON reader | Rejects missing, malformed, or oversized JSON request bodies; default maximum is 65,536 bytes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/lib/auth/api-input.ts |

### Region: Admin data layer and repositories

Maps the shared store interface, sandbox and Supabase adapters, and fixture-backed page data.
Source: src/server/admin/store.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-112 | AdminStore contract and result types | list item template | AdminStore contract and result types | Defines message notes/status, public feedback submission, audit appends, project create/update/visibility, expense, record, meeting/attendance and officer commands, site settings, audit reads, terms, private admin settings, corrections, deletes, entity history, and typed live/sandbox results. MutationCtx carries an optional reason saved on sandbox audit entries and sent as x-admin-reason-b64 to Supabase. | — | ☐ | ☐ | ☐ | ☐ | HistoryKind includes account for the officer-access ledger.<br>Source: src/server/admin/store.ts |
| X-113 | Store mode selection | list item template | Store mode selection | getAdminStore() returns SupabaseAdminStore when Supabase configuration and the service-role key are present; otherwise it returns SandboxAdminStore only when the explicit sandbox gate permits it (NODE_ENV=test, or NODE_ENV=development with FTE_DATA_MODE=sandbox and no Supabase configuration), and fails closed by throwing database unavailable on missing or partial configuration. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/get-store.ts |
| X-114 | Sandbox admin store | list item template | Sandbox admin store | Seeds cloned messages, projects, expenses, records, meetings, officers, settings, and audit state in process memory; command writes update this sandbox state and append before/after audit entries. | — | ☐ | ☐ | ☐ | ☐ | Process-memory sandbox data is not the live site database.<br>Source: src/server/admin/sandbox-store.ts |
| X-115 | Supabase admin store | list item template | Supabase admin store | Uses server-side service-role REST requests for projects, expenses, records, meetings, attendance, officers, messages, settings and audit reads; mutation requests include actor and request IDs for the database audit triggers. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/supabase-store.ts |
| X-116 | Admin reader | list item template | Admin reader | Exposes messages, projects with merged detail data, expenses and funds, records, meetings with derived status and attendance, officers with attendance counts, settings, and audit reads. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/reader.ts |
| X-117 | Fixture repository and page data | list item template | Fixture repository and page data | The officers and messages routes call fixtureRepository for officer profiles, attendance, meetings, and message rows. | — | ☐ | ☐ | ☐ | ☐ | Public reads still use fixtures. When they move to Supabase, filter expenses with status <> 'Voided' and officers with active = true.<br>Source: src/domain/repository.ts |
| X-07 | Project admin commands | feature | Project admin commands | Validates project create and partial update input, generates sequential IDs using current-year lookup and unique slugs scoped to the current term, validates SDGs, atomically merges live detail JSON, and records guarded sandbox or trigger-backed live writes. | — | ✅ | ✅ | — | ☐ | Includes slug and ID generation plus SDG validation. Live ID lookup is limited to the current year; slug collision checks follow the database's current-term uniqueness.<br>Source: src/server/admin/actions/projects.ts |
| X-08 | Expense and funds commands | feature | Expense and funds commands | Creates and edits Approved expenses, publishes or voids entries, parses peso values at the action boundary, and excludes voided entries from funds spent totals. | — | ✅ | ✅ | — | ☐ | Published expenses cannot be edited; voiding requires a reason of at least 10 characters. The finances opening comes from the current academic term.<br>Source: src/server/admin/actions/expenses.ts |
| X-09 | Official record commands | feature | Official record commands | Creates Draft records, edits record metadata, and enforces the allowed status transition graph. | — | ✅ | ✅ | — | ☐ | File bytes are not uploaded; filePath is optional metadata.<br>Source: src/server/admin/actions/records.ts |
| X-10 | Meeting and attendance commands | feature | Meeting and attendance commands | Creates and updates meetings, derives Upcoming/Today/Held from the date, and atomically stores explicitly marked attendance only for active officers. | — | ✅ | ✅ | — | ☐ | Unmarked officers display as Not recorded; inactive officers are not attendance options. A saved live change with an unreadable representation or failed roster refresh is marked mutationApplied and revalidated.<br>Source: src/server/admin/actions/meetings.ts |
| X-11 | Officer admin commands | feature | Officer admin commands | Creates and edits officers, retains their meeting history when deactivated, and excludes inactive officers from new attendance options. | — | ✅ | ✅ | — | ☐ | Email is optional and validated when provided.<br>Source: src/server/admin/actions/officers.ts |
| X-12 | Internal message notes | feature | Internal message notes | Adds validated internal notes through a guarded action, returns them in admin message reads, and appends them atomically in the trigger-audited live store. | — | ✅ | ✅ | — | ☐ | Notes are internal and are not included in public messages. Live appends use the service-role-only admin_add_message_note RPC to avoid lost concurrent updates; it locks the message and rejects malformed stored note arrays before appending. Malformed arrays also make reads unavailable. Retries after an ambiguous network failure may append a duplicate because the RPC has no idempotency key.<br>Source: src/server/admin/actions/messages.ts |
| X-118 | Academic term commands | feature | Academic term commands | Lists terms, resolves the current term from the stored flag with a date-rule fallback, creates terms with year and overlap checks, edits dates and opening funds, and swaps the current flag with an audit entry. Term writes (create, edit, publish, opening funds, make-current) are super admin only through the admin-terms guard namespace; term reads stay available with the settings section. | — | ☐ | ☐ | ☐ | ☐ | The sandbox seeds fixture terms with the fixture current term flagged. The finances opening comes from the current term. Term ids and slugs follow the fixture pattern. Covered by tests/admin-dal3c.test.ts (officer with settings is denied admin-terms).<br>Source: src/domain/terms.ts |
| X-119 | Admin section permissions | feature | Admin section permissions | Defines the admin sections, reports the signed-in super admin with all sections, guards each admin page by section, and gates the corrections switch behind the super admin. | — | ☐ | ☐ | ☐ | ☐ | Every env account is a super admin for now; officer roles arrive later by changing only the internals. The layout passes sections and identity to the shell.<br>Source: src/server/admin/permissions.ts |
| X-120 | Correction and deletion commands | feature | Correction and deletion commands | Applies a correction patch, reason, and history event in one operation. Super admins can move supported items to Trash for 7 days. Officers with the relevant section can request deletion through the Approvals queue. | — | ☐ | ☐ | ☐ | ☐ | Corrections are off by default. Permanent deletion and deletion requests require a reason of at least 10 characters. The approval decision checks the captured version, scope, and confirmation.<br>Source: src/server/admin/actions/corrections.ts |
| X-121 | Entity history | feature | Entity history | Maps audit entries to the latest critical events per item, hides routine edits, and serves them through a read-only action that needs a session and section permission. listEntityHistoryPage returns newest-first pages of 10 with a before cursor and hasOlder; events carry actorDisplayName (Unknown admin fallback) and ISO time for Asia/Manila formatting; the settings kind records coalesced public-site text saves and current-term changes. | — | ☐ | ☐ | ☐ | ☐ | Shows created, published, unpublished, status changes, voids, corrections, deletes and deactivations with the saved reason. Audit entries also carry the reason. Covered by tests/admin-dal3c.test.ts (23-event paging).<br>Source: src/server/admin/history.ts |
| X-122 | Private admin settings and corrections switch | feature | Private admin settings and corrections switch | Reads and saves the private admin settings row through a super-admin-only action; the corrections switch stays off by default. | — | ☐ | ☐ | ☐ | ☐ | The admin_settings table has no public policies and is service-role only. Sandbox defaults to corrections off.<br>Source: src/server/admin/actions/admin-settings.ts |
| X-123 | Correction conflicts and deletion versions | feature | Correction conflicts and deletion versions | Corrections and permanent deletion compare the expected version with the current item. An approval keeps its captured version and term when it runs the deletion. | — | ☐ | ☐ | ☐ | ☐ | Versions are per-item ISO stamps bumped on every write; the UI passes the rendered version back.<br>Source: src/server/admin/delete-policy.ts |
| X-124 | Term finance and public finance readers | feature | Term finance and public finance readers | getTermFinance returns opening, inflow, spent, committed, balance plus the documented spent rules; getPublicFinance counts Published only so the UI can compare honestly. | — | ☐ | ☐ | ☐ | ☐ | Spent sums non-voided expenses (Approved counts); voided never counts; committed is disjoint from spent.<br>Source: src/server/admin/finance.ts |
| X-125 | Permission-filtered dashboard data | feature | Permission-filtered dashboard data | getDashboardData takes the access object and omits finance, messages, officers and activity sections the account may not see; super-admin data never reaches other roles. | — | ☐ | ☐ | ☐ | ☐ | Activity entries map to sections by action and entity type; unmapped entries are super-admin-only.<br>Source: src/server/admin/dashboard.ts |
| X-126 | Access lifecycle states and invite expiry | feature | Access lifecycle states and invite expiry | Accounts carry invited, active and off states with a server-supplied invite expiry; duplicate invites leave the account unchanged; explicit resend rotates the link; own-access revocation is blocked and revocation needs a reason. | — | ☐ | ☐ | ☐ | ☐ | Officer email edits warn when a login account uses a different email.<br>Source: src/server/admin/admin-accounts.ts |
| X-127 | Email test status and saved-key removal | feature | Email test status and saved-key removal | Tracks not configured, configured but not tested, last test succeeded and last test failed with time and detail; test sends use saved values with an explicit recipient; removing the saved key needs confirmation. | — | ☐ | ☐ | ☐ | ☐ | Test mode never calls the provider for tests, invites, replies or notifications.<br>Source: src/server/admin/email.ts |
| X-128 | Paged history with display names and settings events | feature | Paged history with display names and settings events | Lists the newest history first, 10 per page with a before cursor and an older-events flag; resolves actor display names with an Unknown admin fallback; records public-site text saves and current-term changes. | — | ☐ | ☐ | ☐ | ☐ | Times stay ISO; the UI formats them in Asia/Manila.<br>Source: src/server/admin/history.ts |
| X-129 | Canonical site settings contract | list item template | Canonical site settings contract | Defines the council ID, defaults, allowed sections, field limits, parsing, validation, and database row mapping. | — | ☐ | ☐ | ☐ | ☐ | Settings page values are constrained to the fte-ssc council contract.<br>Source: src/domain/site-settings.ts |
| X-130 | Public site settings reader | list item template | Public site settings reader | Reads the public site_settings row through the anon REST client and falls back to built-in defaults when unavailable or invalid. | — | ☐ | ☐ | ☐ | ☐ | Source: src/domain/supabase-board-repository.ts |
| X-131 | Supabase credentials boundary | list item template | Supabase credentials boundary | Separates public anon REST client setup from the server-only service-role key reader used for admin writes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/lib/supabase/env.ts |

### Region: Database migrations and audit records

Tracks the listed 20260928 table grants, audit schema and triggers, and meeting-management fields.
Source: supabase/migrations/20260928000001_explicit_table_grants.sql
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-02 | Database migrations 20260928000001–5 | feature | Database migrations 20260928000001–5 | Tracks the admin-related database migrations for table grants, audit records, meeting fields and DAL-2 write support. | — | ⚠️ | ☐ | — | ☐ | 00001–00003 are authored, not applied; 00004 application state is unknown; 00005 is authored, not applied.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-03 | Audit log of admin changes | feature | Audit log of admin changes | Tracks the append-only admin audit table and its mutation writers. | — | ⚠️ | ☐ | — | ☐ | The database trigger audits DAL-1 and DAL-2 writes in the same transaction; migration application state remains separate from code state.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-132 | Explicit table grants | list item template | Explicit table grants | Revokes broad table privileges, leaves public read grants on selected tables, and grants server service_role DML; messages are not granted to anon or authenticated roles. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000001_explicit_table_grants.sql |
| X-133 | Append-only admin audit table | list item template | Append-only admin audit table | Creates admin_audit_log, enables row-level security, grants server service_role select/insert, and rejects update/delete operations. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000002_admin_audit_log.sql |
| X-134 | Meeting fields and attendance table | list item template | Meeting fields and attendance table | Adds meeting title, time, location, type, agenda, and minutes path fields plus term-scoped meeting_attendance rows and service-role grants. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000003_meeting_management_fields.sql |
| X-135 | Audit triggers | list item template | Audit triggers | Adds triggers for covered admin tables; each trigger records actor, action, entity, before/after values, and request ID from PostgREST request headers. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260928000004_admin_audit_triggers.sql |
| X-136 | DAL-2 write support migration | list item template | DAL-2 write support migration | Dynamically replaces expense, record and attendance status checks; adds expense void metadata, officer active state and service-role-only RPCs for atomic project-detail merges, active attendance writes and internal note appends. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. Public Supabase reads must filter Voided expenses and inactive officers when those reads replace fixtures.<br>Source: supabase/migrations/20260928000005_admin_write_support.sql |
| X-137 | Term current-flag and opening-funds migration | list item template | Term current-flag and opening-funds migration | Adds the current-term flag with one-current-per-council enforcement and the term opening funds column; backfills the flag from the date rule only when no term is flagged. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. The unique partial index keeps exactly one current term per council.<br>Source: supabase/migrations/20260929000001_term_current_opening.sql |
| X-138 | Private admin settings migration | list item template | Private admin settings migration | Creates the service-role-only admin settings table holding the corrections switch. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. No public policies; anon and authenticated roles have no grants.<br>Source: supabase/migrations/20260929000002_admin_settings.sql |
| X-139 | Audit reason migration | list item template | Audit reason migration | Adds the audit reason column and teaches the audit trigger to decode the base64 reason header; adds the academic-terms audit trigger. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. The reason header is trimmed and stored as null when empty.<br>Source: supabase/migrations/20260929000003_audit_reason.sql |
| X-140 | Officer accounts migration | list item template | Officer accounts migration | Creates the service-role-only admin_accounts table for officer logins, setup token hashes and session epochs. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied.<br>Source: supabase/migrations/20260929000004_admin_accounts.sql |
| X-141 | Council email settings migration | list item template | Council email settings migration | Adds council email columns to admin_settings plus the encrypted provider-key vault in admin_secrets. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied.<br>Source: supabase/migrations/20260929000005_admin_email.sql |
| X-142 | Message sender email migration | list item template | Message sender email migration | Adds the sender email column to messages for council replies. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied.<br>Source: supabase/migrations/20260929000006_messages_sender_email.sql |
| X-143 | Email test-status migration (DAL3c #17) | list item template | Email test-status migration (DAL3c #17) | Adds the email delivery test state, timestamp and detail columns to admin_settings. | — | ☐ | ☐ | ☐ | ☐ | Authored but not applied. Service role only.<br>Source: supabase/migrations/20260929000007_admin_email_test_status.sql |

### Region: Checks and public visual lock

Maps the listed behavior, security, migration, end-to-end, and public-interface regression checks.
Source: docs/ADMIN-CHECKLIST.md
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-04 | End-to-end tests run only against the safe sandbox | feature | End-to-end tests run only against the safe sandbox | Tracks the sandbox boundary for authenticated admin review tests. | — | ✅ | ✅ | — | ✅ | 2deed40.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-05 | Per-page performance budget | feature | Per-page performance budget | Tracks the per-page performance budget requirement. | — | ☐ | ☐ | — | ☐ | Source: docs/ADMIN-CHECKLIST.md |
| X-06 | Public site unchanged (pixel lock on 13 pages) | feature | Public site unchanged (pixel lock on 13 pages) | Tracks public-page visual regression coverage across the 13 public route templates. | — | ✅ | — | — | ⚠️ | Re-run after every wave.<br>Source: docs/ADMIN-CHECKLIST.md |
| X-144 | Officer and message behavior checks | list item template | Officer and message behavior checks | Covers unrecorded attendance, attendance counts, long names, empty directory states, message status-cycle behavior, empty states, date values, focus return, and error retry. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/admin-officers-page.test.ts |
| X-145 | Auth and request security checks | list item template | Auth and request security checks | Contains focused coverage for local authentication, request security, migration policies, and security boundaries. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/local-auth.test.ts |
| X-146 | DAL commands and site-settings checks | list item template | DAL commands and site-settings checks | Covers DAL-2 sandbox/live commands and actor/request headers, guarded action checks in tests/admin-dal-actions.test.ts, API behavior, validated setting writes, and settings round trips. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/admin-dal-commands.test.ts |
| X-147 | Authenticated admin review E2E | list item template | Authenticated admin review E2E | Reviews authenticated admin routes at 1440px and 390px, captures screenshots, and checks page overflow; screenshot capture is disabled when the injected test credentials are unavailable. | — | ☐ | ☐ | ☐ | ☐ | Source: tests/e2e/local-admin-review.spec.ts |
| X-148 | Public route templates in the 13-page lock | list | Public route templates in the 13-page lock | Lists the public route templates named by the visual-lock checklist. | — | ☐ | ☐ | ☐ | ☐ | Options: /; /board-team; /contact; /events; /events/[slug]; /feedback; /funds; /privacy; /projects; /projects/[slug]; /records; /reports; /terms<br>Source: app/(site)/(public)/page.tsx |
| X-149 | Public visual and theme checks | list item template | Public visual and theme checks | Provides reference-shell CSS assertions, theme parity coverage, and public experience route/viewports checks as existing non-regression sources. | — | ☐ | ☐ | ☐ | ☐ | This source inventory does not verify rendered pixel equality or execute a screenshot comparison.<br>Source: docs/public-ui-design-contract.md |

### Region: Reusable admin UI modules

Documents shared UI component modules present under the admin component tree, including their direct or UI-barrel usage.
Source: src/components/admin/admin-dismissible.tsx
Status: [ ☐ ☐ ☐ ☐ ]
Notes: The admin UI barrel is src/components/admin/ui/index.tsx; entries distinguish direct imports from use through that barrel.

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-150 | Dismissible admin surface module | feature | Dismissible admin surface module | Keeps a surface mounted through its exit transition, supports a keyed active item, and calls the close callback after unmounting. | — | ☐ | ☐ | ☐ | ☐ | No current admin route or component imports useDismissible from this module.<br>Source: src/components/admin/admin-dismissible.tsx#AdminDismissible |
| X-151 | Interactive primitives module | feature | Interactive primitives module | Exports keyboard-navigable tabs, a confirmation dialog, a sheet, and a toast button. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/interactive.tsx |
| X-152 | Button components module | feature | Button components module | Exports Button, ButtonLink, and IconButton with four visual variants, two sizes, optional icons, loading behavior, and full-width support. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by admin routes and the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/buttons.tsx |
| X-153 | Shared display components module | feature | Shared display components module | Exports page headers, cards, sections, stat displays, badges, a basic table, empty state, skeleton, preview banner, test notice, and error summary. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by admin routes and the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/core.tsx |
| X-154 | Responsive data table module | feature | Responsive data table module | Defines a sortable desktop table and a mobile card-list renderer with optional row links and an empty state. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by RecordsExplorer and the /admin/ui-kit showcase; it imports EmptyState from ui/core.tsx.<br>Source: src/components/admin/ui/data-table.tsx |
| X-155 | Dialog and sheet module | feature | Dialog and sheet module | Defines native modal dialogs, sheets, and a confirmation dialog with cancel and confirm controls, backdrop closing, and focus restoration. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, forms, and /admin/ui-kit showcase; imports Button and IconButton from ui/buttons.tsx.<br>Source: src/components/admin/ui/dialogs.tsx |
| X-156 | Unsaved changes link guard module | feature | Unsaved changes link guard module | Defines a link guard and a beforeunload prompt for navigation while edits are dirty. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, project editor, and /admin/ui-kit showcase.<br>Source: src/components/admin/ui/guarded-link.tsx |
| X-157 | Toast wrapper module | feature | Toast wrapper module | Defines a status or alert toast and re-exports ToastProvider and useToast from the shared UI toast module. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by the admin shell, forms, and /admin/ui-kit showcase; the shell also wraps it with the shared provider from src/components/ui/toast.tsx.<br>Source: src/components/admin/ui/toast.tsx |
| X-158 | Toolbar and pagination module | feature | Toolbar and pagination module | Defines list search, filter chips, a responsive mobile filters sheet, result text, and pagination controls. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by RecordsExplorer and the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/toolbar.tsx |
| X-159 | Field primitives module | feature | Field primitives module | Exports labeled text, textarea, select, number, date, file, money, checkbox, switch, and radio fields with optional hints, errors, and character counts. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by admin forms and the /admin/ui-kit showcase.<br>Source: src/components/admin/ui/fields.tsx |
| X-160 | Form action controls module | feature | Form action controls module | Defines cancel and submit controls, optional unsaved-change status, and confirmation before cancelling dirty form changes. | — | ☐ | ☐ | ☐ | ☐ | Re-exported from src/components/admin/ui/index.tsx and used by project, officer, and record forms; it imports the button and guarded-link modules.<br>Source: src/components/admin/ui/form-actions.tsx |
| X-161 | Download template | button | Download template | Downloads the displayed header and two example rows for class cash and Settings student roster imports. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/csv-import-guide.tsx |
| X-162 | Paste or upload a CSV instead | feature | Paste or upload a CSV instead | Opens the attendance and payable CSV fields with a copyable header, one example row, field rules, and a downloadable template. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/shared/roster-csv-fallback.tsx |

### Region: Meetings route and retained modules

Maps the active Meetings route and lists shared-component source files retained from earlier admin UI work but not currently imported.
Source: app/(admin)/admin/meetings/page.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-163 | (source) Meetings server route | list item template | (source) Meetings server route | Requires an admin session, reads meetings and attendance options, derives the current Manila date, and mounts the Meetings page client. | — | ☐ | ☐ | ☐ | ☐ | The page-specific data loader and error state are also mapped in the Meetings page.<br>Source: app/(admin)/admin/meetings/page.tsx |
| X-164 | (source module) Admin drawer | list item template | (source module) Admin drawer | Wraps the shared responsive dialog with admin drawer styling and an optional footer. | — | ☐ | ☐ | ☐ | ☐ | No current admin component imports this module.<br>Source: src/components/admin/shared/drawer.tsx |

### Region: Officer access, email, and public feedback

Maps the DAL3b officer accounts, per-section permissions, council email, and real feedback submission.
Source: src/server/admin/admin-accounts.ts
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| X-165 | Officer session tokens and cookie policy | list item template | Officer session tokens and cookie policy | Signs and verifies officer sessions carrying account id and session epoch under the shared session secret; the cookie name follows the primary env account policy (Secure __Host- on HTTPS, plain only for loopback dev), and sign-in, setup, and logout set and clear the same name. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/admin-dal3c.test.ts (B1 cookie names, B3 setup clearing).<br>Source: src/lib/auth/officer-session.ts |
| X-166 | Officer account store and access lifecycle | list item template | Officer account store and access lifecycle | Invites, re-invites, updates access, completes password setup, and verifies officer credentials with scrypt and per-email lockout. Duplicate invites leave the account unchanged. Use Resend to rotate the setup link; revoking your own access is blocked and turning access off needs a reason; invite delivery reports sent, failed, not_configured, or test_mode. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/admin-officer-access.test.ts, tests/admin-officer-guard.test.ts, and tests/admin-dal3c.test.ts (#16 lifecycle).<br>Source: src/server/admin/admin-accounts.ts |
| X-167 | Access management and setup actions | list item template | Access management and setup actions | Super-admin-only invite, access update, and re-invite actions plus the rate-limited public password-setup completion. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/access.ts |
| X-168 | Password setup page and form | list item template | Password setup page and form | Serves /access/setup with password fields reusing the sign-in card, or the expired-link message for bad tokens. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/e2e/admin-access-setup.spec.ts.<br>Source: app/(site)/(public)/access/setup/page.tsx |
| X-169 | Council email settings, test status, and outbox | list item template | Council email settings, test status, and outbox | Stores council email settings and the encrypted provider key, tracks the delivery test status (not_configured, configured_untested, test_succeeded, test_failed with time and detail), sends test mail through saved settings to an explicit recipient, removes the saved key only with confirmation, sends through Resend, and records sandbox mail in memory. Sandbox and test mode never call the provider. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/admin-email-settings.test.ts and tests/admin-dal3c.test.ts (#17).<br>Source: src/server/admin/email.ts |
| X-170 | Email management, test, key-removal, and reply actions | list item template | Email management, test, key-removal, and reply actions | Super-admin-only settings save, saved-settings test send to an explicit recipient, key removal with confirmation, and message reply actions with reply history entries. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/email.ts |
| X-171 | getMessageContact | list item template | getMessageContact | Only super admins with Messages access can retrieve a validated reply address for one message. The inbox can distinguish an unavailable lookup from an anonymous sender without exposing upstream errors. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/message-contacts.ts |
| X-172 | Public feedback submission | list item template | Public feedback submission | Validates public feedback with a honeypot and per-address throttles, stores it as New, and notifies the council. | — | ☐ | ☐ | ☐ | ☐ | Covered by tests/api-feedback.test.ts. The public dialog keeps one request pending across close/reopen, preserves a newer edited draft when an earlier request completes, and reports sent versus unconfirmed status without automatic retry. Client lifecycle coverage is in tests/feedback-double-submit.test.ts and tests/feedback-mounted-lifecycle.test.ts; native-browser acceptance is separate.<br>Source: app/api/feedback/route.ts |
| X-173 | Admin input validation | list item template | Admin input validation | Checks and trims every admin form value, including amounts and dates in Manila time, before a store write. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/validation.ts |
| X-174 | DAL3b migrations | list item template | DAL3b migrations | Adds admin accounts, council email settings and secrets, and the message sender email column with service-role-only access. | — | ☐ | ☐ | ☐ | ☐ | Source: supabase/migrations/20260929000004_admin_accounts.sql |

## 21. K UI kit (`/admin/ui-kit`)

Purpose: Preview every shared admin control in one place.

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
| K-101 | RosterHarness | feature | RosterHarness | Runs the sample directory in memory. Reload resets changes. Enter DEMO-OLD with a different name to try the earlier-term conflict check. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/settings/roster/harness.tsx |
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
| K-104 | Search projects | input(search) | Search projects | Filters the demo tables by project name as you type. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/page-toolbar.tsx |
| K-105 | Filter | button | Filter | Opens the filter popover on desktop and a centered Filter dialog on phones; the badge counts groups differing from defaults. Filter/sort help lives in the popover header via helpId, never as a loose toolbar icon. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Status; Updated after; Reset filters; Close<br>Source: src/components/admin/ui/filter-menu.tsx |
| K-106 | Sort | button | Sort | Opens the sort menu; the button reads Sort plus the active label, or just Sort when narrow. Optional helpId renders in the menu header. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Sort: Newest; Sort: Oldest; Sort: Name<br>Source: src/components/admin/ui/sort-menu.tsx |
| K-107 | Add project | button | Add project | Demo primary action for the toolbar; below 720px it uses a named compact Plus icon beside Filter and Sort. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-108 | Download CSV | button | Download CSV | Demo secondary action; moves into the More actions menu below 720px. | Download | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/buttons.tsx |
| K-109 | Status token | button | Status token | One removable token per non-default group; Clear all resets filters and search. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Status: 1 selected; Clear all<br>Source: src/components/admin/ui/page-toolbar.tsx |
| K-110 | Updated after | input(date) | Updated after | Date filter group: a calendar on desktop, a date input on phones. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| K-111 | Filter calendar | calendar | Filter calendar | Desktop month grid with 40px targets and arrow, Home, End, and type-ahead keys. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/filter-menu.tsx |
| K-112 | Popover | menu | Popover | Anchored popover with no backdrop used by FilterMenu, SortMenu, HelpTip, and shell menus; Escape and outside click close it and return focus. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/popover.tsx |

### Region: Tables demo

Demonstrates the scrolling table on desktop and the divided button list on phones, with key figures and pagination.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-113 | Showcase projects | table | Showcase projects | Paged demo table with 25 rows per page and an 80-row geometry table that scrolls inside its surface. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/scroll-table.tsx |
| K-114 | 80 projects | text | 80 projects | Result count in the surface header. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/surface.tsx |
| K-115 | Balance, Spent, Semestral Budget | text | Balance, Spent, Semestral Budget | Stacked key figures in the surface header: 12/16 label with inline help, 20/28 value below; separators never orphan on phones. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/key-figures.tsx |
| K-116 | Previous and Next | button | Previous and Next | Moves between pages; the bar reads Showing a-b of n and Page x of y in 14/20 muted text with 40/44 controls. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Showing 1-25 of 80; Page 1 of 4<br>Source: src/components/admin/ui/pagination-bar.tsx |
| K-117 | Status chip | chip/badge | Status chip | One 24px tone chip per status; the only status component. | — | ☐ | ☐ | ☐ | ☐ | Options: Published; Proposed; Voided; Draft<br>Source: src/components/admin/ui/core.tsx |
| K-118 | Phone row | list item template | Phone row | One link, button, or static row per item on phones with a primary line, a distinct meta line, and an exposed trailing slot; rows with no opener render no button. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/scroll-table.tsx |
| K-119 | No matching projects | empty state | No matching projects | No-matches state rendered once inside the stable list region. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/scroll-table.tsx |

### Region: Dialogs demo

Demonstrates the centered dialog, the one-modal view stack, the correction flow, the reason dialog, and the history dialog.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-120 | Open dialog | button | Open dialog | Opens the centered Add project demo dialog. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| K-121 | Open detail dialog | button | Open detail dialog | Opens a detail view that pushes History onto the same modal with Back. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/dialogs.tsx |
| K-122 | Correct a project | button | Correct a project | Enters the correction flow: edit, Review correction, reason, one save. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-123 | Correcting a locked item | notice | Correcting a locked item | Banner shown while a locked item is being corrected, with Cancel. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/correction.tsx |
| K-124 | Save correction | button | Save correction | Validates a 10–500 character reason before passing the reason to the caller; the caller owns persistence and pending state. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/correction.tsx |
| K-125 | Correct a record | button | Correct a record | Opens the Correct this expense reason dialog; confirm keeps its label with a spinner and no dimming, guarded against double submit. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/reason-dialog.tsx |
| K-126 | Reason | textarea | Reason | Required reason of at least 10 characters; shorter text shows an error and never confirms. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/reason-dialog.tsx |
| K-127 | History | button | History | Opens the history dialog with the latest critical events and reasons. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/history.tsx |

### Region: Help and tour demo

Demonstrates help tips and the guided tour on the showcase page.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-128 | Help tip | icon button | Help tip | Opens the What it is, What it changes, What the public sees popover. | — | ☐ | ☐ | ☐ | ☐ | Options: What it is; What it changes; What the public sees<br>Source: src/components/admin/help/help-tip.tsx |
| K-129 | Showcase tour | button | Showcase tour | Offers a quiet invitation once per account and page, then runs the 4-step ui-kit tour; replays from the Help menu. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: New to the UI kit?; Start; Dismiss; Step 1 of 4; Skip tour<br>Source: src/components/admin/help/tour.tsx |
| K-130 | Per-account tour identity | feature | Per-account tour identity | Supplies the signed-in account subject to consumers and derives a shortened SHA-256 storage key without using email or display name. Officer ids and environment usernames occupy separate account realms; missing identity or secure hashing disables automatic persistence. | — | ☐ | ☐ | ☐ | ☐ | Unit tests cover stable identity through email changes and account separation. Browser tour persistence passed before identity wiring; browser account switching remains unverified.<br>Source: src/components/admin/ui/admin-identity.tsx |

### Region: Shared states demo

Demonstrates the shared loading, empty, failure, access, pending, conflict, and announcement states.
Source: src/components/admin/ui/states.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-131 | Loading projects | loading state | Loading projects | Initial loading inside the stable list region with aria-busy. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-132 | No projects yet | empty state | No projects yet | True-empty variant for data that does not exist. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-133 | No matches | empty state | No matches | Filtered-empty variant with an optional caller-supplied reset action. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-134 | Could not load projects | error message | Could not load projects | Load failure with a Retry action only when a retry handler exists; never rendered as zero rows. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-135 | Access denied | notice | Access denied | Permission-denied explanation with a safe next step. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-136 | Version conflict | notice | Version conflict | Stale-version notice asking for reload instead of overwrite. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-137 | Save project | button | Save project | Pending button with an operation-specific progress label; the label stays as the accessible name with a spinner, no dimming, and safety props that callers cannot override. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/states.tsx |
| K-138 | FormGrid and FieldGroup | feature | FormGrid and FieldGroup | Groups form controls in a responsive grid and semantic fieldsets with legends and optional hints. | — | ☐ | ☐ | ☐ | ☐ | Layout behavior requires browser verification.<br>Source: src/components/admin/ui/form-grid.tsx |

### Region: Navigation guard demo

Demonstrates the leave-without-saving prompt on dirty forms.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-139 | Unsaved edit | switch | Unsaved edit | Makes the demo form dirty so leaving asks for confirmation. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-140 | Guarded link | link | Guarded link | Navigates only after the leave prompt when the form is dirty. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/guarded-link.tsx |

### Region: Deprecated shelf

Keeps the pre-v2 kit exports rendering until the page lanes migrate; the FINAL lane deletes them.
Source: src/components/admin/ui/kit-showcase.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K-141 | PageHeader | text | PageHeader | Deprecated page hero; the title now lives in the top bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-142 | StatStrip | text | StatStrip | Deprecated summary tiles; Finances uses KeyFigures instead. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-143 | FilterChips | text | FilterChips | Deprecated chip filter row; FilterMenu replaces it. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-144 | Sheet | text | Sheet | Deprecated side sheet; forms use the centered Dialog, menus use variant menu. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |
| K-145 | TestModeNotice | text | TestModeNotice | Deprecated banner; test mode lives in the account menu first row plus the avatar dot, never the top bar. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/ui/kit-showcase.tsx |

## 22. APR Approvals (`/admin/approvals`)

Purpose: Review officers’ requests to move items to Trash for up to 7 days.

Source: app/(admin)/admin/approvals/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Only super admins can open Approvals and see its link under Overview on desktop and More on phones.<br>Processing requests remain pending. After 15 minutes, a super admin can review the item and audit history and record a reconciliation. Approved, declined, failed, and reconciled requests appear under Reviewed requests.

Elements listed: 22 (3 dialogs)

### Region: Request queue

Separates requests awaiting an outcome from the review history.
Source: src/components/admin/approvals/approvals-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| APR-101 | Loading approval requests | loading state | Loading approval requests | Shows while the page loads the request list. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/approvals/page.tsx |
| APR-102 | Could not load approval requests | error message | Could not load approval requests | Hides the request list after a failed read. Use Refresh requests to try again. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-103 | Refresh requests | button | Refresh requests | Reloads the current requests and their statuses. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-104 | Pending requests | heading | Pending requests | Shows pending and processing requests. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-105 | No pending requests | empty state | No pending requests | Shows when the pending queue is empty. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-106 | Reviewed requests | heading | Reviewed requests | Shows approved, declined, failed, and reconciled requests with their review details. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-107 | No reviewed requests | empty state | No reviewed requests | Shows when the review history is empty. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals-client.tsx |
| APR-108 | Request card layout | feature | Request card layout | Sets the queue spacing, card frame and text sizes in both themes. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approvals.module.css |
| APR-109 | Requested by | list item template | Requested by | Each request shows the item title, type and ID, requester, date and reason. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
| APR-110 | Item details | button | Item details | Reveals the stable item ID, linked item ID when applicable, and captured term. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
| APR-111 | Open source in a new tab | link | Open source in a new tab | Opens the originating admin section for a request eligible for reconciliation. | Navigates | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-card.tsx |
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
| APR-116 | Move to Trash | button | Move to Trash | Records the decision and moves the item to Trash. The page refreshes the request list and shows the result. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-decision-dialog.tsx |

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
| APR-119 | Disposition | select | Disposition | Records either an unresolved outcome or an observed deletion. | On screen only | ☐ | ☐ | ☐ | ☐ | Options: Choose a disposition; Outcome unresolved; Item deletion observed<br>Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |
| APR-120 | Type the exact title to confirm | input(text) | Type the exact title to confirm | Requires the displayed title to match exactly. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |
| APR-121 | Operator note | input(text) | Operator note | Records what the reviewer found in the item and audit history. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |
| APR-122 | Save reconciliation | button | Save reconciliation | Moves the request to Reviewed requests and keeps new requests blocked for this item. Saving cannot replay the deletion. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/approvals/approval-reconciliation-dialog.tsx |

## 23. TRS Trash (`/admin/trash`)

Purpose: Restore deleted items or remove them for good. Deleted items stay here for 7 days.

Source: app/(admin)/admin/trash/page.tsx

Status: [ ☐ ☐ ☐ ☐ ]

Notes: Only super admins can open Trash and see its link under Setup on desktop and More on phones. The link shows how many items are waiting.<br>Every delete in the admin moves the item, everything deleted with it and its files to Trash. A daily cleanup removes items whose 7 days have passed.<br>Restoring a term brings back everything the term delete removed. Restore stops with a message when a newer item now uses the same name or code, or when the item's term is gone.

Elements listed: 20 (3 dialogs)

### Region: Deleted items

Lists items in Trash with when they will be removed for good.
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-101 | Loading Trash | loading state | Loading Trash | Shows while the page loads deleted items. | — | ☐ | ☐ | ☐ | ☐ | Source: app/(admin)/admin/trash/page.tsx |
| TRS-102 | Could not load Trash | error message | Could not load Trash | Shows when deleted items cannot be read. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-103 | Search Trash | input(search) | Search Trash | Filters by name, reason, the person who deleted it, term or type. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-104 | Filter | button | Filter | Filters by item type and term. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-105 | Empty Trash | button | Empty Trash | Opens a batch confirmation that includes items hidden by search or filters across all terms. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-106 | Deleted item | list item template | Deleted item | Shows the name, type, term, who deleted it, when, and the reason. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-107 | Deletes in N days | chip/badge | Deletes in N days | Counts Manila calendar days until the item can no longer be restored. Turns amber on the last two days. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-108 | Restore | button | Restore | Opens the restore confirmation for this item. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-109 | Delete forever… | menu item | Delete forever… | Opens the confirmation to remove this item for good. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-110 | Trash is empty | empty state | Trash is empty | Shows “Deleted items will appear here.” when Trash is empty. The introduction explains the seven-day retention period. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-111 | Nothing in Trash matches | empty state | Nothing in Trash matches | Shows when no item matches after the whole list has loaded. Earlier searches report only on loaded items. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-112 | Load more items | button | Load more items | Fetches older items so the search and filters can include them. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-113 | .moreItems | feature | .moreItems | Lets the loaded count and the button wrap onto separate lines in narrow views. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash.module.css |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-D1 | Restore item | dialog | Restore item | Explains that the item, its files and everything deleted with it come back where they were. | — | ☐ | ☐ | ☐ | ☐ | Opened by TRS-108.<br>Source: src/components/admin/trash/trash-client.tsx |

#### Dialog: Restore item

Explains that the item, its files and everything deleted with it come back where they were. (opened by `TRS-108`).
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-114 | Restore | button | Restore | Restores the item and refreshes the affected pages. Errors appear inside the dialog. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-115 | restoreNotice | feature | restoreNotice | Warns when changed links were skipped, files are unavailable or files are still moving back. | — | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-helpers.ts |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-D2 | Delete forever | dialog | Delete forever | Removes the item and its files for good. | — | ☐ | ☐ | ☐ | ☐ | Opened by TRS-109.<br>Source: src/components/admin/trash/trash-client.tsx |

#### Dialog: Delete forever

Removes the item and its files for good. (opened by `TRS-109`).
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-116 | Type the exact name to confirm | input(text) | Type the exact name to confirm | Enables Delete forever when the input matches the item name. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-117 | Delete forever | button | Delete forever | Removes the item and its stored files. This cannot be undone. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |

### Page items

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-D3 | Empty Trash | dialog | Empty Trash | Shows how many items will be permanently removed and how many will remain. | — | ☐ | ☐ | ☐ | ☐ | Opened by TRS-105.<br>Source: src/components/admin/trash/trash-client.tsx |

#### Dialog: Empty Trash

Shows how many items will be permanently removed and how many will remain. (opened by `TRS-105`).
Source: src/components/admin/trash/trash-client.tsx
Status: [ ☐ ☐ ☐ ☐ ]

| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRS-118 | Type EMPTY to confirm | input(text) | Type EMPTY to confirm | Enables Empty Trash when the input is EMPTY. | On screen only | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-119 | Empty Trash | button | Empty Trash | Removes the confirmed batch. Files still used by live items are kept. | Saves to site | ☐ | ☐ | ☐ | ☐ | Source: src/components/admin/trash/trash-client.tsx |
| TRS-120 | prepareEmptyTrashAction | feature | prepareEmptyTrashAction | Prepares up to 200 items for the current operator. The confirmation ID identifies which batch to check again if cleanup is incomplete. | — | ☐ | ☐ | ☐ | ☐ | Source: src/server/admin/actions/trash.ts |
