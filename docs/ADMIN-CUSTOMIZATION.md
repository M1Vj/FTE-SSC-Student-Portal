# Public copy customization

The public layout reads `getSiteSettings()` and provides the resolved settings through
`PublicCopyProvider`. The homepage reads `getPublicBoardWithSettings()` for its
hero, announcement, section order, and visibility. When Supabase is unavailable,
both readers use `DEFAULT_SITE_SETTINGS`.

The `/admin/settings` editor loads its initial values through the authorized
admin reader and saves through a server action. The form does not use the
separate `PUT /api/admin/site-settings` endpoint.

Authenticated `GET /api/admin/site-settings` returns `{ settings }` from the
public settings reader, which can fall back to defaults. A successful GET does
not prove writes are available. A successful PUT returns `{ saved: true,
settings }` for a live write or `{ preview: true, settings }` for an explicit
sandbox write. In development, preview requires `FTE_DATA_MODE=sandbox` and no
Supabase configuration. Missing or partial configuration otherwise does not
enable preview, and the editor may be unable to load or save.

The hero default is “What your council is working on”, which the page splits over
two lines. A saved headline always wins over the default. Its short supporting line is “Follow your council’s
projects, spending, documents, and events.”

## Copy inventory

Paths below are relative to the repository. Line numbers refer to the audit
on 2026-09-27 and may shift during concurrent design work.

| Public element | Current source | Setting key / status |
| --- | --- | --- |
| Board title and tagline | `src/components/public/public-shell.tsx:81,494` (`FTE-SSC`, `Student Portal`); `site-settings.ts` has unused title/tagline | `boardTitle`, `tagline`; context available to shell |
| Hero headline | `src/components/public/abstract-hero.tsx:66`; `app/(public)/page.tsx:61` passes an override | `heroHeadline`; wired through page |
| Hero supporting line | `src/components/public/abstract-hero.tsx:74`; `app/(public)/page.tsx:62` passes `heroCopy` | `heroCopy`; wired through page |
| Hero CTA labels | `src/components/public/abstract-hero.tsx:100` and related hero action; settings had unused labels | `primaryCta`, `secondaryCta`; context available to hero |
| Projects title and subtitle | `src/components/public/reference-projects-carousel.tsx:497-501` | `projectsTitle`, `projectsSubtitle`; context available |
| Public Finance title and subtitle | `src/components/public/funds-overview.tsx:839-840` | `fundsTitle`, `fundsSubtitle`; context available |
| Documents title and subtitle | `src/components/public/documents-library.tsx:814-815` | `documentsTitle`, `documentsSubtitle`; context available |
| Officers title and subtitle | `src/components/public/officer-directory.tsx:403-404` | `officersTitle`, `officersSubtitle`; context available |
| Events page title and optional subtitle | `app/(public)/events/page.tsx:75,95` | `eventsTitle`, `eventsSubtitle`; needs route integration |
| Footer statement | `src/components/public/public-shell.tsx:649-663`; old `footerQuote` was unused | `footerQuote`; context available to shell |
| Footer organization and address | `src/components/public/public-shell.tsx:669-670` | `footerOrganization`, `footerAddress`; context available |
| Announcement | `app/(public)/page.tsx:68-75` | `announcementTitle`, `announcementBody`, `showAnnouncements`; wired |
| Events showcase | `app/(public)/page.tsx:63` | `showEvents`; wired |
| Section visibility and order | `app/(public)/page.tsx:104-119`, `src/domain/home-sections.ts` | `sections`; wired; hero is always shown |

Other public pages use published project, event, document, officer, and finance
records as content. Their record titles and descriptions remain publication data,
not site-wide copy settings. Legal and help text is outside this settings contract.

## Validation and storage

Each copy field is a string of at most 280 characters. Markup angle brackets and
`javascript:` are rejected on writes; invalid or missing values fall back per
field on public reads. `eventsSubtitle` may be empty. Boolean visibility fields
require booleans. `announcementCount` is an integer from 1 through 10.
`sections` must start with `hero` when saving settings. After `hero`, include any
of `services`, `projects`, `funds`, `documents`, `officers`, or `announcements`
in the order they should appear. Do not repeat a section. Saving just `hero` is
valid. If an older stored order is otherwise valid but has `hero` missing or out
of place, the reader puts `hero` first and keeps the other sections in order. This
does not rewrite the stored row. The editor exposes show/hide controls and order
arrows. `councilId` is fixed to `fte-ssc` for writes.

Migration `20260927000001_site_settings_public_copy.sql` adds the new section
and footer columns with defaults matching the public copy. It also updates the
defaults for the tagline, original hero headline, short hero copy, and primary
CTA. Rows with either previous stock hero headline are updated to the original
headline, and rows with the previous stock long hero copy receive the short
copy. Other stored custom text is preserved. `seed.sql` includes the new keys;
the older canonical migration remains intact. The migration and a matching
`public.councils` row must exist before the write can succeed. Public reads
also need a published or archived term under the existing RLS policy.

The public context makes the values available to client components; each
component must actually read its key to change visible copy. Until those
component replacements land, editors will see the new fields but the affected
headings and footer will retain hardcoded text.

## Project detail visibility

Each project carries a `detailsPublic` flag. When off, the project still
appears as a card publicly, but `/projects/<slug>` renders a designed
"Details not yet public" state (title, status, and a link back — no hidden
fields) with `noindex`. Hidden slugs are excluded from `generateStaticParams`
and the sitemap. The effective rule is
`details_public ?? (status === 'Completed')`, so Ongoing and Proposed
projects default to hidden and Completed projects default to public.

Migration `20260927000002_project_details_public.sql` adds the nullable
`projects.details_public` column with a comment. RLS is unchanged: the
table-wide SELECT grant already exposes the column, and no view enumerates
project columns. `seed.sql` has no project rows, so it is untouched. The
Supabase row mapping lives in `src/domain/supabase-board-repository.ts`
(`parseSupabaseProjectDetailsPublic`,
`supabaseProjectDetailsPublicUpdate`).

Admin surfaces: the project editor has a "Public detail page" switch that
follows the status default until the admin touches it, with a "Save
visibility" button that calls `PATCH /api/admin/projects` (`{ id,
detailsPublic }`, same session, origin, and rate-limit hardening as the
settings API; a successful explicit sandbox write returns
`{ preview: true }`, which in development requires `FTE_DATA_MODE=sandbox` and
no Supabase configuration, while missing or partial configuration otherwise
does not enable preview). The create/edit
preview dialogs show the state as On/Off, and the projects list marks
hidden rows with a "Details hidden" badge. Project visibility writes use the
durable project ID: slugs are unique only within a term, so a slug-only PATCH
could change several rows.

## Project card metadata visibility

When a project's detail page is hidden, `cardMetaPublic` controls whether its
public card still shows the amount, timeline, and committee. A null or missing
value resolves to `true`; the flag has no effect while the detail page is
public. Migration `20260927000003_project_card_meta_public.sql` adds nullable
`projects.card_meta_public` without rewriting existing rows. The public
fixture resolves the flag for each published project, and the Supabase row
parser applies the same default. There is no project view or live public
project query to update yet; public board content still comes from the
fixture repository.

This is a card display setting, not a confidentiality boundary. The existing
published-project SELECT grant still exposes stored project columns to public
API clients, so confidential information must not be stored there.

The project editor shows "Show amount, timeline and committee on the card"
directly below "Public detail page". It is enabled only while details are
hidden. The existing "Save visibility" action sends both flags through the
admin project API; the API also accepts either flag alone and rejects
non-boolean values. In development, local preview with no persistent write
requires `FTE_DATA_MODE=sandbox` and no Supabase configuration; missing or
partial configuration otherwise does not enable preview.
