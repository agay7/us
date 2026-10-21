-- supabase/migrations/0022_profile_avatar.sql
--
-- Adds an avatar to profiles. avatar_url stores the Storage path, not a
-- URL — the bucket is private (same reasoning as visit-photos: these are
-- personal photos, not something to expose via a guessable public URL),
-- so the client resolves it to a signed URL at display time.
--
-- Path convention: {user_id}/avatar — a fixed name per user, uploaded
-- with upsert so a new avatar replaces the old object in place instead
-- of accumulating orphaned files.

alter table public.profiles add column avatar_url text;

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', false)
on conflict (id) do nothing;

create policy "space members can read avatars"
  on storage.objects for select
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1]::uuid = auth.uid()
      or public.shares_space_with((storage.foldername(name))[1]::uuid)
    )
  );

create policy "users can upload their own avatar"
  on storage.objects for insert
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1]::uuid = auth.uid()
  );

create policy "users can replace their own avatar"
  on storage.objects for update
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1]::uuid = auth.uid()
  );

create or replace function public.update_avatar(p_avatar_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  update public.profiles
  set avatar_url = p_avatar_url
  where user_id = auth.uid();
end;
$$;

revoke execute on function public.update_avatar(text) from public;
revoke execute on function public.update_avatar(text) from anon;
grant execute on function public.update_avatar(text) to authenticated;
