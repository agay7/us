# Calendario 2027 — Design

**Goal:** Add a shared day-by-day calendar for the year 2027 — a monthly grid where either partner can jot down plans for a given day (title + optional time) and keep one shared "photo of the day" per day. Also fold the existing Retos and Objetivos sections into a single bottom-nav slot with internal tabs, to free up a nav slot for the new Calendario entry.

**Architecture:** Two new tables (`calendar_plans`, `calendar_day_photos`) with straightforward member-level RLS (no author-only restriction, no RPCs needed — this is simpler than the Tablón's SECURITY DEFINER pattern since any space member can edit/delete any plan). The day-photo flow reuses the existing private-Storage-bucket + signed-URL pattern already used for avatars and Viajes visit photos. A new `/calendario` route renders the monthly grid; a day-detail panel handles plans and the photo slot.

**Tech Stack:** Same as the rest of the app — Next.js App Router + TypeScript + Tailwind, Supabase (Postgres + RLS + Storage), Vitest for unit tests, Playwright for live E2E.

## Global Constraints

- Year scope is **2027 only** for this spec — month navigation must not go before January 2027 or after December 2027. (Extending to other years later is a small change since everything is date-keyed; not built now, per YAGNI.)
- The WhatsApp "random-time photo request" bot is explicitly **out of scope** for this spec. It depends on the user completing external Meta Business Manager setup (app, verified phone number, approved message template) which has unpredictable timing. The data model here (`calendar_day_photos`) must already have everything that integration will need (one photo slot per space+date) so that work, when it happens, only adds a sender/webhook — no calendar schema changes.
- Follow the project's established SECURITY DEFINER / grant-revoke checklist for any new DB function (there are none planned here, but if one becomes necessary during implementation, EXECUTE must be revoked from both `anon` and `public`, then granted only to `authenticated`).
- Bottom nav must stay at exactly 5 items after this change: Inicio, Viajes, Tablón, Retos y objetivos, Calendario.
- Every existing module's code (Retos, Objetivos) must keep working exactly as before — this spec only adds a shared tab bar above each page, it does not touch their data loading or business logic.
- All new UI copy is in Spanish, matching the rest of the app.
- Live Playwright E2E verification against the two real accounts is required before merging, per this project's established practice (static review/tests/build/lint have repeatedly missed real bugs that live E2E caught).

---

## 1. Navigation: merge Retos + Objetivos, add Calendario

**File:** `us/src/components/BottomNav.tsx`

Change `ITEMS` from the current 5 entries to:

```ts
const ITEMS = [
  { href: '/inicio', label: 'Inicio', icon: '🏠' },
  { href: '/viajes', label: 'Viajes', icon: '✈️' },
  { href: '/tablon', label: 'Tablón', icon: '📌' },
  { href: '/retos', label: 'Retos y objetivos', icon: '🏆' },
  { href: '/calendario', label: 'Calendario', icon: '📅' },
]
```

`/objetivos` keeps existing as a real route (direct links / bookmarks still work) — it's just no longer in the bottom nav directly; it's reachable via the tab bar described next.

**New shared component:** `us/src/components/RetosObjetivosTabs.tsx` — a small tab bar (visually matching the Tablón's `role="tablist"` pattern) with two links:

```tsx
'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

export default function RetosObjetivosTabs() {
  const pathname = usePathname()
  const tabs = [
    { href: '/retos', label: 'Retos' },
    { href: '/objetivos', label: 'Objetivos' },
  ]
  return (
    <div role="tablist" className="flex border-b border-gray-200">
      {tabs.map((t) => {
        const active = pathname.startsWith(t.href)
        return (
          <Link
            key={t.href}
            href={t.href}
            role="tab"
            aria-selected={active}
            className={`flex-1 py-2 text-center text-sm font-semibold ${
              active ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-500'
            }`}
          >
            {t.label}
          </Link>
        )
      })}
    </div>
  )
}
```

Rendered at the top of both `us/src/app/(app)/retos/page.tsx` and `us/src/app/(app)/objetivos/page.tsx`, directly below each page's existing `<h1>`, above the rest of their existing content. No other change to either page's logic, data loading, or tests.

**Test coverage:** update `BottomNav.test.tsx` (5 items, correct hrefs/labels, Calendario present, no separate Retos/Objetivos entries) and add a small `RetosObjetivosTabs.test.tsx` (renders two tabs, marks the current route active).

---

## 2. Data model

**New migration file:** `us/supabase/migrations/0027_calendario.sql`

```sql
create table calendar_plans (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references spaces(id) on delete cascade,
  date date not null,
  title text not null check (char_length(trim(title)) > 0),
  time time,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index calendar_plans_space_date_idx on calendar_plans(space_id, date);

alter table calendar_plans enable row level security;

create policy calendar_plans_select on calendar_plans
  for select using (is_space_member(space_id));
create policy calendar_plans_insert on calendar_plans
  for insert with check (is_space_member(space_id) and created_by = auth.uid());
create policy calendar_plans_update on calendar_plans
  for update using (is_space_member(space_id));
create policy calendar_plans_delete on calendar_plans
  for delete using (is_space_member(space_id));

create table calendar_day_photos (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references spaces(id) on delete cascade,
  date date not null,
  storage_path text not null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (space_id, date)
);

alter table calendar_day_photos enable row level security;

create policy calendar_day_photos_select on calendar_day_photos
  for select using (is_space_member(space_id));
create policy calendar_day_photos_insert on calendar_day_photos
  for insert with check (is_space_member(space_id) and uploaded_by = auth.uid());
create policy calendar_day_photos_update on calendar_day_photos
  for update using (is_space_member(space_id));
create policy calendar_day_photos_delete on calendar_day_photos
  for delete using (is_space_member(space_id));

insert into storage.buckets (id, name, public)
values ('calendar-photos', 'calendar-photos', false)
on conflict (id) do nothing;

create policy "space members can read calendar photos"
  on storage.objects for select
  using (
    bucket_id = 'calendar-photos'
    and is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can upload calendar photos"
  on storage.objects for insert
  with check (
    bucket_id = 'calendar-photos'
    and is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can replace calendar photos"
  on storage.objects for update
  using (
    bucket_id = 'calendar-photos'
    and is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can delete calendar photos"
  on storage.objects for delete
  using (
    bucket_id = 'calendar-photos'
    and is_space_member((storage.foldername(name))[1]::uuid)
  );
```

Follows the exact established convention from `0009_viajes_storage.sql` / `0022_profile_avatar.sql`: folder-keyed `storage.objects` policies gated on `is_space_member`, an `update` policy included (unlike `visit-photos`) because this bucket uses upsert-in-place at a fixed path, same reason `avatars` has one.

Note: `is_space_member(uuid)` already exists (used by Tablón and other modules) and already has its EXECUTE grants locked down correctly per migrations `0024`/`0025` — no new grant work needed here since no new function is introduced.

**Storage:** new private bucket `calendar-photos` (following the project's existing one-bucket-per-feature convention: `avatars`, `visit-photos`), storing each day's photo at a fixed path `{space_id}/{date}` (not keyed by a random id, since there's at most one live photo per day — a new upload uploads with `{upsert: true}` to that same path, so no separate delete-then-reupload step is needed). Access goes through `createSignedUrl`, same pattern as `VisitPhotos.tsx` / `Avatar.tsx`.

**Client-side types**, in a new `us/src/lib/calendario/plans.ts`:

```ts
export type CalendarPlan = {
  id: string
  space_id: string
  date: string // 'YYYY-MM-DD'
  title: string
  time: string | null // 'HH:MM:SS' or null
  created_by: string
  created_at: string
}

export type CalendarDayPhoto = {
  id: string
  space_id: string
  date: string
  storage_path: string
  uploaded_by: string
  created_at: string
}
```

Plus pure helper functions (unit-tested, following the project's established pattern of keeping business logic as plain functions separate from the page component — see `us/src/lib/tablon/posts.ts` and `us/src/lib/retos/points.ts` for the convention):
- `plansForDate(plans: CalendarPlan[], date: string): CalendarPlan[]` — filtered and sorted by `time` ascending (nulls last), matches a given `'YYYY-MM-DD'`.
- `daysWithPlans(plans: CalendarPlan[]): Set<string>` — distinct dates that have at least one plan, for the dot markers on the grid.
- `photoForDate(photos: CalendarDayPhoto[], date: string): CalendarDayPhoto | null`.
- `formatTime(time: string | null): string | null` — `'21:00:00'` → `'21:00'`, or `null` through.

---

## 3. UI

**New route:** `us/src/app/(app)/calendario/page.tsx`

- Header: `<h1>Calendario</h1>` (with the same `pr-16` collision guard used by Viajes/Inicio/Tablón for the floating `ProfileButton`).
- Month grid for the currently-viewed month (state: `viewedMonth`, a `'YYYY-MM'` string, defaulting to the current month if it falls in 2027, otherwise January 2027). Prev/next month arrows disabled (not just hidden — so there's no dead click) when at January 2027 / December 2027 respectively.
- Standard Monday-first week grid, in Spanish day-initial headers (L M X J V S D), leading/trailing days from adjacent months shown dimmed and non-interactive (consistent with how most calendar UIs avoid an awkward ragged first/last row).
- Each day cell: the day number; a small dot if `daysWithPlans` includes that date; a tiny photo thumbnail (signed URL, lazily fetched the same batched way `VisitPhotos` does) if `photoForDate` returns one for that date. Today's cell gets a highlighted ring, matching the visual language already used for highlighted items elsewhere (e.g. the Viajes pin-to-card highlight).
- Tapping a day cell opens a day-detail panel (same "slide up / inline section" treatment as the Tablón composer, no need for a separate route — keeps state simple and keeps the grid mounted underneath).

**Day-detail panel contents:**
- Date heading (e.g. "miércoles 24 de marzo").
- List of that day's plans, each row showing `time` (if set, formatted `HH:MM`) + `title`, with edit and delete controls available to **any** space member (per the earlier decision — no author-only gating, unlike Tablón). Edit opens the same add-plan form pre-filled.
- "+ Añadir plan" button opening a small form: title (required) + an optional time input.
- Photo section: if a photo exists for the day, show it (tap to view full-size, reusing the lightbox pattern already built for `VisitPhotos.tsx` — open a full-screen overlay, closeable by backdrop click or Escape); a "Cambiar foto" button to replace it. If none exists, a "+ Añadir foto" button. Upload goes through the same `upsert`-style flow as the avatar/visit-photo uploaders (file input → upload to the day's fixed Storage path → upsert the `calendar_day_photos` row → fetch a fresh signed URL).

**Data loading:** one `load()` effect per month view (or load the whole year up front — given a 2-person space, 2027's full plan/photo volume will be small, so loading the entire year once on mount and filtering client-side by month is simpler and avoids a re-fetch on every month navigation; follow whichever the implementer finds cleaner, but prefer loading everything once, consistent with how Inicio already loads generously and filters in memory).

---

## 4. What's explicitly deferred (not part of this spec)

- The WhatsApp Business API integration (random-time photo request + receiving the reply). To be designed separately once the user confirms Meta Business Manager / WhatsApp Business API setup status and a message template is either already approved or in progress.
- Cross-year navigation (2026, 2028, ...). Easy to add later; the schema already supports it since `date` is a real Postgres `date`, not year-scoped.
- Linking calendar plans to other modules (e.g. a plan that references a Viajes visit or a Retos challenge). Not requested; would be pure speculative scope.

---

## 5. Testing

- Unit tests (Vitest) for every pure helper in `us/src/lib/calendario/plans.ts` (mirroring the style of `us/src/lib/tablon/posts.test.ts`): date filtering/sorting, dot-marker set construction, photo lookup, time formatting including the `null` case.
- Unit tests for `RetosObjetivosTabs.tsx` and the updated `BottomNav.test.tsx`.
- Full `npm test`, `npm run build`, `npx eslint .` must pass clean, as with every prior module.
- Live Playwright E2E against the two real accounts before merging: verify the 5-item nav (Calendario present, Retos+Objetivos merged, no stray 6th item), the Retos/Objetivos tab bar switches correctly without breaking either page, adding/editing/deleting a plan on a day, uploading and replacing a day's photo, and that month navigation stops at the Jan/Dec 2027 boundaries. Clean up all test data created during verification (plans and the uploaded test photo/Storage object).
