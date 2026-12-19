-- DAL3b stores the public feedback sender email (lane DAL3b).
-- Nullable so anonymous feedback keeps working; length matches the app's
-- email validation (at most 254 characters). Reapplying is safe.

alter table public.messages
  add column if not exists sender_email text
    check (sender_email is null or (length(sender_email) <= 254));
