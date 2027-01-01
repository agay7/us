export type PostKind = 'announcement' | 'review'
export type PostCategory = 'cervezas' | 'restaurantes' | 'libros' | 'peliculas'

export type PostRow = {
  id: string
  kind: PostKind
  title: string | null
  body: string
  category: PostCategory | null
  rating: number | null
  is_pinned: boolean
  created_by: string
  created_at: string
  profiles: { display_name: string | null } | null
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
