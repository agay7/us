# Viajes — mejoras (contadores, deseos reordenable, viajes agrupados, fecha+nota, aviso sin coordenadas) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the five Viajes improvements from `docs/superpowers/specs/2026-12-26-viajes-mejoras-design.md`: per-chip visit counters, a reorderable wishlist with a "mark as visited" action, trip-date grouping of the visited list, a full-date + editable-note visit form, and a missing-coordinates badge.

**Architecture:** Two new Postgres functions (already fully written and approved in the spec — apply verbatim, no mid-execution approval needed) plus client-only changes across `VisitadosTab.tsx`, `PendientesTab.tsx`, `AddVisitForm.tsx`, and `EditVisitForm.tsx`, backed by two new pure helpers (`countPlacesByCategory`, `groupVisitsIntoTrips`).

**Tech Stack:** Next.js App Router + TypeScript + Tailwind, Supabase (Postgres/Auth/Storage/RLS), Vitest, Playwright.

## Global Constraints

- Repo root `C:\Users\34669\Desktop\Git\us`, Next.js app in `us/`. All commands below assume cwd is the worktree's `us/` directory unless stated otherwise.
- **Do NOT push to origin at the end of this plan, under any circumstance.** The user explicitly said: "al terminar, muéstrame el diff y no hagas push, lo subo yo desde VS Code." When using `superpowers:finishing-a-development-branch`, only "Merge back to main locally" (Option 1) is acceptable — it does not push. Do not choose "Push and create a Pull Request." After the local merge, stop and show `git diff`/`git log` — the user pushes from VS Code themselves.
- The two migrations below (`0029_wishlist_reorder.sql`, `0030_visit_note_edit.sql`) are already fully written and were approved by the user in the design spec. Apply them verbatim — do not pause for re-approval.
- `place_wishlist.rank` is unique per `(space_id, user_id)` — never update two rows' `rank` with two separate `UPDATE` statements; always go through `swap_wishlist_rank`.
- Trip-grouping gap threshold is exactly 3 days (`gapDays > 3` opens a new trip, `gapDays <= 3` stays in the same one) — this exact value is spec-approved, do not tune it.
- Person-filter chip counters count distinct **places**, not visit rows, and are computed from the zone-filtered set (before the person filter is applied) — same convention the existing section headers already use.

---

### Task 1: Database migrations

**Files:**
- Create: `supabase/migrations/0029_wishlist_reorder.sql`
- Create: `supabase/migrations/0030_visit_note_edit.sql`

**Interfaces:**
- Produces: RPC `swap_wishlist_rank(p_item_id uuid, p_direction text) returns void` — swaps the rank of the given wishlist item with its neighbor in the same direction (`'up'` or `'down'`) within the same `(space_id, user_id)`; no-op if there is no neighbor (already at the edge).
- Produces: RPC `update_visit(p_visit_id uuid, p_visited_at date, p_note text, p_together boolean) returns void` — replaces the existing 3-arg `update_visit(uuid, date, boolean)`.

- [ ] **Step 1: Write the migration files**

`supabase/migrations/0029_wishlist_reorder.sql`:

```sql
create or replace function public.swap_wishlist_rank(p_item_id uuid, p_direction text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_rank int;
  v_space_id uuid;
  v_other_id uuid;
  v_other_rank int;
begin
  select space_id, user_id, rank into v_space_id, v_user_id, v_rank
  from public.place_wishlist where id = p_item_id;

  if not found then
    raise exception 'wishlist item not found';
  end if;

  if v_user_id <> auth.uid() then
    raise exception 'not authorized';
  end if;

  if p_direction = 'up' then
    select id, rank into v_other_id, v_other_rank
    from public.place_wishlist
    where space_id = v_space_id and user_id = v_user_id and rank < v_rank
    order by rank desc limit 1;
  elsif p_direction = 'down' then
    select id, rank into v_other_id, v_other_rank
    from public.place_wishlist
    where space_id = v_space_id and user_id = v_user_id and rank > v_rank
    order by rank asc limit 1;
  else
    raise exception 'invalid direction';
  end if;

  if v_other_id is null then
    return; -- already at the edge, no-op
  end if;

  update public.place_wishlist
  set rank = case id when p_item_id then v_other_rank else v_rank end
  where id in (p_item_id, v_other_id);
end;
$$;

revoke all on function public.swap_wishlist_rank(uuid, text) from public;
revoke all on function public.swap_wishlist_rank(uuid, text) from anon;
grant execute on function public.swap_wishlist_rank(uuid, text) to authenticated;
```

`supabase/migrations/0030_visit_note_edit.sql`:

```sql
drop function if exists public.update_visit(uuid, date, boolean);

create or replace function public.update_visit(
  p_visit_id uuid,
  p_visited_at date,
  p_note text,
  p_together boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_space_id uuid;
  v_created_by uuid;
  v_other_member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select space_id, created_by into v_space_id, v_created_by
  from public.place_visits
  where id = p_visit_id;

  if v_space_id is null or not public.is_space_member(v_space_id) then
    raise exception 'not_a_member';
  end if;

  update public.place_visits
  set visited_at = p_visited_at,
      note = p_note
  where id = p_visit_id;

  select user_id into v_other_member_id
  from public.space_members
  where space_id = v_space_id and user_id <> v_created_by
  limit 1;

  if v_other_member_id is not null then
    if p_together then
      insert into public.place_visit_participants (visit_id, user_id, space_id)
      values (p_visit_id, v_other_member_id, v_space_id)
      on conflict (visit_id, user_id) do nothing;
    else
      delete from public.place_visit_participants
      where visit_id = p_visit_id and user_id = v_other_member_id;
    end if;
  end if;
end;
$$;

revoke execute on function public.update_visit(uuid, date, text, boolean) from public;
revoke execute on function public.update_visit(uuid, date, text, boolean) from anon;
grant execute on function public.update_visit(uuid, date, text, boolean) to authenticated;
```

- [ ] **Step 2: Apply the migrations**

Run: `supabase db push`
Expected: both migrations listed as applied, no errors.

- [ ] **Step 3: Verify the functions exist with the right signatures and grants**

Run:
```bash
supabase db query --linked "select p.proname, pg_get_function_identity_arguments(p.oid) as args, array_agg(r.rolname) as grantees from pg_proc p join pg_namespace n on n.oid = p.pronamespace join information_schema.routine_privileges rp on rp.specific_name = p.proname || '_' || p.oid left join pg_roles r on r.rolname = rp.grantee where n.nspname = 'public' and p.proname in ('swap_wishlist_rank', 'update_visit') group by p.proname, p.oid;"
```
Expected: `swap_wishlist_rank` with args `p_item_id uuid, p_direction text`; `update_visit` with args `p_visit_id uuid, p_visited_at date, p_note text, p_together boolean` (only this one signature — the old 3-arg one must be gone); both granted to `authenticated` only.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0029_wishlist_reorder.sql supabase/migrations/0030_visit_note_edit.sql
git commit -m "feat: add swap_wishlist_rank and extend update_visit with a note param"
```

---

### Task 2: Per-chip visit counters

**Files:**
- Modify: `src/lib/viajes/markerCategory.ts`
- Modify: `src/lib/viajes/markerCategory.test.ts`
- Modify: `src/app/(app)/viajes/VisitadosTab.tsx`

**Interfaces:**
- Consumes: `MarkerCategory` type (`'together' | 'me' | 'partner'`), already exported from `markerCategory.ts`.
- Produces: `countPlacesByCategory(placeCategory: Map<string, MarkerCategory>): Record<MarkerCategory | 'all', number>`, exported from `markerCategory.ts`. Not consumed by any other task.

- [ ] **Step 1: Write the failing test**

Append to `src/lib/viajes/markerCategory.test.ts`:

```ts
import { countPlacesByCategory } from './markerCategory'

describe('countPlacesByCategory', () => {
  it('counts 0 for an empty map', () => {
    expect(countPlacesByCategory(new Map())).toEqual({ all: 0, together: 0, me: 0, partner: 0 })
  })

  it('counts each category plus a running total in "all"', () => {
    const map = new Map<string, MarkerCategory>([
      ['p1', 'together'],
      ['p2', 'me'],
      ['p3', 'me'],
      ['p4', 'partner'],
    ])
    expect(countPlacesByCategory(map)).toEqual({ all: 4, together: 1, me: 2, partner: 1 })
  })
})
```

(The file already imports `describe, it, expect` from `vitest` and `getMarkerCategory` — add `countPlacesByCategory` to the existing import from `./markerCategory` rather than a second import line, and import the `MarkerCategory` type too if not already imported.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --run markerCategory`
Expected: FAIL — `countPlacesByCategory is not a function` or similar.

- [ ] **Step 3: Implement**

Append to `src/lib/viajes/markerCategory.ts`:

```ts
export function countPlacesByCategory(
  placeCategory: Map<string, MarkerCategory>
): Record<MarkerCategory | 'all', number> {
  const counts: Record<MarkerCategory | 'all', number> = { all: 0, together: 0, me: 0, partner: 0 }
  for (const category of placeCategory.values()) {
    counts[category]++
    counts.all++
  }
  return counts
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --run markerCategory`
Expected: PASS (all tests in the file, old and new).

- [ ] **Step 5: Wire into `VisitadosTab.tsx`**

In `src/app/(app)/viajes/VisitadosTab.tsx`, add `countPlacesByCategory` to the existing import from `@/lib/viajes/markerCategory` (line 8):

```ts
import { getMarkerCategory, countPlacesByCategory, type MarkerCategory } from '@/lib/viajes/markerCategory'
```

In the big `useMemo` (around line 142), the early-return branch currently reads:

```ts
  const { personFiltered, mapPlaces, placeCategory } = useMemo(() => {
    if (currentUserId === null) {
      return {
        personFiltered: [] as VisitRow[],
        mapPlaces: [] as MapPlace[],
        placeCategory: new Map<string, MarkerCategory>(),
      }
    }
```

Change the destructuring and the early-return object to include `categoryCounts`:

```ts
  const { personFiltered, mapPlaces, placeCategory, categoryCounts } = useMemo(() => {
    if (currentUserId === null) {
      return {
        personFiltered: [] as VisitRow[],
        mapPlaces: [] as MapPlace[],
        placeCategory: new Map<string, MarkerCategory>(),
        categoryCounts: { all: 0, together: 0, me: 0, partner: 0 },
      }
    }
```

And change the final `return { personFiltered, mapPlaces, placeCategory }` at the end of that `useMemo` to:

```ts
    return { personFiltered, mapPlaces, placeCategory, categoryCounts: countPlacesByCategory(placeCategory) }
```

Then replace the filter-chip block (currently around lines 334-361):

```tsx
      <div className="mb-2 flex flex-wrap gap-2 text-xs">
        <button
          onClick={() => setPersonFilter('all')}
          className={`rounded-full border px-3 py-1 ${personFilter === 'all' ? '' : 'opacity-50'}`}
        >
          Todos
        </button>
        <button
          onClick={() => setPersonFilter('me')}
          className={`rounded-full border px-3 py-1 ${personFilter === 'me' ? '' : 'opacity-50'}`}
        >
          Tú
        </button>
        <button
          onClick={() => setPersonFilter('together')}
          className={`rounded-full border px-3 py-1 ${personFilter === 'together' ? '' : 'opacity-50'}`}
        >
          En común
        </button>
        {partnerName && (
          <button
            onClick={() => setPersonFilter('partner')}
            className={`rounded-full border px-3 py-1 ${personFilter === 'partner' ? '' : 'opacity-50'}`}
          >
            {partnerName}
          </button>
        )}
      </div>
```

with:

```tsx
      <div className="mb-2 flex flex-wrap gap-2 text-xs">
        <button
          onClick={() => setPersonFilter('all')}
          className={`rounded-full border px-3 py-1 ${personFilter === 'all' ? '' : 'opacity-50'}`}
        >
          Todos ({categoryCounts.all})
        </button>
        <button
          onClick={() => setPersonFilter('me')}
          className={`rounded-full border px-3 py-1 ${personFilter === 'me' ? '' : 'opacity-50'}`}
        >
          Tú ({categoryCounts.me})
        </button>
        <button
          onClick={() => setPersonFilter('together')}
          className={`rounded-full border px-3 py-1 ${personFilter === 'together' ? '' : 'opacity-50'}`}
        >
          En común ({categoryCounts.together})
        </button>
        {partnerName && (
          <button
            onClick={() => setPersonFilter('partner')}
            className={`rounded-full border px-3 py-1 ${personFilter === 'partner' ? '' : 'opacity-50'}`}
          >
            {partnerName} ({categoryCounts.partner})
          </button>
        )}
      </div>
```

- [ ] **Step 6: Run the full test suite, build, lint**

Run: `npm test -- --run`
Expected: all tests pass (previous count + 2 new).

Run: `npm run build`
Expected: builds with no type errors.

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add src/lib/viajes/markerCategory.ts src/lib/viajes/markerCategory.test.ts "src/app/(app)/viajes/VisitadosTab.tsx"
git commit -m "feat: show a place count on each Viajes person-filter chip"
```

---

### Task 3: Wishlist reorder and mark-as-visited

**Files:**
- Modify: `src/app/(app)/viajes/AddVisitForm.tsx`
- Modify: `src/app/(app)/viajes/PendientesTab.tsx`

**Interfaces:**
- Consumes: RPC `swap_wishlist_rank` and the existing `add_visit`/`delete_wishlist_item` RPCs (Task 1 and pre-existing).
- Produces: `AddVisitForm` gains three new **optional** props — `initialName?: string`, `initialZone?: Zone`, `initialPlaceId?: string` — with no change to its required props, so every existing call site (in `VisitadosTab.tsx`) keeps compiling unchanged. When `initialPlaceId` is set, the form skips `find_or_create_place` and the name/zone inputs entirely, using `initialPlaceId` directly as the place to visit. Task 4 will further modify this same file (date/note fields) — it must build on top of this task's version, not the original.

- [ ] **Step 1: Add prefill support to `AddVisitForm.tsx`**

Replace the full contents of `src/app/(app)/viajes/AddVisitForm.tsx` with:

```tsx
// src/app/(app)/viajes/AddVisitForm.tsx
'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { geocodePlace } from '@/lib/viajes/geocode'
import { ZONES, type Zone } from '@/lib/viajes/zones'
import PhotoPicker from './PhotoPicker'

export default function AddVisitForm({
  spaceId,
  existingPlaceNames,
  initialName,
  initialZone,
  initialPlaceId,
  onDone,
}: {
  spaceId: string
  existingPlaceNames: Set<string>
  initialName?: string
  initialZone?: Zone
  initialPlaceId?: string
  onDone: () => void
}) {
  const [name, setName] = useState(initialName ?? '')
  const [zone, setZone] = useState<Zone>(initialZone ?? 'spain')
  const [together, setTogether] = useState(false)
  const [hasPartner, setHasPartner] = useState(false)
  const [month, setMonth] = useState('')
  const [photos, setPhotos] = useState<FileList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('space_members')
      .select('user_id')
      .eq('space_id', spaceId)
      .then(({ data }) => setHasPartner((data?.length ?? 0) >= 2))
  }, [spaceId])

  // When converting an existing place (e.g. from the wishlist), the place
  // is already known — skip the duplicate-name check and the name/zone
  // inputs entirely, since there's nothing to create or rename here.
  const isDuplicate = !initialPlaceId && existingPlaceNames.has(name.trim().toLowerCase())

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (isDuplicate) {
      setError('Ese sitio ya está en tu lista de visitados. Edita esa entrada si fue de otra forma (juntos o por separado).')
      return
    }

    setLoading(true)

    const supabase = createClient()

    let placeId = initialPlaceId
    if (!placeId) {
      const geocoded = await geocodePlace(name)
      const { data, error: placeError } = await supabase.rpc('find_or_create_place', {
        p_name: name,
        p_scope: zone,
        p_lat: geocoded?.lat ?? null,
        p_lng: geocoded?.lng ?? null,
      })
      if (placeError) {
        setLoading(false)
        setError(placeError.message)
        return
      }
      placeId = data
    }

    const { data: visitId, error: visitError } = await supabase.rpc('add_visit', {
      p_space_id: spaceId,
      p_place_id: placeId,
      p_visited_at: month ? `${month}-01` : null,
      p_note: null,
      p_together: together && hasPartner,
    })
    if (visitError) {
      setLoading(false)
      setError(visitError.message)
      return
    }

    if (photos) {
      for (const file of Array.from(photos)) {
        const path = `${spaceId}/${visitId}/${crypto.randomUUID()}-${file.name}`
        const { error: uploadError } = await supabase.storage.from('visit-photos').upload(path, file)
        if (uploadError) {
          setLoading(false)
          setError(uploadError.message)
          return
        }
        await supabase.rpc('add_visit_photo', { p_visit_id: visitId, p_url: path })
      }
    }

    setLoading(false)
    onDone()
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 p-4">
      {initialPlaceId ? (
        <p className="font-bold">{name}</p>
      ) : (
        <>
          <label htmlFor="place-name" className="sr-only">
            Nombre del sitio
          </label>
          <input
            id="place-name"
            required
            autoComplete="off"
            placeholder="Ej. Roma, Italia"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded border px-3 py-2"
          />
          {isDuplicate && (
            <p className="text-xs text-amber-600">
              Ya tienes &quot;{name.trim()}&quot; registrado. Edita esa visita en la lista si fue de otra forma.
            </p>
          )}

          <label htmlFor="place-zone" className="sr-only">
            Zona
          </label>
          <select
            id="place-zone"
            value={zone}
            onChange={(e) => setZone(e.target.value as Zone)}
            className="rounded border px-3 py-2"
          >
            {ZONES.map((z) => (
              <option key={z.value} value={z.value}>
                {z.icon} {z.label}
              </option>
            ))}
          </select>
        </>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={hasPartner && together}
          disabled={!hasPartner}
          onChange={(e) => setTogether(e.target.checked)}
        />
        Fuimos juntos
      </label>
      {!hasPartner && (
        <p className="text-xs text-gray-500">Tu pareja todavía no se ha unido a este space.</p>
      )}

      <label htmlFor="visit-month" className="text-sm">
        Mes y año de la visita (opcional)
      </label>
      <input
        id="visit-month"
        type="month"
        value={month}
        onChange={(e) => setMonth(e.target.value)}
        className="rounded border px-3 py-2"
      />

      <label htmlFor="visit-photos" className="text-sm">
        Fotos (opcional)
      </label>
      <PhotoPicker id="visit-photos" files={photos} onChange={setPhotos} />

      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={loading || isDuplicate}
        className="rounded bg-blue-600 py-2 text-white disabled:opacity-50"
      >
        {loading ? 'Guardando...' : 'Guardar'}
      </button>
    </form>
  )
}
```

- [ ] **Step 2: Run the full test suite, build, lint**

Run: `npm test -- --run`
Expected: unchanged pass count (this file has no dedicated test, matching the project's existing convention of not unit-testing Supabase-wired form components).

Run: `npm run build`
Expected: builds with no type errors.

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 3: Add reorder buttons and the "mark as visited" flow to `PendientesTab.tsx`**

Replace the full contents of `src/app/(app)/viajes/PendientesTab.tsx` with:

```tsx
// src/app/(app)/viajes/PendientesTab.tsx
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { mergeWishlists, type WishlistEntry } from '@/lib/viajes/wishlistMerge'
import { usePartnerInfo } from '@/lib/usePartnerName'
import { zoneLabel, type Zone } from '@/lib/viajes/zones'
import AddWishlistForm from './AddWishlistForm'
import AddVisitForm from './AddVisitForm'

type WishlistRow = {
  id: string
  rank: number
  user_id: string
  places: { id: string; name: string; scope: Zone } | null
  profiles: { display_name: string } | null
}

export default function PendientesTab({
  spaceId,
  zone,
}: {
  spaceId: string
  zone: Zone | 'all'
}) {
  const [rows, setRows] = useState<WishlistRow[]>([])
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const { partnerName } = usePartnerInfo(spaceId, currentUserId)
  const [showForm, setShowForm] = useState(false)
  const [convertingId, setConvertingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    const supabase = createClient()
    const { data } = await supabase
      .from('place_wishlist')
      .select('id, rank, user_id, places(id, name, scope), profiles(display_name)')
      .eq('space_id', spaceId)
      .order('rank', { ascending: true })

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setRows((data as unknown as WishlistRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data }) => setCurrentUserId(data.user?.id ?? null))
  }, [])

  async function handleDelete(wishlistId: string) {
    if (!window.confirm('¿Eliminar este sitio de tu lista de pendientes?')) return

    const supabase = createClient()
    const { error } = await supabase.rpc('delete_wishlist_item', { p_wishlist_id: wishlistId })
    if (error) {
      alert(error.message)
      return
    }
    load()
  }

  // The RPC is a no-op when the item is already at the top/bottom of your
  // own rank order (no sibling found to swap with) — so the buttons stay
  // enabled at the edges instead of computing per-section boundaries, which
  // would need to look past the mutual/personal display split below.
  async function handleSwapRank(wishlistId: string, direction: 'up' | 'down') {
    const supabase = createClient()
    const { error } = await supabase.rpc('swap_wishlist_rank', {
      p_item_id: wishlistId,
      p_direction: direction,
    })
    if (error) {
      alert(error.message)
      return
    }
    load()
  }

  async function handleMarkVisitedDone(wishlistId: string) {
    const supabase = createClient()
    await supabase.rpc('delete_wishlist_item', { p_wishlist_id: wishlistId })
    setConvertingId(null)
    load()
  }

  const zoneRows = rows.filter((r) => r.places && (zone === 'all' || r.places.scope === zone))

  // Mirrors the Visitados tab's three sections: mutual places first, then
  // each person's own ranking — computed from the zone-filtered rows so a
  // mutual place never also shows up again under someone's personal list.
  const { mutualItems, myRows, partnerRows } = useMemo(() => {
    const entries: WishlistEntry[] = zoneRows.map((r) => ({
      placeId: r.places!.id,
      placeName: r.places!.name,
      zone: r.places!.scope,
      userId: r.user_id,
      displayName: r.profiles?.display_name ?? 'Alguien',
      rank: r.rank,
    }))

    const mutualItems = mergeWishlists(entries).filter((item) => item.isMutual)
    const mutualPlaceIds = new Set(mutualItems.map((item) => item.placeId))

    const myRows = zoneRows
      .filter((r) => r.user_id === currentUserId && !mutualPlaceIds.has(r.places!.id))
      .sort((a, b) => a.rank - b.rank)

    const partnerRows = zoneRows
      .filter((r) => r.user_id !== currentUserId && !mutualPlaceIds.has(r.places!.id))
      .sort((a, b) => a.rank - b.rank)

    return { mutualItems, myRows, partnerRows }
  }, [zoneRows, currentUserId])

  const totalCount = mutualItems.length + myRows.length + partnerRows.length

  if (loading) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  function renderActions(row: WishlistRow) {
    return (
      <div className="flex shrink-0 flex-col items-end gap-1">
        <div className="flex gap-1 text-xs">
          <button onClick={() => handleSwapRank(row.id, 'up')} aria-label="Subir">
            ↑
          </button>
          <button onClick={() => handleSwapRank(row.id, 'down')} aria-label="Bajar">
            ↓
          </button>
        </div>
        <div className="flex gap-2 text-xs">
          <button onClick={() => setConvertingId(row.id)} className="text-green-700">
            Visto
          </button>
          <button onClick={() => handleDelete(row.id)} className="text-red-600">
            Eliminar
          </button>
        </div>
      </div>
    )
  }

  function renderConvertForm(row: WishlistRow) {
    if (convertingId !== row.id) return null
    return (
      <div>
        <AddVisitForm
          spaceId={spaceId}
          existingPlaceNames={new Set()}
          initialName={row.places!.name}
          initialZone={row.places!.scope}
          initialPlaceId={row.places!.id}
          onDone={() => handleMarkVisitedDone(row.id)}
        />
        <button
          onClick={() => setConvertingId(null)}
          className="mb-2 w-full text-center text-xs text-gray-500"
        >
          Cancelar
        </button>
      </div>
    )
  }

  return (
    <div className="p-3">
      {mutualItems.length > 0 && (
        <div className="mb-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
            En común ({mutualItems.length})
          </h3>
          {mutualItems.map((item, index) => {
            const myRow = rows.find((r) => r.places?.id === item.placeId && r.user_id === currentUserId)
            return (
              <div key={item.placeId} className="mb-2 rounded-xl bg-gray-100 p-2 text-gray-900">
                <div className="flex items-center gap-2">
                  <b className="w-5">{index + 1}</b>
                  <div className="flex-1">
                    <p className="font-bold">{item.placeName}</p>
                    <p className="text-xs opacity-80">
                      {zoneLabel(item.zone)} · {item.topForLabel}
                    </p>
                  </div>
                  {myRow && renderActions(myRow)}
                </div>
                {myRow && renderConvertForm(myRow)}
              </div>
            )
          })}
        </div>
      )}

      {myRows.length > 0 && (
        <div className="mb-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Tú ({myRows.length})
          </h3>
          {myRows.map((row, index) => (
            <div key={row.id} className="mb-2 rounded-xl bg-gray-100 p-2 text-gray-900">
              <div className="flex items-center gap-2">
                <b className="w-5">{index + 1}</b>
                <div className="flex-1">
                  <p className="font-bold">{row.places!.name}</p>
                  <p className="text-xs opacity-80">{zoneLabel(row.places!.scope)}</p>
                </div>
                {renderActions(row)}
              </div>
              {renderConvertForm(row)}
            </div>
          ))}
        </div>
      )}

      {partnerRows.length > 0 && (
        <div className="mb-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
            {partnerName ?? 'Tu pareja'} ({partnerRows.length})
          </h3>
          {partnerRows.map((row, index) => (
            <div
              key={row.id}
              className="mb-2 flex items-center gap-2 rounded-xl bg-gray-100 p-2 text-gray-900"
            >
              <b className="w-5">{index + 1}</b>
              <div className="flex-1">
                <p className="font-bold">{row.places!.name}</p>
                <p className="text-xs opacity-80">{zoneLabel(row.places!.scope)}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {totalCount === 0 && (
        <p className="py-6 text-center text-sm text-gray-500">Todavía no hay sitios pendientes.</p>
      )}

      {showForm ? (
        <AddWishlistForm
          spaceId={spaceId}
          onDone={() => {
            setShowForm(false)
            load()
          }}
        />
      ) : (
        <button
          onClick={() => setShowForm(true)}
          className="mt-2 w-full rounded border border-blue-600 py-2 text-center text-blue-600"
        >
          + Añadir a pendientes
        </button>
      )}
    </div>
  )
}
```

Note: reorder and "Visto" buttons only ever appear next to rows the current user owns (your own row inside a mutual pair, or your own personal-section row) — `partnerRows` intentionally gets no action buttons at all, exactly mirroring the existing behavior where `partnerRows` already has no delete button today.

- [ ] **Step 4: Run the full test suite, build, lint**

Run: `npm test -- --run`
Expected: unchanged pass count.

Run: `npm run build`
Expected: builds with no type errors.

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/viajes/AddVisitForm.tsx" "src/app/(app)/viajes/PendientesTab.tsx"
git commit -m "feat: reorder wishlist items and mark them as visited"
```

---

### Task 4: Full date and editable note on visits

**Files:**
- Modify: `src/app/(app)/viajes/AddVisitForm.tsx` (builds on Task 3's version of this file)
- Modify: `src/app/(app)/viajes/EditVisitForm.tsx`
- Modify: `src/app/(app)/viajes/VisitadosTab.tsx`

**Interfaces:**
- Consumes: RPC `update_visit(uuid, date, text, boolean)` from Task 1; `AddVisitForm`'s `initialName`/`initialZone`/`initialPlaceId` props from Task 3 (unchanged by this task).
- Produces: `EditVisitForm` now takes `initialDate: string` and `initialNote: string` instead of `initialMonth: string` (breaking rename — the only caller, `VisitadosTab.tsx`, is updated in this same task). `VisitRow` (in `VisitadosTab.tsx`) gains a `note: string | null` field. Not consumed by Task 5.

- [ ] **Step 1: Switch `AddVisitForm.tsx` from month to full date, add a note field**

In `src/app/(app)/viajes/AddVisitForm.tsx` (as left by Task 3), replace the state declarations:

```ts
  const [month, setMonth] = useState('')
```

with:

```ts
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
```

Replace the `add_visit` call's `p_visited_at`/`p_note` lines:

```ts
      p_visited_at: month ? `${month}-01` : null,
      p_note: null,
```

with:

```ts
      p_visited_at: date || null,
      p_note: note.trim() || null,
```

Replace the month input block:

```tsx
      <label htmlFor="visit-month" className="text-sm">
        Mes y año de la visita (opcional)
      </label>
      <input
        id="visit-month"
        type="month"
        value={month}
        onChange={(e) => setMonth(e.target.value)}
        className="rounded border px-3 py-2"
      />
```

with a date input followed by a note textarea:

```tsx
      <label htmlFor="visit-date" className="text-sm">
        Fecha de la visita (opcional)
      </label>
      <input
        id="visit-date"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="rounded border px-3 py-2"
      />

      <label htmlFor="visit-note" className="text-sm">
        Nota (opcional)
      </label>
      <textarea
        id="visit-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        className="rounded border px-3 py-2"
      />
```

- [ ] **Step 2: Rewrite `EditVisitForm.tsx`**

Replace the full contents of `src/app/(app)/viajes/EditVisitForm.tsx` with:

```tsx
'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY_COLOR, type MarkerCategory } from '@/lib/viajes/markerCategory'
import PhotoPicker from './PhotoPicker'

export default function EditVisitForm({
  spaceId,
  visitId,
  initialDate,
  initialNote,
  initialTogether,
  hasPartner,
  soloCategory,
  onDone,
  onCancel,
}: {
  spaceId: string
  visitId: string
  initialDate: string
  initialNote: string
  initialTogether: boolean
  hasPartner: boolean
  soloCategory: MarkerCategory
  onDone: () => void
  onCancel: () => void
}) {
  const [date, setDate] = useState(initialDate)
  const [note, setNote] = useState(initialNote)
  const [together, setTogether] = useState(initialTogether)
  const [photos, setPhotos] = useState<FileList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const previewCategory: MarkerCategory = hasPartner && together ? 'together' : soloCategory

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)

    const supabase = createClient()

    const { error: updateError } = await supabase.rpc('update_visit', {
      p_visit_id: visitId,
      p_visited_at: date || null,
      p_note: note.trim() || null,
      p_together: hasPartner && together,
    })
    if (updateError) {
      setLoading(false)
      setError(updateError.message)
      return
    }

    if (photos) {
      for (const file of Array.from(photos)) {
        const path = `${spaceId}/${visitId}/${crypto.randomUUID()}-${file.name}`
        const { error: uploadError } = await supabase.storage.from('visit-photos').upload(path, file)
        if (uploadError) {
          setLoading(false)
          setError(uploadError.message)
          return
        }
        await supabase.rpc('add_visit_photo', { p_visit_id: visitId, p_url: path })
      }
    }

    setLoading(false)
    onDone()
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-2 flex flex-col gap-2 rounded-xl border border-blue-200 bg-white p-3"
    >
      <label htmlFor={`edit-date-${visitId}`} className="text-sm">
        Fecha de la visita
      </label>
      <input
        id={`edit-date-${visitId}`}
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="rounded border px-3 py-2"
      />

      <label htmlFor={`edit-note-${visitId}`} className="text-sm">
        Nota
      </label>
      <textarea
        id={`edit-note-${visitId}`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        className="rounded border px-3 py-2"
      />

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={hasPartner && together}
          disabled={!hasPartner}
          onChange={(e) => setTogether(e.target.checked)}
        />
        <span
          className="inline-block h-3 w-3 shrink-0 rounded-full"
          style={{ backgroundColor: CATEGORY_COLOR[previewCategory] }}
        />
        Fuimos juntos
      </label>
      {!hasPartner && (
        <p className="text-xs text-gray-500">Tu pareja todavía no se ha unido a este space.</p>
      )}

      <label htmlFor={`edit-photos-${visitId}`} className="text-sm">
        Añadir más fotos (opcional)
      </label>
      <PhotoPicker id={`edit-photos-${visitId}`} files={photos} onChange={setPhotos} />

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={loading}
          className="flex-1 rounded bg-blue-600 py-2 text-white disabled:opacity-50"
        >
          {loading ? 'Guardando...' : 'Guardar cambios'}
        </button>
        <button type="button" onClick={onCancel} className="flex-1 rounded border py-2 text-gray-700">
          Cancelar
        </button>
      </div>
    </form>
  )
}
```

- [ ] **Step 3: Wire `note` through `VisitadosTab.tsx`**

In `src/app/(app)/viajes/VisitadosTab.tsx`, the `VisitRow` type (around line 20):

```ts
type VisitRow = {
  id: string
  visited_at: string | null
  created_by: string
  places: { id: string; name: string; scope: Zone; lat: number | null; lng: number | null } | null
  place_visit_participants: { user_id: string; profiles: { display_name: string } | null }[]
  visit_photos: { id: string; url: string }[]
}
```

becomes:

```ts
type VisitRow = {
  id: string
  visited_at: string | null
  note: string | null
  created_by: string
  places: { id: string; name: string; scope: Zone; lat: number | null; lng: number | null } | null
  place_visit_participants: { user_id: string; profiles: { display_name: string } | null }[]
  visit_photos: { id: string; url: string }[]
}
```

The `load()` function's `.select(...)` call (around line 52):

```ts
      .select(
        'id, visited_at, created_by, places(id, name, scope, lat, lng), place_visit_participants(user_id, profiles(display_name)), visit_photos(id, url)'
      )
```

becomes:

```ts
      .select(
        'id, visited_at, note, created_by, places(id, name, scope, lat, lng), place_visit_participants(user_id, profiles(display_name)), visit_photos(id, url)'
      )
```

In `renderVisitEntry`, the `EditVisitForm` call (around lines 259-273):

```tsx
        {isEditing && (
          <EditVisitForm
            spaceId={spaceId}
            visitId={visit.id}
            initialMonth={visit.visited_at ? visit.visited_at.slice(0, 7) : ''}
            initialTogether={visit.place_visit_participants.length >= 2}
            hasPartner={partnerName !== null}
            soloCategory={soloCategory}
            onDone={() => {
              setEditingVisitId(null)
              load()
            }}
            onCancel={() => setEditingVisitId(null)}
          />
        )}
```

becomes:

```tsx
        {isEditing && (
          <EditVisitForm
            spaceId={spaceId}
            visitId={visit.id}
            initialDate={visit.visited_at ?? ''}
            initialNote={visit.note ?? ''}
            initialTogether={visit.place_visit_participants.length >= 2}
            hasPartner={partnerName !== null}
            soloCategory={soloCategory}
            onDone={() => {
              setEditingVisitId(null)
              load()
            }}
            onCancel={() => setEditingVisitId(null)}
          />
        )}
```

- [ ] **Step 4: Run the full test suite, build, lint**

Run: `npm test -- --run`
Expected: unchanged pass count.

Run: `npm run build`
Expected: builds with no type errors (this also catches any leftover `initialMonth` reference).

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/viajes/AddVisitForm.tsx" "src/app/(app)/viajes/EditVisitForm.tsx" "src/app/(app)/viajes/VisitadosTab.tsx"
git commit -m "feat: capture full date and an editable note on visits"
```

---

### Task 5: Trip grouping and missing-coordinates badge

**Files:**
- Create: `src/lib/viajes/groupTrips.ts`
- Create: `src/lib/viajes/groupTrips.test.ts`
- Modify: `src/app/(app)/viajes/VisitadosTab.tsx` (the `groupByPlace`/`renderPlaceCard`/`showList` region only — disjoint from Tasks 2 and 4's edits to this same file)

**Interfaces:**
- Produces: `groupVisitsIntoTrips<T extends { visited_at: string | null; places: { id: string; name: string } | null }>(visits: T[]): { trips: TripGroup<T>[]; undated: T[] }`, where `TripGroup<T> = { startDate: string; endDate: string; placeNames: string[]; visits: T[] }`. Not consumed by any other task.

- [ ] **Step 1: Write the failing tests**

Create `src/lib/viajes/groupTrips.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { groupVisitsIntoTrips } from './groupTrips'

function visit(id: string, visitedAt: string | null, placeName: string) {
  return { id, visited_at: visitedAt, places: { id: `place-${placeName}`, name: placeName } }
}

describe('groupVisitsIntoTrips', () => {
  it('groups visits with exactly a 3-day gap into the same trip', () => {
    const visits = [visit('a', '2026-10-30', 'Roma'), visit('b', '2026-11-02', 'Nápoles')]
    const { trips, undated } = groupVisitsIntoTrips(visits)
    expect(undated).toEqual([])
    expect(trips).toHaveLength(1)
    expect(trips[0].startDate).toBe('2026-10-30')
    expect(trips[0].endDate).toBe('2026-11-02')
    expect(trips[0].placeNames).toEqual(['Roma', 'Nápoles'])
  })

  it('splits visits with a 4-day gap into separate trips', () => {
    const visits = [visit('a', '2026-10-30', 'Roma'), visit('b', '2026-11-03', 'Nápoles')]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(2)
  })

  it('chains a real 3-stop trip (Roma, Nápoles, Palermo) into one group', () => {
    const visits = [
      visit('roma', '2026-10-30', 'Roma'),
      visit('napoles', '2026-11-02', 'Nápoles'),
      visit('palermo', '2026-11-05', 'Palermo'),
    ]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(1)
    expect(trips[0].startDate).toBe('2026-10-30')
    expect(trips[0].endDate).toBe('2026-11-05')
    expect(trips[0].placeNames).toEqual(['Roma', 'Nápoles', 'Palermo'])
  })

  it('puts visits with no date in the undated bucket, not in any trip', () => {
    const visits = [visit('a', null, 'Misterio'), visit('b', '2026-10-30', 'Roma')]
    const { trips, undated } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(1)
    expect(undated).toHaveLength(1)
    expect(undated[0].id).toBe('a')
  })

  it('returns a single trip for a single dated visit', () => {
    const { trips } = groupVisitsIntoTrips([visit('a', '2026-01-01', 'Roma')])
    expect(trips).toHaveLength(1)
    expect(trips[0].startDate).toBe('2026-01-01')
    expect(trips[0].endDate).toBe('2026-01-01')
  })

  it('sorts out-of-order input before chaining', () => {
    const visits = [visit('b', '2026-11-02', 'Nápoles'), visit('a', '2026-10-30', 'Roma')]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(1)
    expect(trips[0].placeNames).toEqual(['Roma', 'Nápoles'])
  })

  it('orders trips most-recent-first', () => {
    const visits = [visit('a', '2026-01-01', 'Viejo'), visit('b', '2026-12-01', 'Nuevo')]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(2)
    expect(trips[0].placeNames).toEqual(['Nuevo'])
    expect(trips[1].placeNames).toEqual(['Viejo'])
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --run groupTrips`
Expected: FAIL — `groupVisitsIntoTrips is not a function` (module doesn't exist yet).

- [ ] **Step 3: Implement**

Create `src/lib/viajes/groupTrips.ts`:

```ts
export type DatedVisit = {
  visited_at: string | null
  places: { id: string; name: string } | null
}

export type TripGroup<T> = {
  startDate: string
  endDate: string
  placeNames: string[]
  visits: T[]
}

const GAP_DAYS = 3
const DAY_MS = 24 * 60 * 60 * 1000

export function groupVisitsIntoTrips<T extends DatedVisit>(
  visits: T[]
): { trips: TripGroup<T>[]; undated: T[] } {
  const undated = visits.filter((v) => v.visited_at === null)
  const dated = visits
    .filter((v) => v.visited_at !== null)
    .sort((a, b) => a.visited_at!.localeCompare(b.visited_at!))

  const trips: TripGroup<T>[] = []
  let current: T[] = []

  for (const v of dated) {
    if (current.length === 0) {
      current = [v]
      continue
    }

    const prevDate = new Date(`${current[current.length - 1].visited_at}T00:00:00Z`)
    const thisDate = new Date(`${v.visited_at}T00:00:00Z`)
    const gapDays = (thisDate.getTime() - prevDate.getTime()) / DAY_MS

    if (gapDays > GAP_DAYS) {
      trips.push(toTripGroup(current))
      current = [v]
    } else {
      current.push(v)
    }
  }
  if (current.length > 0) {
    trips.push(toTripGroup(current))
  }

  return { trips: trips.reverse(), undated }
}

function toTripGroup<T extends DatedVisit>(visits: T[]): TripGroup<T> {
  const placeNames: string[] = []
  for (const v of visits) {
    if (v.places && !placeNames.includes(v.places.name)) {
      placeNames.push(v.places.name)
    }
  }
  return {
    startDate: visits[0].visited_at!,
    endDate: visits[visits.length - 1].visited_at!,
    placeNames,
    visits,
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --run groupTrips`
Expected: PASS (all 7 tests).

- [ ] **Step 5: Wire into `VisitadosTab.tsx`**

Add the import (alongside the existing imports around line 8-11):

```ts
import { groupVisitsIntoTrips } from '@/lib/viajes/groupTrips'
```

Add a small date-range formatter and a trip-rendering helper. Insert both right after the existing `groupByPlace` function (around line 294, after its closing `}`) and before `countPlaces`:

```ts
  function formatTripRange(startDate: string, endDate: string): string {
    const fmt = (d: string) =>
      new Date(`${d}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
    return startDate === endDate ? fmt(startDate) : `${fmt(startDate)} – ${fmt(endDate)}`
  }

  function renderTripGroups(groupVisits: VisitRow[]) {
    const { trips, undated } = groupVisitsIntoTrips(groupVisits)
    return (
      <>
        {trips.map((trip) => (
          <div key={`${trip.startDate}-${trip.endDate}-${trip.placeNames.join('-')}`} className="mb-3">
            <h4 className="mb-1 text-xs font-semibold text-gray-500">
              {formatTripRange(trip.startDate, trip.endDate)} · {trip.placeNames.join(', ')}
            </h4>
            {groupByPlace(trip.visits).map(renderPlaceCard)}
          </div>
        ))}
        {undated.length > 0 && (
          <div className="mb-3">
            <h4 className="mb-1 text-xs font-semibold text-gray-500">Sin fecha</h4>
            {groupByPlace(undated).map(renderPlaceCard)}
          </div>
        )}
      </>
    )
  }
```

Then update `renderPlaceCard` (around lines 300-318) to add the missing-coordinates badge:

```tsx
  function renderPlaceCard(placeVisits: VisitRow[]) {
    const place = placeVisits[0].places!
    const isHighlighted = highlightedPlaceId === place.id
    const missingCoords = place.lat == null || place.lng == null
    return (
      <div
        key={place.id}
        ref={(el) => {
          if (el) placeCardRefs.current.set(place.id, el)
          else placeCardRefs.current.delete(place.id)
        }}
        className={`mb-2 rounded-xl bg-gray-100 p-2 text-gray-900 transition-shadow ${
          isHighlighted ? 'ring-2 ring-blue-500' : ''
        }`}
      >
        <p className="font-bold">
          {place.name}
          {missingCoords && (
            <span className="ml-1 text-xs font-normal text-amber-600" title="Sin ubicación en el mapa">
              ⚠️ sin ubicación en el mapa
            </span>
          )}
        </p>
        {placeVisits.map(renderVisitEntry)}
      </div>
    )
  }
```

Finally, in the `showList` render block (around lines 378-389), replace:

```tsx
              {groupByPlace(section.visits).map(renderPlaceCard)}
```

with:

```tsx
              {renderTripGroups(section.visits)}
```

`groupByPlace` and `countPlaces` stay exactly as they are — `renderTripGroups` calls `groupByPlace` internally per trip group instead of the section calling it directly.

- [ ] **Step 6: Run the full test suite, build, lint**

Run: `npm test -- --run`
Expected: all tests pass (previous count + 7 new).

Run: `npm run build`
Expected: builds with no type errors.

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add src/lib/viajes/groupTrips.ts src/lib/viajes/groupTrips.test.ts "src/app/(app)/viajes/VisitadosTab.tsx"
git commit -m "feat: group visited places into trips and flag places missing coordinates"
```

---

## After all tasks

Dispatch the final whole-branch code review (most capable available model), covering all 5 tasks' commits. After findings (if any) are fixed and re-reviewed, run a live Playwright E2E against the real account covering: chip counters after changing zone/person filter, reordering a wishlist item with ↑/↓, marking a wishlist item as visited, the real Italy trip (Roma/Nápoles/Palermo, already in the database) rendering as one grouped trip header, editing a visit's date and note, and the missing-coordinates badge on a place with no lat/lng.

Then use `superpowers:finishing-a-development-branch` — **select "Merge back to main locally" only**, per this plan's Global Constraints. Do not push. Show the user `git diff`/`git log` of what landed on `main` and stop there.
