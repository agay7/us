# Calendario 2027 — colores por persona y rango de días — Design

## Goal

Extend the already-shipped Calendario 2027 module (monthly grid + day plans + one photo per day) with two additions requested by the user:

1. Each plan gets a fixed color depending on who it's for: green for Olaia, yellow for Alberto, purple for shared ("Común") activities.
2. A plan can span multiple consecutive days (a start date and an optional end date), not just one, and is marked on every day in that range.

## Non-goals

- No change to who can edit/delete a plan: any space member can still edit or delete any plan, regardless of its owner/color (this is descriptive metadata, not an access-control field — unchanged from the original Calendario spec).
- No change to the day photo feature, bottom nav, or Retos/Objetivos tabs.
- No change to the 2027-only scope (`MIN_MONTH`/`MAX_MONTH` bounds already in `src/lib/calendario/plans.ts` apply to both the start and end date of a plan).
- The owner is a fixed 3-way choice (Olaia / Alberto / Común), not a generic per-space-member list — this app has exactly two real users and will not grow beyond them, so there is no need for the generic "me/partner/together relative to viewer" scheme already used in Viajes (`src/lib/viajes/markerCategory.ts`). Colors here are tied to the actual person, not to whoever is logged in.

## Data model

Migration adds two columns to `calendar_plans` (next migration file, `us/supabase/migrations/0028_calendario_owner_range.sql`):

```sql
alter table calendar_plans
  add column owner text not null default 'comun'
    check (owner in ('olaia', 'alberto', 'comun')),
  add column end_date date;

update calendar_plans set end_date = date where end_date is null;

alter table calendar_plans
  alter column end_date set not null,
  add constraint calendar_plans_end_date_check check (end_date >= date);
```

- `date` keeps its existing meaning and column name — it becomes the **start date** of the plan (no rename, to avoid touching every existing query/reference).
- `end_date` is always set (defaults to equal `date` for a single-day plan, which is how every existing plan already behaves and how new single-day plans will be created).
- `owner` defaults to `'comun'` for the one already-live plan row (if any exist in production) created before this feature shipped.
- No RLS changes needed: existing policies gate on `is_space_member(space_id)` and don't reference these new columns.

## Color scheme

New constant, colocated with the calendar's pure helpers (`src/lib/calendario/plans.ts`), following the same single-source-of-truth pattern as `CATEGORY_COLOR` in `src/lib/viajes/markerCategory.ts`:

```ts
export type PlanOwner = 'olaia' | 'alberto' | 'comun'

export const OWNER_COLOR: Record<PlanOwner, string> = {
  olaia: '#16a34a',  // verde
  alberto: '#eab308', // amarillo
  comun: '#9333ea',  // morado
}

export const OWNER_LABEL: Record<PlanOwner, string> = {
  olaia: 'Olaia',
  alberto: 'Alberto',
  comun: 'Común',
}
```

## Pure helper changes (`src/lib/calendario/plans.ts`)

- `CalendarPlan` type gains `owner: PlanOwner` and `end_date: string`.
- `plansForDate(plans, date)`: range check instead of exact match — a plan is included for `date` when `p.date <= date && date <= p.end_date`. Sort order unchanged (by `time`, nulls last).
- `daysWithPlans` is replaced by a new `ownerColorsForDate(plans, date): Set<PlanOwner>` — for the grid's per-day dot markers, this is computed per day being rendered (the grid already iterates one `monthGridDays()` cell at a time, so no new whole-array precomputation is needed — same cost shape as the current `daysWithPlans().has(date)` check, just returning which owners are present instead of a boolean).
- All functions keep accepting the full `plans` array already loaded for the year (no new fetch pattern — multi-day plans still come from the one `calendar_plans` query in `page.tsx`, which already covers the full 2027 date range).

## UI changes

**`DayPanel.tsx`'s `PlanForm`:**
- Add an owner selector: three buttons/radio options labelled with the literal names — "Olaia" / "Alberto" / "Común" — matching the stored `'olaia' | 'alberto' | 'comun'` values directly. No identity resolution needed (no lookup of which account is logged in, no `profiles` query): since the choice is always explicit and manual, the form just shows the two real names plus "Común". Required, defaults to `'comun'` when adding.
- Add a second date input, "Hasta" (end date), optional — if left blank, `end_date` defaults to the same value as `date` (the existing single-day behavior, unchanged visually from today). Both date inputs get `min="2027-01-01"` / `max="2027-12-31"`, matching the month-nav bounds already enforced elsewhere.
- `handleAdd`/`handleEdit` in `DayPanel.tsx` pass `owner` and `end_date` through to the insert/update calls (the existing `{ error }` checks from the earlier error-handling fix are preserved unchanged).

**Day panel's plan list (`DayPanel.tsx`):**
- Each `<li>` plan row gets a colored left border (`border-l-4`, color from `OWNER_COLOR[plan.owner]`) so the owner is visible at a glance without opening the edit form.

**`CalendarGrid.tsx`:**
- Replace the single blue dot marker (`hasPlan && <span className="... bg-blue-600" />`) with up to three small dots, one per distinct `PlanOwner` present that day (from `ownerColorsForDate`), each colored via `OWNER_COLOR`. Order: olaia, alberto, comun (fixed, so the same owner's dot is always in the same position across days).

## Testing plan

- Unit tests (Vitest) for the updated pure helpers: `plansForDate` range-overlap cases (plan entirely before/after/spanning the queried date, single-day plan unchanged), `ownerColorsForDate` (single owner, multiple owners same day, no plans).
- Migration applied live via `supabase db push`, verified via `supabase db query --linked` (columns exist, constraint rejects `end_date < date`, default backfill correct).
- Full `npm test`, `npm run build`, `npx eslint .`.
- Live Playwright E2E against Alberto's real account (as with the original Calendario spec): create a 3-day plan as "Común", confirm it's marked on all 3 days in the grid with a purple dot and shows in each day's panel; create a same-day plan as "Olaia" and one as "Alberto" on the same day, confirm both colored dots appear together; edit a plan's owner and end date; delete a multi-day plan, confirm it disappears from all its days. Clean up all test data afterward.
