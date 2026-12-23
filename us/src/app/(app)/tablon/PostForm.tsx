'use client'

import { useState } from 'react'
import { CATEGORY_LABEL, type PostCategory, type PostKind } from '@/lib/tablon/posts'

export type PostFormValues = {
  kind: PostKind
  title: string | null
  body: string
  category: PostCategory | null
  rating: number | null
}

const TITLE: Record<PostKind, string> = {
  announcement: 'Nuevo anuncio',
  recommendation: 'Nueva recomendación',
  review: 'Nueva reseña',
}

export default function PostForm({
  kind,
  initialTitle = '',
  initialCategory = 'comida',
  lockTitle = false,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  kind: PostKind
  initialTitle?: string
  initialCategory?: PostCategory
  lockTitle?: boolean
  busy: boolean
  error: string | null
  onSubmit: (values: PostFormValues) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initialTitle)
  const [category, setCategory] = useState<PostCategory>(initialCategory)
  const [rating, setRating] = useState<number | null>(null)
  const [body, setBody] = useState('')

  const needsTitle = kind !== 'announcement'
  const isReview = kind === 'review'
  const valid =
    body.trim().length > 0 && (!needsTitle || title.trim().length > 0) && (!isReview || rating !== null)

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit({
          kind,
          title: needsTitle ? title.trim() : null,
          body: body.trim(),
          category: needsTitle ? category : null,
          rating: isReview ? rating : null,
        })
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
      <h2 className="text-sm font-semibold">{TITLE[kind]}</h2>

      {needsTitle && (
        <>
          <label htmlFor="post-title" className="sr-only">
            {isReview ? 'Qué reseñas' : 'Qué recomiendas'}
          </label>
          <input
            id="post-title"
            value={title}
            maxLength={80}
            disabled={lockTitle}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isReview ? 'Qué reseñas' : 'Qué recomiendas'}
            className="rounded border bg-white px-2 py-1.5 text-sm disabled:bg-gray-200"
          />
          <label htmlFor="post-category" className="sr-only">
            Categoría
          </label>
          <select
            id="post-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as PostCategory)}
            className="rounded border bg-white px-2 py-1.5 text-sm"
          >
            {(Object.keys(CATEGORY_LABEL) as PostCategory[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </>
      )}

      {isReview && (
        <div role="radiogroup" aria-label="Puntuación" className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} de 5`}
              onClick={() => setRating(n)}
              className={`text-2xl leading-none ${rating !== null && n <= rating ? 'text-amber-500' : 'text-gray-400'}`}
            >
              {rating !== null && n <= rating ? '★' : '☆'}
            </button>
          ))}
        </div>
      )}

      <label htmlFor="post-body" className="sr-only">
        Texto
      </label>
      <textarea
        id="post-body"
        value={body}
        maxLength={500}
        rows={3}
        onChange={(e) => setBody(e.target.value)}
        placeholder={isReview ? 'Qué te ha parecido' : kind === 'recommendation' ? 'Por qué lo recomiendas' : 'Escribe el anuncio'}
        className="rounded border bg-white px-2 py-1.5 text-sm"
      />

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!valid || busy}
          className="rounded bg-blue-600 px-3 py-1.5 text-xs text-white disabled:opacity-50"
        >
          {busy ? 'Guardando...' : 'Publicar'}
        </button>
        <button type="button" onClick={onCancel} className="rounded border px-3 py-1.5 text-xs">
          Cancelar
        </button>
      </div>
    </form>
  )
}
