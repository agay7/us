import { describe, it, expect } from 'vitest'
import { isActiveAnnouncement, sortAnnouncements, timeAgo, type PostRow } from './posts'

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
