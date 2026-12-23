import { describe, it, expect } from 'vitest'
import { featuredRecommendation, recentAnnouncements, reviewStats, stars, formatAverage, timeAgo, type PostRow } from './posts'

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
    about_post_id: null,
    created_by: 'u',
    created_at: new Date(NOW).toISOString(),
    profiles: null,
    ...over,
  }
}

describe('featuredRecommendation', () => {
  it('returns the newest recommendation from the last 7 days', () => {
    const old = post({ id: 'a', kind: 'recommendation', created_at: new Date(NOW - 2 * DAY).toISOString() })
    const newer = post({ id: 'b', kind: 'recommendation', created_at: new Date(NOW - 1 * DAY).toISOString() })
    expect(featuredRecommendation([old, newer], NOW)?.id).toBe('b')
  })

  it('ignores recommendations older than 7 days and other kinds', () => {
    const stale = post({ kind: 'recommendation', created_at: new Date(NOW - 8 * DAY).toISOString() })
    const notReco = post({ kind: 'review' })
    expect(featuredRecommendation([stale, notReco], NOW)).toBeNull()
  })
})

describe('recentAnnouncements', () => {
  it('returns announcements newest first, capped at the limit', () => {
    const a = post({ id: 'a', kind: 'announcement', created_at: new Date(NOW - 2 * DAY).toISOString() })
    const b = post({ id: 'b', kind: 'announcement', created_at: new Date(NOW - 1 * DAY).toISOString() })
    const c = post({ id: 'c', kind: 'announcement', created_at: new Date(NOW).toISOString() })
    const other = post({ id: 'd', kind: 'recommendation' })
    expect(recentAnnouncements([a, b, c, other], 2).map((p) => p.id)).toEqual(['c', 'b'])
  })

  it('returns an empty array when there are none', () => {
    expect(recentAnnouncements([post({ kind: 'review' })])).toEqual([])
  })
})

describe('reviewStats', () => {
  it('averages ratings to one decimal', () => {
    expect(reviewStats([{ rating: 4 }, { rating: 5 }])).toEqual({ count: 2, average: 4.5 })
    expect(reviewStats([{ rating: 4 }, { rating: 4 }, { rating: 5 }])).toEqual({ count: 3, average: 4.3 })
  })

  it('handles no reviews', () => {
    expect(reviewStats([])).toEqual({ count: 0, average: null })
  })
})

describe('formatting', () => {
  it('draws stars', () => {
    expect(stars(4)).toBe('★★★★☆')
    expect(stars(5)).toBe('★★★★★')
  })

  it('uses a decimal comma', () => {
    expect(formatAverage(4.5)).toBe('4,5')
  })

  it('describes elapsed time in Spanish', () => {
    expect(timeAgo(new Date(NOW - 30 * 1000).toISOString(), NOW)).toBe('ahora')
    expect(timeAgo(new Date(NOW - 5 * 60 * 1000).toISOString(), NOW)).toBe('hace 5 min')
    expect(timeAgo(new Date(NOW - 3 * 3600 * 1000).toISOString(), NOW)).toBe('hace 3 h')
    expect(timeAgo(new Date(NOW - 1 * DAY).toISOString(), NOW)).toBe('ayer')
    expect(timeAgo(new Date(NOW - 4 * DAY).toISOString(), NOW)).toBe('hace 4 días')
  })
})
