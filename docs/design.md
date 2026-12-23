# FTE SSC Student Portal production design

## Outcome

Build the approved Version 18 experience as a human-centered, document-first
civic portal that ordinary students can understand on a low-cost phone. The
public experience must make money, projects, evidence, and accountability easy
to inspect. Administrative controls remain visually and structurally separate.

## Product principles

- Facts before decoration: amounts, reporting period, sources, and publication
  status are visible before secondary content.
- Images provide campus context on the home page; task pages prioritize records.
- Sample data is always labeled and never presented as a real council claim.
- Status is expressed with words and icons, never color alone.
- Missing or unpublished evidence is explained honestly.
- A private repository does not imply a private deployment; deployment access
  is a separate future decision.
- Anonymous feedback remains a prototype until the collection, logging,
  retention, abuse-prevention, and privacy boundaries are proven.

## Architecture

- Next.js App Router with TypeScript strict mode.
- Server Components by default; Client Components only for interactive leaves.
- Route groups split public and administrative shells.
- Domain modules own types, fixtures, selectors, and repository interfaces.
- One canonical mock fixture powers every page and all derived totals.
- A future Supabase adapter can implement the repository interfaces without
  changing page components. Row-level security is a release requirement.
- Plus Jakarta Sans is self-hosted from `public/fonts` and declared in `styles/globals.css`.
- No production analytics, authentication, or data mutation is invented here.

## Initial route map

Public: `/`, `/funds`, `/projects`, `/projects/project-basa`, `/records`,
`/feedback`, `/board-team`, and `/reports`.

Administration: `/admin`, `/admin/finances`, `/admin/projects`,
`/admin/officers`, `/admin/records`, and `/admin/messages`.

## Release boundaries

This first repository release is a polished, navigable sample-data prototype.
Preview, download, upload, edit, and submit actions must be explicitly described
as prototypes and must not create false persistence. Real student data, admin
authentication, file storage, feedback submission, and publishing require a
separate Supabase implementation and privacy/security review.
