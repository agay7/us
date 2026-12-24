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
