create or replace function public.swap_wishlist_rank(p_item_id uuid, p_direction text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_rank int;
  v_space_id uuid;
  v_other_id uuid;
  v_other_rank int;
begin
  select space_id, user_id, rank into v_space_id, v_user_id, v_rank
  from public.place_wishlist where id = p_item_id;

  if not found then
    raise exception 'wishlist item not found';
  end if;

  if v_user_id <> auth.uid() then
    raise exception 'not authorized';
  end if;

  if p_direction = 'up' then
    select id, rank into v_other_id, v_other_rank
    from public.place_wishlist
    where space_id = v_space_id and user_id = v_user_id and rank < v_rank
    order by rank desc limit 1;
  elsif p_direction = 'down' then
    select id, rank into v_other_id, v_other_rank
    from public.place_wishlist
    where space_id = v_space_id and user_id = v_user_id and rank > v_rank
    order by rank asc limit 1;
  else
    raise exception 'invalid direction';
  end if;

  if v_other_id is null then
    return; -- already at the edge, no-op
  end if;

  update public.place_wishlist
  set rank = case id when p_item_id then v_other_rank else v_rank end
  where id in (p_item_id, v_other_id);
end;
$$;

revoke all on function public.swap_wishlist_rank(uuid, text) from public;
revoke all on function public.swap_wishlist_rank(uuid, text) from anon;
grant execute on function public.swap_wishlist_rank(uuid, text) to authenticated;
