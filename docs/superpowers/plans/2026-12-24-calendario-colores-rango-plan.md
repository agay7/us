# Calendario 2027 — colores por persona y rango de días — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each Calendario plan a fixed owner/color (Olaia=green, Alberto=yellow, Común=purple) and let a plan span a range of consecutive days instead of just one.

**Architecture:** Two new columns on `calendar_plans` (`owner`, `end_date`), a new color-constant module alongside the existing pure calendar helpers, an owner selector + end-date field added to the existing plan form, and up to three colored dot markers per day in the month grid (replacing the single blue dot).

**Tech Stack:** Next.js App Router + TypeScript + Tailwind CSS, Supabase (Postgres, RLS), Vitest.

## Global Constraints

- Both dates of a plan (start `date` and `end_date`) must stay within 2027 (`2027-01-01`..`2027-12-31`), matching the existing `MIN_MONTH`/`MAX_MONTH` bounds in `src/lib/calendario/plans.ts`.
- Owner/color is purely descriptive — it must not change who can edit or delete a plan. Any space member can still edit/delete any plan regardless of owner, exactly as today.
- Colors are fixed per real person, not relative to whoever is logged in: Olaia = `#16a34a` (green), Alberto = `#eab308` (yellow), Común = `#9333ea` (purple). Do not reuse or confuse these with `src/lib/viajes/markerCategory.ts`'s unrelated `'me'/'partner'/'together'` scheme (different feature, different colors, different meaning).
- The owner selector shows the literal labels "Olaia" / "Alberto" / "Común" — no lookup of which account is currently logged in, no `profiles` query. The stored value is always one of `'olaia' | 'alberto' | 'comun'`.
- All Spanish UI copy, matching existing tone (e.g. "¿Qué plan es?", "Guardar", "Cancelar").
- Reference spec: `docs/superpowers/specs/2026-12-24-calendario-colores-rango-design.md`.

---

### Task 1: Database migration — owner + end_date columns

**Files:**
- Create: `supabase/migrations/0028_calendario_owner_range.sql`

**Interfaces:**
- Produces: `calendar_plans.owner text not null` (values `'olaia' | 'alberto' | 'comun'`, default `'comun'`), `calendar_plans.end_date date not null` (constraint `end_date >= date`). No RLS changes (existing policies already gate on `is_space_member(space_id)` and don't reference these columns).

- [ ] **Step 1: Write the migration**

```sql
-- supabase/migrations/0028_calendario_owner_range.sql
alter table calendar_plans
  add column owner text not null default 'comun'
    check (owner in ('olaia', 'alberto', 'comun')),
  add column end_date date;

update calendar_plans set end_date = date where end_date is null;

alter table calendar_plans
  alter column end_date set not null,
  add constraint calendar_plans_end_date_check check (end_date >= date);
```

- [ ] **Step 2: Apply the migration to the linked project**

Run: `supabase db push`
Expected: migration `0028_calendario_owner_range` applied with no errors.

- [ ] **Step 3: Verify live**

Run: `supabase db query --linked "select column_name, is_nullable, column_default from information_schema.columns where table_name = 'calendar_plans' and column_name in ('owner', 'end_date');"`
Expected: two rows — `owner` (`is_nullable = NO`, `column_default` mentions `'comun'`), `end_date` (`is_nullable = NO`, no default).

Run: `supabase db query --linked "select conname from pg_constraint where conrelid = 'calendar_plans'::regclass and conname like '%end_date%';"`
Expected: one row, `calendar_plans_end_date_check`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0028_calendario_owner_range.sql
git commit -m "feat: add owner and end_date columns to calendar_plans"
```

---

### Task 2: Pure helpers — owner colors and date-range logic

**Files:**
- Modify: `src/lib/calendario/plans.ts`
- Test: `src/lib/calendario/plans.test.ts`

**Interfaces:**
- Consumes: Task 1's new `calendar_plans.owner`/`end_date` columns (shape only, no live DB access from pure helpers).
- Produces: `export type PlanOwner = 'olaia' | 'alberto' | 'comun'`, `export const OWNER_COLOR: Record<PlanOwner, string>`, `export const OWNER_LABEL: Record<PlanOwner, string>`, `CalendarPlan` type gains `owner: PlanOwner` and `end_date: string`, `plansForDate(plans, date)` now does a range check, new `ownerColorsForDate(plans: CalendarPlan[], date: string): Set<PlanOwner>`. `daysWithPlans` is kept as-is in this task (still used by `CalendarGrid.tsx`, untouched until Task 4) — it is removed in Task 4 once that task's rewrite of `CalendarGrid.tsx` stops calling it. Leaving it in place here keeps the build green at every task boundary.

- [ ] **Step 1: Update the test file's `plan()` factory and existing tests to the new shape, and add new failing tests**

Replace the entire contents of `src/lib/calendario/plans.test.ts` with:

```ts
import { describe, it, expect } from 'vitest'
import {
  plansForDate,
  ownerColorsForDate,
  daysWithPlans,
  photoForDate,
  formatTime,
  monthGridDays,
  shiftMonth,
  defaultMonth,
  MIN_MONTH,
  type CalendarPlan,
  type CalendarDayPhoto,
} from './plans'

function plan(over: Partial<CalendarPlan>): CalendarPlan {
  return {
    id: 'p',
    space_id: 's',
    date: '2027-03-24',
    end_date: '2027-03-24',
    title: 'Plan',
    time: null,
    owner: 'comun',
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
    const a = plan({ id: 'a', date: '2027-03-24', end_date: '2027-03-24', time: '18:00:00' })
    const b = plan({ id: 'b', date: '2027-03-24', end_date: '2027-03-24', time: '09:30:00' })
    const c = plan({ id: 'c', date: '2027-03-24', end_date: '2027-03-24', time: null })
    const other = plan({ id: 'd', date: '2027-03-25', end_date: '2027-03-25' })
    expect(plansForDate([a, b, c, other], '2027-03-24').map((p) => p.id)).toEqual(['b', 'a', 'c'])
  })

  it('includes a multi-day plan on every day within its range, inclusive', () => {
    const trip = plan({ id: 'trip', date: '2027-03-24', end_date: '2027-03-26' })
    expect(plansForDate([trip], '2027-03-23').map((p) => p.id)).toEqual([])
    expect(plansForDate([trip], '2027-03-24').map((p) => p.id)).toEqual(['trip'])
    expect(plansForDate([trip], '2027-03-25').map((p) => p.id)).toEqual(['trip'])
    expect(plansForDate([trip], '2027-03-26').map((p) => p.id)).toEqual(['trip'])
    expect(plansForDate([trip], '2027-03-27').map((p) => p.id)).toEqual([])
  })
})

describe('ownerColorsForDate', () => {
  it('returns the distinct owners present on a given date', () => {
    const a = plan({ id: 'a', owner: 'olaia' })
    const b = plan({ id: 'b', owner: 'alberto' })
    expect(ownerColorsForDate([a, b], '2027-03-24')).toEqual(new Set(['olaia', 'alberto']))
  })

  it('includes a multi-day plan\'s owner on every day in its range', () => {
    const trip = plan({ id: 'trip', date: '2027-03-24', end_date: '2027-03-26', owner: 'comun' })
    expect(ownerColorsForDate([trip], '2027-03-25')).toEqual(new Set(['comun']))
    expect(ownerColorsForDate([trip], '2027-03-27')).toEqual(new Set())
  })

  it('returns an empty set when there are no plans for that date', () => {
    expect(ownerColorsForDate([], '2027-03-24')).toEqual(new Set())
  })
})

describe('daysWithPlans', () => {
  it('returns the distinct set of dates that have at least one plan', () => {
    const a = plan({ id: 'a', date: '2027-03-24', end_date: '2027-03-24' })
    const b = plan({ id: 'b', date: '2027-03-24', end_date: '2027-03-24' })
    const c = plan({ id: 'c', date: '2027-03-25', end_date: '2027-03-25' })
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
    const cells = monthGridDays('2027-03')
    expect(cells.length % 7).toBe(0)
    expect(cells[0].date).toBe('2027-03-01')
    expect(cells[0].inMonth).toBe(true)
    expect(cells.some((c) => c.date === '2027-03-31' && c.inMonth)).toBe(true)
  })

  it('includes dimmed leading days from the previous month when the 1st is not a Monday', () => {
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

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- --run`
Expected: FAIL — `plansForDate`/`ownerColorsForDate` import errors or type errors (`ownerColorsForDate` doesn't exist yet, `CalendarPlan` doesn't have `owner`/`end_date` yet).

- [ ] **Step 3: Update `src/lib/calendario/plans.ts`**

Replace the entire file with:

```ts
export type PlanOwner = 'olaia' | 'alberto' | 'comun'

export const OWNER_COLOR: Record<PlanOwner, string> = {
  olaia: '#16a34a', // verde
  alberto: '#eab308', // amarillo
  comun: '#9333ea', // morado
}

export const OWNER_LABEL: Record<PlanOwner, string> = {
  olaia: 'Olaia',
  alberto: 'Alberto',
  comun: 'Común',
}

export type CalendarPlan = {
  id: string
  space_id: string
  date: string // 'YYYY-MM-DD', start date
  end_date: string // 'YYYY-MM-DD', inclusive
  title: string
  time: string | null // 'HH:MM:SS' or null
  owner: PlanOwner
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

/** Plans whose [date, end_date] range includes the given date, sorted by time ascending (null times last). */
export function plansForDate(plans: CalendarPlan[], date: string): CalendarPlan[] {
  const forDate = plans.filter((p) => p.date <= date && date <= p.end_date)
  return [...forDate].sort((a, b) => {
    if (a.time === null && b.time === null) return 0
    if (a.time === null) return 1
    if (b.time === null) return -1
    return a.time.localeCompare(b.time)
  })
}

/** Distinct owners with a plan covering the given date, for the grid's colored dot markers. */
export function ownerColorsForDate(plans: CalendarPlan[], date: string): Set<PlanOwner> {
  const owners = new Set<PlanOwner>()
  for (const p of plans) {
    if (p.date <= date && date <= p.end_date) owners.add(p.owner)
  }
  return owners
}

/**
 * Distinct start dates that have at least one plan. Kept only for
 * CalendarGrid.tsx's current (pre-Task-4) dot marker, which Task 4 replaces
 * with ownerColorsForDate — Task 4 deletes this function once that switch
 * lands, since it will have no remaining callers.
 */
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

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- --run`
Expected: PASS, all tests in `plans.test.ts` green.

- [ ] **Step 5: Commit**

```bash
git add src/lib/calendario/plans.ts src/lib/calendario/plans.test.ts
git commit -m "feat: add owner colors and date-range logic to calendar pure helpers"
```

---

### Task 3: Day panel — owner selector, end-date field, colored plan rows

**Files:**
- Modify: `src/app/(app)/calendario/DayPanel.tsx`
- Modify: `src/app/(app)/calendario/page.tsx`

**Interfaces:**
- Consumes: Task 2's `PlanOwner`, `OWNER_COLOR`, `OWNER_LABEL`, updated `CalendarPlan` type, updated `plansForDate`.
- Produces: no new exports — `DayPanel`'s own props/behavior are unchanged from the outside (still `spaceId`, `date`, `currentUserId`, `plans`, `photo`, `onPlansChanged`, `onPhotoChanged`, `onClose`); only its internals and the Supabase insert/update payloads change.

- [ ] **Step 1: Update `src/app/(app)/calendario/page.tsx`'s Supabase select to include the new columns**

In the `load` function, find this query:

```ts
      supabase
        .from('calendar_plans')
        .select('id, space_id, date, title, time, created_by, created_at')
        .eq('space_id', spaceId)
        .gte('date', '2027-01-01')
        .lte('date', '2027-12-31'),
```

Replace it with:

```ts
      supabase
        .from('calendar_plans')
        .select('id, space_id, date, end_date, title, time, owner, created_by, created_at')
        .eq('space_id', spaceId)
        .gte('date', '2027-01-01')
        .lte('date', '2027-12-31'),
```

- [ ] **Step 2: Replace `src/app/(app)/calendario/DayPanel.tsx`'s full contents**

```tsx
'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  plansForDate,
  formatTime,
  OWNER_COLOR,
  OWNER_LABEL,
  type CalendarPlan,
  type CalendarDayPhoto,
  type PlanOwner,
} from '@/lib/calendario/plans'
import DayPhoto from './DayPhoto'

const OWNERS: PlanOwner[] = ['olaia', 'alberto', 'comun']

function PlanForm({
  initialTitle = '',
  initialTime = '',
  initialOwner = 'comun',
  initialEndDate = '',
  minDate,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  initialTitle?: string
  initialTime?: string
  initialOwner?: PlanOwner
  initialEndDate?: string
  minDate: string
  busy: boolean
  error: string | null
  onSubmit: (title: string, time: string | null, owner: PlanOwner, endDate: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initialTitle)
  const [time, setTime] = useState(initialTime)
  const [owner, setOwner] = useState<PlanOwner>(initialOwner)
  const [endDate, setEndDate] = useState(initialEndDate)
  const valid = title.trim().length > 0

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit(title.trim(), time === '' ? null : time, owner, endDate === '' ? minDate : endDate)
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

      <div className="flex gap-2">
        {OWNERS.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => setOwner(o)}
            aria-pressed={owner === o}
            style={
              owner === o
                ? { backgroundColor: OWNER_COLOR[o], borderColor: OWNER_COLOR[o], color: 'white' }
                : { borderColor: OWNER_COLOR[o], color: OWNER_COLOR[o] }
            }
            className="flex-1 rounded border px-2 py-1 text-xs font-semibold"
          >
            {OWNER_LABEL[o]}
          </button>
        ))}
      </div>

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

      <label htmlFor="plan-end-date" className="sr-only">
        Hasta (opcional)
      </label>
      <input
        id="plan-end-date"
        type="date"
        value={endDate}
        min={minDate}
        max="2027-12-31"
        onChange={(e) => setEndDate(e.target.value)}
        className="rounded border bg-white px-2 py-1.5 text-sm"
      />

      {error && <p className="text-xs text-red-600">{error}</p>}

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
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const dayPlans = plansForDate(plans, date)
  const heading = new Date(`${date}T00:00:00Z`).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })

  async function handleAdd(title: string, time: string | null, owner: PlanOwner, endDate: string) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()
    const { error } = await supabase.from('calendar_plans').insert({
      space_id: spaceId,
      date,
      end_date: endDate,
      title,
      time,
      owner,
      created_by: currentUserId,
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido guardar el plan. Inténtalo de nuevo.')
      return
    }
    setAdding(false)
    onPlansChanged()
  }

  async function handleEdit(id: string, title: string, time: string | null, owner: PlanOwner, endDate: string) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()
    const { error } = await supabase
      .from('calendar_plans')
      .update({ title, time, owner, end_date: endDate })
      .eq('id', id)
    setBusy(false)
    if (error) {
      setFormError('No se ha podido guardar el plan. Inténtalo de nuevo.')
      return
    }
    setEditingId(null)
    onPlansChanged()
  }

  async function handleDelete(id: string) {
    if (!window.confirm('¿Eliminar este plan?')) return
    const supabase = createClient()
    const { error } = await supabase.from('calendar_plans').delete().eq('id', id)
    if (error) {
      alert('No se ha podido eliminar el plan.')
      return
    }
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
              initialOwner={p.owner}
              initialEndDate={p.end_date !== p.date ? p.end_date : ''}
              minDate={p.date}
              busy={busy}
              error={formError}
              onSubmit={(title, time, owner, endDate) => handleEdit(p.id, title, time, owner, endDate)}
              onCancel={() => {
                setFormError(null)
                setEditingId(null)
              }}
            />
          ) : (
            <li
              key={p.id}
              style={{ borderLeftColor: OWNER_COLOR[p.owner] }}
              className="flex items-center justify-between gap-2 rounded-lg border-l-4 bg-gray-100 p-2 text-sm"
            >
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
          <PlanForm
            minDate={date}
            busy={busy}
            error={formError}
            onSubmit={handleAdd}
            onCancel={() => {
              setFormError(null)
              setAdding(false)
            }}
          />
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

Note the end-date field's fallback: `endDate === '' ? minDate : endDate` lives inside `PlanForm`'s own `onSubmit` handler (not in `DayPanel`), so `handleAdd`/`handleEdit` always receive a concrete date string — `minDate` is `date` (the clicked day) when adding, and `p.date` (the plan's own start date) when editing, so a blank "Hasta" field always means "ends the same day it starts", never "ends on whatever day the panel happens to be open to".

- [ ] **Step 3: Run the full test suite, build, and lint**

Run: `npm test -- --run`
Expected: PASS, no change in test count from Task 2 (DayPanel has no component test file today, consistent with the rest of this Supabase-wired UI — Task 2's `plans.test.ts` already covers the pure logic this task depends on).

Run: `npm run build`
Expected: compiles with no TypeScript errors.

Run: `npx eslint .`
Expected: no errors or warnings.

- [ ] **Step 4: Commit**

```bash
git add "src/app/(app)/calendario/DayPanel.tsx" "src/app/(app)/calendario/page.tsx"
git commit -m "feat: add owner selector and end-date field to Calendario plan form"
```

---

### Task 4: Month grid — colored dot markers per owner

**Files:**
- Modify: `src/app/(app)/calendario/CalendarGrid.tsx`

**Interfaces:**
- Consumes: Task 2's `ownerColorsForDate`, `OWNER_COLOR`, `PlanOwner`, `daysWithPlans` (removed by this task).
- Produces: no new exports — `CalendarGrid`'s props are unchanged. `daysWithPlans` is deleted from `src/lib/calendario/plans.ts` (and its test) since this task removes its only caller.

- [ ] **Step 1: Replace `src/app/(app)/calendario/CalendarGrid.tsx`'s full contents**

```tsx
'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  MAX_MONTH,
  MIN_MONTH,
  OWNER_COLOR,
  monthGridDays,
  ownerColorsForDate,
  shiftMonth,
  type CalendarDayPhoto,
  type CalendarPlan,
  type PlanOwner,
} from '@/lib/calendario/plans'

const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const OWNER_DOT_ORDER: PlanOwner[] = ['olaia', 'alberto', 'comun']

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
          const owners = ownerColorsForDate(plans, cell.date)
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
                {owners.size > 0 && (
                  <span className="mt-0.5 flex gap-0.5">
                    {OWNER_DOT_ORDER.filter((o) => owners.has(o)).map((o) => (
                      <span
                        key={o}
                        className="h-1 w-1 rounded-full"
                        style={{ backgroundColor: OWNER_COLOR[o] }}
                      />
                    ))}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Remove `daysWithPlans`, now unused**

`CalendarGrid.tsx` (just rewritten in Step 1) no longer calls `daysWithPlans` — it was its only caller. Remove the function from `src/lib/calendario/plans.ts`:

```ts
/**
 * Distinct start dates that have at least one plan. Kept only for
 * CalendarGrid.tsx's current (pre-Task-4) dot marker, which Task 4 replaces
 * with ownerColorsForDate — Task 4 deletes this function once that switch
 * lands, since it will have no remaining callers.
 */
export function daysWithPlans(plans: CalendarPlan[]): Set<string> {
  return new Set(plans.map((p) => p.date))
}

```

Delete that whole block (including the comment above it and the blank line after it).

Remove its test block and import from `src/lib/calendario/plans.test.ts`: delete the `daysWithPlans` entry from the `import { ... } from './plans'` list, and delete this whole block:

```ts
describe('daysWithPlans', () => {
  it('returns the distinct set of dates that have at least one plan', () => {
    const a = plan({ id: 'a', date: '2027-03-24', end_date: '2027-03-24' })
    const b = plan({ id: 'b', date: '2027-03-24', end_date: '2027-03-24' })
    const c = plan({ id: 'c', date: '2027-03-25', end_date: '2027-03-25' })
    expect(daysWithPlans([a, b, c])).toEqual(new Set(['2027-03-24', '2027-03-25']))
  })
})

```

- [ ] **Step 3: Run the full test suite, build, and lint**

Run: `npm test -- --run`
Expected: PASS, one fewer test than Task 3 (the removed `daysWithPlans` test) — no component test file for `CalendarGrid`, consistent with the rest of this Supabase-wired UI.

Run: `npm run build`
Expected: compiles with no TypeScript errors (confirms `daysWithPlans`'s removal left no dangling references).

Run: `npx eslint .`
Expected: no errors or warnings.

- [ ] **Step 4: Commit**

```bash
git add "src/app/(app)/calendario/CalendarGrid.tsx" src/lib/calendario/plans.ts src/lib/calendario/plans.test.ts
git commit -m "feat: show per-owner colored dot markers on the Calendario month grid"
```

---

## After all 4 tasks

- [ ] Dispatch the final whole-branch code review (most capable available model) — this feature touches the migration (Task 1), the pure helpers (Task 2), and two UI files (Tasks 3 and 4) together; a narrow per-task review cannot catch interaction bugs between them (e.g. a plan's `end_date` rendering incorrectly across a month boundary, or the owner selector's default not matching the DB column default).
- [ ] Live Playwright E2E against Alberto's real account (`albeerpp@gmail.com`, see `reference-us-infra` memory for the current password): create a 3-day plan as "Común" spanning a month boundary (e.g. 2027-01-30 to 2027-02-01) and confirm it shows a purple dot on all 3 days in both months' grids and appears in each day's panel; create two same-day plans, one "Olaia" and one "Alberto", confirm both colored dots appear together on that day; edit a plan's owner and end date; delete a multi-day plan and confirm it disappears from all its days. Clean up all test data afterward (delete via the UI; this feature adds no new Storage objects, so no bucket cleanup is needed).
- [ ] Use `superpowers:finishing-a-development-branch` to merge and push.
