-- supabase/migrations/0036_review_photos_and_fields.sql
--
-- Generalizes the libros-only cover photo into a shared mechanism used by
-- every review category, and adds category-specific structured fields
-- (place/date for cervezas/restaurantes/peliculas, price for restaurantes,
-- favorite_character for peliculas). The photo is also now editable at any
-- time after publishing (new update_post_photo RPC) — every other field,
-- old or new, stays fixed at creation, same as before.

alter table public.posts rename column cover_path to photo_path;
alter table public.posts add column place text;
alter table public.posts add column event_date date;
alter table public.posts add column price numeric(6,2) check (price is null or price >= 0);
alter table public.posts add column favorite_character text;

-- post_kind_fields is rewritten with `category is not null` hoisted once
-- for the whole review case (see 0035: a `category = X` / `category <>
-- X` comparison silently passes when category is NULL, because a CHECK
-- only rejects FALSE, not NULL — hoisting the guard once here means a
-- future category branch added inside this parenthesis can't repeat that
-- mistake by forgetting it).
alter table public.posts drop constraint post_kind_fields;
alter table public.posts add constraint post_kind_fields check (
  (kind = 'announcement'
    and title is null and category is null and rating is null
    and body is not null and photo_path is null and total_pages is null
    and place is null and event_date is null and price is null and favorite_character is null)
  or (kind = 'review' and category is not null and (
    (category = 'libros'
      and title is not null and rating is null and body is null and total_pages is not null
      and place is null and event_date is null and price is null and favorite_character is null)
    or (category = 'cervezas'
      and title is not null and rating is not null and body is not null and total_pages is null
      and price is null and favorite_character is null)
    or (category = 'restaurantes'
      and title is not null and rating is not null and body is not null and total_pages is null
      and favorite_character is null)
    or (category = 'peliculas'
      and title is not null and rating is not null and body is not null and total_pages is null
      and price is null)
  ))
);

-- create_post: renamed p_cover_path -> p_photo_path, plus 4 new trailing
-- params for the category-specific fields, all defaulted to null so any
-- caller that doesn't pass them keeps working.
drop function if exists public.create_post(uuid, text, text, text, text, int, text, int, uuid);

create or replace function public.create_post(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_category text,
  p_rating int,
  p_photo_path text default null,
  p_total_pages int default null,
  p_id uuid default null,
  p_place text default null,
  p_event_date date default null,
  p_price numeric default null,
  p_favorite_character text default null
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

  insert into public.posts (
    id, space_id, kind, title, body, category, rating, photo_path, total_pages,
    created_by, place, event_date, price, favorite_character
  )
  values (
    coalesce(p_id, gen_random_uuid()),
    p_space_id,
    p_kind,
    nullif(btrim(p_title), ''),
    btrim(p_body),
    p_category,
    p_rating,
    p_photo_path,
    p_total_pages,
    auth.uid(),
    nullif(btrim(p_place), ''),
    p_event_date,
    p_price,
    nullif(btrim(p_favorite_character), '')
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- update_post_photo: the only field any review can change after creation.
-- Any space member may set/replace the photo on any review in their space
-- (unlike delete_post's author-only rule for non-libros reviews) — adding
-- a photo is additive and low-stakes, not an ownership-sensitive action.
create or replace function public.update_post_photo(p_post_id uuid, p_photo_path text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_space_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select space_id into v_space_id from public.posts where id = p_post_id;

  if v_space_id is null then
    raise exception 'post_not_found';
  end if;

  if not public.is_space_member(v_space_id) then
    raise exception 'not_a_member';
  end if;

  update public.posts set photo_path = p_photo_path where id = p_post_id;
end;
$$;

-- New shared bucket, replacing book-covers (same RLS shape, plus an
-- UPDATE policy book-covers never needed — the photo-replace flow uploads
-- with { upsert: true }, which requires UPDATE when the object already
-- exists, not just INSERT). Bucket ids are immutable, so this is
-- create-new + drop-old rather than a rename.
insert into storage.buckets (id, name, public)
values ('post-photos', 'post-photos', false)
on conflict (id) do nothing;

create policy "space members can read post photos"
  on storage.objects for select
  using (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can upload post photos"
  on storage.objects for insert
  with check (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can update post photos"
  on storage.objects for update
  using (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can delete post photos"
  on storage.objects for delete
  using (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

drop policy "space members can read book covers" on storage.objects;
drop policy "space members can upload book covers" on storage.objects;
drop policy "space members can delete book covers" on storage.objects;

-- Not dropping the book-covers bucket row itself: storage.buckets has RLS
-- enabled with zero policies, so a DELETE against it from a migration
-- fails with no detail beyond "Failed to execute statement" (the role
-- that runs migrations isn't exempt from that table's RLS). Its own
-- policies are gone (above), so nothing can read/write/list objects in it
-- via the client SDK any more — it's just an inert, empty, unused row.

-- Lessons from 0008/0010/0025: revoke from BOTH public and anon — anon's
-- EXECUTE grant comes from ALTER DEFAULT PRIVILEGES, not from inheriting
-- PUBLIC, so a public-only revoke silently leaves anon able to call these.
revoke execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid, text, date, numeric, text) from public;
revoke execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid, text, date, numeric, text) from anon;
revoke execute on function public.update_post_photo(uuid, text) from public;
revoke execute on function public.update_post_photo(uuid, text) from anon;
grant execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid, text, date, numeric, text) to authenticated;
grant execute on function public.update_post_photo(uuid, text) to authenticated;
