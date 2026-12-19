-- Private foundation only. No grants are seeded, no public routes or decision RPCs
-- are enabled. Trusted source/version locking is required before live decisions.
begin;
create table public.clearance_access_grants (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (subject ~ '^(env|officer):[^[:space:]]+$'),
  term_id text not null check (length(term_id) between 1 and 200),
  action text not null check (action in ('read','configure','override','revoke','sign')),
  signoff_role text,
  active boolean not null default true,
  version bigint not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  check ((action = 'sign' and signoff_role is not null and length(trim(signoff_role)) > 0) or (action <> 'sign' and signoff_role is null))
);
create unique index clearance_access_grants_scope on public.clearance_access_grants(subject,term_id,action,coalesce(signoff_role,''));

create table public.clearance_template_versions (
  template_id text not null,
  revision bigint not null check (revision > 0 and revision <= 9007199254740991),
  term_id text not null,
  definition jsonb not null check (jsonb_typeof(definition) = 'object'),
  created_at timestamptz not null default now(),
  primary key (template_id,revision),
  unique (template_id,revision,term_id)
);
create table public.clearance_cases (
  id uuid primary key default gen_random_uuid(),
  template_id text not null,
  template_revision bigint not null check (template_revision > 0 and template_revision <= 9007199254740991),
  term_id text not null,
  student_id text not null check (length(student_id) between 1 and 200),
  version bigint not null default 0 check (version >= 0 and version <= 9007199254740991),
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  updated_at timestamptz not null default now(),
  foreign key (template_id,template_revision,term_id) references public.clearance_template_versions(template_id,revision,term_id),
  unique (template_id,template_revision,term_id,student_id)
);
create table public.clearance_case_audit (
  case_id uuid not null references public.clearance_cases(id),
  version bigint not null check (version > 0),
  request_id text not null check (length(request_id) between 1 and 128),
  actor text not null,
  action text not null check (action in ('waive','hold','remove_override','sign','revoke')),
  target_id text not null,
  reason text not null default '',
  recorded_at timestamptz not null default now(),
  primary key (case_id,version),
  unique (case_id,request_id)
);

alter table public.clearance_access_grants enable row level security;
alter table public.clearance_template_versions enable row level security;
alter table public.clearance_cases enable row level security;
alter table public.clearance_case_audit enable row level security;
revoke all on public.clearance_access_grants, public.clearance_template_versions, public.clearance_cases, public.clearance_case_audit from public, anon, authenticated, service_role;
-- Only server reads until atomic, audited source-bound mutation RPCs are accepted.
grant select on public.clearance_access_grants, public.clearance_template_versions, public.clearance_cases, public.clearance_case_audit to service_role;
commit;
