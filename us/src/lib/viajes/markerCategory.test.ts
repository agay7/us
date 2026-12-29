import { describe, it, expect } from 'vitest'
import { getMarkerCategory, countPlacesByCategory, type MarkerCategory } from './markerCategory'

const ME = 'user-me'
const PARTNER = 'user-partner'

describe('getMarkerCategory', () => {
  it('returns "together" when a single visit has both participants', () => {
    expect(getMarkerCategory([[ME, PARTNER]], ME)).toBe('together')
  })

  it('returns "me" when the only participant across all visits is the current user', () => {
    expect(getMarkerCategory([[ME]], ME)).toBe('me')
  })

  it('returns "partner" when the only participant across all visits is someone else', () => {
    expect(getMarkerCategory([[PARTNER]], ME)).toBe('partner')
  })

  it('returns "together" when the place has separate solo visits by each person', () => {
    expect(getMarkerCategory([[ME], [PARTNER]], ME)).toBe('together')
  })

  it('returns "me" when the current user visited the same place solo more than once', () => {
    expect(getMarkerCategory([[ME], [ME]], ME)).toBe('me')
  })
})

describe('countPlacesByCategory', () => {
  it('counts 0 for an empty map', () => {
    expect(countPlacesByCategory(new Map())).toEqual({ all: 0, together: 0, me: 0, partner: 0 })
  })

  it('counts each category plus a running total in "all"', () => {
    const map = new Map<string, MarkerCategory>([
      ['p1', 'together'],
      ['p2', 'me'],
      ['p3', 'me'],
      ['p4', 'partner'],
    ])
    expect(countPlacesByCategory(map)).toEqual({ all: 4, together: 1, me: 2, partner: 1 })
  })
})
