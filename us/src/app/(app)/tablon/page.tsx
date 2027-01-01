'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY_LABEL, timeAgo, type PostCategory, type PostRow } from '@/lib/tablon/posts'
import PostForm, { type PostFormValues } from '@/components/PostForm'

const CATEGORIES: PostCategory[] = ['cervezas', 'restaurantes', 'libros', 'peliculas']

export default function TablonPage() {
  const spaceId = useSpaceId()
  const [category, setCategory] = useState<PostCategory>('cervezas')
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('posts')
      .select('id, kind, title, body, category, rating, is_pinned, created_by, created_at, profiles(display_name)')
      .eq('space_id', spaceId)
      .eq('kind', 'review')
      .order('created_at', { ascending: false })

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(userData.user?.id ?? null)
    setLoadError(error ? 'No se han podido cargar las reseñas.' : null)
    setPosts((data as unknown as PostRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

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
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido publicar. Inténtalo de nuevo.')
      return
    }
    setCategory(values.category as PostCategory)
    setComposerOpen(false)
    load()
  }

  async function handleDelete(postId: string) {
    if (!window.confirm('¿Eliminar esta reseña? No se puede deshacer.')) return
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

  const shown = posts.filter((p) => p.category === category)
  const authorOf = (p: PostRow) => (p.created_by === currentUserId ? 'Tú' : (p.profiles?.display_name ?? 'Tu pareja'))

  return (
    <main className="pb-4">
      <h1 className="p-3 pb-0 pr-16 text-2xl font-bold">Reseñas</h1>

      <div role="tablist" className="mt-2 flex border-b border-gray-200">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            role="tab"
            aria-selected={category === c}
            onClick={() => setCategory(c)}
            className={`flex-1 py-2 text-xs font-semibold ${
              category === c ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-500'
            }`}
          >
            {CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 p-3">
        {loadError && <p className="text-sm text-red-600">{loadError}</p>}

        {composerOpen && (
          <PostForm
            key={category}
            kind="review"
            initialCategory={category}
            busy={busy}
            error={formError}
            onSubmit={handleSubmit}
            onCancel={() => setComposerOpen(false)}
          />
        )}

        {shown.length === 0 && <p className="text-sm text-gray-500">Aún no hay reseñas.</p>}

        {shown.map((r) => (
          <article key={r.id} className="rounded-xl bg-gray-100 p-3 text-gray-900">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-sm font-semibold">{r.title}</h2>
              <span className="shrink-0 text-sm font-semibold text-blue-700">{r.rating}/10</span>
            </div>
            <p className="text-xs text-gray-600">
              {authorOf(r)} · {timeAgo(r.created_at)}
            </p>
            <p className="mt-1 text-sm">{r.body}</p>
            <div className="mt-1 text-right">
              {r.created_by === currentUserId && (
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  aria-label="Eliminar publicación"
                  className="text-xs text-gray-500 underline"
                >
                  Eliminar
                </button>
              )}
            </div>
          </article>
        ))}

        {!composerOpen && (
          <button
            type="button"
            onClick={() => {
              setFormError(null)
              setComposerOpen(true)
            }}
            className="rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white"
          >
            + Nueva reseña
          </button>
        )}
      </div>
    </main>
  )
}
