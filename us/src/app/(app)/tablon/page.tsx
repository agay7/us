'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/client'
import {
  CATEGORY_LABEL,
  featuredRecommendation,
  formatAverage,
  reviewStats,
  stars,
  timeAgo,
  type PostCategory,
  type PostKind,
  type PostRow,
} from '@/lib/tablon/posts'
import PostForm, { type PostFormValues } from './PostForm'

type Tab = 'anuncios' | 'resenas'
type Composer = { kind: PostKind; about?: PostRow } | null

export default function TablonPage() {
  const spaceId = useSpaceId()
  const [tab, setTab] = useState<Tab>('anuncios')
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composer, setComposer] = useState<Composer>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | PostCategory>('all')
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('posts')
      .select('id, kind, title, body, category, rating, about_post_id, created_by, created_at, profiles(display_name)')
      .eq('space_id', spaceId)
      .order('created_at', { ascending: false })

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(userData.user?.id ?? null)
    setLoadError(error ? 'No se ha podido cargar el tablón.' : null)
    setPosts((data as unknown as PostRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  function openComposer(next: Composer) {
    setFormError(null)
    setComposer(next)
  }

  async function handleSubmit(values: PostFormValues) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()
    const { error } = await supabase.rpc('create_post', {
      p_space_id: spaceId,
      p_kind: values.kind,
      p_title: values.title,
      p_body: values.body,
      p_category: values.category,
      p_rating: values.rating,
      p_about_post_id: composer?.about?.id ?? null,
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido publicar. Inténtalo de nuevo.')
      return
    }
    if (values.kind === 'review') setTab('resenas')
    else setTab('anuncios')
    setComposer(null)
    load()
  }

  async function handleDelete(postId: string) {
    if (!window.confirm('¿Eliminar esta publicación? No se puede deshacer.')) return
    const supabase = createClient()
    const { error } = await supabase.rpc('delete_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido eliminar.')
      return
    }
    load()
  }

  if (loading) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  const featured = featuredRecommendation(posts)
  const reviews = posts.filter((p) => p.kind === 'review')
  const featuredReviews = featured ? reviews.filter((r) => r.about_post_id === featured.id) : []
  const featuredStats = reviewStats(featuredReviews)
  const feed = posts.filter((p) => p.kind !== 'review' && p.id !== featured?.id)
  const shownReviews = reviews.filter((r) => filter === 'all' || r.category === filter)

  const authorOf = (p: PostRow) => (p.created_by === currentUserId ? 'Tú' : (p.profiles?.display_name ?? 'Tu pareja'))

  const deleteButton = (p: PostRow) =>
    p.created_by === currentUserId ? (
      <button
        type="button"
        onClick={() => handleDelete(p.id)}
        aria-label="Eliminar publicación"
        className="text-xs text-gray-500 underline"
      >
        Eliminar
      </button>
    ) : null

  return (
    <main className="pb-4">
      <h1 className="p-3 pb-0 pr-16 text-2xl font-bold">Tablón</h1>

      <div role="tablist" className="mt-2 flex border-b border-gray-200">
        {(
          [
            ['anuncios', 'Anuncios'],
            ['resenas', 'Reseñas'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex-1 py-2 text-sm font-semibold ${
              tab === id ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-500'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 p-3">
        {loadError && <p className="text-sm text-red-600">{loadError}</p>}

        {composer && (
          <PostForm
            key={`${composer.kind}-${composer.about?.id ?? 'new'}`}
            kind={composer.kind}
            initialTitle={composer.about?.title ?? ''}
            initialCategory={composer.about?.category ?? 'comida'}
            lockTitle={!!composer.about}
            busy={busy}
            error={formError}
            onSubmit={handleSubmit}
            onCancel={() => setComposer(null)}
          />
        )}

        {tab === 'anuncios' && (
          <>
            {featured && (
              <section className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-gray-900">
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                  Recomendación de la semana
                </p>
                <h2 className="mt-1 text-base font-bold">{featured.title}</h2>
                <p className="text-xs text-gray-600">
                  {authorOf(featured)} · {timeAgo(featured.created_at)}
                  {featured.category && ` · ${CATEGORY_LABEL[featured.category]}`}
                  {featuredStats.average !== null &&
                    ` · ${stars(featuredStats.average)} ${formatAverage(featuredStats.average)} (${featuredStats.count})`}
                </p>
                <p className="mt-1 text-sm">{featured.body}</p>
                <div className="mt-2 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openComposer({ kind: 'review', about: featured })}
                    className="rounded border border-blue-600 px-3 py-1 text-xs text-blue-600"
                  >
                    Reseñar
                  </button>
                  {deleteButton(featured)}
                </div>
              </section>
            )}

            {feed.length === 0 && !featured && (
              <p className="text-sm text-gray-500">Aún no hay nada. Publica el primer anuncio.</p>
            )}

            {feed.map((p) => (
              <article key={p.id} className="rounded-xl bg-gray-100 p-3 text-gray-900">
                {p.kind === 'recommendation' && (
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                    Recomendación · {p.title}
                  </p>
                )}
                <p className="text-sm">{p.body}</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-xs text-gray-600">
                    {authorOf(p)} · {timeAgo(p.created_at)}
                  </p>
                  {deleteButton(p)}
                </div>
              </article>
            ))}

            {!composer && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => openComposer({ kind: 'announcement' })}
                  className="flex-1 rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white"
                >
                  + Publicar anuncio
                </button>
                <button
                  type="button"
                  onClick={() => openComposer({ kind: 'recommendation' })}
                  className="flex-1 rounded-lg border border-blue-600 py-2 text-sm font-semibold text-blue-600"
                >
                  + Recomendar
                </button>
              </div>
            )}
          </>
        )}

        {tab === 'resenas' && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'comida', 'lugares', 'series_pelis'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFilter(c)}
                  aria-pressed={filter === c}
                  className={`rounded-full px-3 py-1 text-xs ${
                    filter === c ? 'bg-blue-600 text-white' : 'border bg-white text-gray-700'
                  }`}
                >
                  {c === 'all' ? 'Todo' : CATEGORY_LABEL[c]}
                </button>
              ))}
            </div>

            {shownReviews.length === 0 && <p className="text-sm text-gray-500">Aún no hay reseñas.</p>}

            {shownReviews.map((r) => (
              <article key={r.id} className="rounded-xl bg-gray-100 p-3 text-gray-900">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-sm font-semibold">{r.title}</h2>
                  <span className="shrink-0 text-sm text-amber-600" aria-label={`${r.rating} de 5`}>
                    {stars(r.rating ?? 0)}
                  </span>
                </div>
                <p className="text-xs text-gray-600">
                  {r.category && `${CATEGORY_LABEL[r.category]} · `}
                  {authorOf(r)} · {timeAgo(r.created_at)}
                </p>
                <p className="mt-1 text-sm">{r.body}</p>
                <div className="mt-1 text-right">{deleteButton(r)}</div>
              </article>
            ))}

            {!composer && (
              <button
                type="button"
                onClick={() => openComposer({ kind: 'review' })}
                className="rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white"
              >
                + Nueva reseña
              </button>
            )}
          </>
        )}
      </div>
    </main>
  )
}
