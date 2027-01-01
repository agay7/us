-- supabase/migrations/0035_post_kind_fields_null_category.sql
--
-- 0033's post_kind_fields rewrite regressed a rule 0032 enforced: reviews
-- must have a non-null category. A CHECK constraint only rejects a row
-- when the expression evaluates to FALSE (not NULL), and `category =
-- 'libros'` / `category <> 'libros'` are both NULL when category is NULL,
-- so a review with no category silently passed. The same NULL-unsafe
-- comparison in delete_post let a NULL-category review fall through to the
-- any-member-can-delete branch instead of the intended author-only rule.

alter table public.posts drop constraint post_kind_fields;
alter table public.posts add constraint post_kind_fields check (
  (kind = 'announcement'
    and title is null and category is null and rating is null
    and body is not null and cover_path is null and total_pages is null)
  or (kind = 'review' and category is not null and category = 'libros'
    and title is not null and rating is null and body is null
    and total_pages is not null)
  or (kind = 'review' and category is not null and category <> 'libros'
    and title is not null and rating is not null and body is not null
    and cover_path is null and total_pages is null)
);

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

  if v_kind = 'review' and v_category is distinct from 'libros' then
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

-- delete_post's signature is unchanged (still 1 arg: uuid); CREATE OR
-- REPLACE preserves existing grants, so no revoke/grant statements are
-- needed here.
