// src/app/(app)/viajes/AddVisitForm.tsx
'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { geocodePlace } from '@/lib/viajes/geocode'
import { ZONES, type Zone } from '@/lib/viajes/zones'
import PhotoPicker from './PhotoPicker'

export default function AddVisitForm({
  spaceId,
  existingPlaceNames,
  initialName,
  initialZone,
  initialPlaceId,
  onDone,
}: {
  spaceId: string
  existingPlaceNames: Set<string>
  initialName?: string
  initialZone?: Zone
  initialPlaceId?: string
  onDone: () => void
}) {
  const [name, setName] = useState(initialName ?? '')
  const [zone, setZone] = useState<Zone>(initialZone ?? 'spain')
  const [together, setTogether] = useState(false)
  const [hasPartner, setHasPartner] = useState(false)
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [photos, setPhotos] = useState<FileList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('space_members')
      .select('user_id')
      .eq('space_id', spaceId)
      .then(({ data }) => setHasPartner((data?.length ?? 0) >= 2))
  }, [spaceId])

  // When converting an existing place (e.g. from the wishlist), the place
  // is already known — skip the duplicate-name check and the name/zone
  // inputs entirely, since there's nothing to create or rename here.
  const isDuplicate = !initialPlaceId && existingPlaceNames.has(name.trim().toLowerCase())

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (isDuplicate) {
      setError('Ese sitio ya está en tu lista de visitados. Edita esa entrada si fue de otra forma (juntos o por separado).')
      return
    }

    setLoading(true)

    const supabase = createClient()

    let placeId = initialPlaceId
    if (!placeId) {
      const geocoded = await geocodePlace(name)
      const { data, error: placeError } = await supabase.rpc('find_or_create_place', {
        p_name: name,
        p_scope: zone,
        p_lat: geocoded?.lat ?? null,
        p_lng: geocoded?.lng ?? null,
      })
      if (placeError) {
        setLoading(false)
        setError(placeError.message)
        return
      }
      placeId = data
    }

    const { data: visitId, error: visitError } = await supabase.rpc('add_visit', {
      p_space_id: spaceId,
      p_place_id: placeId,
      p_visited_at: date || null,
      p_note: note.trim() || null,
      p_together: together && hasPartner,
    })
    if (visitError) {
      setLoading(false)
      setError(visitError.message)
      return
    }

    if (photos) {
      for (const file of Array.from(photos)) {
        const path = `${spaceId}/${visitId}/${crypto.randomUUID()}-${file.name}`
        const { error: uploadError } = await supabase.storage.from('visit-photos').upload(path, file)
        if (uploadError) {
          setLoading(false)
          setError(uploadError.message)
          return
        }
        await supabase.rpc('add_visit_photo', { p_visit_id: visitId, p_url: path })
      }
    }

    setLoading(false)
    onDone()
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 p-4">
      {initialPlaceId ? (
        <p className="font-bold">{name}</p>
      ) : (
        <>
          <label htmlFor="place-name" className="sr-only">
            Nombre del sitio
          </label>
          <input
            id="place-name"
            required
            autoComplete="off"
            placeholder="Ej. Roma, Italia"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded border px-3 py-2"
          />
          {isDuplicate && (
            <p className="text-xs text-amber-600">
              Ya tienes &quot;{name.trim()}&quot; registrado. Edita esa visita en la lista si fue de otra forma.
            </p>
          )}

          <label htmlFor="place-zone" className="sr-only">
            Zona
          </label>
          <select
            id="place-zone"
            value={zone}
            onChange={(e) => setZone(e.target.value as Zone)}
            className="rounded border px-3 py-2"
          >
            {ZONES.map((z) => (
              <option key={z.value} value={z.value}>
                {z.icon} {z.label}
              </option>
            ))}
          </select>
        </>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={hasPartner && together}
          disabled={!hasPartner}
          onChange={(e) => setTogether(e.target.checked)}
        />
        Fuimos juntos
      </label>
      {!hasPartner && (
        <p className="text-xs text-gray-500">Tu pareja todavía no se ha unido a este space.</p>
      )}

      <label htmlFor="visit-date" className="text-sm">
        Fecha de la visita (opcional)
      </label>
      <input
        id="visit-date"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="rounded border px-3 py-2"
      />

      <label htmlFor="visit-note" className="text-sm">
        Nota (opcional)
      </label>
      <textarea
        id="visit-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        className="rounded border px-3 py-2"
      />

      <label htmlFor="visit-photos" className="text-sm">
        Fotos (opcional)
      </label>
      <PhotoPicker id="visit-photos" files={photos} onChange={setPhotos} />

      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={loading || isDuplicate}
        className="rounded bg-blue-600 py-2 text-white disabled:opacity-50"
      >
        {loading ? 'Guardando...' : 'Guardar'}
      </button>
    </form>
  )
}
