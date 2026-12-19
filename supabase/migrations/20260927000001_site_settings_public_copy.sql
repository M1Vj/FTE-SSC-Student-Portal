alter table public.site_settings
  add column if not exists projects_title text not null default 'Projects',
  add column if not exists projects_subtitle text not null default 'Browse project status, timelines, spending, and supporting documents.',
  add column if not exists funds_title text not null default 'Public Finance',
  add column if not exists funds_subtitle text not null default 'Where the council''s funds came from and where every peso went this term.',
  add column if not exists documents_title text not null default 'Documents',
  add column if not exists documents_subtitle text not null default 'Supporting records stay linked to the finance view.',
  add column if not exists officers_title text not null default 'Officers',
  add column if not exists officers_subtitle text not null default 'The student leaders accountable for this term, with their meeting attendance.',
  add column if not exists events_title text not null default 'Events',
  add column if not exists events_subtitle text not null default '',
  add column if not exists footer_organization text not null default 'Faculty of Teacher Education Supreme Student Council',
  add column if not exists footer_address text not null default 'Visayas State University · Baybay City, Leyte';

alter table public.site_settings
  alter column tagline set default 'Transparency Board',
  alter column hero_headline set default 'Open governance. Informed students.',
  alter column hero_copy set default 'Follow your council’s projects, spending, documents, and events.',
  alter column primary_cta set default 'Explore the board';

update public.site_settings
set hero_headline = 'Open governance. Informed students.'
where hero_headline in ('Better Students. A Brighter Tomorrow.', 'Council work. In the open.');

update public.site_settings
set hero_copy = 'Follow your council’s projects, spending, documents, and events.'
where hero_copy = 'Transparent projects. Accountable spending. A stronger FTE community through verified student governance.';
