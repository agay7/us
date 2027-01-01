-- supabase/migrations/0032_tablon_restructure.sql
--
-- Restructures the Tablón module: Inicio becomes the full-screen
-- day-to-day announcements board (with pinning), and Tablón becomes
-- "Reseñas" only (new categories, 0-10 rating instead of stars). The
-- 'recommendation' kind and about_post_id linking go away entirely.
--
-- posts is empty in production as of this migration — no data to migrate.

alter table public.posts drop constraint post_kind_fields;
alter table public.posts drop constraint posts_about_post_id_fkey;
alter table public.posts drop column about_post_id;
alter table public.posts drop constraint posts_kind_check;
alter table public.posts drop constraint posts_category_check;
alter table public.posts drop constraint posts_rating_check;

alter table public.posts add column is_pinned boolean not null default false;

alter table public.posts add constraint posts_kind_check
  check (kind in ('announcement', 'review'));

alter table public.posts add constraint posts_category_check
  check (category in ('cervezas', 'restaurantes', 'libros', 'peliculas'));

alter table public.posts add constraint posts_rating_check
  check (rating between 0 and 10);

alter table public.posts add constraint post_kind_fields check (
  (kind = 'announcement'
    and title is null and category is null and rating is null)
  or (kind = 'review'
    and title is not null and category is not null and rating is not null)
);

-- create_post loses p_about_post_id — drop the old 7-arg overload first,
-- otherwise create-or-replace would leave both signatures live.
drop function if exists public.create_post(uuid, text, text, text, text, int, uuid);

create or replace function public.create_post(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_category text,
  p_rating int
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_space_member(p_space_id) then
    raise exception 'not_a_member';
  end if;

  insert into public.posts (space_id, kind, title, body, category, rating, created_by)
  values (
    p_space_id,
    p_kind,
    nullif(btrim(p_title), ''),
    btrim(p_body),
    p_category,
    p_rating,
    auth.uid()
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.delete_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_created_by uuid;
  v_kind text;
  v_space_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select created_by, kind, space_id into v_created_by, v_kind, v_space_id
  from public.posts where id = p_post_id;

  if v_created_by is null then
    raise exception 'post_not_found';
  end if;

  if v_kind = 'review' then
    if v_created_by <> auth.uid() then
      raise exception 'not_the_author';
    end if;
  else
    if not public.is_space_member(v_space_id) then
      raise exception 'not_a_member';
    end if;
  end if;

  delete from public.posts where id = p_post_id;
end;
$$;

create or replace function public.toggle_pin_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_space_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select kind, space_id into v_kind, v_space_id
  from public.posts where id = p_post_id;

  if v_kind is null then
    raise exception 'post_not_found';
  end if;

  if v_kind <> 'announcement' then
    raise exception 'not_an_announcement';
  end if;

  if not public.is_space_member(v_space_id) then
    raise exception 'not_a_member';
  end if;

  update public.posts set is_pinned = not is_pinned where id = p_post_id;
end;
$$;

-- Lessons from 0008/0010/0025: revoke from BOTH public and anon — anon's
-- EXECUTE grant comes from ALTER DEFAULT PRIVILEGES, not from inheriting
-- PUBLIC, so a public-only revoke silently leaves anon able to call these.
revoke execute on function public.create_post(uuid, text, text, text, text, int) from public;
revoke execute on function public.create_post(uuid, text, text, text, text, int) from anon;
revoke execute on function public.delete_post(uuid) from public;
revoke execute on function public.delete_post(uuid) from anon;
revoke execute on function public.toggle_pin_post(uuid) from public;
revoke execute on function public.toggle_pin_post(uuid) from anon;
grant execute on function public.create_post(uuid, text, text, text, text, int) to authenticated;
grant execute on function public.delete_post(uuid) to authenticated;
grant execute on function public.toggle_pin_post(uuid) to authenticated;
