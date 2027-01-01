# Libros: portada + progreso de lectura — Design

## Goal

Alberto and Olaia read one book a month together. Today the "Libros" category
in Reseñas uses the same form as every other category (title + 0-10 rating +
free text), written once after finishing. They want something that works
*while reading*: a title, a cover photo, and a per-person progress bar they
update as they go, so each can see where the other is.

## Scope

Only the `libros` category of the existing Reseñas ("Tablón") module changes.
`cervezas`, `restaurantes`, and `peliculas` keep their current form and
display (title + rating + text) exactly as they are.

## Data model

### `posts` table changes

Two new nullable columns:
- `cover_path text` — Storage path of the cover photo. Optional: a book
  without a cover shows a generic placeholder icon instead.
- `total_pages int` — required for `libros` reviews, `null` for everything
  else. Set once at creation, not editable afterward.

For `kind = 'review' and category = 'libros'`, `rating` and `body` are no
longer used and must be `null`. For every other `(kind, category)`
combination the existing rules are unchanged. The `post_kind_fields` check
constraint gets a new branch enforcing this; `body`'s column-level
`NOT NULL` becomes nullable (guarded by the updated check constraint instead,
same pattern already used for `title`/`category`/`rating`).

`create_post` gains two parameters, `p_cover_path text` and
`p_total_pages int`, both defaulting to `null` so the four existing call
sites (announcement + the three unchanged review categories) don't need to
pass them. It also gains an optional `p_id uuid default null` so the client
can generate the post's id up front — needed to upload the cover to a path
keyed by post id *before* the row exists (see Storage below). When `p_id` is
null the column default (`gen_random_uuid()`) still applies.

`delete_post` currently requires `created_by = auth.uid()` for every
`review`. That check becomes: any space member may delete a `libros` review
(it's a shared, jointly-read entry, like an announcement); every other
review keeps the existing author-only rule.

### New table: `book_progress`

One row per (book post, reader). Updated continuously as that person reads;
never the other person's row.

```sql
create table public.book_progress (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  current_page int not null default 0 check (current_page >= 0),
  updated_at timestamptz not null default now(),
  unique (post_id, user_id)
);
```

`space_id` is denormalized onto the row (same convention as
`calendar_day_photos`) so RLS and client queries don't need a join back
through `posts`. Plain RLS policies, no `SECURITY DEFINER` function needed
(same reasoning `calendar_plans` uses): select requires space membership;
insert/update require `user_id = auth.uid()` (and space membership). The
client writes via `.upsert(..., { onConflict: 'post_id,user_id' })` — no new
RPC. `current_page` is clamped client-side to `[0, total_pages]`; no
cross-table DB constraint (the two trusted users of this app don't need
server-enforced protection from their own typos).

### Storage: `book-covers` bucket

New private bucket, same shape as `calendar-photos`: path
`{space_id}/{post_id}`, RLS policies gated on
`is_space_member((storage.foldername(name))[1]::uuid)`, read via
`createSignedUrl`. Because the path is keyed by post id and the client
already knows how to generate that id up front (see `create_post` above),
upload happens *before* the post insert: generate id → upload to
`{spaceId}/{id}` (if a cover was picked) → `create_post` with that id and
the resulting path.

## Components

### `PostForm.tsx`

Already branches on `kind === 'review'`. Add a second branch on
`category === 'libros'` (only reachable when `kind === 'review'`):
- Shows: title input ("Título del libro"), a file picker for the cover
  (optional, reusing the `<input type="file" accept="image/*">` pattern
  from `DayPhoto.tsx`, with a small preview once picked), and a number
  input for total pages (required, integer > 0).
- Hides: the rating radio group and the free-text textarea.
- For every other category, the form is unchanged.

`PostFormValues` gains `coverFile: File | null` and `totalPages: number |
null`.

### `tablon/page.tsx`

- `handleSubmit`: when `category === 'libros'`, generate the post id
  client-side (`crypto.randomUUID()`), upload the cover file (if present) to
  `book-covers` at `{spaceId}/{id}`, then call `create_post` with `p_id`,
  `p_cover_path`, and `p_total_pages`. For other categories, behavior is
  unchanged (no id, no cover/pages params passed).
- `load()`: when listing `libros`, also fetches `book_progress` rows for the
  space (one query, `.eq('space_id', spaceId)`), so both readers' progress
  is available without a per-book round trip.
- `handleDelete`: unchanged — the RPC itself now encodes the
  any-member-can-delete rule for libros, so no client-side branching needed.
- Rendering: for `category === 'libros'`, each `<article>` renders the new
  `BookCard` component instead of the current title/rating/body block.
  Delete button shows for every member (not just the creator) on book
  cards, matching the new any-member delete rule.

### `BookCard.tsx` (new)

Props: the post, that book's `book_progress` rows, `currentUserId`,
`partnerId`, `partnerName`, and an `onProgressChanged` callback.

Renders: cover thumbnail (signed URL, or a placeholder book icon if
`cover_path` is null) beside the title; below that, two progress rows —
"Tú" first, then `partnerName` (falls back to "Tu pareja" like the rest of
the app when the partner's profile name hasn't loaded yet). Each row shows
a horizontal bar filled to `current_page / total_pages`, the
"`current`/`total` · `pct`%" label, or "✓ Terminado" once
`current_page >= total_pages`. A reader with no `book_progress` row yet
shows as 0/total · 0%, not an error.

Only the current user's own row is editable: a number input (defaulting to
their current page, clamped on change to `[0, total_pages]`) plus a
"Guardar" button that upserts `book_progress`. The partner's row is
read-only.

### `lib/tablon/posts.ts` additions

- `bookProgressPercent(currentPage: number, totalPages: number): number` —
  clamped 0-100, rounded. Pure function, unit tested like the existing
  helpers in this file.
- Type additions: `BookProgressRow` (`post_id`, `user_id`, `current_page`),
  and `PostRow` gains `cover_path: string | null` and
  `total_pages: number | null`.

## Error handling

- Cover upload failure: surface the same inline form error the rest of
  `PostForm` already uses; the post is not created if the upload fails (so
  we never end up with a `libros` post pointing at a missing file).
- Progress save failure: inline error text next to that reader's own row,
  matching the form's existing error-display convention. The input keeps
  its in-progress value so the save can be retried.

## Testing

- `posts.test.ts`: new `describe` block for `bookProgressPercent` (0 pages,
  0/total, partial, exactly total, over total clamps to 100).
- `PostForm.test.tsx` (new — no test file exists for this component yet):
  libros branch shows title/cover/pages and hides rating/body; other
  categories unaffected.
- `BookCard.test.tsx` (new): renders both readers' bars correctly including
  the "no progress yet" and "Terminado" states; save button calls the
  upsert with a clamped value; delete button visible regardless of author
  for libros.
- Live E2E (per this project's standing convention): create a libros entry
  with a cover and total pages, update progress as both the real Alberto
  account and a seeded Olaia-authored progress row, confirm both bars
  render, confirm delete works for a non-author, clean up all seeded data
  afterward.

## Fuera de alcance

- Editing a book's title, cover, or total pages after creation.
- Any notion of "currently reading" vs. past books — it's the same
  newest-first list the other categories already use.
- Page-range/chapter-based progress, re-reads, or multiple concurrent books
  enforcement (nothing stops creating more than one "book of the month").
