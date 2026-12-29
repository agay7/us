import { describe, it, expect } from 'vitest'
import { groupVisitsIntoTrips } from './groupTrips'

function visit(id: string, visitedAt: string | null, placeName: string) {
  return { id, visited_at: visitedAt, places: { id: `place-${placeName}`, name: placeName } }
}

describe('groupVisitsIntoTrips', () => {
  it('groups visits with exactly a 3-day gap into the same trip', () => {
    const visits = [visit('a', '2026-10-30', 'Roma'), visit('b', '2026-11-02', 'Nápoles')]
    const { trips, undated } = groupVisitsIntoTrips(visits)
    expect(undated).toEqual([])
    expect(trips).toHaveLength(1)
    expect(trips[0].startDate).toBe('2026-10-30')
    expect(trips[0].endDate).toBe('2026-11-02')
    expect(trips[0].placeNames).toEqual(['Roma', 'Nápoles'])
  })

  it('splits visits with a 4-day gap into separate trips', () => {
    const visits = [visit('a', '2026-10-30', 'Roma'), visit('b', '2026-11-03', 'Nápoles')]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(2)
  })

  it('chains a real 3-stop trip (Roma, Nápoles, Palermo) into one group', () => {
    const visits = [
      visit('roma', '2026-10-30', 'Roma'),
      visit('napoles', '2026-11-02', 'Nápoles'),
      visit('palermo', '2026-11-05', 'Palermo'),
    ]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(1)
    expect(trips[0].startDate).toBe('2026-10-30')
    expect(trips[0].endDate).toBe('2026-11-05')
    expect(trips[0].placeNames).toEqual(['Roma', 'Nápoles', 'Palermo'])
  })

  it('puts visits with no date in the undated bucket, not in any trip', () => {
    const visits = [visit('a', null, 'Misterio'), visit('b', '2026-10-30', 'Roma')]
    const { trips, undated } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(1)
    expect(undated).toHaveLength(1)
    expect(undated[0].id).toBe('a')
  })

  it('returns a single trip for a single dated visit', () => {
    const { trips } = groupVisitsIntoTrips([visit('a', '2026-01-01', 'Roma')])
    expect(trips).toHaveLength(1)
    expect(trips[0].startDate).toBe('2026-01-01')
    expect(trips[0].endDate).toBe('2026-01-01')
  })

  it('sorts out-of-order input before chaining', () => {
    const visits = [visit('b', '2026-11-02', 'Nápoles'), visit('a', '2026-10-30', 'Roma')]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(1)
    expect(trips[0].placeNames).toEqual(['Roma', 'Nápoles'])
  })

  it('orders trips most-recent-first', () => {
    const visits = [visit('a', '2026-01-01', 'Viejo'), visit('b', '2026-12-01', 'Nuevo')]
    const { trips } = groupVisitsIntoTrips(visits)
    expect(trips).toHaveLength(2)
    expect(trips[0].placeNames).toEqual(['Nuevo'])
    expect(trips[1].placeNames).toEqual(['Viejo'])
  })
})
