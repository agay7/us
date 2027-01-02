'use client'

import { useEffect, useState } from 'react'
import { CATEGORY_LABEL, type PostCategory, type PostKind } from '@/lib/tablon/posts'

export type PostFormValues = {
  kind: PostKind
  title: string | null
  body: string | null
  category: PostCategory | null
  rating: number | null
  coverFile: File | null
  totalPages: number | null
  place: string | null
  eventDate: string | null
  price: number | null
  favoriteCharacter: string | null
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
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [totalPages, setTotalPages] = useState<number | null>(null)
  const [place, setPlace] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [price, setPrice] = useState<number | null>(null)
  const [favoriteCharacter, setFavoriteCharacter] = useState('')

  useEffect(() => {
    setCategory(initialCategory)
  }, [initialCategory])

  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(coverFile)
    setCoverPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [coverFile])

  const isReview = kind === 'review'
  const isLibros = isReview && category === 'libros'
  const showPlaceAndDate = isReview && !isLibros
  const showPrice = isReview && category === 'restaurantes'
  const showFavoriteCharacter = isReview && category === 'peliculas'
  const valid = isLibros
    ? title.trim().length > 0 && totalPages !== null && Number.isInteger(totalPages) && totalPages > 0
    : body.trim().length > 0 && (!isReview || (title.trim().length > 0 && rating !== null))

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        onSubmit({
          kind,
          title: isReview ? title.trim() : null,
          body: isLibros ? null : body.trim(),
          category: isReview ? category : null,
          rating: isLibros ? null : isReview ? rating : null,
          coverFile: isReview ? coverFile : null,
          totalPages: isLibros ? totalPages : null,
          place: showPlaceAndDate ? place.trim() || null : null,
          eventDate: showPlaceAndDate ? eventDate || null : null,
          price: showPrice ? price : null,
          favoriteCharacter: showFavoriteCharacter ? favoriteCharacter.trim() || null : null,
        })
      }}
      className="flex flex-col gap-2 rounded-xl bg-gray-100 p-3 text-gray-900"
    >
      <h2 className="text-sm font-semibold">{TITLE[kind]}</h2>

      {isReview && (
        <>
          <label htmlFor="post-title" className="sr-only">
            {isLibros ? 'Título del libro' : 'Qué reseñas'}
          </label>
          <input
            id="post-title"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isLibros ? 'Título del libro' : 'Qué reseñas'}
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

          <label htmlFor="post-cover" className="text-xs font-medium text-gray-700">
            Foto (opcional)
          </label>
          <input
            id="post-cover"
            type="file"
            accept="image/*"
            onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
            className="text-xs"
          />
          {coverPreviewUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- local object URL preview, not a remote image
            <img src={coverPreviewUrl} alt="Vista previa de la foto" className="h-24 w-16 rounded object-cover" />
          )}

          {isLibros ? (
            <>
              <label htmlFor="post-total-pages" className="sr-only">
                Páginas totales
              </label>
              <input
                id="post-total-pages"
                type="number"
                min={1}
                value={totalPages ?? ''}
                onChange={(e) => setTotalPages(e.target.value === '' ? null : Number(e.target.value))}
                placeholder="Páginas totales"
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          ) : (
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
          )}

          {showPlaceAndDate && (
            <>
              <label htmlFor="post-place" className="sr-only">
                Lugar
              </label>
              <input
                id="post-place"
                value={place}
                maxLength={80}
                onChange={(e) => setPlace(e.target.value)}
                placeholder={category === 'peliculas' ? 'Dónde lo visteis (opcional)' : 'Lugar (opcional)'}
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />

              <label htmlFor="post-event-date" className="text-xs font-medium text-gray-700">
                Fecha (opcional)
              </label>
              <input
                id="post-event-date"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          )}

          {showPrice && (
            <>
              <label htmlFor="post-price" className="sr-only">
                Precio
              </label>
              <input
                id="post-price"
                type="number"
                min={0}
                max={9999.99}
                step="0.01"
                value={price ?? ''}
                onChange={(e) => setPrice(e.target.value === '' ? null : Number(e.target.value))}
                placeholder="Precio en € (opcional)"
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          )}

          {showFavoriteCharacter && (
            <>
              <label htmlFor="post-favorite-character" className="sr-only">
                Personaje favorito
              </label>
              <input
                id="post-favorite-character"
                value={favoriteCharacter}
                maxLength={80}
                onChange={(e) => setFavoriteCharacter(e.target.value)}
                placeholder="Personaje favorito (opcional)"
                className="rounded border bg-white px-2 py-1.5 text-sm"
              />
            </>
          )}
        </>
      )}

      {!isLibros && (
        <>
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
        </>
      )}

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
