-- 20260926000001_core.sql
-- Core schema for FTE-SSC Transparency Board (local-first, Supabase/Postgres 15).
-- Mirrors the repository seam src/domain/repository.ts + src/domain/public-board.ts
-- with fixtures in src/domain/fixture.ts, events-fixture.ts, public-board-fixture.ts.
-- RLS policies live in 20260926000002_rls.sql. No RLS here, only tables + indexes.
-- All money is integer centavos (bigint). Dates use date/timestamptz explicitly.

-- Councils: single row expected today (id = 'fte-ssc').
create table if not exists public.councils (
  id text primary key,
  name text not null,
  university text not null default '',
  motto text not null default '',
  created_at timestamptz not null default now()
);

-- Academic terms: AcademicTermInput (public-board.ts:19-30).
-- publication_status 'published' | 'archived'. isCurrent is resolver output, never stored.
create table if not exists public.academic_terms (
  id text primary key,
  council_id text not null references public.councils (id) on delete cascade,
  slug text not null,
  academic_year text not null,
  name text not null check (name in ('First Semester', 'Second Semester', 'Midyear')),
  starts_on date not null,
  ends_on date not null,
  publication_status text not null default 'archived'
    check (publication_status in ('published', 'archived')),
  created_at timestamptz not null default now(),
  check (starts_on <= ends_on),
  unique (council_id, slug)
);
create index if not exists academic_terms_council_id_idx on public.academic_terms (council_id);
create index if not exists academic_terms_publication_status_idx on public.academic_terms (publication_status);

-- Projects: Project + ProjectDetails (fixture.ts:182-205), term-scoped publication.
-- details carries description/objectives/owner/budgets/timeline/sdgs/etc. as jsonb
-- so future admin edits do not require schema migrations.
create table if not exists public.projects (
  id text primary key,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  slug text not null,
  name text not null,
  status text not null check (status in ('Completed', 'Ongoing', 'Proposed')),
  published boolean not null default true,
  summary text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (term_id, slug)
);
create index if not exists projects_term_id_idx on public.projects (term_id);
create index if not exists projects_council_id_idx on public.projects (council_id);

-- Events: CouncilEvent (events.ts:1-12), term-scoped.
-- article is jsonb array of { heading, paragraphs[] }.
create table if not exists public.events (
  id text primary key,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  slug text not null,
  title text not null,
  event_date date not null,
  location text not null default '',
  summary text not null default '',
  cover text not null default '',
  image_description text not null default '',
  article jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (term_id, slug)
);
create index if not exists events_term_id_idx on public.events (term_id);

-- Officers: Officer (fixture.ts:526-540) + OfficerAppointment term scope.
-- Attendance counters are derived; store profile + appointment, compute counts in app.
create table if not exists public.officers (
  id text not null,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  name text not null,
  position text not null default '',
  committee text not null default '',
  email text not null default '',
  office_hours text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (term_id, id)
);
create index if not exists officers_council_id_idx on public.officers (council_id);

-- Meetings: term session dates backing attendance (fixture MEETINGS list).
create table if not exists public.meetings (
  id text primary key,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  meeting_date date not null,
  label text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists meetings_term_id_idx on public.meetings (term_id);

-- Expenses: Expense (fixture.ts:32-41), term-scoped, centavos-exact.
create table if not exists public.expenses (
  receipt text not null,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  description text not null default '',
  category text not null default '',
  transacted_on date,
  posted_on date,
  amount_cents bigint not null check (amount_cents >= 0),
  status text not null default 'Published'
    check (status in ('Approved', 'Published')),
  file_path text,
  created_at timestamptz not null default now(),
  primary key (term_id, receipt)
);
create index if not exists expenses_council_id_idx on public.expenses (council_id);

-- Finance documents: FinanceDocument (fixture.ts:743-750).
create table if not exists public.finance_documents (
  id text not null,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  title text not null,
  format text not null default 'PDF',
  doc_date text not null default '',
  status text not null default 'Published'
    check (status in ('Published', 'Archived', 'Draft')),
  file_path text,
  created_at timestamptz not null default now(),
  primary key (term_id, id)
);
create index if not exists finance_documents_council_id_idx on public.finance_documents (council_id);

-- Official records: DocumentRecord (fixture.ts:672-679), type e.g. Executive Order/Minutes.
create table if not exists public.official_records (
  id text not null,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  title text not null,
  type text not null default '',
  doc_date text not null default '',
  status text not null default 'Published'
    check (status in ('Published', 'Archived', 'Draft')),
  file_path text,
  created_at timestamptz not null default now(),
  primary key (term_id, id)
);
create index if not exists official_records_council_id_idx on public.official_records (council_id);

-- Reports: DocumentRecord shape, type e.g. Annual Report / Transparency Report.
create table if not exists public.reports (
  id text not null,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text not null references public.academic_terms (id) on delete cascade,
  title text not null,
  type text not null default '',
  doc_date text not null default '',
  status text not null default 'Published'
    check (status in ('Published', 'Archived', 'Draft')),
  file_path text,
  created_at timestamptz not null default now(),
  primary key (term_id, id)
);
create index if not exists reports_council_id_idx on public.reports (council_id);

-- Messages: Message (fixture.ts:865-872). Private inbox; never publicly readable.
-- RLS grants no public SELECT (see 00002). Writes are service-role only.
create table if not exists public.messages (
  id text primary key,
  council_id text not null references public.councils (id) on delete cascade,
  term_id text references public.academic_terms (id) on delete set null,
  sender text not null default 'Anonymous',
  topic text not null default '',
  message text not null default '',
  status text not null default 'New'
    check (status in ('New', 'In review', 'Resolved')),
  created_at timestamptz not null default now()
);
create index if not exists messages_council_id_idx on public.messages (council_id);

-- Site settings: customizable public homepage per council.
-- sections is an ordered array, e.g. ["projects","funds","documents","officers"].
-- Homepage sections today are hardcoded in app/(public)/page.tsx:44-54
-- (AbstractHero, ReferenceProjectsCarousel, FundsOverview, DocumentsLibrary,
-- OfficerDirectory); this row will drive that order/content next.
create table if not exists public.site_settings (
  council_id text primary key references public.councils (id) on delete cascade,
  hero_eyebrow text not null default '',
  hero_title_line1 text not null default '',
  hero_title_line2 text not null default '',
  announcement text,
  sections jsonb not null default '["projects","funds","documents","officers"]'::jsonb,
  updated_at timestamptz not null default now()
);
