# Tablón: Foto y Campos Estructurados por Categoría Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generalize the libros-only cover photo into a shared photo mechanism used by all four review categories, editable at any time after publishing, and add category-specific structured fields: `place`/`event_date` for cervezas/restaurantes/peliculas, `price` for restaurantes, `favorite_character` for peliculas.

**Architecture:** Same table (`posts`), more nullable columns, same `create_post` drop-and-recreate pattern this project always uses for RPC signature changes. A new `update_post_photo` RPC is the only way any field changes after creation. One new shared Storage bucket (`post-photos`) replaces the libros-only `book-covers` bucket. A new presentational `ReviewPhoto` component replaces `BookCard`'s inline cover block and is reused by the three other categories' card rendering in `tablon/page.tsx`.

**Tech Stack:** Next.js App Router + TypeScript + Tailwind CSS, Supabase (Postgres/Auth/RLS/Storage), Vitest + @testing-library/react + @testing-library/user-event.

## Global Constraints

- New Storage bucket is named `post-photos` (not `book-covers`); `book-covers` is dropped in the same migration, after confirming it has 0 objects live (already confirmed: empty as of 2027-01-02).
- `price` is `numeric(6,2)`, euros with cents, optional, restaurantes only.
- `event_date` is a plain `date` column (no time), optional, freely pickable (can be in the past), for cervezas/restaurantes/peliculas only.
- `place` is free text, optional, for cervezas/restaurantes/peliculas only ("lugar" for cervezas/restaurantes, "dónde lo vimos" for peliculas).
- `favorite_character` is free text, optional, peliculas only.
- The photo (`photo_path`) is optional for every category including announcements-excluded review categories, and — unlike every other field — can be set or replaced **at any time after publishing**, not just at creation. There is no way to remove a photo once set, only replace it.
- Every other field (including all the new ones) is fixed at creation, exactly like `title`/`rating`/`body` already are.
- Any space member can set/replace the photo on any review in their space regardless of author or category (`update_post_photo` has no author check, only a space-membership check) — this intentionally differs from `delete_post`'s author-only rule for non-libros reviews.
- The rewritten `post_kind_fields` CHECK constraint hoists `category is not null` once for the whole `kind = 'review'` case, rather than repeating it per category branch — this is a correctness-critical pattern, not a style choice (see Task 1 for why).
- Every SECURITY DEFINER function change needs explicit `revoke ... from public` **and** `from anon` (anon's grant comes from `ALTER DEFAULT PRIVILEGES`, not inheriting PUBLIC) followed by `grant ... to authenticated` on the new signature — re-verify the exact live signature via `pg_get_function_identity_arguments` before any `drop function if exists`.
- Migration file number is `0036` (the next free sequential number — `0035` is the last one this project created; two higher, timestamp-named migrations from an unrelated concurrent feature may exist on the live project, but this project's own convention is sequential `00NN` numbering, so `0036` is correct regardless).

---

### Task 1: Database migration — shared photo + per-category fields

**Files:**
- Create: `supabase/migrations/0036_review_photos_and_fields.sql`

**Interfaces:**
- Produces: `posts.photo_path` (renamed from `cover_path`), `posts.place`, `posts.event_date`, `posts.price`, `posts.favorite_character` — all nullable. `create_post` with a new 13-argument signature (rename `p_cover_path`→`p_photo_path`, plus `p_place text default null, p_event_date date default null, p_price numeric default null, p_favorite_character text default null` trailing). New function `update_post_photo(p_post_id uuid, p_photo_path text) returns void`. New Storage bucket `post-photos` with select/insert/update/delete policies (update policy is new — needed because the photo-replace flow in Task 6 uploads with `{ upsert: true }`, which requires an UPDATE policy when the object already exists, not just INSERT). `book-covers` bucket and its 3 policies are dropped.
- Consumes: nothing from other tasks — this is the first task.

- [ ] **Step 1: Verify the live `create_post` signature before dropping it**

Before writing `drop function`, confirm the exact live signature (this project has been bitten before by dropping the wrong overload):

```bash
cd us
supabase db query --linked "select pg_get_function_identity_arguments(oid) from pg_proc where proname = 'create_post';"
```

Expected: `p_space_id uuid, p_kind text, p_title text, p_body text, p_category text, p_rating integer, p_cover_path text, p_total_pages integer, p_id uuid` (9 args, matching migration `0033` — already confirmed live as of this plan being written). If it differs, stop and report — do not guess.

- [ ] **Step 2: Write the migration file**

Create `supabase/migrations/0036_review_photos_and_fields.sql` with exactly this content:

```sql
-- supabase/migrations/0036_review_photos_and_fields.sql
--
-- Generalizes the libros-only cover photo into a shared mechanism used by
-- every review category, and adds category-specific structured fields
-- (place/date for cervezas/restaurantes/peliculas, price for restaurantes,
-- favorite_character for peliculas). The photo is also now editable at any
-- time after publishing (new update_post_photo RPC) — every other field,
-- old or new, stays fixed at creation, same as before.

alter table public.posts rename column cover_path to photo_path;
alter table public.posts add column place text;
alter table public.posts add column event_date date;
alter table public.posts add column price numeric(6,2) check (price is null or price >= 0);
alter table public.posts add column favorite_character text;

-- post_kind_fields is rewritten with `category is not null` hoisted once
-- for the whole review case (see 0035: a `category = X` / `category <>
-- X` comparison silently passes when category is NULL, because a CHECK
-- only rejects FALSE, not NULL — hoisting the guard once here means a
-- future category branch added inside this parenthesis can't repeat that
-- mistake by forgetting it).
alter table public.posts drop constraint post_kind_fields;
alter table public.posts add constraint post_kind_fields check (
  (kind = 'announcement'
    and title is null and category is null and rating is null
    and body is not null and photo_path is null and total_pages is null
    and place is null and event_date is null and price is null and favorite_character is null)
  or (kind = 'review' and category is not null and (
    (category = 'libros'
      and title is not null and rating is null and body is null and total_pages is not null
      and place is null and event_date is null and price is null and favorite_character is null)
    or (category = 'cervezas'
      and title is not null and rating is not null and body is not null and total_pages is null
      and price is null and favorite_character is null)
    or (category = 'restaurantes'
      and title is not null and rating is not null and body is not null and total_pages is null
      and favorite_character is null)
    or (category = 'peliculas'
      and title is not null and rating is not null and body is not null and total_pages is null
      and price is null)
  ))
);

-- create_post: renamed p_cover_path -> p_photo_path, plus 4 new trailing
-- params for the category-specific fields, all defaulted to null so any
-- caller that doesn't pass them keeps working.
drop function if exists public.create_post(uuid, text, text, text, text, int, text, int, uuid);

create or replace function public.create_post(
  p_space_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_category text,
  p_rating int,
  p_photo_path text default null,
  p_total_pages int default null,
  p_id uuid default null,
  p_place text default null,
  p_event_date date default null,
  p_price numeric default null,
  p_favorite_character text default null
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

  insert into public.posts (
    id, space_id, kind, title, body, category, rating, photo_path, total_pages,
    created_by, place, event_date, price, favorite_character
  )
  values (
    coalesce(p_id, gen_random_uuid()),
    p_space_id,
    p_kind,
    nullif(btrim(p_title), ''),
    btrim(p_body),
    p_category,
    p_rating,
    p_photo_path,
    p_total_pages,
    auth.uid(),
    nullif(btrim(p_place), ''),
    p_event_date,
    p_price,
    nullif(btrim(p_favorite_character), '')
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- update_post_photo: the only field any review can change after creation.
-- Any space member may set/replace the photo on any review in their space
-- (unlike delete_post's author-only rule for non-libros reviews) — adding
-- a photo is additive and low-stakes, not an ownership-sensitive action.
create or replace function public.update_post_photo(p_post_id uuid, p_photo_path text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_space_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select space_id into v_space_id from public.posts where id = p_post_id;

  if v_space_id is null then
    raise exception 'post_not_found';
  end if;

  if not public.is_space_member(v_space_id) then
    raise exception 'not_a_member';
  end if;

  update public.posts set photo_path = p_photo_path where id = p_post_id;
end;
$$;

-- New shared bucket, replacing book-covers (same RLS shape, plus an
-- UPDATE policy book-covers never needed — the photo-replace flow uploads
-- with { upsert: true }, which requires UPDATE when the object already
-- exists, not just INSERT). Bucket ids are immutable, so this is
-- create-new + drop-old rather than a rename.
insert into storage.buckets (id, name, public)
values ('post-photos', 'post-photos', false)
on conflict (id) do nothing;

create policy "space members can read post photos"
  on storage.objects for select
  using (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can upload post photos"
  on storage.objects for insert
  with check (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can update post photos"
  on storage.objects for update
  using (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can delete post photos"
  on storage.objects for delete
  using (
    bucket_id = 'post-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

drop policy "space members can read book covers" on storage.objects;
drop policy "space members can upload book covers" on storage.objects;
drop policy "space members can delete book covers" on storage.objects;
delete from storage.buckets where id = 'book-covers';

-- Lessons from 0008/0010/0025: revoke from BOTH public and anon — anon's
-- EXECUTE grant comes from ALTER DEFAULT PRIVILEGES, not from inheriting
-- PUBLIC, so a public-only revoke silently leaves anon able to call these.
revoke execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid, text, date, numeric, text) from public;
revoke execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid, text, date, numeric, text) from anon;
revoke execute on function public.update_post_photo(uuid, text) from public;
revoke execute on function public.update_post_photo(uuid, text) from anon;
grant execute on function public.create_post(uuid, text, text, text, text, int, text, int, uuid, text, date, numeric, text) to authenticated;
grant execute on function public.update_post_photo(uuid, text) to authenticated;
```

- [ ] **Step 3: Apply to the live linked project**

```bash
cd us
supabase db push
```

If this fails because of unrelated remote-only migrations (this has happened before with a concurrent session's work on this same shared dev project — see migration `0035`'s history), do **not** run `supabase migration repair` yourself without asking the controller/human first; report the exact error instead.

- [ ] **Step 4: Verify live**

```bash
supabase db query --linked "select pg_get_constraintdef(oid) from pg_constraint where conname = 'post_kind_fields';"
supabase db query --linked "select pg_get_function_identity_arguments(oid) from pg_proc where proname in ('create_post', 'update_post_photo');"
supabase db query --linked "select bucket_id, count(*) from storage.objects where bucket_id in ('post-photos', 'book-covers') group by bucket_id;"
supabase db query --linked "select polname from pg_policies where tablename = 'objects' and polname ilike '%post photos%' or polname ilike '%book covers%';"
```

Confirm: the constraint text matches what you wrote, both functions have their new signatures, `book-covers` no longer appears in `storage.buckets` (a `count(*)` grouped query naturally omits it once the bucket row is gone — if you still see a `book-covers` row here, the bucket delete didn't take and you must stop and report), and only the 4 new `post photos` policies remain (no `book covers` ones).

- [ ] **Step 5: Run the full test suite and commit**

```bash
npm test -- --run
```

Expect the same pass count as before this task (this migration doesn't touch any TypeScript yet, so no test should newly fail or newly pass). Commit:

```bash
git add supabase/migrations/0036_review_photos_and_fields.sql
git commit -m "feat: generalize review photos to all categories, add place/date/price/favorite_character"
```

---

### Task 2: Types and pure helpers

**Files:**
- Modify: `src/lib/tablon/posts.ts`
- Modify: `src/lib/tablon/posts.test.ts`
- Modify: `src/app/(app)/inicio/WeekStrip.test.tsx` (has its own separate `post()` fixture with the same fields — must stay in sync or `tsc` fails)

**Interfaces:**
- Consumes: the new column names from Task 1 (`photo_path`, `place`, `event_date`, `price`, `favorite_character`) — Task 1 must be live before this task's types are meaningful, though this task only touches TypeScript and has no runtime dependency on the live database.
- Produces: `PostRow` with the renamed/new fields; `formatPrice(price: number): string`; `formatEventDate(dateStr: string): string`; `reviewMetaLine(post: PostRow): string[]` — all three consumed by Task 6 (`tablon/page.tsx`).

- [ ] **Step 1: Update `PostRow` in `src/lib/tablon/posts.ts`**

Find:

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

Replace with:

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
  photo_path: string | null
  total_pages: number | null
  place: string | null
  event_date: string | null
  price: number | null
  favorite_character: string | null
}
```

- [ ] **Step 2: Write the failing tests for the new helpers**

Add to `src/lib/tablon/posts.test.ts` (the file already imports `bookProgressPercent` and others from `./posts` — add `formatPrice`, `formatEventDate`, `reviewMetaLine` to that same import line, and update the `post()` fixture):

Find:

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

Replace with:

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
  formatPrice,
  formatEventDate,
  reviewMetaLine,
  type PostRow,
} from './posts'
```

Find:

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

Replace with:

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
    photo_path: null,
    total_pages: null,
    place: null,
    event_date: null,
    price: null,
    favorite_character: null,
    ...over,
  }
}
```

Append this new `describe` block at the end of the file:

```ts
describe('formatPrice', () => {
  it('formats a euro amount with two decimals and the € sign', () => {
    expect(formatPrice(25)).toBe('25,00 €')
    expect(formatPrice(9.5)).toBe('9,50 €')
  })
})

describe('formatEventDate', () => {
  it('formats a plain YYYY-MM-DD date as day + short month, in local time', () => {
    expect(formatEventDate('2027-03-12')).toBe('12 mar')
  })

  it('does not shift the day backward near a timezone boundary', () => {
    // A naive `new Date('2027-01-01')` is parsed as UTC midnight, which is
    // still 2026-12-31 in any timezone behind UTC. formatEventDate must
    // parse the Y/M/D parts directly instead, so this always reads "1 ene".
    expect(formatEventDate('2027-01-01')).toBe('1 ene')
  })
})

describe('reviewMetaLine', () => {
  it('includes place, formatted date, formatted price, and favorite character when all are present', () => {
    const p = post({
      place: 'Bar Pepe',
      event_date: '2027-03-12',
      price: 25,
      favorite_character: 'Ripley',
    })
    expect(reviewMetaLine(p)).toEqual(['Bar Pepe', '12 mar', '25,00 €', 'Ripley'])
  })

  it('omits fields that are null, in the same relative order', () => {
    const p = post({ place: 'Bar Pepe', event_date: null, price: null, favorite_character: null })
    expect(reviewMetaLine(p)).toEqual(['Bar Pepe'])
  })

  it('returns an empty array when nothing is set', () => {
    expect(reviewMetaLine(post({}))).toEqual([])
  })
})
```

- [ ] **Step 3: Run the tests to verify they fail**

```bash
npm test -- --run src/lib/tablon/posts.test.ts
```

Expected: fails with `formatPrice`/`formatEventDate`/`reviewMetaLine` not exported, or similar.

- [ ] **Step 4: Implement the helpers in `src/lib/tablon/posts.ts`**

Append after `bookProgressPercent`:

```ts
/** A euro amount formatted as "25,00 €" (es-ES locale). */
export function formatPrice(price: number): string {
  return price.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
}

/**
 * Short es-ES date, e.g. "12 mar", from a plain 'YYYY-MM-DD' date string.
 * Parses the Y/M/D parts directly instead of `new Date(dateStr)`, which
 * treats a bare date string as UTC midnight and can read a day early in
 * any timezone behind UTC.
 */
export function formatEventDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

/** Ordered, non-empty meta fragments for a review card's summary line. */
export function reviewMetaLine(post: PostRow): string[] {
  const parts: string[] = []
  if (post.place) parts.push(post.place)
  if (post.event_date) parts.push(formatEventDate(post.event_date))
  if (post.price !== null) parts.push(formatPrice(post.price))
  if (post.favorite_character) parts.push(post.favorite_character)
  return parts
}
```

- [ ] **Step 5: Update the other `PostRow` fixture**

In `src/app/(app)/inicio/WeekStrip.test.tsx`, find its local fixture's two lines:

```ts
    cover_path: null,
    total_pages: null,
```

Replace with:

```ts
    photo_path: null,
    total_pages: null,
    place: null,
    event_date: null,
    price: null,
    favorite_character: null,
```

- [ ] **Step 6: Run the full suite and type-check**

```bash
npm test -- --run
npx tsc --noEmit
```

`vitest run`'s esbuild transform does not type-check — `tsc` is what actually catches a stale fixture or a missed call site. Expect all tests passing (existing count + 5 new) and `tsc` clean.

- [ ] **Step 7: Commit**

```bash
git add src/lib/tablon/posts.ts src/lib/tablon/posts.test.ts "src/app/(app)/inicio/WeekStrip.test.tsx"
git commit -m "feat: add place/date/price/favorite_character fields and formatting helpers"
```

---

### Task 3: `PostForm` — generalized photo picker + per-category fields

**Files:**
- Modify: `src/components/PostForm.tsx`
- Modify: `src/components/PostForm.test.tsx`

**Interfaces:**
- Consumes: nothing from Task 1/2 directly (this file doesn't import `PostRow`).
- Produces: `PostFormValues` with `place: string | null`, `eventDate: string | null`, `price: number | null`, `favoriteCharacter: string | null` added, and `coverFile` now populated for every review category (not just libros) — all consumed by Task 6 (`tablon/page.tsx`).

- [ ] **Step 1: Write the failing tests**

In `src/components/PostForm.test.tsx`, first add `fireEvent` to the existing Testing Library import (the new date-field test below uses it — `userEvent.type` on a native `<input type="date">` is flaky across environments, `fireEvent.change` is deterministic):

Find:

```ts
import { render, screen } from '@testing-library/react'
```

Replace with:

```ts
import { render, screen, fireEvent } from '@testing-library/react'
```

Then add these tests to `src/components/PostForm.test.tsx` (inside the existing `describe('PostForm', ...)` block, after the last existing test):

```ts
  it('shows the photo picker for every review category, not just libros', () => {
    render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByLabelText('Foto (opcional)')).toBeInTheDocument()
  })

  it('shows place/date for cervezas, plus price for restaurantes, plus favorite character for peliculas', () => {
    const { rerender } = render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByPlaceholderText('Lugar (opcional)')).toBeInTheDocument()
    expect(screen.getByLabelText('Fecha (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Precio en € (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Personaje favorito (opcional)')).not.toBeInTheDocument()

    rerender(
      <PostForm kind="review" initialCategory="restaurantes" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByPlaceholderText('Lugar (opcional)')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Precio en € (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Personaje favorito (opcional)')).not.toBeInTheDocument()

    rerender(
      <PostForm kind="review" initialCategory="peliculas" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByPlaceholderText('Dónde lo visteis (opcional)')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Personaje favorito (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Precio en € (opcional)')).not.toBeInTheDocument()
  })

  it('shows none of the new fields for libros, but still shows the photo picker', () => {
    render(
      <PostForm kind="review" initialCategory="libros" busy={false} error={null} onSubmit={() => {}} onCancel={() => {}} />
    )
    expect(screen.getByLabelText('Foto (opcional)')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Lugar (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Fecha (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Precio en € (opcional)')).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Personaje favorito (opcional)')).not.toBeInTheDocument()
  })

  it('does not require any of the new fields to submit', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <PostForm kind="review" initialCategory="cervezas" busy={false} error={null} onSubmit={onSubmit} onCancel={() => {}} />
    )
    await user.type(screen.getByPlaceholderText('Qué reseñas'), 'Una IPA')
    await user.click(screen.getByRole('radio', { name: '8 de 10' }))
    await user.type(screen.getByPlaceholderText('Qué te ha parecido'), 'Muy rica')
    await user.click(screen.getByRole('button', { name: 'Publicar' }))

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ place: null, eventDate: null, price: null, favoriteCharacter: null, coverFile: null })
    )
  })

  it('submits place, date, and price for a restaurantes review', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <PostForm kind="review" initialCategory="restaurantes" busy={false} error={null} onSubmit={onSubmit} onCancel={() => {}} />
    )
    await user.type(screen.getByPlaceholderText('Qué reseñas'), 'Casa Pepe')
    await user.click(screen.getByRole('radio', { name: '9 de 10' }))
    await user.type(screen.getByPlaceholderText('Qué te ha parecido'), 'Genial')
    await user.type(screen.getByPlaceholderText('Lugar (opcional)'), 'Centro')
    fireEvent.change(screen.getByLabelText('Fecha (opcional)'), { target: { value: '2027-03-12' } })
    await user.type(screen.getByPlaceholderText('Precio en € (opcional)'), '25.5')
    await user.click(screen.getByRole('button', { name: 'Publicar' }))

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ place: 'Centro', eventDate: '2027-03-12', price: 25.5, favoriteCharacter: null })
    )
  })
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test -- --run src/components/PostForm.test.tsx
```

Expected: fails — the new fields/labels don't exist yet, and the existing "Portada (opcional)"/"Vista previa de la portada" tests (updated in Step 4 below) won't match either.

- [ ] **Step 3: Update `PostFormValues` and rename the existing cover labels**

In `src/components/PostForm.tsx`, find:

```ts
export type PostFormValues = {
  kind: PostKind
  title: string | null
  body: string | null
  category: PostCategory | null
  rating: number | null
  coverFile: File | null
  totalPages: number | null
}
```

Replace with:

```ts
export type PostFormValues = {
  kind: PostKind
  title: string | null
  body: string | null
  category: PostCategory | null
  rating: number | null
  coverFile: File | null
  totalPages: number | null
  place: string | null
  eventDate: string | null
  price: number | null
  favoriteCharacter: string | null
}
```

- [ ] **Step 4: Add the new state and rewrite the form body**

Find:

```tsx
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<PostCategory>(initialCategory)
  const [rating, setRating] = useState<number | null>(null)
  const [body, setBody] = useState('')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [totalPages, setTotalPages] = useState<number | null>(null)
```

Replace with:

```tsx
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<PostCategory>(initialCategory)
  const [rating, setRating] = useState<number | null>(null)
  const [body, setBody] = useState('')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [totalPages, setTotalPages] = useState<number | null>(null)
  const [place, setPlace] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [price, setPrice] = useState<number | null>(null)
  const [favoriteCharacter, setFavoriteCharacter] = useState('')
```

Find:

```tsx
  const isReview = kind === 'review'
  const isLibros = isReview && category === 'libros'
  const valid = isLibros
    ? title.trim().length > 0 && totalPages !== null && Number.isInteger(totalPages) && totalPages > 0
    : body.trim().length > 0 && (!isReview || (title.trim().length > 0 && rating !== null))
```

Replace with:

```tsx
  const isReview = kind === 'review'
  const isLibros = isReview && category === 'libros'
  const showPlaceAndDate = isReview && !isLibros
  const showPrice = isReview && category === 'restaurantes'
  const showFavoriteCharacter = isReview && category === 'peliculas'
  const valid = isLibros
    ? title.trim().length > 0 && totalPages !== null && Number.isInteger(totalPages) && totalPages > 0
    : body.trim().length > 0 && (!isReview || (title.trim().length > 0 && rating !== null))
```

Find the whole `<form onSubmit={...}>` opening block:

```tsx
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
```

Replace with:

```tsx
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
          coverFile: isReview ? coverFile : null,
          totalPages: isLibros ? totalPages : null,
          place: showPlaceAndDate ? place.trim() || null : null,
          eventDate: showPlaceAndDate ? eventDate || null : null,
          price: showPrice ? price : null,
          favoriteCharacter: showFavoriteCharacter ? favoriteCharacter.trim() || null : null,
        })
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
```

Now find the entire block from the title label through the closing of the `isLibros ? (...) : (radiogroup)` ternary:

```tsx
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
                <img src={coverPreviewUrl} alt="Vista previa de la portada" className="h-24 w-16 rounded object-cover" />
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
```

Replace with:

```tsx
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

          <label htmlFor="post-cover" className="text-xs font-medium text-gray-700">
            Foto (opcional)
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
            <img src={coverPreviewUrl} alt="Vista previa de la foto" className="h-24 w-16 rounded object-cover" />
          )}

          {isLibros ? (
            <>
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

          {showPlaceAndDate && (
            <>
              <label htmlFor="post-place" className="sr-only">
                Lugar
              </label>
              <input
                id="post-place"
                value={place}
                maxLength={80}
                onChange={(e) => setPlace(e.target.value)}
                placeholder={category === 'peliculas' ? 'Dónde lo visteis (opcional)' : 'Lugar (opcional)'}
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />

              <label htmlFor="post-event-date" className="text-xs font-medium text-gray-700">
                Fecha (opcional)
              </label>
              <input
                id="post-event-date"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          )}

          {showPrice && (
            <>
              <label htmlFor="post-price" className="sr-only">
                Precio
              </label>
              <input
                id="post-price"
                type="number"
                min={0}
                step="0.01"
                value={price ?? ''}
                onChange={(e) => setPrice(e.target.value === '' ? null : Number(e.target.value))}
                placeholder="Precio en € (opcional)"
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          )}

          {showFavoriteCharacter && (
            <>
              <label htmlFor="post-favorite-character" className="sr-only">
                Personaje favorito
              </label>
              <input
                id="post-favorite-character"
                value={favoriteCharacter}
                maxLength={80}
                onChange={(e) => setFavoriteCharacter(e.target.value)}
                placeholder="Personaje favorito (opcional)"
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          )}
        </>
      )}
```

- [ ] **Step 5: Update the existing tests that referenced the old cover labels**

In `src/components/PostForm.test.tsx`, the existing tests reference `'Portada (opcional)'` and `'Vista previa de la portada'`. Make these changes:

In `'shows rating and body, not cover/pages, for a non-libros review category'`, delete this line entirely (the photo picker is now shown for every category, including this non-libros one, so the assertion is no longer true — "shows the photo picker for every review category" in Step 1 already covers the photo picker's presence):

```ts
    expect(screen.queryByLabelText('Portada (opcional)')).not.toBeInTheDocument()
```

Find (in `'shows cover and total pages, not rating/body, for the libros category'`):

```ts
    expect(screen.getByLabelText('Portada (opcional)')).toBeInTheDocument()
```

Replace with:

```ts
    expect(screen.getByLabelText('Foto (opcional)')).toBeInTheDocument()
```

Find (in `'shows the cover preview and includes the file in onSubmit once one is selected'`):

```ts
    await user.upload(screen.getByLabelText('Portada (opcional)'), file)

    expect(createObjectURL).toHaveBeenCalledWith(file)
    const preview = await screen.findByAltText('Vista previa de la portada')
```

Replace with:

```ts
    await user.upload(screen.getByLabelText('Foto (opcional)'), file)

    expect(createObjectURL).toHaveBeenCalledWith(file)
    const preview = await screen.findByAltText('Vista previa de la foto')
```

- [ ] **Step 6: Run the tests to verify they pass**

```bash
npm test -- --run src/components/PostForm.test.tsx
```

- [ ] **Step 7: Run the full suite, type-check, and lint**

```bash
npm test -- --run
npx tsc --noEmit
npm run lint
```

All clean.

- [ ] **Step 8: Commit**

```bash
git add src/components/PostForm.tsx src/components/PostForm.test.tsx
git commit -m "feat: generalize the photo picker to every review category, add place/date/price/character fields"
```

---

### Task 4: `ReviewPhoto` — shared photo display + upload widget

**Files:**
- Create: `src/app/(app)/tablon/ReviewPhoto.tsx`
- Create: `src/app/(app)/tablon/ReviewPhoto.test.tsx`

**Interfaces:**
- Consumes: nothing from earlier tasks (purely presentational, no imports from `posts.ts` or Supabase).
- Produces: `ReviewPhoto` component, `props: { postId: string; photoUrl: string | null; onUpload: (file: File) => void; uploading: boolean; error: string | null }` — consumed by Task 5 (`BookCard.tsx`) and Task 6 (`tablon/page.tsx`).

- [ ] **Step 1: Write the failing tests**

Create `src/app/(app)/tablon/ReviewPhoto.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReviewPhoto from './ReviewPhoto'

describe('ReviewPhoto', () => {
  it('shows a placeholder and "Añadir foto" when there is no photo yet', () => {
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={false} error={null} />)
    expect(screen.getByRole('img', { name: 'Sin foto' })).toBeInTheDocument()
    expect(screen.getByText('Añadir foto')).toBeInTheDocument()
  })

  it('shows the photo and "Cambiar foto" when a URL is provided', () => {
    render(
      <ReviewPhoto postId="p1" photoUrl="https://example.com/photo.jpg" onUpload={() => {}} uploading={false} error={null} />
    )
    expect(screen.getByRole('img', { name: 'Foto de la reseña' })).toHaveAttribute(
      'src',
      'https://example.com/photo.jpg'
    )
    expect(screen.getByText('Cambiar foto')).toBeInTheDocument()
  })

  it('calls onUpload with the picked file', async () => {
    const user = userEvent.setup()
    const onUpload = vi.fn()
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={onUpload} uploading={false} error={null} />)
    const file = new File(['bytes'], 'photo.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByLabelText('Añadir foto'), file)
    expect(onUpload).toHaveBeenCalledWith(file)
  })

  it('shows "Subiendo..." and disables the input while uploading', () => {
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={true} error={null} />)
    expect(screen.getByText('Subiendo...')).toBeInTheDocument()
    expect(screen.getByLabelText('Subiendo...')).toBeDisabled()
  })

  it('shows the error message when present', () => {
    render(<ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={false} error="No se ha podido subir." />)
    expect(screen.getByText('No se ha podido subir.')).toBeInTheDocument()
  })

  it('uses a different input id per post, so two cards on the same page never collide', () => {
    const { container } = render(
      <>
        <ReviewPhoto postId="p1" photoUrl={null} onUpload={() => {}} uploading={false} error={null} />
        <ReviewPhoto postId="p2" photoUrl={null} onUpload={() => {}} uploading={false} error={null} />
      </>
    )
    const ids = Array.from(container.querySelectorAll('input[type=file]')).map((el) => el.id)
    expect(new Set(ids).size).toBe(2)
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test -- --run src/app/\(app\)/tablon/ReviewPhoto.test.tsx
```

Expected: fails — `ReviewPhoto.tsx` doesn't exist yet.

- [ ] **Step 3: Implement `ReviewPhoto.tsx`**

Create `src/app/(app)/tablon/ReviewPhoto.tsx`:

```tsx
'use client'

export default function ReviewPhoto({
  postId,
  photoUrl,
  onUpload,
  uploading,
  error,
}: {
  postId: string
  photoUrl: string | null
  onUpload: (file: File) => void
  uploading: boolean
  error: string | null
}) {
  const inputId = `review-photo-input-${postId}`
  const label = uploading ? 'Subiendo...' : photoUrl ? 'Cambiar foto' : 'Añadir foto'

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset immediately: without this, picking the same file again after a
    // failed attempt fires no change event (the input's value never
    // actually changed) — same fix DayPhoto.tsx already uses.
    e.target.value = ''
    if (!file) return
    onUpload(file)
  }

  return (
    <div className="shrink-0">
      <div className="h-24 w-16 overflow-hidden rounded bg-gray-200">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
          <img src={photoUrl} alt="Foto de la reseña" className="h-full w-full object-cover" />
        ) : (
          <div role="img" aria-label="Sin foto" className="flex h-full w-full items-center justify-center text-2xl">
            🖼️
          </div>
        )}
      </div>
      <label htmlFor={inputId} className="mt-1 block cursor-pointer text-center text-[10px] text-blue-600 underline">
        {label}
      </label>
      <input
        id={inputId}
        aria-label={label}
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={uploading}
        onChange={handleChange}
      />
      {error && <p className="mt-0.5 max-w-16 text-[10px] text-red-600">{error}</p>}
    </div>
  )
}
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- --run src/app/\(app\)/tablon/ReviewPhoto.test.tsx
```

- [ ] **Step 5: Run the full suite, type-check, and lint**

```bash
npm test -- --run
npx tsc --noEmit
npm run lint
```

All clean.

- [ ] **Step 6: Commit**

```bash
git add "src/app/(app)/tablon/ReviewPhoto.tsx" "src/app/(app)/tablon/ReviewPhoto.test.tsx"
git commit -m "feat: add shared ReviewPhoto display/upload widget"
```

---

### Task 5: `BookCard` — use the shared `ReviewPhoto`

**Files:**
- Modify: `src/app/(app)/tablon/BookCard.tsx`
- Modify: `src/app/(app)/tablon/BookCard.test.tsx`

**Interfaces:**
- Consumes: `ReviewPhoto` from Task 4 (`{ postId, photoUrl, onUpload, uploading, error }`); `PostRow.photo_path` (renamed) from Task 2 — though `BookCard` doesn't read `photo_path` directly, only `post.id`/`post.title`/`post.total_pages`, so the rename doesn't otherwise touch this file.
- Produces: `BookCard` with props `{ post, photoUrl, currentUserPage, partnerName, partnerPage, onSaveProgress, saving, saveError, onPhotoUpload, photoUploading, photoError }` (renamed `coverUrl`→`photoUrl`, added the three photo-upload props) — consumed by Task 6 (`tablon/page.tsx`).

- [ ] **Step 1: Write the failing tests**

In `src/app/(app)/tablon/BookCard.test.tsx`, every existing render call passes `coverUrl={...}` and none of the new photo-upload props — all of them need updating. Find the fixture:

```tsx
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
```

Replace with:

```tsx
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
    photo_path: null,
    total_pages: 400,
    place: null,
    event_date: null,
    price: null,
    favorite_character: null,
    ...over,
  }
}
```

Now every `<BookCard .../>` call in this file passes `coverUrl={...}` and is missing the three new props. Update every one of them — for example, the first test:

Find:

```tsx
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
```

Replace with:

```tsx
  it('shows a placeholder icon when there is no photo', () => {
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByRole('img', { name: 'Sin foto' })).toBeInTheDocument()
  })

  it('shows the photo when a URL is provided', () => {
    render(
      <BookCard post={book()} photoUrl="https://example.com/cover.jpg" currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={() => {}} photoUploading={false} photoError={null} />
    )
    expect(screen.getByRole('img', { name: 'Foto de la reseña' })).toHaveAttribute('src', 'https://example.com/cover.jpg')
  })

  it('wires the photo upload callback through to ReviewPhoto', async () => {
    const user = userEvent.setup()
    const onPhotoUpload = vi.fn()
    render(
      <BookCard post={book()} photoUrl={null} currentUserPage={100} partnerName="Olaia" partnerPage={50} onSaveProgress={() => {}} saving={false} saveError={null} onPhotoUpload={onPhotoUpload} photoUploading={false} photoError={null} />
    )
    const file = new File(['bytes'], 'cover.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByLabelText('Añadir foto'), file)
    expect(onPhotoUpload).toHaveBeenCalledWith(file)
  })
```

For every remaining test in the file (`'shows both readers\' progress...'`, `'shows "Terminado"...'`, `'saves the clamped page...'` ×2, `'saves the original page...'`, `'disables the input and button...'`, `'shows the save error...'`), replace `coverUrl={null}` with `photoUrl={null}` and add `onPhotoUpload={() => {}} photoUploading={false} photoError={null}` after `saveError={...}` in each render call. These tests don't exercise the photo behavior, so the props only need to satisfy TypeScript.

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test -- --run src/app/\(app\)/tablon/BookCard.test.tsx
```

Expected: fails — `BookCard.tsx` doesn't accept these props yet, and still renders its own inline cover markup.

- [ ] **Step 3: Update `BookCard.tsx`**

Find the imports and the cover block inside the component body:

```tsx
import { useEffect, useState } from 'react'
import { bookProgressPercent, type PostRow } from '@/lib/tablon/posts'
```

Replace with:

```tsx
import { useEffect, useState } from 'react'
import { bookProgressPercent, type PostRow } from '@/lib/tablon/posts'
import ReviewPhoto from './ReviewPhoto'
```

Find:

```tsx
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
          <img src={coverUrl} alt="Portada" className="h-full w-full object-cover" />
        ) : (
          <div role="img" aria-label="Sin portada" className="flex h-full w-full items-center justify-center text-2xl">
            📖
          </div>
        )}
      </div>
      <div className="flex-1">
```

Replace with:

```tsx
export default function BookCard({
  post,
  photoUrl,
  currentUserPage,
  partnerName,
  partnerPage,
  onSaveProgress,
  saving,
  saveError,
  onPhotoUpload,
  photoUploading,
  photoError,
}: {
  post: PostRow
  photoUrl: string | null
  currentUserPage: number
  partnerName: string
  partnerPage: number
  onSaveProgress: (page: number) => void
  saving: boolean
  saveError: string | null
  onPhotoUpload: (file: File) => void
  photoUploading: boolean
  photoError: string | null
}) {
  const totalPages = post.total_pages ?? 0

  return (
    <div className="flex gap-3">
      <ReviewPhoto postId={post.id} photoUrl={photoUrl} onUpload={onPhotoUpload} uploading={photoUploading} error={photoError} />
      <div className="flex-1">
```

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- --run src/app/\(app\)/tablon/BookCard.test.tsx
```

- [ ] **Step 5: Run the full suite, type-check, and lint**

```bash
npm test -- --run
npx tsc --noEmit
npm run lint
```

All clean.

- [ ] **Step 6: Commit**

```bash
git add "src/app/(app)/tablon/BookCard.tsx" "src/app/(app)/tablon/BookCard.test.tsx"
git commit -m "refactor: BookCard uses the shared ReviewPhoto widget instead of its own inline cover"
```

---

### Task 6: Wire it all into `tablon/page.tsx`

**Files:**
- Modify: `src/app/(app)/tablon/page.tsx`

**Interfaces:**
- Consumes: `reviewMetaLine` from Task 2; `PostFormValues`'s new fields from Task 3; `ReviewPhoto` from Task 4; `BookCard`'s new props from Task 5.
- Produces: the finished feature — no other file depends on this one.

- [ ] **Step 1: Update imports**

Find:

```tsx
import { CATEGORY_LABEL, timeAgo, type BookProgressRow, type PostCategory, type PostRow } from '@/lib/tablon/posts'
import PostForm, { type PostFormValues } from '@/components/PostForm'
import BookCard from './BookCard'
```

Replace with:

```tsx
import { CATEGORY_LABEL, timeAgo, reviewMetaLine, type BookProgressRow, type PostCategory, type PostRow } from '@/lib/tablon/posts'
import PostForm, { type PostFormValues } from '@/components/PostForm'
import BookCard from './BookCard'
import ReviewPhoto from './ReviewPhoto'
```

- [ ] **Step 2: Rename `coverUrls` to `photoUrls`, add per-post upload state**

Find:

```tsx
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [savingPostIds, setSavingPostIds] = useState<Set<string>>(new Set())
  const [progressErrors, setProgressErrors] = useState<Record<string, string | null>>({})
```

Replace with:

```tsx
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [savingPostIds, setSavingPostIds] = useState<Set<string>>(new Set())
  const [progressErrors, setProgressErrors] = useState<Record<string, string | null>>({})
  const [uploadingPhotoIds, setUploadingPhotoIds] = useState<Set<string>>(new Set())
  const [photoErrors, setPhotoErrors] = useState<Record<string, string | null>>({})
```

- [ ] **Step 3: Update `load()`'s select columns**

Find:

```tsx
        .select(
          'id, kind, title, body, category, rating, is_pinned, created_by, created_at, cover_path, total_pages, profiles(display_name)'
        )
```

Replace with:

```tsx
        .select(
          'id, kind, title, body, category, rating, is_pinned, created_by, created_at, photo_path, total_pages, place, event_date, price, favorite_character, profiles(display_name)'
        )
```

- [ ] **Step 4: Generalize the signed-URL-batching effect to every category**

Find:

```tsx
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
```

Replace with:

```tsx
  // Batch-resolve signed URLs for every post's photo in one call, same
  // pattern as CalendarGrid.tsx's day-photo thumbnails. Every category can
  // have a photo now, not just libros.
  useEffect(() => {
    const withPhoto = posts.filter((p) => p.photo_path)
    if (withPhoto.length === 0) {
      setPhotoUrls({})
      return
    }
    let cancelled = false
    const supabase = createClient()
    supabase.storage
      .from('post-photos')
      .createSignedUrls(
        withPhoto.map((p) => p.photo_path as string),
        3600
      )
      .then(({ data }) => {
        if (cancelled || !data) return
        const map: Record<string, string> = {}
        withPhoto.forEach((p, index) => {
          const url = data[index]?.signedUrl
          if (url) map[p.id] = url
        })
        setPhotoUrls(map)
      })
    return () => {
      cancelled = true
    }
  }, [posts])
```

- [ ] **Step 5: Rewrite `handleSubmit` to upload the photo for any review category, and pass the new fields**

Find:

```tsx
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
```

Replace with:

```tsx
  async function handleSubmit(values: PostFormValues) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()

    const isReview = values.kind === 'review'
    const id = isReview ? crypto.randomUUID() : undefined
    let photoPath: string | null = null

    if (isReview && values.coverFile && id) {
      const { error: uploadError } = await supabase.storage
        .from('post-photos')
        .upload(`${spaceId}/${id}`, values.coverFile)
      if (uploadError) {
        setBusy(false)
        setFormError('No se ha podido subir la foto. Inténtalo de nuevo.')
        return
      }
      photoPath = `${spaceId}/${id}`
    }

    const { error } = await supabase.rpc('create_post', {
      p_space_id: spaceId,
      p_kind: values.kind,
      p_title: values.title,
      p_body: values.body,
      p_category: values.category,
      p_rating: values.rating,
      p_photo_path: photoPath,
      p_total_pages: values.totalPages,
      p_id: id ?? null,
      p_place: values.place,
      p_event_date: values.eventDate,
      p_price: values.price,
      p_favorite_character: values.favoriteCharacter,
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
```

- [ ] **Step 6: Generalize the photo cleanup in `handleDelete`**

Find:

```tsx
  async function handleDelete(postId: string) {
    if (!window.confirm('¿Eliminar esta reseña? No se puede deshacer.')) return
    const post = posts.find((p) => p.id === postId)
    const supabase = createClient()
    const { error } = await supabase.rpc('delete_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido eliminar.')
      return
    }
    if (post?.category === 'libros' && post.cover_path) {
      await supabase.storage.from('book-covers').remove([post.cover_path])
    }
    load()
  }
```

Replace with:

```tsx
  async function handleDelete(postId: string) {
    if (!window.confirm('¿Eliminar esta reseña? No se puede deshacer.')) return
    const post = posts.find((p) => p.id === postId)
    const supabase = createClient()
    const { error } = await supabase.rpc('delete_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido eliminar.')
      return
    }
    if (post?.photo_path) {
      await supabase.storage.from('post-photos').remove([post.photo_path])
    }
    load()
  }
```

- [ ] **Step 7: Add `handlePhotoUpload`**

Add this new function right after `handleSaveProgress` (before the `if (loading)` early return):

```tsx
  async function handlePhotoUpload(postId: string, file: File) {
    setUploadingPhotoIds((prev) => new Set(prev).add(postId))
    setPhotoErrors((prev) => ({ ...prev, [postId]: null }))
    const supabase = createClient()
    const path = `${spaceId}/${postId}`

    const { error: uploadError } = await supabase.storage.from('post-photos').upload(path, file, { upsert: true })
    if (uploadError) {
      setUploadingPhotoIds((prev) => {
        const next = new Set(prev)
        next.delete(postId)
        return next
      })
      setPhotoErrors((prev) => ({ ...prev, [postId]: 'No se ha podido subir la foto.' }))
      return
    }

    const { error: rpcError } = await supabase.rpc('update_post_photo', { p_post_id: postId, p_photo_path: path })
    setUploadingPhotoIds((prev) => {
      const next = new Set(prev)
      next.delete(postId)
      return next
    })
    if (rpcError) {
      setPhotoErrors((prev) => ({ ...prev, [postId]: 'No se ha podido guardar la foto.' }))
      return
    }
    load()
  }
```

- [ ] **Step 8: Update the card rendering**

Find:

```tsx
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
                saving={savingPostIds.has(r.id)}
                saveError={progressErrors[r.id] ?? null}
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
```

Replace with:

```tsx
        {shown.map((r) => (
          <article key={r.id} className="rounded-xl bg-gray-100 p-3 text-gray-900">
            {r.category === 'libros' ? (
              <BookCard
                post={r}
                photoUrl={photoUrls[r.id] ?? null}
                currentUserPage={pageFor(r.id, currentUserId)}
                partnerName={partnerName ?? 'Tu pareja'}
                partnerPage={pageFor(r.id, partnerId)}
                onSaveProgress={(page) => handleSaveProgress(r.id, page)}
                saving={savingPostIds.has(r.id)}
                saveError={progressErrors[r.id] ?? null}
                onPhotoUpload={(file) => handlePhotoUpload(r.id, file)}
                photoUploading={uploadingPhotoIds.has(r.id)}
                photoError={photoErrors[r.id] ?? null}
              />
            ) : (
              <div className="flex gap-3">
                <ReviewPhoto
                  postId={r.id}
                  photoUrl={photoUrls[r.id] ?? null}
                  onUpload={(file) => handlePhotoUpload(r.id, file)}
                  uploading={uploadingPhotoIds.has(r.id)}
                  error={photoErrors[r.id] ?? null}
                />
                <div className="flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold">{r.title}</h2>
                    <span className="shrink-0 text-sm font-semibold text-blue-700">{r.rating}/10</span>
                  </div>
                  <p className="text-xs text-gray-600">
                    {authorOf(r)} · {timeAgo(r.created_at)}
                  </p>
                  <p className="mt-1 text-sm">{r.body}</p>
                  {reviewMetaLine(r).length > 0 && (
                    <p className="mt-1 text-xs text-gray-500">{reviewMetaLine(r).join(' · ')}</p>
                  )}
                </div>
              </div>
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
```

- [ ] **Step 9: Run the full suite, type-check, lint, and build**

```bash
npm test -- --run
npx tsc --noEmit
npm run lint
npm run build
```

All clean. `tablon/page.tsx` has no dedicated test file, so the full suite (from Tasks 2-5's test files, all of which exercise pieces this task wires together) plus a clean `tsc`/build is the verification for this task.

- [ ] **Step 10: Commit**

```bash
git add "src/app/(app)/tablon/page.tsx"
git commit -m "feat: wire photo-for-every-category and per-category fields into Tablón"
```

---

## After all tasks

1. Generate the whole-branch review package (`scripts/review-package MERGE_BASE HEAD`, `MERGE_BASE` = the commit this branch started from) and dispatch the final whole-branch code reviewer on the most capable available model — not the session default.
2. Fix any Critical/Important findings in one consolidated dispatch, re-review.
3. Live E2E against the real Alberto account on the real linked project: create one post in each of the three newly-extended categories with their new fields filled in and a photo attached at creation; add/replace a photo after publishing on at least one of them without a page reload; delete everything and confirm zero leftover `posts` rows and zero leftover `post-photos` objects afterward.
4. Use `superpowers:finishing-a-development-branch` for the merge/push decision.
