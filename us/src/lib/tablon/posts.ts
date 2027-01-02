export type PostKind = 'announcement' | 'review'
export type PostCategory = 'cervezas' | 'restaurantes' | 'libros' | 'peliculas'

export type PostRow = {
  id: string
  kind: PostKind
  title: string | null
  body: string | null
  category: PostCategory | null
  rating: number | null
  is_pinned: boolean
  created_by: string
  created_at: string
  profiles: { display_name: string | null } | null
  photo_path: string | null
  total_pages: number | null
  place: string | null
  event_date: string | null
  price: number | null
  favorite_character: string | null
}

export const CATEGORY_LABEL: Record<PostCategory, string> = {
  cervezas: 'Cervezas',
  restaurantes: 'Restaurantes',
  libros: 'Libros',
  peliculas: 'Películas',
}

/** True if an announcement should still show: pinned, or posted today (local calendar day). */
export function isActiveAnnouncement(post: PostRow, now: number = Date.now()): boolean {
  if (post.is_pinned) return true
  const posted = new Date(post.created_at)
  const today = new Date(now)
  return (
    posted.getFullYear() === today.getFullYear() &&
    posted.getMonth() === today.getMonth() &&
    posted.getDate() === today.getDate()
  )
}

/** Active announcements only, pinned first, each group newest first. */
export function sortAnnouncements(posts: PostRow[], now: number = Date.now()): PostRow[] {
  return posts
    .filter((p) => p.kind === 'announcement' && isActiveAnnouncement(p, now))
    .sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    })
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'ahora'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'ayer'
  if (days < 30) return `hace ${days} días`
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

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

export type BookProgressRow = { post_id: string; user_id: string; current_page: number }

/** Reading progress as a clamped 0-100 integer percentage. */
export function bookProgressPercent(currentPage: number, totalPages: number): number {
  if (totalPages <= 0) return 0
  const pct = Math.round((currentPage / totalPages) * 100)
  return Math.min(100, Math.max(0, pct))
}

/** A euro amount formatted as "25,00 €" (es-ES locale). */
export function formatPrice(price: number): string {
  return price.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
}

/**
 * Short es-ES date, e.g. "12 mar", from a plain 'YYYY-MM-DD' date string.
 * Parses the Y/M/D parts directly instead of `new Date(dateStr)`, which
 * treats a bare date string as UTC midnight and can read a day early in
 * any timezone behind UTC.
 */
export function formatEventDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

/** Ordered, non-empty meta fragments for a review card's summary line. */
export function reviewMetaLine(post: PostRow): string[] {
  const parts: string[] = []
  if (post.place) parts.push(post.place)
  if (post.event_date) parts.push(formatEventDate(post.event_date))
  if (post.price !== null) parts.push(formatPrice(post.price))
  if (post.favorite_character) parts.push(post.favorite_character)
  return parts
}
