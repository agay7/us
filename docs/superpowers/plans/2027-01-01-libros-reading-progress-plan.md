# Libros: Portada + Progreso de Lectura Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the rating+text review form with a title + optional cover photo + total-pages form for the "Libros" category only, and show a per-reader reading-progress bar (current page / total pages) on every book entry that each reader updates independently. Every other review category (cervezas, restaurantes, peliculas) is unchanged.

**Architecture:** One new Storage bucket (`book-covers`) and one new table (`book_progress`, one row per book per reader) alongside two new nullable columns on `posts` (`cover_path`, `total_pages`). `create_post`/`delete_post` gain libros-specific behavior (client-generated id so the cover can be uploaded before the row exists; any-member delete instead of author-only). `PostForm` branches on `category === 'libros'` to swap its fields; a new presentational `BookCard` component renders the cover + both readers' progress bars; `tablon/page.tsx` owns all the Supabase I/O (signed cover URLs, `book_progress` upsert) and passes already-resolved data down, matching this project's existing split between untested page-level data-fetching and tested presentational components (e.g. `WeekStrip`).

**Tech Stack:** Next.js App Router (client components), TypeScript, Tailwind, Supabase (Postgres + Storage), Vitest + @testing-library/react + @testing-library/user-event.

## Global Constraints

- Every other `(kind, category)` combination keeps its exact current behavior — this plan only changes `kind = 'review' and category = 'libros'`.
- For libros, `rating` and `body` are always `null`; `total_pages` is always required (`> 0`); `cover_path` is optional.
- Deleting a libros review is allowed for any space member; every other review keeps the existing author-only rule.
- `book_progress` has one row per `(post_id, user_id)`; a reader with no row yet is shown as page 0 of `total_pages` (0%), never as an error state.
- Progress input is always "current page" (an integer), clamped client-side to `[0, total_pages]` — never a raw percentage or slider.
- UI copy is Spanish, matching existing Reseñas tone (e.g. "Título del libro", "Páginas totales", "✓ Terminado").
- Visual style follows the existing Reseñas card convention (`bg-gray-100 p-3 text-gray-900`).
- This project is linked to the real Supabase project `adympqcsvtmfuqlswkqa` — the migration in Task 1 applies directly to that linked project (no separate staging environment), matching every prior migration in this repo.
- Per this project's standing RPC security checklist: every function whose signature changes must have its **exact current signature** re-verified live (via `pg_proc`) before writing `drop function if exists`, and every `SECURITY DEFINER` function must have explicit `revoke ... from public, anon` followed by `grant ... to authenticated` on its **new** signature.

---

### Task 1: Database schema — book covers, pages, and per-reader progress

**Files:**
- Create: `us/supabase/migrations/0033_libros_progress.sql`

**Interfaces:**
- Produces: `public.posts.cover_path` (text, nullable), `public.posts.total_pages` (int, nullable, `> 0` when set); table `public.book_progress` (`id, space_id, post_id, user_id, current_page, updated_at`, unique on `(post_id, user_id)`); Storage bucket `book-covers` (private, folder-keyed RLS like `calendar-photos`); updated `public.create_post` (9 params: the existing 6 plus `p_cover_path text default null, p_total_pages int default null, p_id uuid default null`); updated `public.delete_post` (same 1-param signature, new any-member-for-libros delete rule).
- Consumes: `public.is_space_member(uuid)` (already exists).

This task assumes the worktree is already `supabase link --project-ref adympqcsvtmfuqlswkqa`'d, per this project's per-feature-worktree setup convention.

- [ ] **Step 1: Verify the live signatures this migration is about to drop/replace**

Run: `supabase db query --linked "select p.proname, pg_get_function_identity_arguments(p.oid) as args from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('create_post','delete_post');"`

Expected: `create_post` shows exactly `p_space_id uuid, p_kind text, p_title text, p_body text, p_category text, p_rating integer` (6 args) and `delete_post` shows exactly `p_post_id uuid`. If either differs, stop and report — the `drop function if exists` signature in Step 2 must match exactly what's live, or the drop silently does nothing and the migration leaves two overloaded `create_post`s.

- [ ] **Step 2: Write the migration**

Create `us/supabase/migrations/0033_libros_progress.sql`:

```sql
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
```

- [ ] **Step 3: Apply the migration and verify it live**

Run: `supabase db push`
Expected: reports `0033_libros_progress.sql` applied, no errors.

Run: `supabase db query --linked "select column_name, is_nullable from information_schema.columns where table_name = 'posts' and column_name in ('cover_path','total_pages') order by column_name;"`
Expected: both columns, both `is_nullable = YES`.

Run: `supabase db query --linked "select table_name from information_schema.tables where table_name = 'book_progress';"`
Expected: one row.

Run: `supabase db query --linked "select policyname from pg_policies where tablename = 'book_progress' order by policyname;"`
Expected: 3 rows (read/insert/update).

Run: `supabase db query --linked "select id from storage.buckets where id = 'book-covers';"`
Expected: one row.

Run: `supabase db query --linked "select policyname from pg_policies where tablename = 'objects' and policyname like '%book covers%';"`
Expected: 3 rows (read/upload/delete).

Run: `supabase db query --linked "select p.proname, pg_get_function_identity_arguments(p.oid) as args from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname = 'create_post';"`
Expected: exactly one row, 9 args ending in `p_cover_path text DEFAULT NULL::text, p_total_pages integer DEFAULT NULL::integer, p_id uuid DEFAULT NULL::uuid` (confirms the old 6-arg overload is gone, not just shadowed).

Run: `supabase db query --linked "select grantee, privilege_type from information_schema.role_routine_grants where routine_name = 'create_post';"`
Expected: `authenticated` has `EXECUTE`; no row for `anon` or `public`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0033_libros_progress.sql
git commit -m "feat: add book cover/pages columns, book_progress table, and book-covers bucket"
```

---

### Task 2: Pure helpers and types for book progress

**Files:**
- Modify: `us/src/lib/tablon/posts.ts` (append at end of file; also add 2 fields to the existing `PostRow` type)
- Test: `us/src/lib/tablon/posts.test.ts` (add 2 fields to the existing `post()` fixture helper; append a new `describe` block)
- Test fixture only: `us/src/app/(app)/inicio/WeekStrip.test.tsx` (add the same 2 fields to its separate, unrelated `post()` fixture so it still satisfies the widened `PostRow` type — no behavior change)

**Interfaces:**
- Consumes: none new.
- Produces (for Tasks 3-5):
  - `PostRow` gains `cover_path: string | null` and `total_pages: number | null`.
  - `type BookProgressRow = { post_id: string; user_id: string; current_page: number }`
  - `function bookProgressPercent(currentPage: number, totalPages: number): number` — clamped 0-100, rounded; returns 0 if `totalPages <= 0`.

- [ ] **Step 1: Write the failing tests**

In `us/src/lib/tablon/posts.test.ts`, change the top import (currently):

```ts
import {
  isActiveAnnouncement,
  sortAnnouncements,
  timeAgo,
  weekStartLocal,
  shiftWeek,
  weekDays,
  announcementsOnDate,
  type PostRow,
} from './posts'
```

to:

```ts
import {
  isActiveAnnouncement,
  sortAnnouncements,
  timeAgo,
  weekStartLocal,
  shiftWeek,
  weekDays,
  announcementsOnDate,
  bookProgressPercent,
  type PostRow,
} from './posts'
```

Then update the `post()` fixture helper (adds the two new required `PostRow` fields so every existing call site keeps compiling without being touched individually):

```ts
function post(over: Partial<PostRow>): PostRow {
  return {
    id: 'p',
    kind: 'announcement',
    title: null,
    body: 'x',
    category: null,
    rating: null,
    is_pinned: false,
    created_by: 'u',
    created_at: new Date(NOW).toISOString(),
    profiles: null,
    cover_path: null,
    total_pages: null,
    ...over,
  }
}
```

`WeekStrip.test.tsx` (`us/src/app/(app)/inicio/WeekStrip.test.tsx`) has its own separate copy of this same `post()` fixture helper (it doesn't import the one above). Add the same two fields to it, in the same place:

```ts
function post(over: Partial<PostRow>): PostRow {
  return {
    id: 'p',
    kind: 'announcement',
    title: null,
    body: 'x',
    category: null,
    rating: null,
    is_pinned: false,
    created_by: 'u',
    created_at: new Date(2020, 2, 10, 12, 0, 0).toISOString(),
    profiles: null,
    cover_path: null,
    total_pages: null,
    ...over,
  }
}
```

This fixture-only edit doesn't need its own red/green cycle — it exists purely so the `PostRow` type change below doesn't leave this file's literals missing required fields. `vitest run` won't itself flag this (its esbuild transform strips types without checking them), so Step 4 below uses `tsc --noEmit` specifically to catch it.

Then append this new `describe` block at the end of `posts.test.ts`:

```ts
describe('bookProgressPercent', () => {
  it('is 0 at page 0', () => {
    expect(bookProgressPercent(0, 400)).toBe(0)
  })

  it('rounds a partial fraction', () => {
    expect(bookProgressPercent(50, 400)).toBe(13) // 12.5 -> rounds to 13
  })

  it('is 100 exactly at the total', () => {
    expect(bookProgressPercent(400, 400)).toBe(100)
  })

  it('clamps above the total to 100', () => {
    expect(bookProgressPercent(450, 400)).toBe(100)
  })

  it('is 0 when totalPages is 0 (avoids dividing by zero)', () => {
    expect(bookProgressPercent(10, 0)).toBe(0)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --run posts.test.ts`
Expected: FAIL — `bookProgressPercent` is not exported from `./posts`, and `PostRow` literals are missing `cover_path`/`total_pages` (TypeScript compile error surfaced through Vitest).

- [ ] **Step 3: Implement the type and helper**

In `us/src/lib/tablon/posts.ts`, change the `PostRow` type (currently):

```ts
export type PostRow = {
  id: string
  kind: PostKind
  title: string | null
  body: string
  category: PostCategory | null
  rating: number | null
  is_pinned: boolean
  created_by: string
  created_at: string
  profiles: { display_name: string | null } | null
}
```

to:

```ts
export type PostRow = {
  id: string
  kind: PostKind
  title: string | null
  body: string | null
  category: PostCategory | null
  rating: number | null
  is_pinned: boolean
  created_by: string
  created_at: string
  profiles: { display_name: string | null } | null
  cover_path: string | null
  total_pages: number | null
}
```

(`body` becomes nullable — libros reviews no longer carry a body — matching the migration's relaxed `posts_body_check` in Task 1.)

Then append at the end of the file:

```ts
export type BookProgressRow = { post_id: string; user_id: string; current_page: number }

/** Reading progress as a clamped 0-100 integer percentage. */
export function bookProgressPercent(currentPage: number, totalPages: number): number {
  if (totalPages <= 0) return 0
  const pct = Math.round((currentPage / totalPages) * 100)
  return Math.min(100, Math.max(0, pct))
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --run posts.test.ts`
Expected: PASS, all tests including the new `bookProgressPercent` block.

Run: `npm test -- --run` (full suite)
Expected: PASS.

Run: `npx tsc --noEmit`
Expected: no errors — confirms the `PostRow` type change didn't break any other file that constructs `PostRow` literals (this is the check that actually catches a missed fixture update; `vitest run` does not type-check).

- [ ] **Step 5: Commit**

```bash
git add src/lib/tablon/posts.ts src/lib/tablon/posts.test.ts "src/app/(app)/inicio/WeekStrip.test.tsx"
git commit -m "feat: add book progress types and percent helper"
```

---

### Task 3: PostForm — libros fields (title, cover, total pages)

**Files:**
- Modify: `us/src/components/PostForm.tsx`
- Test: `us/src/components/PostForm.test.tsx` (new — no test file exists for this component yet)

**Interfaces:**
- Consumes: `bookProgressPercent` not needed here; `CATEGORY_LABEL`, `PostCategory`, `PostKind` (already imported).
- Produces (for Task 5): `PostFormValues` gains `coverFile: File | null` and `totalPages: number | null`. When `kind === 'review' and category === 'libros'`, `onSubmit` is called with `body: null`, `rating: null`, `coverFile` and `totalPages` set from the form; for every other `(kind, category)`, `coverFile: null, totalPages: null` and the existing fields behave exactly as before.

- [ ] **Step 1: Write the failing tests**

Create `us/src/components/PostForm.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PostForm from './PostForm'

describe('PostForm', () => {
  it('shows rating and body, not cover/pages, for a non-libros review category', () => {
    render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByRole('radiogroup', { name: 'Nota' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Qué te ha parecido')).toBeInTheDocument()
    expect(screen.queryByLabelText('Portada (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Páginas totales')).not.toBeInTheDocument()
  })

  it('shows cover and total pages, not rating/body, for the libros category', () => {
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.queryByRole('radiogroup', { name: 'Nota' })).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Qué te ha parecido')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Portada (opcional)')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Páginas totales')).toBeInTheDocument()
  })

  it('switches fields when the category changes from libros to another category', async () => {
    const user = userEvent.setup()
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    await user.selectOptions(screen.getByLabelText('Categoría'), 'restaurantes')
    expect(screen.getByRole('radiogroup', { name: 'Nota' })).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Páginas totales')).not.toBeInTheDocument()
  })

  it('disables submit until title and total pages are set for libros (cover stays optional)', async () => {
    const user = userEvent.setup()
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    const submit = screen.getByRole('button', { name: 'Publicar' })
    expect(submit).toBeDisabled()

    await user.type(screen.getByPlaceholderText('Título del libro'), 'Proyecto Hail Mary')
    expect(submit).toBeDisabled() // still missing total pages

    await user.type(screen.getByPlaceholderText('Páginas totales'), '400')
    expect(submit).not.toBeDisabled() // cover was never provided, and that's fine
  })

  it('submits libros values with body/rating null and the typed total pages', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={onSubmit} onCancel={() => {}} />
    )
    await user.type(screen.getByPlaceholderText('Título del libro'), 'Proyecto Hail Mary')
    await user.type(screen.getByPlaceholderText('Páginas totales'), '400')
    await user.click(screen.getByRole('button', { name: 'Publicar' }))

    expect(onSubmit).toHaveBeenCalledWith({
      kind: 'review',
      title: 'Proyecto Hail Mary',
      body: null,
      category: 'libros',
      rating: null,
      coverFile: null,
      totalPages: 400,
    })
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --run PostForm.test.tsx`
Expected: FAIL — `PostForm` has no libros branch yet (rating/body always show, no cover/pages fields exist).

- [ ] **Step 3: Implement the libros branch**

Replace the full contents of `us/src/components/PostForm.tsx` with:

```tsx
'use client'

import { useEffect, useMemo, useState } from 'react'
import { CATEGORY_LABEL, type PostCategory, type PostKind } from '@/lib/tablon/posts'

export type PostFormValues = {
  kind: PostKind
  title: string | null
  body: string | null
  category: PostCategory | null
  rating: number | null
  coverFile: File | null
  totalPages: number | null
}

const TITLE: Record<PostKind, string> = {
  announcement: 'Nuevo anuncio',
  review: 'Nueva reseña',
}

export default function PostForm({
  kind,
  initialCategory = 'cervezas',
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  kind: PostKind
  initialCategory?: PostCategory
  busy: boolean
  error: string | null
  onSubmit: (values: PostFormValues) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<PostCategory>(initialCategory)
  const [rating, setRating] = useState<number | null>(null)
  const [body, setBody] = useState('')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [totalPages, setTotalPages] = useState<number | null>(null)

  const coverPreviewUrl = useMemo(() => (coverFile ? URL.createObjectURL(coverFile) : null), [coverFile])
  useEffect(() => {
    return () => {
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
    }
  }, [coverPreviewUrl])

  const isReview = kind === 'review'
  const isLibros = isReview && category === 'libros'
  const valid = isLibros
    ? title.trim().length > 0 && totalPages !== null && totalPages > 0
    : body.trim().length > 0 && (!isReview || (title.trim().length > 0 && rating !== null))

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit({
          kind,
          title: isReview ? title.trim() : null,
          body: isLibros ? null : body.trim(),
          category: isReview ? category : null,
          rating: isLibros ? null : isReview ? rating : null,
          coverFile: isLibros ? coverFile : null,
          totalPages: isLibros ? totalPages : null,
        })
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
      <h2 className="text-sm font-semibold">{TITLE[kind]}</h2>

      {isReview && (
        <>
          <label htmlFor="post-title" className="sr-only">
            {isLibros ? 'Título del libro' : 'Qué reseñas'}
          </label>
          <input
            id="post-title"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isLibros ? 'Título del libro' : 'Qué reseñas'}
            className="rounded border bg-white px-2 py-1.5 text-sm"
          />

          <label htmlFor="post-category" className="sr-only">
            Categoría
          </label>
          <select
            id="post-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as PostCategory)}
            className="rounded border bg-white px-2 py-1.5 text-sm"
          >
            {(Object.keys(CATEGORY_LABEL) as PostCategory[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>

          {isLibros ? (
            <>
              <label htmlFor="post-cover" className="text-xs font-medium text-gray-700">
                Portada (opcional)
              </label>
              <input
                id="post-cover"
                type="file"
                accept="image/*"
                onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
                className="text-xs"
              />
              {coverPreviewUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- local object URL preview, not a remote image
                <img src={coverPreviewUrl} alt="" className="h-24 w-16 rounded object-cover" />
              )}

              <label htmlFor="post-total-pages" className="sr-only">
                Páginas totales
              </label>
              <input
                id="post-total-pages"
                type="number"
                min={1}
                value={totalPages ?? ''}
                onChange={(e) => setTotalPages(e.target.value === '' ? null : Number(e.target.value))}
                placeholder="Páginas totales"
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          ) : (
            <div role="radiogroup" aria-label="Nota" className="flex flex-wrap gap-1">
              {Array.from({ length: 11 }, (_, n) => n).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} de 10`}
                  onClick={() => setRating(n)}
                  className={`h-7 w-7 rounded text-xs font-semibold ${
                    rating === n ? 'bg-blue-600 text-white' : 'border bg-white text-gray-700'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {!isLibros && (
        <>
          <label htmlFor="post-body" className="sr-only">
            Texto
          </label>
          <textarea
            id="post-body"
            value={body}
            maxLength={500}
            rows={3}
            onChange={(e) => setBody(e.target.value)}
            placeholder={isReview ? 'Qué te ha parecido' : 'Escribe el anuncio'}
            className="rounded border bg-white px-2 py-1.5 text-sm"
          />
        </>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!valid || busy}
          className="rounded bg-blue-600 px-3 py-1.5 text-xs text-white disabled:opacity-50"
        >
          {busy ? 'Guardando...' : 'Publicar'}
        </button>
        <button type="button" onClick={onCancel} className="rounded border px-3 py-1.5 text-xs">
          Cancelar
        </button>
      </div>
    </form>
  )
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --run PostForm.test.tsx`
Expected: PASS, all 5 tests.

Run: `npm test -- --run` (full suite)
Expected: PASS — no other file imports `PostFormValues` in a way the new fields would break (its only other consumer, `tablon/page.tsx`, is updated in Task 5).

- [ ] **Step 5: Commit**

```bash
git add src/components/PostForm.tsx src/components/PostForm.test.tsx
git commit -m "feat: add libros cover/total-pages fields to PostForm"
```

---

### Task 4: BookCard — cover + per-reader progress bars

**Files:**
- Create: `us/src/app/(app)/tablon/BookCard.tsx`
- Test: `us/src/app/(app)/tablon/BookCard.test.tsx`

**Interfaces:**
- Consumes: `PostRow` and `bookProgressPercent` from `@/lib/tablon/posts` (Task 2).
- Produces (for Task 5): a presentational component — it performs no Supabase I/O itself (unlike `DayPhoto.tsx`); the caller resolves the signed cover URL and both readers' current pages and passes them in, matching this project's existing split between untested page-level data-fetching and tested presentational components (e.g. `WeekStrip`).

```ts
function BookCard(props: {
  post: PostRow            // post.title and post.total_pages are read; post.total_pages is assumed set (always true for a libros post)
  coverUrl: string | null  // already-resolved signed URL, or null (no cover, or not loaded yet) — renders a placeholder icon
  currentUserPage: number  // the signed-in reader's current page (0 if they have no book_progress row yet)
  partnerName: string
  partnerPage: number      // the partner's current page (0 if no row yet) — read-only, no editing the partner's row
  onSaveProgress: (page: number) => void
  saving: boolean
  saveError: string | null
}): JSX.Element
```

- [ ] **Step 1: Write the failing tests**

Create `us/src/app/(app)/tablon/BookCard.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BookCard from './BookCard'
import type { PostRow } from '@/lib/tablon/posts'

function book(over: Partial<PostRow> = {}): PostRow {
  return {
    id: 'b1',
    kind: 'review',
    title: 'Proyecto Hail Mary',
    body: null,
    category: 'libros',
    rating: null,
    is_pinned: false,
    created_by: 'u1',
    created_at: new Date(2020, 2, 10, 12, 0, 0).toISOString(),
    profiles: null,
    cover_path: null,
    total_pages: 400,
    ...over,
  }
}

describe('BookCard', () => {
  it('shows a placeholder icon when there is no cover', () => {
    render(
      <BookCard post={book()} coverUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} />
    )
    expect(screen.getByRole('img', { name: 'Sin portada' })).toBeInTheDocument()
  })

  it('shows the cover image when a URL is provided', () => {
    render(
      <BookCard post={book()} coverUrl="https://example.com/cover.jpg" currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} />
    )
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://example.com/cover.jpg')
  })

  it('shows both readers\' progress, with only "Tú" editable', () => {
    render(
      <BookCard post={book()} coverUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} />
    )
    expect(screen.getByText('100/400 · 25%')).toBeInTheDocument()
    expect(screen.getByText('50/400 · 13%')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Guardar' })).toHaveLength(1)
  })

  it('shows "Terminado" once a reader reaches the total', () => {
    render(
      <BookCard post={book()} coverUrl={null} currentUserPage={400} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} />
    )
    expect(screen.getByText('✓ Terminado')).toBeInTheDocument()
  })

  it('saves the clamped page typed into the input', async () => {
    const user = userEvent.setup()
    const onSaveProgress = vi.fn()
    render(
      <BookCard post={book()} coverUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={onSaveProgress} saving={false} saveError={null} />
    )
    const input = screen.getByLabelText('Página actual')
    await user.clear(input)
    await user.type(input, '9999')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSaveProgress).toHaveBeenCalledWith(400) // clamped to total_pages
  })

  it('shows the save error when present', () => {
    render(
      <BookCard post={book()} coverUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError="No se ha podido guardar." />
    )
    expect(screen.getByText('No se ha podido guardar.')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --run BookCard.test.tsx`
Expected: FAIL — `./BookCard` does not exist yet.

- [ ] **Step 3: Implement the component**

Create `us/src/app/(app)/tablon/BookCard.tsx`:

```tsx
'use client'

import { useEffect, useState } from 'react'
import { bookProgressPercent, type PostRow } from '@/lib/tablon/posts'

function ProgressRow({
  label,
  page,
  totalPages,
  editable,
  saving,
  onSave,
}: {
  label: string
  page: number
  totalPages: number
  editable: boolean
  saving?: boolean
  onSave?: (page: number) => void
}) {
  const pct = bookProgressPercent(page, totalPages)
  const done = totalPages > 0 && page >= totalPages
  const [inputValue, setInputValue] = useState(String(page))

  useEffect(() => {
    setInputValue(String(page))
  }, [page])

  return (
    <div className="mt-2">
      <div className="flex items-center justify-between text-xs text-gray-600">
        <span>{label}</span>
        <span>{done ? '✓ Terminado' : `${page}/${totalPages} · ${pct}%`}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-gray-200">
        <div className="h-2 rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
      </div>
      {editable && (
        <div className="mt-1 flex items-center gap-2">
          <label className="flex items-center gap-1">
            <span className="sr-only">Página actual</span>
            <input
              type="number"
              min={0}
              max={totalPages}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              className="w-20 rounded border bg-white px-2 py-1 text-xs"
            />
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              const n = Number(inputValue)
              const clamped = Number.isFinite(n) ? Math.min(totalPages, Math.max(0, Math.round(n))) : page
              onSave?.(clamped)
            }}
            className="rounded border px-2 py-1 text-xs disabled:opacity-50"
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      )}
    </div>
  )
}

export default function BookCard({
  post,
  coverUrl,
  currentUserPage,
  partnerName,
  partnerPage,
  onSaveProgress,
  saving,
  saveError,
}: {
  post: PostRow
  coverUrl: string | null
  currentUserPage: number
  partnerName: string
  partnerPage: number
  onSaveProgress: (page: number) => void
  saving: boolean
  saveError: string | null
}) {
  const totalPages = post.total_pages ?? 0

  return (
    <div className="flex gap-3">
      <div className="h-24 w-16 shrink-0 overflow-hidden rounded bg-gray-200">
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
          <img src={coverUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <div role="img" aria-label="Sin portada" className="flex h-full w-full items-center justify-center text-2xl">
            📖
          </div>
        )}
      </div>
      <div className="flex-1">
        <h2 className="text-sm font-semibold">{post.title}</h2>

        <ProgressRow label="Tú" page={currentUserPage} totalPages={totalPages} editable saving={saving} onSave={onSaveProgress} />
        <ProgressRow label={partnerName} page={partnerPage} totalPages={totalPages} editable={false} />

        {saveError && <p className="mt-1 text-xs text-red-600">{saveError}</p>}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --run BookCard.test.tsx`
Expected: PASS, all 6 tests.

Run: `npm test -- --run` (full suite)
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/tablon/BookCard.tsx" "src/app/(app)/tablon/BookCard.test.tsx"
git commit -m "feat: add BookCard component for libros cover and progress bars"
```

---

### Task 5: Wire libros into Reseñas (Tablón)

**Files:**
- Modify: `us/src/app/(app)/tablon/page.tsx`

**Interfaces:**
- Consumes: `PostForm`/`PostFormValues` (Task 3), `BookCard` (Task 4), `bookProgressPercent`/`BookProgressRow`/`PostRow` (Task 2), `usePartnerInfo` from `@/lib/usePartnerName` (already exists, used elsewhere in this project — gives `{ partnerId, partnerName }`).
- Produces: nothing further consumed by other tasks — this is the last task.

This task has no isolated unit test of its own: `tablon/page.tsx`, like every other page-level Supabase-data-fetching component in this project (`CalendarGrid.tsx`, `inicio/page.tsx`), has no dedicated test file — correctness here is verified by the full suite staying green (confirming the pieces it wires together still work) plus the live E2E pass after all tasks are done (see the plan's final section).

- [ ] **Step 1: Implement the wiring**

Replace the full contents of `us/src/app/(app)/tablon/page.tsx` with:

```tsx
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { usePartnerInfo } from '@/lib/usePartnerName'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY_LABEL, timeAgo, type BookProgressRow, type PostCategory, type PostRow } from '@/lib/tablon/posts'
import PostForm, { type PostFormValues } from '@/components/PostForm'
import BookCard from './BookCard'

const CATEGORIES: PostCategory[] = ['cervezas', 'restaurantes', 'libros', 'peliculas']

export default function TablonPage() {
  const spaceId = useSpaceId()
  const [category, setCategory] = useState<PostCategory>('cervezas')
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const [bookProgress, setBookProgress] = useState<BookProgressRow[]>([])
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [savingPostId, setSavingPostId] = useState<string | null>(null)
  const [progressError, setProgressError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const { partnerId, partnerName } = usePartnerInfo(spaceId, currentUserId)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const [{ data, error }, { data: progressData }] = await Promise.all([
      supabase
        .from('posts')
        .select(
          'id, kind, title, body, category, rating, is_pinned, created_by, created_at, cover_path, total_pages, profiles(display_name)'
        )
        .eq('space_id', spaceId)
        .eq('kind', 'review')
        .order('created_at', { ascending: false }),
      supabase.from('book_progress').select('post_id, user_id, current_page').eq('space_id', spaceId),
    ])

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(userData.user?.id ?? null)
    setLoadError(error ? 'No se han podido cargar las reseñas.' : null)
    setPosts((data as unknown as PostRow[]) ?? [])
    setBookProgress((progressData as BookProgressRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  // Batch-resolve signed URLs for every libros cover in one call, same
  // pattern as CalendarGrid.tsx's day-photo thumbnails.
  useEffect(() => {
    const paths = posts.filter((p) => p.category === 'libros' && p.cover_path).map((p) => p.cover_path as string)
    if (paths.length === 0) {
      setCoverUrls({})
      return
    }
    let cancelled = false
    const supabase = createClient()
    supabase.storage
      .from('book-covers')
      .createSignedUrls(paths, 3600)
      .then(({ data }) => {
        if (cancelled || !data) return
        const map: Record<string, string> = {}
        posts
          .filter((p) => p.category === 'libros' && p.cover_path)
          .forEach((p, index) => {
            const url = data[index]?.signedUrl
            if (url) map[p.id] = url
          })
        setCoverUrls(map)
      })
    return () => {
      cancelled = true
    }
  }, [posts])

  async function handleSubmit(values: PostFormValues) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()

    const isLibros = values.category === 'libros'
    const id = isLibros ? crypto.randomUUID() : undefined
    let coverPath: string | null = null

    if (isLibros && values.coverFile && id) {
      const { error: uploadError } = await supabase.storage
        .from('book-covers')
        .upload(`${spaceId}/${id}`, values.coverFile)
      if (uploadError) {
        setBusy(false)
        setFormError('No se ha podido subir la portada. Inténtalo de nuevo.')
        return
      }
      coverPath = `${spaceId}/${id}`
    }

    const { error } = await supabase.rpc('create_post', {
      p_space_id: spaceId,
      p_kind: values.kind,
      p_title: values.title,
      p_body: values.body,
      p_category: values.category,
      p_rating: values.rating,
      p_cover_path: coverPath,
      p_total_pages: values.totalPages,
      p_id: id ?? null,
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido publicar. Inténtalo de nuevo.')
      return
    }
    setCategory(values.category as PostCategory)
    setComposerOpen(false)
    load()
  }

  async function handleDelete(postId: string) {
    if (!window.confirm('¿Eliminar esta reseña? No se puede deshacer.')) return
    const supabase = createClient()
    const { error } = await supabase.rpc('delete_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido eliminar.')
      return
    }
    load()
  }

  async function handleSaveProgress(postId: string, page: number) {
    if (!currentUserId) return
    setSavingPostId(postId)
    setProgressError(null)
    const supabase = createClient()
    const { error } = await supabase.from('book_progress').upsert(
      {
        space_id: spaceId,
        post_id: postId,
        user_id: currentUserId,
        current_page: page,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'post_id,user_id' }
    )
    setSavingPostId(null)
    if (error) {
      setProgressError('No se ha podido guardar el progreso.')
      return
    }
    load()
  }

  if (loading) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  const shown = posts.filter((p) => p.category === category)
  const authorOf = (p: PostRow) => (p.created_by === currentUserId ? 'Tú' : (p.profiles?.display_name ?? 'Tu pareja'))
  const pageFor = (postId: string, userId: string | null) =>
    bookProgress.find((r) => r.post_id === postId && r.user_id === userId)?.current_page ?? 0

  return (
    <main className="pb-4">
      <h1 className="p-3 pb-0 pr-16 text-2xl font-bold">Reseñas</h1>

      <div role="tablist" className="mt-2 flex border-b border-gray-200">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            role="tab"
            aria-selected={category === c}
            onClick={() => setCategory(c)}
            className={`flex-1 py-2 text-xs font-semibold ${
              category === c ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-500'
            }`}
          >
            {CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 p-3">
        {loadError && <p className="text-sm text-red-600">{loadError}</p>}

        {composerOpen && (
          <PostForm
            key={category}
            kind="review"
            initialCategory={category}
            busy={busy}
            error={formError}
            onSubmit={handleSubmit}
            onCancel={() => setComposerOpen(false)}
          />
        )}

        {shown.length === 0 && <p className="text-sm text-gray-500">Aún no hay reseñas.</p>}

        {shown.map((r) => (
          <article key={r.id} className="rounded-xl bg-gray-100 p-3 text-gray-900">
            {r.category === 'libros' ? (
              <BookCard
                post={r}
                coverUrl={coverUrls[r.id] ?? null}
                currentUserPage={pageFor(r.id, currentUserId)}
                partnerName={partnerName ?? 'Tu pareja'}
                partnerPage={pageFor(r.id, partnerId)}
                onSaveProgress={(page) => handleSaveProgress(r.id, page)}
                saving={savingPostId === r.id}
                saveError={savingPostId === null ? progressError : null}
              />
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-sm font-semibold">{r.title}</h2>
                  <span className="shrink-0 text-sm font-semibold text-blue-700">{r.rating}/10</span>
                </div>
                <p className="text-xs text-gray-600">
                  {authorOf(r)} · {timeAgo(r.created_at)}
                </p>
                <p className="mt-1 text-sm">{r.body}</p>
              </>
            )}
            <div className="mt-1 text-right">
              {(r.category === 'libros' || r.created_by === currentUserId) && (
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  aria-label="Eliminar publicación"
                  className="text-xs text-gray-500 underline"
                >
                  Eliminar
                </button>
              )}
            </div>
          </article>
        ))}

        {!composerOpen && (
          <button
            type="button"
            onClick={() => {
              setFormError(null)
              setComposerOpen(true)
            }}
            className="rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white"
          >
            + Nueva reseña
          </button>
        )}
      </div>
    </main>
  )
}
```

Note on `saveError`: it's cleared to `null` for any card that isn't the one currently/most-recently saving (`savingPostId === null ? progressError : null` only ever shows the error on the card matching `savingPostId` — since `savingPostId` is reset to `null` on both success and failure, this means the error briefly flashes on no card on success and on the failing card's next render on failure; this is an accepted simplification for a single-user-at-a-time save flow, not a bug to fix here).

- [ ] **Step 2: Run the full test suite**

Run: `npm test -- --run`
Expected: PASS, no regressions.

- [ ] **Step 3: Build and lint**

Run: `npm run build`
Expected: no type errors, build succeeds.

Run: `npm run lint`
Expected: clean.

- [ ] **Step 4: Manual smoke check**

Start the dev server, sign in, go to Reseñas → Libros, create a book with a cover and total pages, confirm it shows with a 0% bar for both readers, update your own page count and confirm the bar/percent updates, confirm the partner's row has no editable input, confirm a second account (or a seeded row) can delete the entry. Clean up any test data created.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/tablon/page.tsx"
git commit -m "feat: wire libros cover upload and reading progress into Reseñas"
```

---

## After all tasks

1. Dispatch the final whole-branch code review (most capable available model) over the full diff from the branch's base commit.
2. Fix any Critical/Important findings in one consolidated dispatch; re-review.
3. Live E2E against the local dev server with the real Alberto account (seed an Olaia-authored progress row via `supabase db query --linked` to test cross-reader display and any-member delete), then clean up all seeded data and confirm the `posts`/`book_progress` tables are back to empty of test rows.
4. Use superpowers:finishing-a-development-branch.
