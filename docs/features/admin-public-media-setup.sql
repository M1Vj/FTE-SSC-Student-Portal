-- REVIEW ONLY: do not apply as part of this source change.
-- Requires separate deployment/storage approval and a reviewed Supabase target.
-- Public covers and payment QR images ONLY, never payer proofs or excuses.
-- Does not modify an existing bucket or add broad object policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('admin-public-media', 'admin-public-media', true, 204800,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
-- Verify the resulting bucket exactly matches these properties before enabling uploads.
-- Do not grant browser INSERT/UPDATE/DELETE. Only the existing server service-role
-- transport writes after application section/origin/session/rate guards.
-- Audit pre-existing storage.objects policies for catch-all write access first.
