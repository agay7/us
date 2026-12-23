-- supabase/migrations/0025_restrict_public_execute_helpers.sql
--
-- 0024 revoked EXECUTE from `anon` only, but on these two helpers `anon` kept
-- the privilege through the PUBLIC grant (has_function_privilege('anon', ...)
-- still returned true). Revoke from PUBLIC and re-grant only what is needed.

revoke execute on function public.handle_new_user() from public;
revoke execute on function public.is_space_member(uuid) from public;
grant execute on function public.is_space_member(uuid) to authenticated, service_role;
grant execute on function public.handle_new_user() to service_role;
