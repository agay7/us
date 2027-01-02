# Tablón: foto y campos estructurados por categoría — Design

## Goal

Extend `cervezas`, `restaurantes`, and `peliculas` reviews with a photo and
category-specific structured fields (place/date for all three, price for
restaurantes, favorite character for peliculas), matching the spirit of the
earlier Libros redesign. Generalize the photo mechanism — today libros-only
— into one shared mechanism used by all four categories, and make it
editable at any time after publishing, not just at creation.

## Scope

All four review categories (`cervezas`, `restaurantes`, `peliculas`,
`libros`) are touched. Libros' own fields (`total_pages`, `book_progress`)
are unchanged; only its photo column/bucket are renamed and generalized so
every category shares the same mechanism. Title, rating, and free-text body
keep working exactly as they do today for the three non-libros categories —
nothing is removed, only added.

## Data model

### `posts` table changes

Rename the existing libros-only cover column to a shared name, and add four
new nullable columns:

```sql
alter table public.posts rename column cover_path to photo_path;
alter table public.posts add column place text;
alter table public.posts add column event_date date;
alter table public.posts add column price numeric(6,2) check (price is null or price >= 0);
alter table public.posts add column favorite_character text;
```

- `photo_path` — Storage path of the review's photo. Optional for every
  category, including libros (no behavior change there beyond the rename).
  Unlike every other field on a review, it can be set or replaced **at any
  time after publishing** (see "Editing the photo" below) — every other
  field is still fixed at creation.
- `place` — free text. "Lugar" for cervezas/restaurantes, "dónde lo vimos"
  for peliculas. Optional.
- `event_date` — a plain date (no time), freely pickable (can be in the
  past), optional. Used by the same three categories as `place`.
- `price` — optional, restaurantes only, euros with cents.
- `favorite_character` — optional free text, peliculas only.

`post_kind_fields` gets rewritten. The regression from migration 0033/0035
(a `category = X` / `category <> X` comparison silently passing when
`category` is NULL, because a CHECK only rejects FALSE, not NULL) happened
because the NULL guard was repeated per branch and one combination missed
it. This time `category is not null` is hoisted once, for the whole
`review` case, so a future category added inside  that parenthesis can't
repeat the mistake:

```sql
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
```

Each non-libros branch only forbids columns that belong to *other*
categories (`total_pages`, and whichever of `price`/`favorite_character`
isn't theirs) — `place`/`event_date`/`photo_path` are left unconstrained
there since they're optional and shared.

### `create_post` changes

Renamed/added parameters (all trailing, all defaulting to `null`, so
existing call sites for unaffected categories don't change):
- `p_cover_path` → `p_photo_path` (rename)
- `p_place text default null`
- `p_event_date date default null`
- `p_price numeric default null`
- `p_favorite_character text default null`

Same drop-and-recreate pattern as every prior signature change on this
function (0026/0032/0033), with the usual revoke-from-public-and-anon /
grant-to-authenticated checklist.

### New RPC: `update_post_photo`

Photo editing is a standalone action, separate from creation, and the only
field any review can change after publishing:

```sql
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
```

**Decision:** any space member can set/replace the photo on any review in
their space, regardless of who authored it or which category it is —
unlike `delete_post`'s author-only rule for non-libros reviews. A photo is
additive and low-stakes (e.g. "I remembered to upload the picture even
though she wrote the review"), so it doesn't need the same ownership
restriction delete has. Flagging this explicitly in case it should instead
mirror delete's per-category rule.

### Storage: `post-photos` bucket

Supabase bucket ids are immutable, so this isn't a rename in place: create
a new `post-photos` bucket with the same RLS shape as `book-covers` (path
`{space_id}/{post_id}`, policies gated on
`is_space_member((storage.foldername(name))[1]::uuid)`), then drop
`book-covers` and its policies. Safe to drop outright — the live bucket was
confirmed empty (0 objects) right before this spec was written.

Creation-time upload is unchanged (upload before `create_post`, same as
today). Post-creation photo edits upload with `{ upsert: true }` (the path
`{space_id}/{post_id}` already exists when replacing), then call
`update_post_photo` with that path.

## Components

### `PostForm.tsx`

The cover/photo file picker (file input + preview) generalizes from
libros-only to every review category: shown right below the title field
regardless of category, optional everywhere. `coverFile`/`totalPages` stay
libros-specific in the form state; the photo picker itself is shared.

Per-category optional fields, rendered below the existing rating/body block
for the three non-libros categories (libros' own block is unchanged):
- `cervezas`: `place` (text, placeholder "Lugar (opcional)"), `event_date`
  (date input, optional)
- `restaurantes`: the same two, plus `price` (number, `step="0.01"`,
  placeholder "Precio en € (opcional)")
- `peliculas`: `place` (placeholder "Dónde lo visteis"), `event_date`, plus
  `favorite_character` (text, placeholder "Personaje favorito (opcional)")

None of these add a new submit-validity requirement — the form's `valid`
check is unchanged for these three categories (still just title + rating +
body, as today).

### `ReviewPhoto.tsx` (new, shared)

Extracted from `BookCard`'s current inline cover-rendering, used by both
`BookCard` and the non-libros card block in `tablon/page.tsx`:

Props: `photoUrl: string | null`, `onUpload: (file: File) => void`,
`uploading: boolean`, `error: string | null`. Renders the thumbnail (or the
existing "sin foto" 📖-style placeholder, with a neutral icon when there's
no photo yet, not the book emoji) plus a text button — "Añadir foto" when
`photoUrl` is null, "Cambiar foto" otherwise — that opens a hidden
`<input type="file" accept="image/*">`. Picking a file calls `onUpload`
immediately (no separate confirm step, no preview-before-save — replacing a
photo is a single action, unlike the multi-field creation form).

### `tablon/page.tsx`

- Rename `coverUrls` → `photoUrls`; the signed-URL-batching effect now
  covers posts of **any** category with a non-null `photo_path`, not just
  libros.
- New `handlePhotoUpload(postId, file)`: uploads to `post-photos` at
  `{spaceId}/{postId}` with `{ upsert: true }`, then calls
  `update_post_photo`, then `load()`. Tracked with the same
  per-post-keyed `Set`/`Record` pattern already used for
  `savingPostIds`/`progressErrors` (that pattern exists precisely because a
  single shared slot caused a real bug last time — reuse it, don't
  reintroduce the single-slot version).
- Non-libros card rendering gains the `<ReviewPhoto>` component next to the
  title, and — below the body text — a single muted line joining whichever
  of `place`, a formatted `event_date`, a formatted `price`, and
  `favorite_character` are present, via the new `reviewMetaLine` helper
  (empty/absent fields are simply omitted, never shown as blank).
- `BookCard` swaps its inline cover block for `<ReviewPhoto>` too, wired to
  the same `handlePhotoUpload`.

### `lib/tablon/posts.ts` additions

- `PostRow`: rename `cover_path` → `photo_path`; add `place: string | null`,
  `event_date: string | null`, `price: number | null`,
  `favorite_character: string | null`.
- `formatPrice(price: number): string` — `"25,00 €"` (`es-ES` locale,
  currency EUR).
- `formatEventDate(dateStr: string): string` — short `es-ES` date, e.g.
  `"12 mar"` — reuses the same day/month-short convention `timeAgo` already
  falls back to for old dates.
- `reviewMetaLine(post: PostRow): string[]` — ordered, non-empty fragments
  (`place`, formatted `event_date`, formatted `price`,
  `favorite_character`) ready to `.join(' · ')` in the component; pure and
  unit-testable without rendering anything.

## Error handling

- Photo upload/replace failure: inline error next to that post's
  `ReviewPhoto` button (per-post, same keyed-state reasoning as progress
  saves). The review itself is unaffected either way — this can't corrupt
  or block anything already published.
- `place`/`favorite_character` follow the same `nullif(btrim(...), '')`
  pattern `create_post` already uses for `title`, so an all-whitespace
  entry is stored as `null`, not an empty string.

## Testing

- `posts.test.ts`: new tests for `formatPrice`, `formatEventDate`, and
  `reviewMetaLine` (all fields present; some absent; all absent → empty
  array).
- `PostForm.test.tsx`: per-category field visibility (place/date shown for
  cervezas/restaurantes/peliculas; price only for restaurantes;
  favorite_character only for peliculas; none of the four for libros); the
  photo picker shows for every category, including the three that didn't
  have one before; confirms submit validity is unaffected by leaving any of
  the new fields (including the photo) blank.
- `ReviewPhoto.test.tsx` (new): placeholder vs. image rendering; button
  label swaps between "Añadir foto" and "Cambiar foto"; picking a file
  calls `onUpload` with that file; disabled/error states render.
- `page.tsx`: extend existing tests for the renamed field and the new meta
  line on non-libros cards; add coverage for `handlePhotoUpload`'s
  per-post keyed saving/error state (mirroring the existing
  `savingPostIds`/`progressErrors` tests for progress saves, so the same
  single-slot mistake can't quietly come back here).
- Live E2E (per this project's standing convention, on the real Alberto
  account against the real linked project): create one post in each of the
  three newly-extended categories with their new fields filled in, confirm
  the card renders the meta line correctly; add a photo *after* publishing
  on at least one of them, confirm it displays without needing a page
  reload; clean up all seeded data and confirm zero leftover rows and zero
  leftover `post-photos` objects afterward.

## Fuera de alcance

- Editing `place`, `event_date`, `price`, `favorite_character`, `title`,
  `rating`, or `body` after creation — only the photo is retroactively
  editable.
- Removing a photo back to "sin foto" once one is set — upload/replace
  only, confirmed with the user.
- Any validation on `event_date` (e.g. "not in the future") — fully
  freeform, matching the "trusted couple, no need to police typos"
  reasoning `book_progress` already uses.
- A "lugares" entity or autocomplete for `place` — plain free text,
  confirmed with the user.
