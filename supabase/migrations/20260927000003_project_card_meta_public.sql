alter table public.projects
  add column if not exists card_meta_public boolean;

comment on column public.projects.card_meta_public is
  'When project details are hidden, controls whether amount, timeline, and committee remain visible on the public card. Null means true. Ignored when the detail page is public.';
