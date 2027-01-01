-- supabase/migrations/0034_book_progress_post_check.sql
--
-- Task-1 review finding: book_progress's insert/update policies checked
-- space membership but never that post_id actually belongs to that
-- space and is a libros review — a member could otherwise plant a
-- progress row pointing at an arbitrary post. Tighten both policies to
-- also require that join.

drop policy "members can add their own book progress" on public.book_progress;
drop policy "members can update their own book progress" on public.book_progress;

create policy "members can add their own book progress"
  on public.book_progress for insert
  with check (
    public.is_space_member(space_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.space_id = book_progress.space_id and p.category = 'libros'
    )
  );

create policy "members can update their own book progress"
  on public.book_progress for update
  using (
    public.is_space_member(space_id)
    and user_id = auth.uid()
    and exists (
      select 1 from public.posts p
      where p.id = post_id and p.space_id = book_progress.space_id and p.category = 'libros'
    )
  );
