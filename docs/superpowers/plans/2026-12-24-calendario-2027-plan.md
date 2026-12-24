# Calendario 2027 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a shared day-by-day calendar for 2027 (monthly grid, plans per day, one photo per day) and fold Retos+Objetivos into a single bottom-nav slot to free up room for it.

**Architecture:** Two new tables (`calendar_plans`, `calendar_day_photos`) with plain member-level RLS — no SECURITY DEFINER functions, since any space member may edit/delete any plan or photo (this is a shared agenda, not individually-owned content like Tablón). The day-photo flow reuses the existing private-bucket + signed-URL pattern (`avatars`, `visit-photos`). A new `/calendario` route renders the grid; a day-detail panel below it handles plans and the photo slot.

**Tech Stack:** Next.js App Router + TypeScript + Tailwind, Supabase (Postgres + RLS + Storage), Vitest, Playwright for live E2E. Repo root `C:\Users\34669\Desktop\Git\us`; the Next.js app lives in the `us/` subfolder, so all paths below are relative to `C:\Users\34669\Desktop\Git\us\us` unless stated otherwise.

## Global Constraints

- Year scope is **2027 only**. Month navigation must not go before `2027-01` or after `2027-12`.
- The WhatsApp photo-request bot is **out of scope** for this plan — `calendar_day_photos` must already hold everything that integration will eventually need (one photo slot per space+date); do not add anything bot-specific now.
- No SECURITY DEFINER function is planned. If a task discovers one is actually needed, it must revoke EXECUTE from both `anon` and `public`, then grant only to `authenticated` (lesson from `0024`/`0025`/`0026`).
- Bottom nav must have exactly 5 items after Task 1: Inicio, Viajes, Tablón, Retos y objetivos (🏆, `/retos`), Calendario (📅, `/calendario`).
- Retos' and Objetivos' own data loading/business logic must not change — Task 1 only adds a shared tab bar above each page.
- All new UI copy is in Spanish.
- This project has no component-level unit tests for anything that talks to Supabase (`PostForm.tsx`, `VisitPhotos.tsx`, `Avatar.tsx`, `ProfileButton.tsx` have none) — only plain/pure helper functions and pure nav components (`BottomNav.tsx`) get unit tests. Follow that convention: Tasks 1 and 3 have real TDD cycles; Tasks 4 and 5 are verified by build/lint plus the live E2E pass at the end, not by fabricated component tests.
- Every task ends with `npm test`, `npm run build`, and `npx eslint .` passing clean.
- Live Playwright E2E against the two real accounts is required before merging the whole branch (done by the controller after all tasks complete, per this project's established practice — not a per-task step).

---

### Task 1: Merge Retos+Objetivos nav, add Calendario

**Files:**
- Modify: `src/components/BottomNav.tsx`
- Modify: `src/components/BottomNav.test.tsx`
- Create: `src/components/RetosObjetivosTabs.tsx`
- Create: `src/components/RetosObjetivosTabs.test.tsx`
- Modify: `src/app/(app)/retos/page.tsx` (around line 166-168)
- Modify: `src/app/(app)/objetivos/page.tsx` (around line 213-215)

**Interfaces:**
- Produces: `RetosObjetivosTabs` — a default-exported React component, no props, rendered with `<RetosObjetivosTabs />`.
- No other task depends on this one.

- [ ] **Step 1: Write the failing tests**

Replace `src/components/BottomNav.test.tsx` with:

```tsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import BottomNav from './BottomNav'

vi.mock('next/navigation', () => ({
  usePathname: () => '/viajes',
}))

describe('BottomNav', () => {
  it('marks the current section as active', () => {
    render(<BottomNav />)
    expect(screen.getByRole('link', { name: /viajes/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /inicio/i })).not.toHaveAttribute('aria-current')
  })

  it('renders five sections, with Retos and Objetivos merged into one', () => {
    render(<BottomNav />)
    ;['Inicio', 'Viajes', 'Tablón', 'Retos y objetivos', 'Calendario'].forEach((label) => {
      expect(screen.getByRole('link', { name: new RegExp(label, 'i') })).toBeInTheDocument()
    })
    expect(screen.getAllByRole('link')).toHaveLength(5)
  })

  it('does not list Perfil (it lives in the top-right avatar)', () => {
    render(<BottomNav />)
    expect(screen.queryByRole('link', { name: /perfil/i })).not.toBeInTheDocument()
  })
})
```

Create `src/components/RetosObjetivosTabs.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import RetosObjetivosTabs from './RetosObjetivosTabs'

vi.mock('next/navigation', () => ({
  usePathname: () => '/retos',
}))

describe('RetosObjetivosTabs', () => {
  it('renders both tabs and marks the current route selected', () => {
    render(<RetosObjetivosTabs />)
    expect(screen.getByRole('tab', { name: 'Retos' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Objetivos' })).toHaveAttribute('aria-selected', 'false')
  })
})
```

- [ ] **Step 2: Run tests, confirm they fail**

Run: `npm test -- --run`
Expected: `BottomNav.test.tsx` fails (current nav still has separate "Retos" and "Objetivos" entries and no "Calendario" entry, so the "renders five sections, with Retos and Objetivos merged into one" assertion fails). `RetosObjetivosTabs.test.tsx` fails with a module-not-found error (the component doesn't exist yet).

- [ ] **Step 3: Implement**

Replace the `ITEMS` array in `src/components/BottomNav.tsx`:

```ts
const ITEMS = [
  { href: '/inicio', label: 'Inicio', icon: '🏠' },
  { href: '/viajes', label: 'Viajes', icon: '✈️' },
  { href: '/tablon', label: 'Tablón', icon: '📌' },
  { href: '/retos', label: 'Retos y objetivos', icon: '🏆' },
  { href: '/calendario', label: 'Calendario', icon: '📅' },
]
```

(Leave the rest of `BottomNav.tsx` — the component body that maps over `ITEMS` — untouched.)

Create `src/components/RetosObjetivosTabs.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/retos', label: 'Retos' },
  { href: '/objetivos', label: 'Objetivos' },
]

export default function RetosObjetivosTabs() {
  const pathname = usePathname()

  return (
    <div role="tablist" className="flex border-b border-gray-200">
      {TABS.map((t) => {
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

In `src/app/(app)/retos/page.tsx`, add the import near the other imports:

```ts
import RetosObjetivosTabs from '@/components/RetosObjetivosTabs'
```

and change the existing header line:

```tsx
      <h1 className="p-3 pb-0 text-2xl font-bold">Retos</h1>
```

to:

```tsx
      <h1 className="p-3 pb-0 pr-16 text-2xl font-bold">Retos</h1>
      <RetosObjetivosTabs />
```

(The `pr-16` matches the collision guard already used on Tablón/Viajes/Inicio so the heading doesn't sit under the floating `ProfileButton`; Retos and Objetivos never got that fix before, so add it now while touching this line.)

In `src/app/(app)/objetivos/page.tsx`, add the same import:

```ts
import RetosObjetivosTabs from '@/components/RetosObjetivosTabs'
```

and change:

```tsx
      <h1 className="p-3 pb-0 text-2xl font-bold">Objetivos</h1>
```

to:

```tsx
      <h1 className="p-3 pb-0 pr-16 text-2xl font-bold">Objetivos</h1>
      <RetosObjetivosTabs />
```

- [ ] **Step 4: Run tests, confirm they pass**

Run: `npm test -- --run`
Expected: all tests pass, including the two files touched in Step 1.

Run: `npm run build && npx eslint .`
Expected: clean build, no lint errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/BottomNav.tsx src/components/BottomNav.test.tsx src/components/RetosObjetivosTabs.tsx src/components/RetosObjetivosTabs.test.tsx "src/app/(app)/retos/page.tsx" "src/app/(app)/objetivos/page.tsx"
git commit -m "feat: merge Retos+Objetivos into one nav slot, add Calendario slot"
```

---

### Task 2: Calendario database schema

**Files:**
- Create: `supabase/migrations/0027_calendario.sql`

**Interfaces:**
- Produces: tables `public.calendar_plans` (`id, space_id, date, title, time, created_by, created_at`) and `public.calendar_day_photos` (`id, space_id, date, storage_path, uploaded_by, created_at`, unique on `(space_id, date)`), both RLS-enabled with select/insert/update/delete policies gated only on `public.is_space_member(space_id)` (insert policies additionally require the actor to be the one setting `created_by`/`uploaded_by`). Also produces the private Storage bucket `calendar-photos` with matching folder-keyed policies. Tasks 4 and 5 read/write these tables and this bucket directly from the client (no RPCs).
- Consumes: `public.is_space_member(uuid)` (already exists, already has correct `anon`/`public` EXECUTE revokes per `0024`/`0025` — nothing to change there).

This task assumes the working worktree is already `supabase link --project-ref adympqcsvtmfuqlswkqa`'d (per this project's per-feature-worktree setup convention) — if not, run that first.

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/0027_calendario.sql`:

```sql
-- supabase/migrations/0027_calendario.sql
--
-- Calendario 2027: a shared day-by-day calendar. calendar_plans holds
-- free-text plans for a date (title + optional time), editable/deletable
-- by any space member (unlike Tablón's author-only posts — this is meant
-- to work like a shared agenda, not individually-owned content), so plain
-- RLS policies are enough; no SECURITY DEFINER functions needed.
--
-- calendar_day_photos holds at most one photo per space+date (unique
-- constraint), uploaded to a fixed Storage path so a replacement upload
-- overwrites in place via upsert instead of accumulating orphaned files
-- (same reasoning as the avatars bucket in 0022_profile_avatar.sql). This
-- table is also where the future WhatsApp-bot photo-of-the-day
-- integration will write to — no schema change needed for that later.

create table public.calendar_plans (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  date date not null,
  title text not null check (char_length(btrim(title)) > 0),
  time time,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index calendar_plans_space_date_idx on public.calendar_plans (space_id, date);

alter table public.calendar_plans enable row level security;

create policy "space members can read calendar plans"
  on public.calendar_plans for select
  using (public.is_space_member(space_id));

create policy "space members can add calendar plans"
  on public.calendar_plans for insert
  with check (public.is_space_member(space_id) and created_by = auth.uid());

create policy "space members can edit any calendar plan"
  on public.calendar_plans for update
  using (public.is_space_member(space_id));

create policy "space members can delete any calendar plan"
  on public.calendar_plans for delete
  using (public.is_space_member(space_id));

create table public.calendar_day_photos (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  date date not null,
  storage_path text not null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (space_id, date)
);

alter table public.calendar_day_photos enable row level security;

create policy "space members can read calendar day photos"
  on public.calendar_day_photos for select
  using (public.is_space_member(space_id));

create policy "space members can add calendar day photos"
  on public.calendar_day_photos for insert
  with check (public.is_space_member(space_id) and uploaded_by = auth.uid());

create policy "space members can replace calendar day photos"
  on public.calendar_day_photos for update
  using (public.is_space_member(space_id));

create policy "space members can delete calendar day photos"
  on public.calendar_day_photos for delete
  using (public.is_space_member(space_id));

insert into storage.buckets (id, name, public)
values ('calendar-photos', 'calendar-photos', false)
on conflict (id) do nothing;

create policy "space members can read calendar photos"
  on storage.objects for select
  using (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can upload calendar photos"
  on storage.objects for insert
  with check (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can replace calendar photos"
  on storage.objects for update
  using (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can delete calendar photos"
  on storage.objects for delete
  using (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );
```

- [ ] **Step 2: Apply the migration and verify it live**

Run: `supabase db push`
Expected: reports `0027_calendario.sql` applied, no errors.

Run: `supabase db query --linked "select table_name from information_schema.tables where table_name in ('calendar_plans','calendar_day_photos') order by table_name;"`
Expected: both table names listed.

Run: `supabase db query --linked "select tablename, policyname from pg_policies where tablename in ('calendar_plans','calendar_day_photos') order by tablename, policyname;"`
Expected: 4 policies per table (select/insert/update/delete), 8 rows total.

Run: `supabase db query --linked "select id from storage.buckets where id = 'calendar-photos';"`
Expected: one row, `calendar-photos`.

Run: `supabase db query --linked "select policyname from pg_policies where tablename = 'objects' and policyname like '%calendar photos%';"`
Expected: 4 rows (read/upload/replace/delete).

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/0027_calendario.sql
git commit -m "feat: add calendar_plans and calendar_day_photos schema"
```

---

### Task 3: Pure calendar helpers

**Files:**
- Create: `src/lib/calendario/plans.ts`
- Test: `src/lib/calendario/plans.test.ts`

**Interfaces:**
- Produces (consumed by Tasks 4 and 5):
  - `type CalendarPlan = { id: string; space_id: string; date: string; title: string; time: string | null; created_by: string; created_at: string }`
  - `type CalendarDayPhoto = { id: string; space_id: string; date: string; storage_path: string; uploaded_by: string; created_at: string }`
  - `type GridDay = { date: string; inMonth: boolean }`
  - `const MIN_MONTH = '2027-01'`, `const MAX_MONTH = '2027-12'`
  - `plansForDate(plans: CalendarPlan[], date: string): CalendarPlan[]`
  - `daysWithPlans(plans: CalendarPlan[]): Set<string>`
  - `photoForDate(photos: CalendarDayPhoto[], date: string): CalendarDayPhoto | null`
  - `formatTime(time: string | null): string | null`
  - `monthGridDays(month: string): GridDay[]`
  - `shiftMonth(month: string, delta: number): string`
  - `defaultMonth(now?: Date): string`

- [ ] **Step 1: Write the failing tests**

Create `src/lib/calendario/plans.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  plansForDate,
  daysWithPlans,
  photoForDate,
  formatTime,
  monthGridDays,
  shiftMonth,
  defaultMonth,
  MIN_MONTH,
  MAX_MONTH,
  type CalendarPlan,
  type CalendarDayPhoto,
} from './plans'

function plan(over: Partial<CalendarPlan>): CalendarPlan {
  return {
    id: 'p',
    space_id: 's',
    date: '2027-03-24',
    title: 'Plan',
    time: null,
    created_by: 'u',
    created_at: '2027-03-01T00:00:00Z',
    ...over,
  }
}

function photo(over: Partial<CalendarDayPhoto>): CalendarDayPhoto {
  return {
    id: 'ph',
    space_id: 's',
    date: '2027-03-24',
    storage_path: 's/2027-03-24',
    uploaded_by: 'u',
    created_at: '2027-03-01T00:00:00Z',
    ...over,
  }
}

describe('plansForDate', () => {
  it('returns only plans matching the date, sorted by time ascending with null times last', () => {
    const a = plan({ id: 'a', date: '2027-03-24', time: '18:00:00' })
    const b = plan({ id: 'b', date: '2027-03-24', time: '09:30:00' })
    const c = plan({ id: 'c', date: '2027-03-24', time: null })
    const other = plan({ id: 'd', date: '2027-03-25' })
    expect(plansForDate([a, b, c, other], '2027-03-24').map((p) => p.id)).toEqual(['b', 'a', 'c'])
  })
})

describe('daysWithPlans', () => {
  it('returns the distinct set of dates that have at least one plan', () => {
    const a = plan({ id: 'a', date: '2027-03-24' })
    const b = plan({ id: 'b', date: '2027-03-24' })
    const c = plan({ id: 'c', date: '2027-03-25' })
    expect(daysWithPlans([a, b, c])).toEqual(new Set(['2027-03-24', '2027-03-25']))
  })
})

describe('photoForDate', () => {
  it('finds the photo for a given date', () => {
    const p = photo({ date: '2027-03-24' })
    expect(photoForDate([p], '2027-03-24')).toBe(p)
  })

  it('returns null when there is no photo for that date', () => {
    expect(photoForDate([photo({ date: '2027-03-24' })], '2027-03-25')).toBeNull()
  })
})

describe('formatTime', () => {
  it('trims seconds from a time string', () => {
    expect(formatTime('21:00:00')).toBe('21:00')
  })

  it('passes null through', () => {
    expect(formatTime(null)).toBeNull()
  })
})

describe('monthGridDays', () => {
  it('builds a Monday-first grid covering the full month in complete weeks', () => {
    // March 2027 starts on a Monday (verified: Jan 1 2027 is a Friday, and
    // Jan (31) + Feb (28, not a leap year) = 59 days later, 59 mod 7 = 3,
    // Friday + 3 = Monday) and has 31 days, so the grid pads to 35 cells.
    const cells = monthGridDays('2027-03')
    expect(cells.length % 7).toBe(0)
    expect(cells[0].date).toBe('2027-03-01')
    expect(cells[0].inMonth).toBe(true)
    expect(cells.some((c) => c.date === '2027-03-31' && c.inMonth)).toBe(true)
  })

  it('includes dimmed leading days from the previous month when the 1st is not a Monday', () => {
    // Jan 1 2027 is a Friday, so the grid must lead with Mon-Thu from
    // the last week of December 2026.
    const cells = monthGridDays('2027-01')
    expect(cells[0].date).toBe('2026-12-28')
    expect(cells[0].inMonth).toBe(false)
    expect(cells.find((c) => c.date === '2027-01-01')?.inMonth).toBe(true)
  })
})

describe('shiftMonth', () => {
  it('moves forward and backward across year boundaries', () => {
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    expect(shiftMonth('2027-12', 1)).toBe('2028-01')
    expect(shiftMonth('2027-06', 1)).toBe('2027-07')
  })
})

describe('defaultMonth', () => {
  it('returns the current month when it falls within 2027', () => {
    expect(defaultMonth(new Date('2027-05-10T00:00:00Z'))).toBe('2027-05')
  })

  it('falls back to January 2027 outside that year', () => {
    expect(defaultMonth(new Date('2026-12-24T00:00:00Z'))).toBe(MIN_MONTH)
    expect(defaultMonth(new Date('2028-01-01T00:00:00Z'))).toBe(MIN_MONTH)
  })
})
```

- [ ] **Step 2: Run tests, confirm they fail**

Run: `npm test -- --run src/lib/calendario/plans.test.ts`
Expected: FAIL — `./plans` doesn't exist yet.

- [ ] **Step 3: Write the implementation**

Create `src/lib/calendario/plans.ts`:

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

export type GridDay = { date: string; inMonth: boolean }

export const MIN_MONTH = '2027-01'
export const MAX_MONTH = '2027-12'

/** Plans for a given date, sorted by time ascending (null times last). */
export function plansForDate(plans: CalendarPlan[], date: string): CalendarPlan[] {
  const forDate = plans.filter((p) => p.date === date)
  return [...forDate].sort((a, b) => {
    if (a.time === null && b.time === null) return 0
    if (a.time === null) return 1
    if (b.time === null) return -1
    return a.time.localeCompare(b.time)
  })
}

/** Distinct dates that have at least one plan, for the grid's dot markers. */
export function daysWithPlans(plans: CalendarPlan[]): Set<string> {
  return new Set(plans.map((p) => p.date))
}

export function photoForDate(photos: CalendarDayPhoto[], date: string): CalendarDayPhoto | null {
  return photos.find((p) => p.date === date) ?? null
}

/** '21:00:00' -> '21:00', null -> null. */
export function formatTime(time: string | null): string | null {
  return time === null ? null : time.slice(0, 5)
}

/** Monday-first grid of a month, padded with adjacent-month days to fill complete weeks. */
export function monthGridDays(month: string): GridDay[] {
  const [year, mon] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, mon - 1, 1))
  const firstWeekday = (first.getUTCDay() + 6) % 7 // Monday=0 ... Sunday=6
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7

  const start = new Date(first)
  start.setUTCDate(start.getUTCDate() - firstWeekday)

  const cells: GridDay[] = []
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(start)
    d.setUTCDate(start.getUTCDate() + i)
    cells.push({ date: d.toISOString().slice(0, 10), inMonth: d.getUTCMonth() === mon - 1 })
  }
  return cells
}

/** Shifts a 'YYYY-MM' month string by `delta` months (can cross year boundaries). */
export function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split('-').map(Number)
  const d = new Date(Date.UTC(year, mon - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** The current month as 'YYYY-MM' if it falls within 2027, otherwise MIN_MONTH. */
export function defaultMonth(now: Date = new Date()): string {
  const candidate = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
  return candidate >= MIN_MONTH && candidate <= MAX_MONTH ? candidate : MIN_MONTH
}
```

- [ ] **Step 4: Run tests, confirm they pass**

Run: `npm test -- --run src/lib/calendario/plans.test.ts`
Expected: all pass.

Run: `npm run build && npx eslint .`
Expected: clean.

- [ ] **Step 5: Commit**

```bash
git add src/lib/calendario/plans.ts src/lib/calendario/plans.test.ts
git commit -m "feat: add pure calendar date/grid helpers"
```

---

### Task 4: Calendario page — month grid + day plans

**Files:**
- Create: `src/app/(app)/calendario/page.tsx`
- Create: `src/app/(app)/calendario/CalendarGrid.tsx`
- Create: `src/app/(app)/calendario/DayPanel.tsx`

**Interfaces:**
- Consumes from Task 3: `CalendarPlan`, `CalendarDayPhoto`, `MIN_MONTH`, `MAX_MONTH`, `daysWithPlans`, `monthGridDays`, `shiftMonth`, `defaultMonth`, `plansForDate`, `formatTime`.
- Consumes from Task 2: tables `calendar_plans`, `calendar_day_photos` (direct `supabase.from(...)` calls, no RPC).
- Produces (consumed by Task 5):
  - `CalendarGrid` props: `{ viewedMonth: string; onMonthChange: (month: string) => void; plans: CalendarPlan[]; photos: CalendarDayPhoto[]; selectedDate: string | null; onSelectDate: (date: string) => void }`.
  - `DayPanel` props (Task 5 adds two more to this list — see Task 5): `{ spaceId: string; date: string; currentUserId: string; plans: CalendarPlan[]; onPlansChanged: () => void; onClose: () => void }`.
  - `CalendarioPage` holds `plans: CalendarPlan[]`, `photos: CalendarDayPhoto[]`, `currentUserId: string | null` in state, reloaded via a `load()` function Task 5 will also call after a photo change.

No unit tests for these three files (Supabase-wired UI, matching this project's `PostForm.tsx`/`VisitPhotos.tsx` precedent of relying on build/lint + live E2E rather than fabricated component tests).

- [ ] **Step 1: Write `CalendarGrid.tsx`**

Create `src/app/(app)/calendario/CalendarGrid.tsx`:

```tsx
'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  MAX_MONTH,
  MIN_MONTH,
  daysWithPlans,
  monthGridDays,
  shiftMonth,
  type CalendarDayPhoto,
  type CalendarPlan,
} from '@/lib/calendario/plans'

const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

function todayUTCString(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function CalendarGrid({
  viewedMonth,
  onMonthChange,
  plans,
  photos,
  selectedDate,
  onSelectDate,
}: {
  viewedMonth: string
  onMonthChange: (month: string) => void
  plans: CalendarPlan[]
  photos: CalendarDayPhoto[]
  selectedDate: string | null
  onSelectDate: (date: string) => void
}) {
  // Takes the raw `photos` array so its reference stays stable across
  // unrelated re-renders (same reasoning as VisitPhotos.tsx) — paths are
  // derived here via useMemo rather than requiring the caller to pre-map.
  const photoPaths = useMemo(() => photos.map((p) => p.storage_path), [photos])
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({})

  useEffect(() => {
    if (photoPaths.length === 0) {
      setThumbUrls({})
      return
    }
    let cancelled = false
    const supabase = createClient()
    supabase.storage
      .from('calendar-photos')
      .createSignedUrls(photoPaths, 3600)
      .then(({ data }) => {
        if (cancelled || !data) return
        const map: Record<string, string> = {}
        photos.forEach((photo, index) => {
          const url = data[index]?.signedUrl
          if (url) map[photo.date] = url
        })
        setThumbUrls(map)
      })
    return () => {
      cancelled = true
    }
  }, [photoPaths, photos])

  const markedDays = daysWithPlans(plans)
  const cells = monthGridDays(viewedMonth)
  const today = todayUTCString()
  const [year, month] = viewedMonth.split('-').map(Number)
  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('es-ES', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

  return (
    <div>
      <div className="flex items-center justify-between px-3 py-2">
        <button
          type="button"
          onClick={() => onMonthChange(shiftMonth(viewedMonth, -1))}
          disabled={viewedMonth <= MIN_MONTH}
          aria-label="Mes anterior"
          className="px-2 text-lg disabled:opacity-30"
        >
          ‹
        </button>
        <h2 className="text-sm font-semibold capitalize">{monthLabel}</h2>
        <button
          type="button"
          onClick={() => onMonthChange(shiftMonth(viewedMonth, 1))}
          disabled={viewedMonth >= MAX_MONTH}
          aria-label="Mes siguiente"
          className="px-2 text-lg disabled:opacity-30"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 px-3 text-center text-xs text-gray-500">
        {WEEKDAY_LABELS.map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 p-3 pt-1">
        {cells.map((cell) => {
          const dayNum = Number(cell.date.slice(8, 10))
          const hasPlan = markedDays.has(cell.date)
          const thumbUrl = thumbUrls[cell.date]
          const isToday = cell.date === today
          const isSelected = cell.date === selectedDate

          return (
            <button
              key={cell.date}
              type="button"
              disabled={!cell.inMonth}
              onClick={() => onSelectDate(cell.date)}
              className={`relative aspect-square overflow-hidden rounded-lg text-xs ${
                !cell.inMonth ? 'text-gray-300' : 'text-gray-900'
              } ${isToday ? 'ring-2 ring-blue-500' : ''} ${isSelected ? 'bg-blue-100' : ''}`}
            >
              {thumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
                <img
                  src={thumbUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover opacity-60"
                />
              )}
              <span className="relative z-10 flex h-full w-full flex-col items-center justify-center">
                {dayNum}
                {hasPlan && <span className="mt-0.5 h-1 w-1 rounded-full bg-blue-600" />}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Write `DayPanel.tsx`**

Create `src/app/(app)/calendario/DayPanel.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { plansForDate, formatTime, type CalendarPlan } from '@/lib/calendario/plans'

function PlanForm({
  initialTitle = '',
  initialTime = '',
  busy,
  onSubmit,
  onCancel,
}: {
  initialTitle?: string
  initialTime?: string
  busy: boolean
  onSubmit: (title: string, time: string | null) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initialTitle)
  const [time, setTime] = useState(initialTime)
  const valid = title.trim().length > 0

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit(title.trim(), time === '' ? null : time)
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
      <label htmlFor="plan-title" className="sr-only">
        Título
      </label>
      <input
        id="plan-title"
        value={title}
        maxLength={80}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="¿Qué plan es?"
        className="rounded border bg-white px-2 py-1.5 text-sm"
      />
      <label htmlFor="plan-time" className="sr-only">
        Hora (opcional)
      </label>
      <input
        id="plan-time"
        type="time"
        value={time}
        onChange={(e) => setTime(e.target.value)}
        className="rounded border bg-white px-2 py-1.5 text-sm"
      />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!valid || busy}
          className="rounded bg-blue-600 px-3 py-1.5 text-xs text-white disabled:opacity-50"
        >
          {busy ? 'Guardando...' : 'Guardar'}
        </button>
        <button type="button" onClick={onCancel} className="rounded border px-3 py-1.5 text-xs">
          Cancelar
        </button>
      </div>
    </form>
  )
}

export default function DayPanel({
  spaceId,
  date,
  currentUserId,
  plans,
  onPlansChanged,
  onClose,
}: {
  spaceId: string
  date: string
  currentUserId: string
  plans: CalendarPlan[]
  onPlansChanged: () => void
  onClose: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const dayPlans = plansForDate(plans, date)
  const heading = new Date(`${date}T00:00:00Z`).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })

  async function handleAdd(title: string, time: string | null) {
    setBusy(true)
    const supabase = createClient()
    await supabase.from('calendar_plans').insert({
      space_id: spaceId,
      date,
      title,
      time,
      created_by: currentUserId,
    })
    setBusy(false)
    setAdding(false)
    onPlansChanged()
  }

  async function handleEdit(id: string, title: string, time: string | null) {
    setBusy(true)
    const supabase = createClient()
    await supabase.from('calendar_plans').update({ title, time }).eq('id', id)
    setBusy(false)
    setEditingId(null)
    onPlansChanged()
  }

  async function handleDelete(id: string) {
    if (!window.confirm('¿Eliminar este plan?')) return
    const supabase = createClient()
    await supabase.from('calendar_plans').delete().eq('id', id)
    onPlansChanged()
  }

  return (
    <section className="rounded-xl bg-white p-3 shadow">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold capitalize">{heading}</h2>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="text-sm text-gray-500">
          ✕
        </button>
      </div>

      <ul className="mt-2 flex flex-col gap-2">
        {dayPlans.map((p) =>
          editingId === p.id ? (
            <PlanForm
              key={p.id}
              initialTitle={p.title}
              initialTime={formatTime(p.time) ?? ''}
              busy={busy}
              onSubmit={(title, time) => handleEdit(p.id, title, time)}
              onCancel={() => setEditingId(null)}
            />
          ) : (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-gray-100 p-2 text-sm">
              <span>
                {formatTime(p.time) && <b className="mr-1">{formatTime(p.time)}</b>}
                {p.title}
              </span>
              <span className="flex shrink-0 gap-2 text-xs">
                <button type="button" onClick={() => setEditingId(p.id)} className="text-blue-600 underline">
                  Editar
                </button>
                <button type="button" onClick={() => handleDelete(p.id)} className="text-gray-500 underline">
                  Eliminar
                </button>
              </span>
            </li>
          )
        )}
      </ul>

      {dayPlans.length === 0 && !adding && <p className="mt-2 text-sm text-gray-500">Sin planes todavía.</p>}

      {adding ? (
        <div className="mt-2">
          <PlanForm busy={busy} onSubmit={handleAdd} onCancel={() => setAdding(false)} />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-2 w-full rounded-lg border border-blue-600 py-2 text-sm font-semibold text-blue-600"
        >
          + Añadir plan
        </button>
      )}
    </section>
  )
}
```

- [ ] **Step 3: Write `page.tsx`**

Create `src/app/(app)/calendario/page.tsx`:

```tsx
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/client'
import { defaultMonth, type CalendarDayPhoto, type CalendarPlan } from '@/lib/calendario/plans'
import CalendarGrid from './CalendarGrid'
import DayPanel from './DayPanel'

export default function CalendarioPage() {
  const spaceId = useSpaceId()
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [plans, setPlans] = useState<CalendarPlan[]>([])
  const [photos, setPhotos] = useState<CalendarDayPhoto[]>([])
  const [loading, setLoading] = useState(true)
  const [viewedMonth, setViewedMonth] = useState<string>(() => defaultMonth())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const [{ data: plansData }, { data: photosData }] = await Promise.all([
      supabase
        .from('calendar_plans')
        .select('id, space_id, date, title, time, created_by, created_at')
        .eq('space_id', spaceId)
        .gte('date', '2027-01-01')
        .lte('date', '2027-12-31'),
      supabase
        .from('calendar_day_photos')
        .select('id, space_id, date, storage_path, uploaded_by, created_at')
        .eq('space_id', spaceId)
        .gte('date', '2027-01-01')
        .lte('date', '2027-12-31'),
    ])

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(userData.user?.id ?? null)
    setPlans((plansData as CalendarPlan[]) ?? [])
    setPhotos((photosData as CalendarDayPhoto[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  if (loading || currentUserId === null) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  return (
    <main className="pb-4">
      <h1 className="p-3 pb-0 pr-16 text-2xl font-bold">Calendario</h1>

      <CalendarGrid
        viewedMonth={viewedMonth}
        onMonthChange={setViewedMonth}
        plans={plans}
        photos={photos}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
      />

      {selectedDate && (
        <div className="px-3">
          <DayPanel
            spaceId={spaceId}
            date={selectedDate}
            currentUserId={currentUserId}
            plans={plans}
            onPlansChanged={load}
            onClose={() => setSelectedDate(null)}
          />
        </div>
      )}
    </main>
  )
}
```

- [ ] **Step 4: Verify**

Run: `npm test -- --run`
Expected: all existing tests still pass (this task adds no new test files).

Run: `npm run build && npx eslint .`
Expected: clean. (The build step also catches any TypeScript mismatch between `CalendarGrid`/`DayPanel` props and how `page.tsx` calls them.)

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/calendario/page.tsx" "src/app/(app)/calendario/CalendarGrid.tsx" "src/app/(app)/calendario/DayPanel.tsx"
git commit -m "feat: add Calendario month grid and day plans panel"
```

---

### Task 5: Day photo slot

**Files:**
- Create: `src/app/(app)/calendario/DayPhoto.tsx`
- Modify: `src/app/(app)/calendario/DayPanel.tsx` (add `photo` + `onPhotoChanged` props, render `DayPhoto`)
- Modify: `src/app/(app)/calendario/page.tsx` (pass the two new `DayPanel` props)

**Interfaces:**
- Consumes from Task 3: `CalendarDayPhoto`.
- Consumes from Task 4: `DayPanel` (modifies it), `page.tsx`'s `photos` state and `load`.
- Produces: `DayPhoto` props `{ spaceId: string; date: string; uploadedBy: string; photo: CalendarDayPhoto | null; onChanged: () => void }`.

No unit tests (same reasoning as Task 4 — Supabase-wired UI, verified by live E2E).

- [ ] **Step 1: Write `DayPhoto.tsx`**

Create `src/app/(app)/calendario/DayPhoto.tsx`:

```tsx
'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { CalendarDayPhoto } from '@/lib/calendario/plans'

export default function DayPhoto({
  spaceId,
  date,
  uploadedBy,
  photo,
  onChanged,
}: {
  spaceId: string
  date: string
  uploadedBy: string
  photo: CalendarDayPhoto | null
  onChanged: () => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const storagePath = photo?.storage_path ?? null

  useEffect(() => {
    if (!storagePath) {
      setUrl(null)
      return
    }
    let cancelled = false
    const supabase = createClient()
    supabase.storage
      .from('calendar-photos')
      .createSignedUrl(storagePath, 3600)
      .then(({ data }) => {
        if (cancelled) return
        setUrl(data?.signedUrl ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [storagePath])

  useEffect(() => {
    if (!lightboxOpen) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setLightboxOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [lightboxOpen])

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset immediately: without this, picking the same file again after a
    // failed attempt fires no change event (the input's value never
    // actually changed) — same fix as Perfil's avatar upload.
    e.target.value = ''
    if (!file) return

    setError(null)
    setUploading(true)
    const supabase = createClient()
    const path = `${spaceId}/${date}`

    const { error: uploadError } = await supabase.storage
      .from('calendar-photos')
      .upload(path, file, { upsert: true })

    if (uploadError) {
      setUploading(false)
      setError(uploadError.message)
      return
    }

    const { error: dbError } = await supabase
      .from('calendar_day_photos')
      .upsert(
        { space_id: spaceId, date, storage_path: path, uploaded_by: uploadedBy },
        { onConflict: 'space_id,date' }
      )

    setUploading(false)
    if (dbError) {
      setError(dbError.message)
      return
    }

    onChanged()
  }

  return (
    <div className="mt-3">
      {url ? (
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="h-20 w-20 overflow-hidden rounded-lg border border-gray-300"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config */}
          <img src={url} alt="" className="h-full w-full object-cover" />
        </button>
      ) : (
        <p className="text-sm text-gray-500">Sin foto todavía.</p>
      )}

      <label
        htmlFor="day-photo-input"
        className="mt-2 inline-block cursor-pointer rounded border border-blue-600 px-3 py-1 text-xs text-blue-600"
      >
        {uploading ? 'Subiendo...' : url ? 'Cambiar foto' : '+ Añadir foto'}
      </label>
      <input
        id="day-photo-input"
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={uploading}
        onChange={handleUpload}
      />
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}

      {lightboxOpen && url && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxOpen(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
          <img src={url} alt="" className="max-h-full max-w-full rounded" />
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Wire it into `DayPanel.tsx`**

In `src/app/(app)/calendario/DayPanel.tsx`, replace the existing import line:

```ts
import { plansForDate, formatTime, type CalendarPlan } from '@/lib/calendario/plans'
```

with these two lines:

```ts
import { plansForDate, formatTime, type CalendarPlan, type CalendarDayPhoto } from '@/lib/calendario/plans'
import DayPhoto from './DayPhoto'
```

Change the `DayPanel` props type to add two fields:

```tsx
export default function DayPanel({
  spaceId,
  date,
  currentUserId,
  plans,
  photo,
  onPlansChanged,
  onPhotoChanged,
  onClose,
}: {
  spaceId: string
  date: string
  currentUserId: string
  plans: CalendarPlan[]
  photo: CalendarDayPhoto | null
  onPlansChanged: () => void
  onPhotoChanged: () => void
  onClose: () => void
}) {
```

Add the photo slot at the end of the returned `<section>`, right after the "+ Añadir plan" button's closing `)}`:

```tsx
      <DayPhoto
        spaceId={spaceId}
        date={date}
        uploadedBy={currentUserId}
        photo={photo}
        onChanged={onPhotoChanged}
      />
    </section>
  )
}
```

(This replaces the previous `    </section>\n  )\n}` ending of the file.)

- [ ] **Step 3: Pass the new props from `page.tsx`**

In `src/app/(app)/calendario/page.tsx`, add the import:

```ts
import { defaultMonth, photoForDate, type CalendarDayPhoto, type CalendarPlan } from '@/lib/calendario/plans'
```

(replacing the existing `import { defaultMonth, type CalendarDayPhoto, type CalendarPlan } from '@/lib/calendario/plans'` line — add `photoForDate` to it).

Change the `<DayPanel ...>` call to:

```tsx
          <DayPanel
            spaceId={spaceId}
            date={selectedDate}
            currentUserId={currentUserId}
            plans={plans}
            photo={photoForDate(photos, selectedDate)}
            onPlansChanged={load}
            onPhotoChanged={load}
            onClose={() => setSelectedDate(null)}
          />
```

- [ ] **Step 4: Verify**

Run: `npm test -- --run && npm run build && npx eslint .`
Expected: all clean. The build step is the real gate here — it will fail if `DayPanel`'s new required props aren't supplied correctly from `page.tsx`, or if the `CalendarDayPhoto` type import is wrong.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(app)/calendario/DayPhoto.tsx" "src/app/(app)/calendario/DayPanel.tsx" "src/app/(app)/calendario/page.tsx"
git commit -m "feat: add day photo upload/replace/lightbox to Calendario"
```

---

## After all 5 tasks

1. Dispatch the final whole-branch code reviewer (per `superpowers:subagent-driven-development`), covering the full diff against `main`.
2. Live Playwright E2E against the two real accounts (credentials in the project's `reference-us-infra` memory), covering:
   - 5-item bottom nav: Inicio, Viajes, Tablón, "Retos y objetivos", Calendario — no stray 6th item, no separate Retos/Objetivos entries.
   - The Retos/Objetivos tab bar switches between `/retos` and `/objetivos` without breaking either page's existing functionality.
   - Adding, editing, and deleting a plan on a day in Calendario.
   - Uploading a day's photo, confirming it shows as a grid thumbnail, replacing it, and viewing it full-size in the lightbox (click to open, Escape and backdrop-click to close).
   - Month navigation stops at `2027-01` (prev arrow disabled) and `2027-12` (next arrow disabled).
   - Clean up all test data created during verification (plans and the uploaded test photo's Storage object + DB row).
3. Use `superpowers:finishing-a-development-branch` to merge to `main` and push (Vercel auto-deploys).
