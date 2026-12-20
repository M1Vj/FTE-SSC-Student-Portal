-- Bound future note growth without changing existing messages or audit history.
create or replace function public.admin_add_message_note(p_message_id text, p_note text)
returns setof public.messages
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_notes jsonb;
  updated_count integer;
begin
  if p_message_id is null or btrim(p_message_id) = '' then
    raise exception 'Message ID is required.' using errcode = '22023';
  end if;
  if p_note is null or char_length(btrim(p_note)) not between 1 and 1000 then
    raise exception 'Message note must contain 1 to 1000 characters.' using errcode = '22023';
  end if;

  select coalesce(message.internal_notes, '[]'::jsonb)
    into current_notes
  from public.messages as message
  where message.id = btrim(p_message_id)
    and message.council_id = 'fte-ssc'
  for update;

  if not found then
    return;
  end if;
  if jsonb_typeof(current_notes) <> 'array' or exists (
    select 1
    from jsonb_array_elements(current_notes) as note(value)
    where jsonb_typeof(note.value) <> 'string'
  ) then
    raise exception 'Message internal notes must be a JSON array of strings.' using errcode = '22023';
  end if;

  -- Check the aggregate limit while holding the message row lock so concurrent
  -- appends cannot exceed it. Each write retains two full audit snapshots.
  if jsonb_array_length(current_notes) >= 100 then
    raise exception 'message_note_limit_reached' using errcode = 'PT409';
  end if;

  return query
    update public.messages as message
    set internal_notes = current_notes || jsonb_build_array(btrim(p_note))
    where message.id = btrim(p_message_id)
      and message.council_id = 'fte-ssc'
    returning message.*;

  get diagnostics updated_count = row_count;
  if updated_count = 0 and exists (
    select 1 from public.messages as message
    where message.id = btrim(p_message_id) and message.council_id = 'fte-ssc'
  ) then
    raise exception 'Message note could not be appended.' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.admin_add_message_note(text, text)
  from public, anon, authenticated;
grant execute on function public.admin_add_message_note(text, text)
  to service_role;
