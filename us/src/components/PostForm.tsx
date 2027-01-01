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
  review: 'Nueva reseña',
}

export default function PostForm({
  kind,
  initialCategory = 'cervezas',
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  kind: PostKind
  initialCategory?: PostCategory
  busy: boolean
  error: string | null
  onSubmit: (values: PostFormValues) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<PostCategory>(initialCategory)
  const [rating, setRating] = useState<number | null>(null)
  const [body, setBody] = useState('')

  const isReview = kind === 'review'
  const valid = body.trim().length > 0 && (!isReview || (title.trim().length > 0 && rating !== null))

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit({
          kind,
          title: isReview ? title.trim() : null,
          body: body.trim(),
          category: isReview ? category : null,
          rating: isReview ? rating : null,
        })
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
      <h2 className="text-sm font-semibold">{TITLE[kind]}</h2>

      {isReview && (
        <>
          <label htmlFor="post-title" className="sr-only">
            Qué reseñas
          </label>
          <input
            id="post-title"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Qué reseñas"
            className="rounded border bg-white px-2 py-1.5 text-sm"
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

          <div role="radiogroup" aria-label="Nota" className="flex flex-wrap gap-1">
            {Array.from({ length: 11 }, (_, n) => n).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} de 10`}
                onClick={() => setRating(n)}
                className={`h-7 w-7 rounded text-xs font-semibold ${
                  rating === n ? 'bg-blue-600 text-white' : 'border bg-white text-gray-700'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </>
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
        placeholder={isReview ? 'Qué te ha parecido' : 'Escribe el anuncio'}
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
