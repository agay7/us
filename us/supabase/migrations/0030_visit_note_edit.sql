drop function if exists public.update_visit(uuid, date, boolean);

create or replace function public.update_visit(
  p_visit_id uuid,
  p_visited_at date,
  p_note text,
  p_together boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_space_id uuid;
  v_created_by uuid;
  v_other_member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select space_id, created_by into v_space_id, v_created_by
  from public.place_visits
  where id = p_visit_id;

  if v_space_id is null or not public.is_space_member(v_space_id) then
    raise exception 'not_a_member';
  end if;

  update public.place_visits
  set visited_at = p_visited_at,
      note = p_note
  where id = p_visit_id;

  select user_id into v_other_member_id
  from public.space_members
  where space_id = v_space_id and user_id <> v_created_by
  limit 1;

  if v_other_member_id is not null then
    if p_together then
      insert into public.place_visit_participants (visit_id, user_id, space_id)
      values (p_visit_id, v_other_member_id, v_space_id)
      on conflict (visit_id, user_id) do nothing;
    else
      delete from public.place_visit_participants
      where visit_id = p_visit_id and user_id = v_other_member_id;
    end if;
  end if;
end;
$$;

revoke execute on function public.update_visit(uuid, date, text, boolean) from public;
revoke execute on function public.update_visit(uuid, date, text, boolean) from anon;
grant execute on function public.update_visit(uuid, date, text, boolean) to authenticated;
