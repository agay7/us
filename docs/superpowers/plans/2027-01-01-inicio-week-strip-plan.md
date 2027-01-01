# Inicio Week Strip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a clickable 7-day (Mon–Sun) strip to Inicio, below the active-announcements list, that marks which days had any announcement and lets you open a read-only panel of that day's announcements — including ones already hidden from the main list (expired, not pinned).

**Architecture:** Pure client-side feature. `InicioPage` already loads every `kind = 'announcement'` post for the space into its `posts` state (unfiltered by date); this plan adds local-date helpers over that existing array plus a new presentational `WeekStrip` component, with zero new Supabase queries, tables, or RPCs.

**Tech Stack:** Next.js App Router (client component), TypeScript, Tailwind, Vitest + @testing-library/react + @testing-library/user-event.

## Global Constraints

- All day/week grouping uses **local** calendar-day semantics (`getFullYear`/`getMonth`/`getDate`), matching the existing `isActiveAnnouncement` in `src/lib/tablon/posts.ts:25-34` — never UTC, unlike `src/lib/calendario/plans.ts`'s month-grid helpers which operate on pre-set date-only strings.
- No new Supabase query, migration, or RPC — the feature reads only from the `posts` array `InicioPage` already fetches.
- The day panel is **read-only**: no pin/delete actions from it (those already exist on the active-announcements list above it).
- Week navigation: the "next week" control is disabled once the next week would start in the future; there is no limit navigating into the past.
- UI copy is Spanish, matching existing Inicio/Tablón tone (e.g. "No hubo anuncios ese día.").
- Visual style follows the existing Inicio/Tablón card convention — explicit `bg-gray-100 p-3 text-gray-900` pairing (as already used for announcement/review `<article>` cards) — not Calendario's transparent-background tiles, which needed a separate dark-mode fix earlier. Where a cell needs a light highlight background (the selected-day cell), pair it with `!text-gray-900` the same way `CalendarGrid.tsx`'s `isSelected` state already does, so it stays readable in dark mode.

---

### Task 1: Local-date and week helpers

**Files:**
- Modify: `us/src/lib/tablon/posts.ts` (append at end of file)
- Test: `us/src/lib/tablon/posts.test.ts` (append at end of file)

**Interfaces:**
- Consumes: `PostRow` (already defined in this file).
- Produces (for Task 2):
  - `type WeekDay = { date: string; label: string; isToday: boolean; hasAnnouncement: boolean }`
  - `function weekStartLocal(now?: number): string` — Monday (local) of the week containing `now`, as `'YYYY-MM-DD'`.
  - `function shiftWeek(weekStart: string, delta: number): string` — shifts a `'YYYY-MM-DD'` Monday by `delta` weeks.
  - `function weekDays(weekStart: string, posts: PostRow[], now?: number): WeekDay[]` — the 7 days of that week, each flagged with whether any announcement was created that local day.
  - `function announcementsOnDate(posts: PostRow[], date: string): PostRow[]` — announcements (pinned or not) created on that local date, newest first.

- [ ] **Step 1: Write the failing tests**

First, change the existing import line at the top of `us/src/lib/tablon/posts.test.ts` (line 2) from:

```ts
import { isActiveAnnouncement, sortAnnouncements, timeAgo, type PostRow } from './posts'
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
  type PostRow,
} from './posts'
```

Then append the new `describe` blocks to the end of the same file (do **not** add a second `import` statement — everything new is already covered by the line just edited):

```ts
// March 9, 2020 is a Monday — constructed with the local Date constructor
// (not an ISO 'Z' string) so the test is independent of the runner's timezone.
const WEEK_NOW = new Date(2020, 2, 11, 12, 0, 0).getTime() // Wed March 11, 2020, noon local

describe('weekStartLocal', () => {
  it('returns the Monday of the current local week', () => {
    expect(weekStartLocal(WEEK_NOW)).toBe('2020-03-09')
  })
})

describe('shiftWeek', () => {
  it('shifts a Monday forward and backward by whole weeks', () => {
    expect(shiftWeek('2020-03-09', 1)).toBe('2020-03-16')
    expect(shiftWeek('2020-03-09', -1)).toBe('2020-03-02')
  })
})

describe('weekDays', () => {
  it('returns the 7 days of the week with labels, today flag, and activity flag', () => {
    const posts = [
      post({ id: 'a', created_at: new Date(2020, 2, 10, 9, 0, 0).toISOString() }), // Tue March 10
      post({ id: 'r', kind: 'review', created_at: new Date(2020, 2, 12, 9, 0, 0).toISOString() }), // review, ignored
    ]
    const days = weekDays('2020-03-09', posts, WEEK_NOW)
    expect(days.map((d) => d.date)).toEqual([
      '2020-03-09',
      '2020-03-10',
      '2020-03-11',
      '2020-03-12',
      '2020-03-13',
      '2020-03-14',
      '2020-03-15',
    ])
    expect(days.map((d) => d.label)).toEqual(['9', '10', '11', '12', '13', '14', '15'])
    expect(days.find((d) => d.date === '2020-03-11')?.isToday).toBe(true)
    expect(days.find((d) => d.date === '2020-03-09')?.isToday).toBe(false)
    expect(days.find((d) => d.date === '2020-03-10')?.hasAnnouncement).toBe(true)
    expect(days.find((d) => d.date === '2020-03-12')?.hasAnnouncement).toBe(false)
  })
})

describe('announcementsOnDate', () => {
  it('returns only that day\'s announcements, newest first, excluding reviews', () => {
    const older = post({ id: 'a', created_at: new Date(2020, 2, 10, 9, 0, 0).toISOString() })
    const newer = post({ id: 'b', created_at: new Date(2020, 2, 10, 18, 0, 0).toISOString() })
    const otherDay = post({ id: 'c', created_at: new Date(2020, 2, 11, 9, 0, 0).toISOString() })
    const review = post({ id: 'd', kind: 'review', created_at: new Date(2020, 2, 10, 10, 0, 0).toISOString() })
    expect(announcementsOnDate([older, newer, otherDay, review], '2020-03-10').map((p) => p.id)).toEqual(['b', 'a'])
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd us && npm test -- --run src/lib/tablon/posts.test.ts`
Expected: FAIL — `weekStartLocal`, `shiftWeek`, `weekDays`, `announcementsOnDate` are not exported yet.

- [ ] **Step 3: Implement the helpers**

Append to `us/src/lib/tablon/posts.ts`:

```ts
export type WeekDay = { date: string; label: string; isToday: boolean; hasAnnouncement: boolean }

/** 'YYYY-MM-DD' in the local timezone (not UTC). */
function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Monday (local) of the week containing `now`, as 'YYYY-MM-DD'. */
export function weekStartLocal(now: number = Date.now()): string {
  const today = new Date(now)
  const offset = (today.getDay() + 6) % 7 // Monday=0 ... Sunday=6
  const monday = new Date(today)
  monday.setDate(today.getDate() - offset)
  return localDateKey(monday)
}

/** Shifts a 'YYYY-MM-DD' Monday by `delta` weeks (can cross month/year boundaries). */
export function shiftWeek(weekStart: string, delta: number): string {
  const [y, m, d] = weekStart.split('-').map(Number)
  return localDateKey(new Date(y, m - 1, d + delta * 7))
}

/** The 7 days (Mon-Sun) of the week starting at `weekStart`, each flagged with today/activity. */
export function weekDays(weekStart: string, posts: PostRow[], now: number = Date.now()): WeekDay[] {
  const [y, m, d] = weekStart.split('-').map(Number)
  const todayKey = localDateKey(new Date(now))
  return Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(y, m - 1, d + i)
    const dateKey = localDateKey(dt)
    return {
      date: dateKey,
      label: String(dt.getDate()),
      isToday: dateKey === todayKey,
      hasAnnouncement: posts.some(
        (p) => p.kind === 'announcement' && localDateKey(new Date(p.created_at)) === dateKey
      ),
    }
  })
}

/** Announcements (pinned or not) created on the given local date, newest first. */
export function announcementsOnDate(posts: PostRow[], date: string): PostRow[] {
  return posts
    .filter((p) => p.kind === 'announcement' && localDateKey(new Date(p.created_at)) === date)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd us && npm test -- --run src/lib/tablon/posts.test.ts`
Expected: PASS (all tests in the file, old and new)

- [ ] **Step 5: Commit**

```bash
git add us/src/lib/tablon/posts.ts us/src/lib/tablon/posts.test.ts
git commit -m "feat: add local-week helpers for the Inicio week strip"
```

---

### Task 2: WeekStrip component

**Files:**
- Create: `us/src/app/(app)/inicio/WeekStrip.tsx`
- Test: `us/src/app/(app)/inicio/WeekStrip.test.tsx`

**Interfaces:**
- Consumes (from Task 1): `weekDays`, `shiftWeek`, `weekStartLocal`, `announcementsOnDate`, `type PostRow` from `@/lib/tablon/posts`.
- Produces (for Task 3): default export

  ```ts
  function WeekStrip(props: {
    posts: PostRow[]
    weekStart: string
    onWeekChange: (weekStart: string) => void
    selectedDate: string | null
    onSelectDate: (date: string | null) => void
    nameFor: (userId: string) => string
  }): JSX.Element
  ```

- [ ] **Step 1: Write the failing tests**

Create `us/src/app/(app)/inicio/WeekStrip.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WeekStrip from './WeekStrip'
import type { PostRow } from '@/lib/tablon/posts'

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
    created_at: '2020-03-10T12:00:00.000Z',
    profiles: null,
    ...over,
  }
}

const WEEK_START = '2020-03-09' // a Monday, safely in the past

describe('WeekStrip', () => {
  it('puts a dot under the day that had an announcement, not the others', () => {
    const posts = [post({ id: 'a', created_at: '2020-03-10T12:00:00.000Z' })]
    render(
      <WeekStrip
        posts={posts}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate={null}
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    const dayWithDot = screen.getByRole('button', { name: '10' })
    const dayWithoutDot = screen.getByRole('button', { name: '9' })
    expect(dayWithDot.querySelector('.bg-blue-600')).not.toBeNull()
    expect(dayWithoutDot.querySelector('.bg-blue-600')).toBeNull()
  })

  it('reports the clicked day to the parent, toggling back to null on a second click', async () => {
    const user = userEvent.setup()
    const clicks: (string | null)[] = []
    render(
      <WeekStrip
        posts={[]}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate={null}
        onSelectDate={(d) => clicks.push(d)}
        nameFor={() => 'Tú'}
      />
    )
    await user.click(screen.getByRole('button', { name: '10' }))
    expect(clicks).toEqual(['2020-03-10'])
  })

  it('shows that day\'s announcements, read-only, when selectedDate matches', () => {
    const posts = [post({ id: 'a', body: 'Recuerda comprar pan', created_at: '2020-03-10T12:00:00.000Z' })]
    render(
      <WeekStrip
        posts={posts}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate="2020-03-10"
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    expect(screen.getByText('Recuerda comprar pan')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /eliminar/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /fijar/i })).not.toBeInTheDocument()
  })

  it('shows an empty-state message when the selected day had no announcements', () => {
    render(
      <WeekStrip
        posts={[]}
        weekStart={WEEK_START}
        onWeekChange={() => {}}
        selectedDate="2020-03-12"
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    expect(screen.getByText('No hubo anuncios ese día.')).toBeInTheDocument()
  })

  it('disables "next week" once already at the current week', () => {
    render(
      <WeekStrip
        posts={[]}
        weekStart="2099-01-05"
        onWeekChange={() => {}}
        selectedDate={null}
        onSelectDate={() => {}}
        nameFor={() => 'Tú'}
      />
    )
    expect(screen.getByRole('button', { name: 'Semana siguiente' })).toBeDisabled()
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd us && npm test -- --run src/app/\(app\)/inicio/WeekStrip.test.tsx`
Expected: FAIL — `./WeekStrip` does not exist yet.

- [ ] **Step 3: Implement the component**

Create `us/src/app/(app)/inicio/WeekStrip.tsx`:

```tsx
'use client'

import { weekDays, shiftWeek, weekStartLocal, announcementsOnDate, type PostRow } from '@/lib/tablon/posts'

const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

function weekRangeLabel(weekStart: string): string {
  const [y, m, d] = weekStart.split('-').map(Number)
  const start = new Date(y, m - 1, d)
  const end = new Date(y, m - 1, d + 6)
  const endLabel = end.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()
  if (sameMonth) return `${start.getDate()} – ${endLabel}`
  const startLabel = start.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
  return `${startLabel} – ${endLabel}`
}

function dayHeading(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}

export default function WeekStrip({
  posts,
  weekStart,
  onWeekChange,
  selectedDate,
  onSelectDate,
  nameFor,
}: {
  posts: PostRow[]
  weekStart: string
  onWeekChange: (weekStart: string) => void
  selectedDate: string | null
  onSelectDate: (date: string | null) => void
  nameFor: (userId: string) => string
}) {
  const days = weekDays(weekStart, posts)
  const nextWeek = shiftWeek(weekStart, 1)
  const canGoNext = nextWeek <= weekStartLocal()
  const dayPosts = selectedDate ? announcementsOnDate(posts, selectedDate) : []

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => onWeekChange(shiftWeek(weekStart, -1))}
          aria-label="Semana anterior"
          className="px-2 text-lg"
        >
          ‹
        </button>
        <h2 className="text-sm font-semibold capitalize">{weekRangeLabel(weekStart)}</h2>
        <button
          type="button"
          onClick={() => onWeekChange(nextWeek)}
          disabled={!canGoNext}
          aria-label="Semana siguiente"
          className="px-2 text-lg disabled:opacity-30"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs text-gray-500 dark:text-gray-400">
        {WEEKDAY_LABELS.map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {days.map((day) => (
          <button
            key={day.date}
            type="button"
            onClick={() => onSelectDate(selectedDate === day.date ? null : day.date)}
            className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 ${
              day.isToday ? 'ring-2 ring-blue-500' : ''
            } ${day.date === selectedDate ? 'bg-blue-100 !text-gray-900' : ''}`}
          >
            <span>{day.label}</span>
            <span className={`h-1 w-1 rounded-full ${day.hasAnnouncement ? 'bg-blue-600' : 'bg-transparent'}`} />
          </button>
        ))}
      </div>

      {selectedDate && (
        <section className="rounded-xl bg-gray-100 p-3 text-gray-900">
          <h3 className="text-sm font-semibold capitalize">{dayHeading(selectedDate)}</h3>
          {dayPosts.length === 0 && <p className="mt-1 text-sm text-gray-500">No hubo anuncios ese día.</p>}
          <ul className="mt-1 flex flex-col gap-2">
            {dayPosts.map((p) => (
              <li key={p.id} className="text-sm">
                <p>{p.body}</p>
                <p className="text-xs text-gray-600">
                  {nameFor(p.created_by)} · {timeLabel(p.created_at)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd us && npm test -- --run src/app/\(app\)/inicio/WeekStrip.test.tsx`
Expected: PASS (5/5 tests)

- [ ] **Step 5: Commit**

```bash
git add "us/src/app/(app)/inicio/WeekStrip.tsx" "us/src/app/(app)/inicio/WeekStrip.test.tsx"
git commit -m "feat: add WeekStrip component for Inicio's weekly history view"
```

---

### Task 3: Wire WeekStrip into Inicio

**Files:**
- Modify: `us/src/app/(app)/inicio/page.tsx:1-22` (imports and state), `:107-171` (render)

**Interfaces:**
- Consumes (from Tasks 1 & 2): `weekStartLocal` from `@/lib/tablon/posts`; default export `WeekStrip` from `./WeekStrip`.
- Produces: nothing — this is the integration leaf, no other task depends on it.

- [ ] **Step 1: Update imports and add state**

In `us/src/app/(app)/inicio/page.tsx`, replace lines 7 and 9 (the existing import block) — i.e. change:

```ts
import { sortAnnouncements, timeAgo, type PostRow } from '@/lib/tablon/posts'
import Avatar from '@/components/Avatar'
import PostForm, { type PostFormValues } from '@/components/PostForm'
```

to:

```ts
import { sortAnnouncements, timeAgo, weekStartLocal, type PostRow } from '@/lib/tablon/posts'
import Avatar from '@/components/Avatar'
import PostForm, { type PostFormValues } from '@/components/PostForm'
import WeekStrip from './WeekStrip'
```

Then, right after the existing `const [formError, setFormError] = useState<string | null>(null)` line (line 21, just before `const requestIdRef = useRef(0)`), add:

```ts
  const [weekStart, setWeekStart] = useState(weekStartLocal())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
```

- [ ] **Step 2: Render WeekStrip below the active-announcements list**

Find this block (the closing of the announcements list, currently the last content inside the `<div className="flex flex-col gap-3 p-3">` wrapper):

```tsx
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

Replace it with:

```tsx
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

        <WeekStrip
          posts={posts}
          weekStart={weekStart}
          onWeekChange={setWeekStart}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          nameFor={nameFor}
        />
      </div>
    </main>
  )
}
```

(`posts` is the full, unfiltered array already held in this component's state — `WeekStrip` needs it, not `active`, so it can see days with expired/unpinned announcements too.)

- [ ] **Step 3: Run the full test suite**

Run: `cd us && npm test -- --run`
Expected: PASS — all suites green (no existing Inicio test file exists to update; `page.tsx`'s own wiring isn't unit-tested, matching the existing convention for `calendario/page.tsx` and `tablon/page.tsx`, which also integrate their respective grid/tab components without a dedicated page-level test).

- [ ] **Step 4: Manual smoke check**

Run: `cd us && npm run build && npm run lint`
Expected: both clean (no type errors, no lint errors).

- [ ] **Step 5: Commit**

```bash
git add "us/src/app/(app)/inicio/page.tsx"
git commit -m "feat: show the week strip on Inicio, below the active announcements"
```

---

## After all tasks

1. Dispatch a final whole-branch code review (most capable model available) over the full diff from the branch's merge-base to the last commit, using `superpowers:requesting-code-review`'s template. Pay particular attention to: local-day consistency across all three files (no accidental UTC creeping in), the read-only guarantee of the day panel (no stray pin/delete affordance), and the `canGoNext` boundary condition.
2. Ask your human partner to confirm a live Playwright pass against the real account (credentials in memory `reference_us_infra.md`) before merging — at minimum: open Inicio, confirm the strip renders with today marked, click a day with a known announcement and confirm it shows (even if already expired/unpinned), click it again and confirm the panel closes, navigate to the previous week and back, and confirm "next week" is disabled on the current week. Do not assume this step can be skipped just because the unit tests pass.
3. Use `superpowers:finishing-a-development-branch` to close out the branch. Present the standard options (merge locally / PR / keep as-is / discard) and ask live — do not assume merge-locally as the default just because that was chosen for prior features in this project.
