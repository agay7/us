-- supabase/migrations/0026_tablon.sql
--
-- Tablón module: a shared board for the couple. One table, three kinds of
-- post:
--   announcement    free text ("¿cena en casa el sábado?")
--   recommendation  something to try (title + category + text); the newest
--                   one from the last 7 days is the "Recomendación de la
--                   semana" shown on Inicio
--   review          rating 1-5 of something (title + category + text),
--                   optionally answering a recommendation (about_post_id)
--
-- created_by references profiles (not auth.users) so PostgREST can embed
-- profiles(display_name), same reason as challenge_completions.

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  kind text not null check (kind in ('announcement', 'recommendation', 'review')),
  title text check (title is null or char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 500),
  category text check (category in ('comida', 'lugares', 'series_pelis')),
  rating int check (rating between 1 and 5),
  about_post_id uuid references public.posts(id) on delete set null,
  created_by uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint post_kind_fields check (
    (kind = 'announcement'
      and title is null and category is null and rating is null and about_post_id is null)
    or (kind = 'recommendation'
      and title is not null and category is not null and rating is null and about_post_id is null)
    or (kind = 'review'
      and title is not null and category is not null and rating is not null)
  )
);

create index posts_space_created_idx on public.posts (space_id, created_at desc);

alter table public.posts enable row level security;

create policy "members can read their space's posts"
  on public.posts for select
  using (public.is_space_member(space_id));

-- No direct INSERT/UPDATE/DELETE policies: every write goes through the
-- SECURITY DEFINER functions below (same pattern as goals/challenges).

create or replace function public.create_post(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_category text,
  p_rating int,
  p_about_post_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_about_kind text;
  v_about_space uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if not public.is_space_member(p_space_id) then
    raise exception 'not_a_member';
  end if;

  if p_about_post_id is not null then
    select kind, space_id into v_about_kind, v_about_space
    from public.posts where id = p_about_post_id;

    if v_about_space is distinct from p_space_id or v_about_kind <> 'recommendation' then
      raise exception 'invalid_about_post';
    end if;
  end if;

  -- The table's check constraint rejects field combinations that don't
  -- fit the kind; trimming here keeps blank-looking input out.
  insert into public.posts (space_id, kind, title, body, category, rating, about_post_id, created_by)
  values (
    p_space_id,
    p_kind,
    nullif(btrim(p_title), ''),
    btrim(p_body),
    p_category,
    p_rating,
    p_about_post_id,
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
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select created_by into v_created_by from public.posts where id = p_post_id;

  if v_created_by is null then
    raise exception 'post_not_found';
  end if;

  if v_created_by <> auth.uid() then
    raise exception 'not_the_author';
  end if;

  delete from public.posts where id = p_post_id;
end;
$$;

-- Lessons from 0008/0010/0025: revoke from BOTH public and anon — anon's
-- EXECUTE grant comes from ALTER DEFAULT PRIVILEGES, not from inheriting
-- PUBLIC, so a public-only revoke silently leaves anon able to call these.
revoke execute on function public.create_post(uuid, text, text, text, text, int, uuid) from public;
revoke execute on function public.create_post(uuid, text, text, text, text, int, uuid) from anon;
revoke execute on function public.delete_post(uuid) from public;
revoke execute on function public.delete_post(uuid) from anon;
grant execute on function public.create_post(uuid, text, text, text, text, int, uuid) to authenticated;
grant execute on function public.delete_post(uuid) to authenticated;
