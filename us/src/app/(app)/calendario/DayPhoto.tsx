'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { CalendarDayPhoto } from '@/lib/calendario/plans'

export default function DayPhoto({
  spaceId,
  date,
  uploadedBy,
  photo,
  onChanged,
}: {
  spaceId: string
  date: string
  uploadedBy: string
  photo: CalendarDayPhoto | null
  onChanged: () => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const storagePath = photo?.storage_path ?? null

  useEffect(() => {
    if (!storagePath) {
      setUrl(null)
      return
    }
    let cancelled = false
    const supabase = createClient()
    supabase.storage
      .from('calendar-photos')
      .createSignedUrl(storagePath, 3600)
      .then(({ data }) => {
        if (cancelled) return
        setUrl(data?.signedUrl ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [storagePath])

  useEffect(() => {
    if (!lightboxOpen) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setLightboxOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [lightboxOpen])

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset immediately: without this, picking the same file again after a
    // failed attempt fires no change event (the input's value never
    // actually changed) — same fix as Perfil's avatar upload.
    e.target.value = ''
    if (!file) return

    setError(null)
    setUploading(true)
    const supabase = createClient()
    const path = `${spaceId}/${date}`

    const { error: uploadError } = await supabase.storage
      .from('calendar-photos')
      .upload(path, file, { upsert: true })

    if (uploadError) {
      setUploading(false)
      setError(uploadError.message)
      return
    }

    const { error: dbError } = await supabase
      .from('calendar_day_photos')
      .upsert(
        { space_id: spaceId, date, storage_path: path, uploaded_by: uploadedBy },
        { onConflict: 'space_id,date' }
      )

    setUploading(false)
    if (dbError) {
      setError(dbError.message)
      return
    }

    onChanged()
  }

  return (
    <div className="mt-3">
      {url ? (
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="h-20 w-20 overflow-hidden rounded-lg border border-gray-300"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config */}
          <img src={url} alt="" className="h-full w-full object-cover" />
        </button>
      ) : (
        <p className="text-sm text-gray-500">Sin foto todavía.</p>
      )}

      <label
        htmlFor="day-photo-input"
        className="mt-2 inline-block cursor-pointer rounded border border-blue-600 px-3 py-1 text-xs text-blue-600"
      >
        {uploading ? 'Subiendo...' : url ? 'Cambiar foto' : '+ Añadir foto'}
      </label>
      <input
        id="day-photo-input"
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={uploading}
        onChange={handleUpload}
      />
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}

      {lightboxOpen && url && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxOpen(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
          <img src={url} alt="" className="max-h-full max-w-full rounded" />
        </div>
      )}
    </div>
  )
}
