export type DatedVisit = {
  visited_at: string | null
  places: { id: string; name: string } | null
}

export type TripGroup<T> = {
  startDate: string
  endDate: string
  placeNames: string[]
  visits: T[]
}

const GAP_DAYS = 3
const DAY_MS = 24 * 60 * 60 * 1000

export function groupVisitsIntoTrips<T extends DatedVisit>(
  visits: T[]
): { trips: TripGroup<T>[]; undated: T[] } {
  const undated = visits.filter((v) => v.visited_at === null)
  const dated = visits
    .filter((v) => v.visited_at !== null)
    .sort((a, b) => a.visited_at!.localeCompare(b.visited_at!))

  const trips: TripGroup<T>[] = []
  let current: T[] = []

  for (const v of dated) {
    if (current.length === 0) {
      current = [v]
      continue
    }

    const prevDate = new Date(`${current[current.length - 1].visited_at}T00:00:00Z`)
    const thisDate = new Date(`${v.visited_at}T00:00:00Z`)
    const gapDays = (thisDate.getTime() - prevDate.getTime()) / DAY_MS

    if (gapDays > GAP_DAYS) {
      trips.push(toTripGroup(current))
      current = [v]
    } else {
      current.push(v)
    }
  }
  if (current.length > 0) {
    trips.push(toTripGroup(current))
  }

  return { trips: trips.reverse(), undated }
}

function toTripGroup<T extends DatedVisit>(visits: T[]): TripGroup<T> {
  const placeNames: string[] = []
  for (const v of visits) {
    if (v.places && !placeNames.includes(v.places.name)) {
      placeNames.push(v.places.name)
    }
  }
  return {
    startDate: visits[0].visited_at!,
    endDate: visits[visits.length - 1].visited_at!,
    placeNames,
    visits,
  }
}
