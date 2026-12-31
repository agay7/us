-- 0029's single UPDATE ... CASE statement can still trip the
-- unique(space_id, user_id, rank) constraint during a swap: Postgres
-- checks a non-deferrable unique constraint per-row as each row is
-- written within the statement, not only once at the end, so the two
-- rows can transiently collide depending on internal row processing
-- order. Confirmed live (a 409 from the client during manual testing).
-- Fixed by freeing one rank value through a temporary sentinel before
-- writing the final values, so no two rows ever hold the same rank at
-- any point.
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

  update public.place_wishlist set rank = -1 where id = p_item_id;
  update public.place_wishlist set rank = v_rank where id = v_other_id;
  update public.place_wishlist set rank = v_other_rank where id = p_item_id;
end;
$$;

revoke all on function public.swap_wishlist_rank(uuid, text) from public;
revoke all on function public.swap_wishlist_rank(uuid, text) from anon;
grant execute on function public.swap_wishlist_rank(uuid, text) to authenticated;
