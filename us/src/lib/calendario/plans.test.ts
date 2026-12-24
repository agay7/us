import { describe, it, expect } from 'vitest'
import {
  plansForDate,
  ownerColorsForDate,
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
