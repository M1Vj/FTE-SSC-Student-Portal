alter table public.site_settings
  add column amount_masking text not null default 'leading'
  constraint site_settings_amount_masking_check
  check (amount_masking in ('leading', 'thousands', 'all', 'off'));
