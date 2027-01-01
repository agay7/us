'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/client'
import { usePartnerInfo } from '@/lib/usePartnerName'
import { sortAnnouncements, timeAgo, weekStartLocal, type PostRow } from '@/lib/tablon/posts'
import Avatar from '@/components/Avatar'
import PostForm, { type PostFormValues } from '@/components/PostForm'
import WeekStrip from './WeekStrip'

export default function InicioPage() {
  const spaceId = useSpaceId()
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const { partnerId, partnerName } = usePartnerInfo(spaceId, currentUserId)
  const [spaceName, setSpaceName] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [weekStart, setWeekStart] = useState(weekStartLocal())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const uid = userData.user?.id ?? null
    const [{ data: spaceData }, { data: postsData, error: postsError }] = await Promise.all([
      supabase.from('spaces').select('name').eq('id', spaceId).maybeSingle(),
      supabase
        .from('posts')
        .select('id, kind, title, body, category, rating, is_pinned, created_by, created_at, profiles(display_name)')
        .eq('space_id', spaceId)
        .eq('kind', 'announcement')
        .order('created_at', { ascending: false }),
    ])

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(uid)
    setSpaceName((spaceData as { name: string } | null)?.name ?? null)
    setLoadError(postsError ? 'No se han podido cargar los anuncios.' : null)
    setPosts((postsData as unknown as PostRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  function nameFor(userId: string): string {
    if (userId === currentUserId) return 'Tú'
    return partnerName ?? 'Tu pareja'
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
    })
    setBusy(false)
    if (error) {
      setFormError('No se ha podido publicar. Inténtalo de nuevo.')
      return
    }
    setComposerOpen(false)
    load()
  }

  async function handleTogglePin(postId: string) {
    const supabase = createClient()
    const { error } = await supabase.rpc('toggle_pin_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido fijar el anuncio.')
      load()
      return
    }
    load()
  }

  async function handleDelete(postId: string) {
    if (!window.confirm('¿Eliminar este anuncio? No se puede deshacer.')) return
    const supabase = createClient()
    const { error } = await supabase.rpc('delete_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido eliminar.')
      load()
      return
    }
    load()
  }

  if (loading || currentUserId === null) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  const active = sortAnnouncements(posts)

  return (
    <main className="pb-4">
      <div className="flex items-center gap-3 p-3 pb-0 pr-16">
        <div className="flex -space-x-2">
          {currentUserId && <Avatar userId={currentUserId} name="Tú" size={36} />}
          {partnerId && <Avatar userId={partnerId} name={partnerName ?? ''} size={36} />}
        </div>
        <h1 className="truncate text-2xl font-bold">{spaceName ?? 'Inicio'}</h1>
      </div>

      <div className="flex flex-col gap-3 p-3">
        {loadError && <p className="text-sm text-red-600">{loadError}</p>}

        {composerOpen && (
          <PostForm
            kind="announcement"
            busy={busy}
            error={formError}
            onSubmit={handleSubmit}
            onCancel={() => setComposerOpen(false)}
          />
        )}

        {!composerOpen && (
          <button
            type="button"
            onClick={() => {
              setFormError(null)
              setComposerOpen(true)
            }}
            className="rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white"
          >
            + Publicar anuncio
          </button>
        )}

        {active.length === 0 && <p className="text-sm text-gray-500">Aún no hay anuncios hoy.</p>}

        {active.map((p) => (
          <article key={p.id} className="rounded-xl bg-gray-100 p-3 text-gray-900">
            <p className="text-sm">{p.body}</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-xs text-gray-600">
                {nameFor(p.created_by)} · {timeAgo(p.created_at)}
              </p>
              <div className="flex shrink-0 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleTogglePin(p.id)}
                  aria-pressed={p.is_pinned}
                  aria-label={p.is_pinned ? 'Desfijar' : 'Fijar'}
                  className={p.is_pinned ? 'text-blue-600' : 'text-gray-500'}
                >
                  📌
                </button>
                <button type="button" onClick={() => handleDelete(p.id)} className="text-gray-500 underline">
                  Eliminar
                </button>
              </div>
            </div>
          </article>
        ))}

        <WeekStrip
          posts={posts}
          weekStart={weekStart}
          onWeekChange={(w) => {
            setWeekStart(w)
            setSelectedDate(null)
          }}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          nameFor={nameFor}
        />
      </div>
    </main>
  )
}
