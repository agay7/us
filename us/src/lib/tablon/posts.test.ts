import { describe, it, expect } from 'vitest'
import {
  isActiveAnnouncement,
  sortAnnouncements,
  timeAgo,
  weekStartLocal,
  shiftWeek,
  weekDays,
  announcementsOnDate,
  bookProgressPercent,
  formatPrice,
  formatEventDate,
  reviewMetaLine,
  type PostRow,
} from './posts'

const NOW = new Date('2026-12-23T12:00:00Z').getTime()
const DAY = 24 * 60 * 60 * 1000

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
    created_at: new Date(NOW).toISOString(),
    profiles: null,
    photo_path: null,
    total_pages: null,
    place: null,
    event_date: null,
    price: null,
    favorite_character: null,
    ...over,
  }
}

describe('isActiveAnnouncement', () => {
  it('is active when posted today', () => {
    expect(isActiveAnnouncement(post({ created_at: new Date(NOW).toISOString() }), NOW)).toBe(true)
  })

  it('is not active the next day unless pinned', () => {
    const yesterday = post({ created_at: new Date(NOW - DAY).toISOString() })
    expect(isActiveAnnouncement(yesterday, NOW)).toBe(false)
    expect(isActiveAnnouncement({ ...yesterday, is_pinned: true }, NOW)).toBe(true)
  })
})

describe('sortAnnouncements', () => {
  it('puts pinned announcements first, each group newest first', () => {
    const a = post({ id: 'a', created_at: new Date(NOW - 1000).toISOString() })
    const b = post({ id: 'b', created_at: new Date(NOW).toISOString() })
    const pinned = post({ id: 'c', is_pinned: true, created_at: new Date(NOW - 2000).toISOString() })
    expect(sortAnnouncements([a, b, pinned], NOW).map((p) => p.id)).toEqual(['c', 'b', 'a'])
  })

  it('excludes reviews and expired announcements', () => {
    const review = post({ id: 'r', kind: 'review' })
    const expired = post({ id: 'e', created_at: new Date(NOW - DAY).toISOString() })
    expect(sortAnnouncements([review, expired], NOW)).toEqual([])
  })
})

describe('timeAgo', () => {
  it('describes elapsed time in Spanish', () => {
    expect(timeAgo(new Date(NOW - 30 * 1000).toISOString(), NOW)).toBe('ahora')
    expect(timeAgo(new Date(NOW - 5 * 60 * 1000).toISOString(), NOW)).toBe('hace 5 min')
    expect(timeAgo(new Date(NOW - 3 * 3600 * 1000).toISOString(), NOW)).toBe('hace 3 h')
    expect(timeAgo(new Date(NOW - 1 * DAY).toISOString(), NOW)).toBe('ayer')
    expect(timeAgo(new Date(NOW - 4 * DAY).toISOString(), NOW)).toBe('hace 4 días')
  })
})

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

describe('bookProgressPercent', () => {
  it('is 0 at page 0', () => {
    expect(bookProgressPercent(0, 400)).toBe(0)
  })

  it('rounds a partial fraction', () => {
    expect(bookProgressPercent(50, 400)).toBe(13) // 12.5 -> rounds to 13
  })

  it('is 100 exactly at the total', () => {
    expect(bookProgressPercent(400, 400)).toBe(100)
  })

  it('clamps above the total to 100', () => {
    expect(bookProgressPercent(450, 400)).toBe(100)
  })

  it('is 0 when totalPages is 0 (avoids dividing by zero)', () => {
    expect(bookProgressPercent(10, 0)).toBe(0)
  })
})

describe('formatPrice', () => {
  it('formats a euro amount with two decimals and the € sign', () => {
    // es-ES uses a non-breaking space (U+00A0) before the euro sign.
    expect(formatPrice(25)).toBe('25,00 €')
    expect(formatPrice(9.5)).toBe('9,50 €')
  })
})

describe('formatEventDate', () => {
  it('formats a plain YYYY-MM-DD date as day + short month, in local time', () => {
    expect(formatEventDate('2027-03-12')).toBe('12 mar')
  })

  it('does not shift the day backward near a timezone boundary', () => {
    // A naive `new Date('2027-01-01')` is parsed as UTC midnight, which is
    // still 2026-12-31 in any timezone behind UTC. formatEventDate must
    // parse the Y/M/D parts directly instead, so this always reads "1 ene".
    expect(formatEventDate('2027-01-01')).toBe('1 ene')
  })
})

describe('reviewMetaLine', () => {
  it('includes place, formatted date, formatted price, and favorite character when all are present', () => {
    const p = post({
      place: 'Bar Pepe',
      event_date: '2027-03-12',
      price: 25,
      favorite_character: 'Ripley',
    })
    expect(reviewMetaLine(p)).toEqual(['Bar Pepe', '12 mar', '25,00 €', 'Ripley'])
  })

  it('omits fields that are null, in the same relative order', () => {
    const p = post({ place: 'Bar Pepe', event_date: null, price: null, favorite_character: null })
    expect(reviewMetaLine(p)).toEqual(['Bar Pepe'])
  })

  it('returns an empty array when nothing is set', () => {
    expect(reviewMetaLine(post({}))).toEqual([])
  })
})
