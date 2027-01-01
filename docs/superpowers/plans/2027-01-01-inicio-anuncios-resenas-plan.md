# Inicio-como-tablón-de-anuncios y Reseñas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Invert Inicio and Tablón's roles — Inicio becomes the full-screen
day-to-day announcements board (with pin/unpin), and Tablón becomes
"Reseñas" (category tabs + a 0-10 rating instead of stars).

**Architecture:** One schema migration restructures the shared `posts`
table and its two RPCs, plus a new `toggle_pin_post` RPC. A shared
`PostForm` component (moved to `src/components/`) and `src/lib/tablon/posts.ts`
helpers serve both screens. `InicioPage` and the renamed `TablonPage` are
then rewritten independently against the new shapes.

**Tech Stack:** Next.js (App Router, Turbopack) + TypeScript + Tailwind,
Supabase (Postgres, Auth, RLS), Vitest, Playwright.

## Global Constraints

- `posts` is empty in production as of this plan — migrations may recreate
  constraints/function signatures freely, no data migration needed.
- Every new/changed `SECURITY DEFINER` function must `revoke execute ...
  from public` and `from anon`, then `grant execute ... to authenticated`
  (anon's EXECUTE grant comes from `ALTER DEFAULT PRIVILEGES`, not from
  inheriting PUBLIC — a public-only revoke silently leaves anon able to
  call it).
- The 'recommendation' `kind` and `about_post_id` column are removed
  entirely — no code path should reference them after this plan.
- Reviews keep author-only delete (unchanged permission). Announcements
  switch to "any space member may pin/unpin or delete" — apply this only
  to `kind = 'announcement'` in `delete_post`.
- Rating is an integer 0–10 (not 1–5, not decimal).
- Categories are exactly `cervezas`, `restaurantes`, `libros`, `peliculas` —
  no others.
- After every task: run `npm test -- --run`, `npm run build`, `npm run
  lint` from `us/` and confirm all three are clean before moving on.

---

### Task 1: Migration — restructure `posts` schema and RPCs

**Files:**
- Create: `us/supabase/migrations/0032_tablon_restructure.sql`

**Interfaces:**
- Produces: `public.create_post(p_space_id uuid, p_kind text, p_title text,
  p_body text, p_category text, p_rating int) returns uuid` (6 args, was
  7 — `p_about_post_id` is gone).
- Produces: `public.delete_post(p_post_id uuid) returns void` (signature
  unchanged, behavior changed: space-member delete for announcements,
  author-only for reviews).
- Produces: `public.toggle_pin_post(p_post_id uuid) returns void` (new).
- Produces: `posts.is_pinned boolean not null default false` (new column).
- Produces: `posts.category` now constrained to `cervezas`, `restaurantes`,
  `libros`, `peliculas`.
- Produces: `posts.rating` now constrained to `0..10`.
- Produces: `posts.kind` now constrained to `announcement`, `review`.
- Removes: `posts.about_post_id` column, `posts_about_post_id_fkey`.

- [ ] **Step 1: Write the migration**

```sql
-- supabase/migrations/0032_tablon_restructure.sql
--
-- Restructures the Tablón module: Inicio becomes the full-screen
-- day-to-day announcements board (with pinning), and Tablón becomes
-- "Reseñas" only (new categories, 0-10 rating instead of stars). The
-- 'recommendation' kind and about_post_id linking go away entirely.
--
-- posts is empty in production as of this migration — no data to migrate.

alter table public.posts drop constraint post_kind_fields;
alter table public.posts drop constraint posts_about_post_id_fkey;
alter table public.posts drop column about_post_id;
alter table public.posts drop constraint posts_kind_check;
alter table public.posts drop constraint posts_category_check;
alter table public.posts drop constraint posts_rating_check;

alter table public.posts add column is_pinned boolean not null default false;

alter table public.posts add constraint posts_kind_check
  check (kind in ('announcement', 'review'));

alter table public.posts add constraint posts_category_check
  check (category in ('cervezas', 'restaurantes', 'libros', 'peliculas'));

alter table public.posts add constraint posts_rating_check
  check (rating between 0 and 10);

alter table public.posts add constraint post_kind_fields check (
  (kind = 'announcement'
    and title is null and category is null and rating is null)
  or (kind = 'review'
    and title is not null and category is not null and rating is not null)
);

-- create_post loses p_about_post_id — drop the old 7-arg overload first,
-- otherwise create-or-replace would leave both signatures live.
drop function if exists public.create_post(uuid, text, text, text, text, int, uuid);

create or replace function public.create_post(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_category text,
  p_rating int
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

  insert into public.posts (space_id, kind, title, body, category, rating, created_by)
  values (
    p_space_id,
    p_kind,
    nullif(btrim(p_title), ''),
    btrim(p_body),
    p_category,
    p_rating,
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
  v_space_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select created_by, kind, space_id into v_created_by, v_kind, v_space_id
  from public.posts where id = p_post_id;

  if v_created_by is null then
    raise exception 'post_not_found';
  end if;

  if v_kind = 'review' then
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

create or replace function public.toggle_pin_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_space_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select kind, space_id into v_kind, v_space_id
  from public.posts where id = p_post_id;

  if v_kind is null then
    raise exception 'post_not_found';
  end if;

  if v_kind <> 'announcement' then
    raise exception 'not_an_announcement';
  end if;

  if not public.is_space_member(v_space_id) then
    raise exception 'not_a_member';
  end if;

  update public.posts set is_pinned = not is_pinned where id = p_post_id;
end;
$$;

-- Lessons from 0008/0010/0025: revoke from BOTH public and anon — anon's
-- EXECUTE grant comes from ALTER DEFAULT PRIVILEGES, not from inheriting
-- PUBLIC, so a public-only revoke silently leaves anon able to call these.
revoke execute on function public.create_post(uuid, text, text, text, text, int) from public;
revoke execute on function public.create_post(uuid, text, text, text, text, int) from anon;
revoke execute on function public.delete_post(uuid) from public;
revoke execute on function public.delete_post(uuid) from anon;
revoke execute on function public.toggle_pin_post(uuid) from public;
revoke execute on function public.toggle_pin_post(uuid) from anon;
grant execute on function public.create_post(uuid, text, text, text, text, int) to authenticated;
grant execute on function public.delete_post(uuid) to authenticated;
grant execute on function public.toggle_pin_post(uuid) to authenticated;
```

- [ ] **Step 2: Apply the migration to the linked project**

Run (from `us/`): `supabase db push`
Expected: migration `0032_tablon_restructure.sql` applied with no errors.

- [ ] **Step 3: Verify the new schema and grants live**

Run: `supabase db query --linked "select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.posts'::regclass order by conname"`
Expected: `post_kind_fields`, `posts_category_check`, `posts_kind_check`,
`posts_rating_check` show the new definitions; no `posts_about_post_id_fkey`
row.

Run: `supabase db query --linked "select routine_name, grantee, privilege_type from information_schema.role_routine_grants where routine_name in ('create_post','delete_post','toggle_pin_post') order by routine_name, grantee"`
Expected: only `authenticated` has `EXECUTE` on each of the three
functions — no row for `anon` or `PUBLIC`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0032_tablon_restructure.sql
git commit -m "feat: restructure posts into announcements + reviews, add pin toggle"
```

---

### Task 2: Shared `posts.ts` helpers and `PostForm` component

**Files:**
- Modify: `us/src/lib/tablon/posts.ts`
- Modify: `us/src/lib/tablon/posts.test.ts`
- Create: `us/src/components/PostForm.tsx` (moved from `us/src/app/(app)/tablon/PostForm.tsx`)
- Delete: `us/src/app/(app)/tablon/PostForm.tsx`

**Interfaces:**
- Consumes: nothing from earlier tasks (pure client-side types/helpers).
- Produces: `PostKind = 'announcement' | 'review'`.
- Produces: `PostCategory = 'cervezas' | 'restaurantes' | 'libros' | 'peliculas'`.
- Produces: `PostRow` with `is_pinned: boolean`, no `about_post_id`.
- Produces: `CATEGORY_LABEL: Record<PostCategory, string>`.
- Produces: `isActiveAnnouncement(post: PostRow, now?: number): boolean`.
- Produces: `sortAnnouncements(posts: PostRow[], now?: number): PostRow[]`
  (pinned first, each group newest-first; only `kind === 'announcement'`
  and currently active).
- Produces: `timeAgo(iso: string, now?: number): string` (unchanged).
- Removes: `featuredRecommendation`, `recentAnnouncements`, `reviewStats`,
  `stars`, `formatAverage` (nothing in this plan's screens uses them —
  Task 3 and Task 4 read `rating` directly as `N/10`).
- Produces: `PostForm` default export at `@/components/PostForm`, props
  `{ kind: PostKind; initialCategory?: PostCategory; busy: boolean; error:
  string | null; onSubmit: (values: PostFormValues) => void; onCancel: ()
  => void }`, where `PostFormValues = { kind: PostKind; title: string |
  null; body: string; category: PostCategory | null; rating: number |
  null }`. For `kind: 'announcement'` it renders only the body textarea.
  For `kind: 'review'` it renders title input, category select (options
  from `CATEGORY_LABEL`), an 11-button 0–10 rating picker, and the body
  textarea.

- [ ] **Step 1: Rewrite `posts.ts`**

Replace the full contents of `us/src/lib/tablon/posts.ts` with:

```ts
export type PostKind = 'announcement' | 'review'
export type PostCategory = 'cervezas' | 'restaurantes' | 'libros' | 'peliculas'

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

export const CATEGORY_LABEL: Record<PostCategory, string> = {
  cervezas: 'Cervezas',
  restaurantes: 'Restaurantes',
  libros: 'Libros',
  peliculas: 'Películas',
}

/** True if an announcement should still show: pinned, or posted today (local calendar day). */
export function isActiveAnnouncement(post: PostRow, now: number = Date.now()): boolean {
  if (post.is_pinned) return true
  const posted = new Date(post.created_at)
  const today = new Date(now)
  return (
    posted.getFullYear() === today.getFullYear() &&
    posted.getMonth() === today.getMonth() &&
    posted.getDate() === today.getDate()
  )
}

/** Active announcements only, pinned first, each group newest first. */
export function sortAnnouncements(posts: PostRow[], now: number = Date.now()): PostRow[] {
  return posts
    .filter((p) => p.kind === 'announcement' && isActiveAnnouncement(p, now))
    .sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    })
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'ahora'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'ayer'
  if (days < 30) return `hace ${days} días`
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}
```

- [ ] **Step 2: Rewrite `posts.test.ts`**

Replace the full contents of `us/src/lib/tablon/posts.test.ts` with:

```ts
import { describe, it, expect } from 'vitest'
import { isActiveAnnouncement, sortAnnouncements, timeAgo, type PostRow } from './posts'

const NOW = new Date('2026-12-23T12:00:00Z').getTime()
const DAY = 24 * 60 * 60 * 1000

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
    ...over,
  }
}

describe('isActiveAnnouncement', () => {
  it('is active when posted today', () => {
    expect(isActiveAnnouncement(post({ created_at: new Date(NOW).toISOString() }), NOW)).toBe(true)
  })

  it('is not active the next day unless pinned', () => {
    const yesterday = post({ created_at: new Date(NOW - DAY).toISOString() })
    expect(isActiveAnnouncement(yesterday, NOW)).toBe(false)
    expect(isActiveAnnouncement({ ...yesterday, is_pinned: true }, NOW)).toBe(true)
  })
})

describe('sortAnnouncements', () => {
  it('puts pinned announcements first, each group newest first', () => {
    const a = post({ id: 'a', created_at: new Date(NOW - 1000).toISOString() })
    const b = post({ id: 'b', created_at: new Date(NOW).toISOString() })
    const pinned = post({ id: 'c', is_pinned: true, created_at: new Date(NOW - 2000).toISOString() })
    expect(sortAnnouncements([a, b, pinned], NOW).map((p) => p.id)).toEqual(['c', 'b', 'a'])
  })

  it('excludes reviews and expired announcements', () => {
    const review = post({ id: 'r', kind: 'review' })
    const expired = post({ id: 'e', created_at: new Date(NOW - DAY).toISOString() })
    expect(sortAnnouncements([review, expired], NOW)).toEqual([])
  })
})

describe('timeAgo', () => {
  it('describes elapsed time in Spanish', () => {
    expect(timeAgo(new Date(NOW - 30 * 1000).toISOString(), NOW)).toBe('ahora')
    expect(timeAgo(new Date(NOW - 5 * 60 * 1000).toISOString(), NOW)).toBe('hace 5 min')
    expect(timeAgo(new Date(NOW - 3 * 3600 * 1000).toISOString(), NOW)).toBe('hace 3 h')
    expect(timeAgo(new Date(NOW - 1 * DAY).toISOString(), NOW)).toBe('ayer')
    expect(timeAgo(new Date(NOW - 4 * DAY).toISOString(), NOW)).toBe('hace 4 días')
  })
})
```

- [ ] **Step 3: Run the lib tests**

Run: `npm test -- --run src/lib/tablon/posts.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 4: Create the shared `PostForm` at its new path**

Create `us/src/components/PostForm.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { CATEGORY_LABEL, type PostCategory, type PostKind } from '@/lib/tablon/posts'

export type PostFormValues = {
  kind: PostKind
  title: string | null
  body: string
  category: PostCategory | null
  rating: number | null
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

  const isReview = kind === 'review'
  const valid = body.trim().length > 0 && (!isReview || (title.trim().length > 0 && rating !== null))

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit({
          kind,
          title: isReview ? title.trim() : null,
          body: body.trim(),
          category: isReview ? category : null,
          rating: isReview ? rating : null,
        })
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
      <h2 className="text-sm font-semibold">{TITLE[kind]}</h2>

      {isReview && (
        <>
          <label htmlFor="post-title" className="sr-only">
            Qué reseñas
          </label>
          <input
            id="post-title"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Qué reseñas"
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
        </>
      )}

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

- [ ] **Step 5: Delete the old `PostForm.tsx`**

Run: `git rm "src/app/(app)/tablon/PostForm.tsx"`
(This file's import, `src/app/(app)/tablon/page.tsx`, is rewritten in Task 4
— it's fine for it to be temporarily broken between Task 2 and Task 4
commits within this same working session; each task still runs the full
build/lint/test before its own commit, and Task 3/4 restore a clean build.)

- [ ] **Step 6: Run build, lint and tests**

Run: `npm run build`
Expected: this will currently FAIL — `src/app/(app)/tablon/page.tsx` and
`src/app/(app)/inicio/page.tsx` still import the old `PostForm` path and
the old `posts.ts` exports. This is expected at this point in the plan;
Task 3 and Task 4 fix both call sites. Confirm the only errors are
"Cannot find module" for `./PostForm` and missing-export errors for
`featuredRecommendation`/`recentAnnouncements`/`reviewStats`/`stars`/
`formatAverage`/`about_post_id` — no other errors.

Run: `npm test -- --run src/lib/tablon/posts.test.ts`
Expected: PASS (this file doesn't depend on the broken pages).

- [ ] **Step 7: Commit**

```bash
git add src/lib/tablon/posts.ts src/lib/tablon/posts.test.ts src/components/PostForm.tsx
git commit -m "feat: update posts helpers for pin/categories, move PostForm to components"
```

(The old file's removal was already staged by Step 5's `git rm`; this
commit picks it up along with the new/modified files above.)

---

### Task 3: Rewrite Inicio as the announcements board

**Files:**
- Modify: `us/src/app/(app)/inicio/page.tsx`

**Interfaces:**
- Consumes: `isActiveAnnouncement`, `sortAnnouncements`, `timeAgo`,
  `type PostRow` from `@/lib/tablon/posts` (Task 2).
- Consumes: `PostForm`, `type PostFormValues` from `@/components/PostForm`
  (Task 2).
- Consumes: RPCs `create_post(p_space_id, p_kind, p_title, p_body,
  p_category, p_rating)`, `toggle_pin_post(p_post_id)`,
  `delete_post(p_post_id)` (Task 1).

- [ ] **Step 1: Replace the full contents of `inicio/page.tsx`**

```tsx
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/client'
import { usePartnerInfo } from '@/lib/usePartnerName'
import { sortAnnouncements, timeAgo, type PostRow } from '@/lib/tablon/posts'
import Avatar from '@/components/Avatar'
import PostForm, { type PostFormValues } from '@/components/PostForm'

export default function InicioPage() {
  const spaceId = useSpaceId()
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const { partnerId, partnerName } = usePartnerInfo(spaceId, currentUserId)
  const [spaceName, setSpaceName] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const [loading, setLoading] = useState(true)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const uid = userData.user?.id ?? null
    const [{ data: spaceData }, { data: postsData }] = await Promise.all([
      supabase.from('spaces').select('name').eq('id', spaceId).maybeSingle(),
      supabase
        .from('posts')
        .select('id, kind, title, body, category, rating, is_pinned, created_by, created_at, profiles(display_name)')
        .eq('space_id', spaceId)
        .eq('kind', 'announcement')
        .order('created_at', { ascending: false }),
    ])

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(uid)
    setSpaceName((spaceData as { name: string } | null)?.name ?? null)
    setPosts((postsData as unknown as PostRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  function nameFor(userId: string): string {
    if (userId === currentUserId) return 'Tú'
    return partnerName ?? 'Tu pareja'
  }

  async function handleSubmit(values: PostFormValues) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()
    const { error } = await supabase.rpc('create_post', {
      p_space_id: spaceId,
      p_kind: values.kind,
      p_title: values.title,
      p_body: values.body,
      p_category: values.category,
      p_rating: values.rating,
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido publicar. Inténtalo de nuevo.')
      return
    }
    setComposerOpen(false)
    load()
  }

  async function handleTogglePin(postId: string) {
    const supabase = createClient()
    const { error } = await supabase.rpc('toggle_pin_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido fijar el anuncio.')
      return
    }
    load()
  }

  async function handleDelete(postId: string) {
    if (!window.confirm('¿Eliminar este anuncio? No se puede deshacer.')) return
    const supabase = createClient()
    const { error } = await supabase.rpc('delete_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido eliminar.')
      return
    }
    load()
  }

  if (loading || currentUserId === null) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  const active = sortAnnouncements(posts)

  return (
    <main className="pb-4">
      <div className="flex items-center gap-3 p-3 pb-0 pr-16">
        <div className="flex -space-x-2">
          {currentUserId && <Avatar userId={currentUserId} name="Tú" size={36} />}
          {partnerId && <Avatar userId={partnerId} name={partnerName ?? ''} size={36} />}
        </div>
        <h1 className="truncate text-2xl font-bold">{spaceName ?? 'Inicio'}</h1>
      </div>

      <div className="flex flex-col gap-3 p-3">
        {composerOpen && (
          <PostForm
            kind="announcement"
            busy={busy}
            error={formError}
            onSubmit={handleSubmit}
            onCancel={() => setComposerOpen(false)}
          />
        )}

        {!composerOpen && (
          <button
            type="button"
            onClick={() => {
              setFormError(null)
              setComposerOpen(true)
            }}
            className="rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white"
          >
            + Publicar anuncio
          </button>
        )}

        {active.length === 0 && <p className="text-sm text-gray-500">Aún no hay anuncios hoy.</p>}

        {active.map((p) => (
          <article key={p.id} className="rounded-xl bg-gray-100 p-3 text-gray-900">
            <p className="text-sm">{p.body}</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-xs text-gray-600">
                {nameFor(p.created_by)} · {timeAgo(p.created_at)}
              </p>
              <div className="flex shrink-0 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleTogglePin(p.id)}
                  aria-pressed={p.is_pinned}
                  aria-label={p.is_pinned ? 'Desfijar' : 'Fijar'}
                  className={p.is_pinned ? 'text-blue-600' : 'text-gray-500'}
                >
                  📌
                </button>
                <button type="button" onClick={() => handleDelete(p.id)} className="text-gray-500 underline">
                  Eliminar
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </main>
  )
}
```

- [ ] **Step 2: Run build, lint and tests**

Run: `npm run build`
Expected: no errors referencing `inicio/page.tsx` (Task 4 still needs to
land before the whole build is clean — `tablon/page.tsx` still references
the old API until then).

Run: `npm run lint -- src/app/\(app\)/inicio/page.tsx`
Expected: clean.

- [ ] **Step 3: Commit**

```bash
git add "src/app/(app)/inicio/page.tsx"
git commit -m "feat: make Inicio the full announcements board with pin/unpin"
```

---

### Task 4: Rewrite Tablón as "Reseñas" with category tabs and a 0-10 rating

**Files:**
- Modify: `us/src/app/(app)/tablon/page.tsx`
- Modify: `us/src/components/BottomNav.tsx`
- Modify: `us/src/components/BottomNav.test.tsx`

**Interfaces:**
- Consumes: `CATEGORY_LABEL`, `timeAgo`, `type PostCategory`, `type
  PostRow` from `@/lib/tablon/posts` (Task 2).
- Consumes: `PostForm`, `type PostFormValues` from `@/components/PostForm`
  (Task 2).
- Consumes: RPCs `create_post`, `delete_post` (Task 1).

- [ ] **Step 1: Replace the full contents of `tablon/page.tsx`**

```tsx
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY_LABEL, timeAgo, type PostCategory, type PostRow } from '@/lib/tablon/posts'
import PostForm, { type PostFormValues } from '@/components/PostForm'

const CATEGORIES: PostCategory[] = ['cervezas', 'restaurantes', 'libros', 'peliculas']

export default function TablonPage() {
  const spaceId = useSpaceId()
  const [category, setCategory] = useState<PostCategory>('cervezas')
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('posts')
      .select('id, kind, title, body, category, rating, is_pinned, created_by, created_at, profiles(display_name)')
      .eq('space_id', spaceId)
      .eq('kind', 'review')
      .order('created_at', { ascending: false })

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(userData.user?.id ?? null)
    setLoadError(error ? 'No se han podido cargar las reseñas.' : null)
    setPosts((data as unknown as PostRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  async function handleSubmit(values: PostFormValues) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()
    const { error } = await supabase.rpc('create_post', {
      p_space_id: spaceId,
      p_kind: values.kind,
      p_title: values.title,
      p_body: values.body,
      p_category: values.category,
      p_rating: values.rating,
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido publicar. Inténtalo de nuevo.')
      return
    }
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

  if (loading) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  const shown = posts.filter((p) => p.category === category)
  const authorOf = (p: PostRow) => (p.created_by === currentUserId ? 'Tú' : (p.profiles?.display_name ?? 'Tu pareja'))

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
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-sm font-semibold">{r.title}</h2>
              <span className="shrink-0 text-sm font-semibold text-blue-700">{r.rating}/10</span>
            </div>
            <p className="text-xs text-gray-600">
              {authorOf(r)} · {timeAgo(r.created_at)}
            </p>
            <p className="mt-1 text-sm">{r.body}</p>
            <div className="mt-1 text-right">
              {r.created_by === currentUserId && (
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

- [ ] **Step 2: Update `BottomNav.tsx`'s Tablón entry**

In `us/src/components/BottomNav.tsx`, change:

```ts
  { href: '/tablon', label: 'Tablón', icon: '📌' },
```

to:

```ts
  { href: '/tablon', label: 'Reseñas', icon: '⭐' },
```

- [ ] **Step 3: Update `BottomNav.test.tsx`'s label list**

In `us/src/components/BottomNav.test.tsx`, change:

```ts
    ;['Inicio', 'Viajes', 'Tablón', 'Retos y objetivos', 'Calendario'].forEach((label) => {
```

to:

```ts
    ;['Inicio', 'Viajes', 'Reseñas', 'Retos y objetivos', 'Calendario'].forEach((label) => {
```

- [ ] **Step 4: Run the full test suite, build and lint**

Run: `npm test -- --run`
Expected: all tests pass (this is the first point in the plan where the
whole app compiles cleanly again — confirm no leftover references to
`about_post_id`, `'recommendation'`, `stars`, `reviewStats`,
`formatAverage`, or `featuredRecommendation` anywhere, e.g. `grep -rn
"about_post_id\|'recommendation'\|reviewStats\|formatAverage\|featuredRecommendation" src/`
returns nothing).

Run: `npm run build`
Expected: clean.

Run: `npm run lint`
Expected: clean.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/tablon/page.tsx" src/components/BottomNav.tsx src/components/BottomNav.test.tsx
git commit -m "feat: rename Tablón to Reseñas with category tabs and a 0-10 rating"
```

---

## After all tasks

1. Dispatch a final whole-branch code review (opus-tier) covering the
   full diff from the commit before Task 1 through the last commit above.
   Pay particular attention to: the `delete_post`/`toggle_pin_post`
   permission split (announcement vs review), and that no client code
   still references the removed `about_post_id`/`'recommendation'`
   surface.
2. Run a live Playwright E2E pass against the real account
   (credentials in memory `reference_us_infra.md`), covering at minimum:
   - Publish an announcement from Inicio, confirm it shows; pin it, unpin
     it; confirm a second space member's delete button works on a post
     they didn't author.
   - Publish a review from each of the 4 Reseñas tabs with a 0, a 10, and
     a mid-range rating; confirm `N/10` renders and the tab filter shows
     only that category's reviews.
   - Confirm deleting a review you didn't author is not possible (no
     delete button shown) — unchanged behavior, but worth re-confirming
     given the RPC's permission branch changed.
   - Clean up every throwaway post created during the E2E run.
3. Use `superpowers:finishing-a-development-branch` — ask the user at that
   point whether to merge locally, open a PR, or something else; do not
   assume it in advance.
