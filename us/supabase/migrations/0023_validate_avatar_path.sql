-- supabase/migrations/0023_validate_avatar_path.sql
--
-- update_avatar trusted the client-supplied path with no check that it
-- actually points at the caller's own avatar object. Storage RLS already
-- prevents uploading to anyone else's path, so this wasn't exploitable
-- today, but nothing stopped a direct RPC call from pointing avatar_url
-- at an arbitrary string. The path convention is fixed ({user_id}/avatar
-- per Perfil's upload code), so just require it match exactly.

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

  if p_avatar_url <> auth.uid()::text || '/avatar' then
    raise exception 'invalid_avatar_path';
  end if;

  update public.profiles
  set avatar_url = p_avatar_url
  where user_id = auth.uid();
end;
$$;

revoke execute on function public.update_avatar(text) from public;
revoke execute on function public.update_avatar(text) from anon;
grant execute on function public.update_avatar(text) to authenticated;
