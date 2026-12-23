-- supabase/migrations/0024_restrict_anon_execute_helpers.sql
--
-- The Supabase security advisor flagged two SECURITY DEFINER helpers that the
-- anonymous role could still call through /rest/v1/rpc. Neither is meant to be
-- called by signed-out visitors: handle_new_user is the auth.users trigger and
-- is_space_member is used by RLS policies for signed-in users. `authenticated`
-- keeps its grant (RLS needs it).

revoke execute on function public.handle_new_user() from anon;
revoke execute on function public.is_space_member(uuid) from anon;
