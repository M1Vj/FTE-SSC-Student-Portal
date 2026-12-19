-- A versioned endpoint prevents silently falling back to stale snapshot writes.
-- Bootstrap conflict arbitration covers the first-ever concurrent settings save.
-- Lock, merge, secret mutation, and audit share one transaction. No live rollout here.
create or replace function public.admin_patch_email_settings_v2(
  p_patch jsonb, p_secret jsonb, p_remove_secret boolean,
  p_actor text, p_action text, p_request_id text, p_reason text
)
returns setof public.admin_settings
language plpgsql security definer set search_path = ''
as $$
declare
  current_settings public.admin_settings%rowtype;
  merged jsonb;
  field text;
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
    or p_actor is null or length(btrim(p_actor)) = 0
    or p_action is null or p_action not in ('email.save', 'email.key_remove') then
    raise exception 'Invalid email mutation';
  end if;
  for field in select jsonb_object_keys(p_patch) loop
    if field not in ('email_from', 'email_notify_to', 'notify_on_feedback',
      'allow_email_replies', 'ask_email_on_feedback') then
      raise exception 'Unknown email setting';
    end if;
    if (field = 'email_from' and jsonb_typeof(p_patch->field) <> 'string')
      or (field = 'email_notify_to' and jsonb_typeof(p_patch->field) <> 'array')
      or (field in ('notify_on_feedback', 'allow_email_replies', 'ask_email_on_feedback')
        and jsonb_typeof(p_patch->field) <> 'boolean') then
      raise exception 'Invalid email setting type';
    end if;
  end loop;
  if p_patch ? 'email_notify_to' and exists (
    select 1 from jsonb_array_elements(p_patch->'email_notify_to') element
    where jsonb_typeof(element) <> 'string'
  ) then raise exception 'Invalid email recipients'; end if;
  if p_action = 'email.key_remove' and (p_patch <> '{}'::jsonb
    or p_secret is not null or p_remove_secret is distinct from true) then
    raise exception 'Invalid key removal';
  end if;
  if p_action = 'email.save' and p_remove_secret is distinct from false then
    raise exception 'Invalid save action';
  end if;
  insert into public.admin_settings (council_id) values ('fte-ssc')
    on conflict (council_id) do nothing;
  select * into strict current_settings from public.admin_settings
    where council_id = 'fte-ssc' for update;
  merged := jsonb_build_object(
    'email_from', current_settings.email_from,
    'email_notify_to', current_settings.email_notify_to,
    'notify_on_feedback', current_settings.notify_on_feedback,
    'allow_email_replies', current_settings.allow_email_replies,
    'ask_email_on_feedback', current_settings.ask_email_on_feedback
  ) || p_patch;
  return query select * from public.admin_save_email_settings(
    merged, p_secret, p_remove_secret, p_actor, p_action, p_request_id, p_reason
  );
end;
$$;
revoke all on function public.admin_patch_email_settings_v2(jsonb,jsonb,boolean,text,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_patch_email_settings_v2(jsonb,jsonb,boolean,text,text,text,text)
  to service_role;
