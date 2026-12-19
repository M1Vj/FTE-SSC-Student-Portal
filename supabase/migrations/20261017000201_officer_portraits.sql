begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('officer-portraits', 'officer-portraits', true, 2097152,
  array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.officers drop constraint if exists officers_portrait_path_check;
alter table public.officers add constraint officers_portrait_path_check check (
  portrait_path is null
  or portrait_path ~ '^/images/([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.[A-Za-z0-9]+$'
  or (
    portrait_path ~ '^officer-portraits/[A-Za-z0-9_-]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
    and split_part(portrait_path, '/', 2) = id
  )
);

notify pgrst, 'reload schema';
commit;
