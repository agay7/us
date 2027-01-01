-- supabase/migrations/0033_libros_progress.sql
--
-- "Libros" reviews become a reading tracker instead of a one-shot rating:
-- a title, an optional cover photo, total pages, and a per-reader progress
-- bar (book_progress) that each space member updates as they read. Every
-- other review category (cervezas, restaurantes, peliculas) is unchanged.
--
-- A libros review no longer carries rating/body (both become null for
-- that combination; the existing non-null rules stay exactly as they were
-- for the other three categories). Deleting a libros review is opened up
-- to any space member (it's a jointly-read, shared entry, not an
-- individually-owned opinion like the other review categories) — every
-- other review keeps the existing author-only delete rule.

alter table public.posts add column cover_path text;
alter table public.posts add column total_pages int check (total_pages is null or total_pages > 0);

alter table public.posts alter column body drop not null;
alter table public.posts drop constraint posts_body_check;
alter table public.posts add constraint posts_body_check
  check (body is null or char_length(body) between 1 and 500);

alter table public.posts drop constraint post_kind_fields;
alter table public.posts add constraint post_kind_fields check (
  (kind = 'announcement'
    and title is null and category is null and rating is null
    and body is not null and cover_path is null and total_pages is null)
  or (kind = 'review' and category = 'libros'
    and title is not null and rating is null and body is null
    and total_pages is not null)
  or (kind = 'review' and category <> 'libros'
    and title is not null and rating is not null and body is not null
    and cover_path is null and total_pages is null)
);

create table public.book_progress (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  current_page int not null default 0 check (current_page >= 0),
  updated_at timestamptz not null default now(),
  unique (post_id, user_id)
);

create index book_progress_space_idx on public.book_progress (space_id);

alter table public.book_progress enable row level security;

create policy "space members can read book progress"
  on public.book_progress for select
  using (public.is_space_member(space_id));

create policy "members can add their own book progress"
  on public.book_progress for insert
  with check (public.is_space_member(space_id) and user_id = auth.uid());

create policy "members can update their own book progress"
  on public.book_progress for update
  using (public.is_space_member(space_id) and user_id = auth.uid());

insert into storage.buckets (id, name, public)
values ('book-covers', 'book-covers', false)
on conflict (id) do nothing;

create policy "space members can read book covers"
  on storage.objects for select
  using (
    bucket_id = 'book-covers'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can upload book covers"
  on storage.objects for insert
  with check (
    bucket_id = 'book-covers'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can delete book covers"
  on storage.objects for delete
  using (
    bucket_id = 'book-covers'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

-- create_post gains 3 trailing params for libros (cover path, total pages,
-- and a client-generated id — needed so the client can upload the cover to
-- a path keyed by post id *before* the row exists). Dropped and recreated
-- rather than relying on CREATE OR REPLACE's append-only behavior,
-- matching this project's established pattern (see 0032) for changing RPC
-- signatures.
drop function if exists public.create_post(uuid, text, text, text, text, int);

create or replace function public.create_post(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_category text,
  p_rating int,
  p_cover_path text default null,
  p_total_pages int default null,
  p_id uuid default null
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

  insert into public.posts (id, space_id, kind, title, body, category, rating, cover_path, total_pages, created_by)
  values (
    coalesce(p_id, gen_random_uuid()),
    p_space_id,
    p_kind,
    nullif(btrim(p_title), ''),
    btrim(p_body),
    p_category,
    p_rating,
    p_cover_path,
    p_total_pages,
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
  v_category text;
  v_space_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select created_by, kind, category, space_id into v_created_by, v_kind, v_category, v_space_id
  from public.posts where id = p_post_id;

  if v_created_by is null then
    raise exception 'post_not_found';
  end if;

  if v_kind = 'review' and v_category <> 'libros' then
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

-- Lessons from 0008/0010/0025: revoke from BOTH public and anon — anon's
-- EXECUTE grant comes from ALTER DEFAULT PRIVILEGES, not from inheriting
-- PUBLIC, so a public-only revoke silently leaves anon able to call these.
revoke execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid) from public;
revoke execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid) from anon;
revoke execute on function public.delete_post(uuid) from public;
revoke execute on function public.delete_post(uuid) from anon;
grant execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid) to authenticated;
grant execute on function public.delete_post(uuid) to authenticated;
