-- PM-07. Preserve the terms in effect before and after each payable edit.
-- Deliberately unapplied to hosted databases.
begin;
create or replace function public.council_payment_save_payable(p_config jsonb, p_expected_version integer, p_actor text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_version integer; previous_config jsonb;
begin
  if p_expected_version = 0 then
    if (p_config->>'version')::integer <> 1 then raise exception 'invalid version'; end if;
    insert into public.council_payables(id,slug,version,config)
      values ((p_config->>'id')::uuid,p_config->>'slug',1,p_config);
  else
    select version,config into current_version,previous_config from public.council_payables where id=(p_config->>'id')::uuid for update;
    if current_version is null or current_version <> p_expected_version or (p_config->>'version')::integer <> p_expected_version+1 then raise exception 'stale payable'; end if;
    update public.council_payables set slug=p_config->>'slug',version=p_expected_version+1,config=p_config where id=(p_config->>'id')::uuid;
  end if;
  insert into public.council_payment_audit(payable_id,actor,action,detail)
    values ((p_config->>'id')::uuid,p_actor,'payable_saved',jsonb_build_object('version',p_config->'version','before',previous_config,'after',p_config));
  return p_config;
end;
$$;
commit;
