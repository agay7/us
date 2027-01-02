'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSpaceId } from '@/lib/space-context'
import { usePartnerInfo } from '@/lib/usePartnerName'
import { createClient } from '@/lib/supabase/client'
import { CATEGORY_LABEL, timeAgo, reviewMetaLine, type BookProgressRow, type PostCategory, type PostRow } from '@/lib/tablon/posts'
import PostForm, { type PostFormValues } from '@/components/PostForm'
import BookCard from './BookCard'
import ReviewPhoto from './ReviewPhoto'

const CATEGORIES: PostCategory[] = ['cervezas', 'restaurantes', 'libros', 'peliculas']

export default function TablonPage() {
  const spaceId = useSpaceId()
  const [category, setCategory] = useState<PostCategory>('cervezas')
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [posts, setPosts] = useState<PostRow[]>([])
  const [bookProgress, setBookProgress] = useState<BookProgressRow[]>([])
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [savingPostIds, setSavingPostIds] = useState<Set<string>>(new Set())
  const [progressErrors, setProgressErrors] = useState<Record<string, string | null>>({})
  const [uploadingPhotoIds, setUploadingPhotoIds] = useState<Set<string>>(new Set())
  const [photoErrors, setPhotoErrors] = useState<Record<string, string | null>>({})
  const requestIdRef = useRef(0)

  const { partnerId, partnerName } = usePartnerInfo(spaceId, currentUserId)

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const supabase = createClient()

    const { data: userData } = await supabase.auth.getUser()
    const [{ data, error }, { data: progressData }] = await Promise.all([
      supabase
        .from('posts')
        .select(
          'id, kind, title, body, category, rating, is_pinned, created_by, created_at, photo_path, total_pages, place, event_date, price, favorite_character, profiles(display_name)'
        )
        .eq('space_id', spaceId)
        .eq('kind', 'review')
        .order('created_at', { ascending: false }),
      supabase.from('book_progress').select('post_id, user_id, current_page').eq('space_id', spaceId),
    ])

    if (requestId !== requestIdRef.current) return // a newer request already landed; discard this stale response

    setCurrentUserId(userData.user?.id ?? null)
    setLoadError(error ? 'No se han podido cargar las reseñas.' : null)
    setPosts((data as unknown as PostRow[]) ?? [])
    setBookProgress((progressData as BookProgressRow[]) ?? [])
    setLoading(false)
  }, [spaceId])

  useEffect(() => {
    load()
  }, [load])

  // Batch-resolve signed URLs for every post's photo in one call, same
  // pattern as CalendarGrid.tsx's day-photo thumbnails. Every category can
  // have a photo now, not just libros.
  useEffect(() => {
    const withPhoto = posts.filter((p) => p.photo_path)
    if (withPhoto.length === 0) {
      setPhotoUrls({})
      return
    }
    let cancelled = false
    const supabase = createClient()
    supabase.storage
      .from('post-photos')
      .createSignedUrls(
        withPhoto.map((p) => p.photo_path as string),
        3600
      )
      .then(({ data }) => {
        if (cancelled || !data) return
        const map: Record<string, string> = {}
        withPhoto.forEach((p, index) => {
          const url = data[index]?.signedUrl
          if (url) map[p.id] = url
        })
        setPhotoUrls(map)
      })
    return () => {
      cancelled = true
    }
  }, [posts])

  async function handleSubmit(values: PostFormValues) {
    setBusy(true)
    setFormError(null)
    const supabase = createClient()

    const isReview = values.kind === 'review'
    const id = isReview ? crypto.randomUUID() : undefined
    let photoPath: string | null = null

    if (isReview && values.coverFile && id) {
      const { error: uploadError } = await supabase.storage
        .from('post-photos')
        .upload(`${spaceId}/${id}`, values.coverFile)
      if (uploadError) {
        setBusy(false)
        setFormError('No se ha podido subir la foto. Inténtalo de nuevo.')
        return
      }
      photoPath = `${spaceId}/${id}`
    }

    const { error } = await supabase.rpc('create_post', {
      p_space_id: spaceId,
      p_kind: values.kind,
      p_title: values.title,
      p_body: values.body,
      p_category: values.category,
      p_rating: values.rating,
      p_photo_path: photoPath,
      p_total_pages: values.totalPages,
      p_id: id ?? null,
      p_place: values.place,
      p_event_date: values.eventDate,
      p_price: values.price,
      p_favorite_character: values.favoriteCharacter,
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
    const post = posts.find((p) => p.id === postId)
    const supabase = createClient()
    const { error } = await supabase.rpc('delete_post', { p_post_id: postId })
    if (error) {
      alert('No se ha podido eliminar.')
      return
    }
    if (post?.photo_path) {
      await supabase.storage.from('post-photos').remove([post.photo_path])
    }
    load()
  }

  async function handleSaveProgress(postId: string, page: number) {
    if (!currentUserId) return
    setSavingPostIds((prev) => new Set(prev).add(postId))
    setProgressErrors((prev) => ({ ...prev, [postId]: null }))
    const supabase = createClient()
    const { error } = await supabase.from('book_progress').upsert(
      {
        space_id: spaceId,
        post_id: postId,
        user_id: currentUserId,
        current_page: page,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'post_id,user_id' }
    )
    setSavingPostIds((prev) => {
      const next = new Set(prev)
      next.delete(postId)
      return next
    })
    if (error) {
      setProgressErrors((prev) => ({ ...prev, [postId]: 'No se ha podido guardar el progreso.' }))
      return
    }
    load()
  }

  async function handlePhotoUpload(postId: string, file: File) {
    setUploadingPhotoIds((prev) => new Set(prev).add(postId))
    setPhotoErrors((prev) => ({ ...prev, [postId]: null }))
    const supabase = createClient()
    const path = `${spaceId}/${postId}`

    const { error: uploadError } = await supabase.storage.from('post-photos').upload(path, file, { upsert: true })
    if (uploadError) {
      setUploadingPhotoIds((prev) => {
        const next = new Set(prev)
        next.delete(postId)
        return next
      })
      setPhotoErrors((prev) => ({ ...prev, [postId]: 'No se ha podido subir la foto.' }))
      return
    }

    const { error: rpcError } = await supabase.rpc('update_post_photo', { p_post_id: postId, p_photo_path: path })
    setUploadingPhotoIds((prev) => {
      const next = new Set(prev)
      next.delete(postId)
      return next
    })
    if (rpcError) {
      setPhotoErrors((prev) => ({ ...prev, [postId]: 'No se ha podido guardar la foto.' }))
      return
    }
    load()
  }

  if (loading) {
    return <p className="p-4 text-sm text-gray-500">Cargando...</p>
  }

  const shown = posts.filter((p) => p.category === category)
  const authorOf = (p: PostRow) => (p.created_by === currentUserId ? 'Tú' : (p.profiles?.display_name ?? 'Tu pareja'))
  const pageFor = (postId: string, userId: string | null) =>
    bookProgress.find((r) => r.post_id === postId && r.user_id === userId)?.current_page ?? 0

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
            {r.category === 'libros' ? (
              <BookCard
                post={r}
                photoUrl={photoUrls[r.id] ?? null}
                currentUserPage={pageFor(r.id, currentUserId)}
                partnerName={partnerName ?? 'Tu pareja'}
                partnerPage={pageFor(r.id, partnerId)}
                onSaveProgress={(page) => handleSaveProgress(r.id, page)}
                saving={savingPostIds.has(r.id)}
                saveError={progressErrors[r.id] ?? null}
                onPhotoUpload={(file) => handlePhotoUpload(r.id, file)}
                photoUploading={uploadingPhotoIds.has(r.id)}
                photoError={photoErrors[r.id] ?? null}
              />
            ) : (
              <div className="flex gap-3">
                <ReviewPhoto
                  postId={r.id}
                  photoUrl={photoUrls[r.id] ?? null}
                  onUpload={(file) => handlePhotoUpload(r.id, file)}
                  uploading={uploadingPhotoIds.has(r.id)}
                  error={photoErrors[r.id] ?? null}
                />
                <div className="flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold">{r.title}</h2>
                    <span className="shrink-0 text-sm font-semibold text-blue-700">{r.rating}/10</span>
                  </div>
                  <p className="text-xs text-gray-600">
                    {authorOf(r)} · {timeAgo(r.created_at)}
                  </p>
                  <p className="mt-1 text-sm">{r.body}</p>
                  {reviewMetaLine(r).length > 0 && (
                    <p className="mt-1 text-xs text-gray-500">{reviewMetaLine(r).join(' · ')}</p>
                  )}
                </div>
              </div>
            )}
            <div className="mt-1 text-right">
              {(r.category === 'libros' || r.created_by === currentUserId) && (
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
