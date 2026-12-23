export type PostKind = 'announcement' | 'recommendation' | 'review'
export type PostCategory = 'comida' | 'lugares' | 'series_pelis'

export type PostRow = {
  id: string
  kind: PostKind
  title: string | null
  body: string
  category: PostCategory | null
  rating: number | null
  about_post_id: string | null
  created_by: string
  created_at: string
  profiles: { display_name: string | null } | null
}

export const CATEGORY_LABEL: Record<PostCategory, string> = {
  comida: 'Comida',
  lugares: 'Lugares',
  series_pelis: 'Series y pelis',
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Newest recommendation from the last 7 days, or null. */
export function featuredRecommendation(posts: PostRow[], now: number = Date.now()): PostRow | null {
  const recent = posts
    .filter((p) => p.kind === 'recommendation' && now - new Date(p.created_at).getTime() <= WEEK_MS)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  return recent[0] ?? null
}

/** Most recent announcements, newest first. */
export function recentAnnouncements(posts: PostRow[], limit = 2): PostRow[] {
  return posts
    .filter((p) => p.kind === 'announcement')
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, limit)
}

export function reviewStats(reviews: { rating: number | null }[]): {
  count: number
  average: number | null
} {
  const rated = reviews.filter((r): r is { rating: number } => r.rating !== null)
  if (rated.length === 0) return { count: 0, average: null }
  const sum = rated.reduce((acc, r) => acc + r.rating, 0)
  return { count: rated.length, average: Math.round((sum / rated.length) * 10) / 10 }
}

/** "★★★★☆" for a 1-5 rating. */
export function stars(rating: number): string {
  const full = Math.max(0, Math.min(5, Math.round(rating)))
  return '★'.repeat(full) + '☆'.repeat(5 - full)
}

export function formatAverage(average: number): string {
  return average.toFixed(1).replace('.', ',')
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
