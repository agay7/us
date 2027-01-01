'use client'

import { useEffect, useState } from 'react'
import { bookProgressPercent, type PostRow } from '@/lib/tablon/posts'

function ProgressRow({
  label,
  page,
  totalPages,
  editable,
  saving,
  onSave,
}: {
  label: string
  page: number
  totalPages: number
  editable: boolean
  saving?: boolean
  onSave?: (page: number) => void
}) {
  const pct = bookProgressPercent(page, totalPages)
  const done = totalPages > 0 && page >= totalPages
  const [inputValue, setInputValue] = useState(String(page))

  useEffect(() => {
    setInputValue(String(page))
  }, [page])

  return (
    <div className="mt-2">
      <div className="flex items-center justify-between text-xs text-gray-600">
        <span>{label}</span>
        <span>{done ? '✓ Terminado' : `${page}/${totalPages} · ${pct}%`}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-gray-200">
        <div className="h-2 rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
      </div>
      {editable && (
        <div className="mt-1 flex items-center gap-2">
          <label className="flex items-center gap-1">
            <span className="sr-only">Página actual</span>
            <input
              type="number"
              min={0}
              max={totalPages}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              disabled={saving}
              className="w-20 rounded border bg-white px-2 py-1 text-xs"
            />
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              const n = Number(inputValue)
              const clamped =
                inputValue.trim() !== '' && Number.isFinite(n) ? Math.min(totalPages, Math.max(0, Math.round(n))) : page
              onSave?.(clamped)
            }}
            className="rounded border px-2 py-1 text-xs disabled:opacity-50"
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      )}
    </div>
  )
}

export default function BookCard({
  post,
  coverUrl,
  currentUserPage,
  partnerName,
  partnerPage,
  onSaveProgress,
  saving,
  saveError,
}: {
  post: PostRow
  coverUrl: string | null
  currentUserPage: number
  partnerName: string
  partnerPage: number
  onSaveProgress: (page: number) => void
  saving: boolean
  saveError: string | null
}) {
  const totalPages = post.total_pages ?? 0

  return (
    <div className="flex gap-3">
      <div className="h-24 w-16 shrink-0 overflow-hidden rounded bg-gray-200">
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
          <img src={coverUrl} alt="Portada" className="h-full w-full object-cover" />
        ) : (
          <div role="img" aria-label="Sin portada" className="flex h-full w-full items-center justify-center text-2xl">
            📖
          </div>
        )}
      </div>
      <div className="flex-1">
        <h2 className="text-sm font-semibold">{post.title}</h2>

        <ProgressRow label="Tú" page={currentUserPage} totalPages={totalPages} editable saving={saving} onSave={onSaveProgress} />
        <ProgressRow label={partnerName} page={partnerPage} totalPages={totalPages} editable={false} />

        {saveError && <p className="mt-1 text-xs text-red-600">{saveError}</p>}
      </div>
    </div>
  )
}
