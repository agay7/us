'use client'

export default function ReviewPhoto({
  postId,
  photoUrl,
  onUpload,
  uploading,
  error,
}: {
  postId: string
  photoUrl: string | null
  onUpload: (file: File) => void
  uploading: boolean
  error: string | null
}) {
  const inputId = `review-photo-input-${postId}`
  const label = uploading ? 'Subiendo...' : photoUrl ? 'Cambiar foto' : 'Añadir foto'

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset immediately: without this, picking the same file again after a
    // failed attempt fires no change event (the input's value never
    // actually changed) — same fix DayPhoto.tsx already uses.
    e.target.value = ''
    if (!file) return
    onUpload(file)
  }

  return (
    <div className="shrink-0">
      <div className="h-24 w-16 overflow-hidden rounded bg-gray-200">
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
          <img src={photoUrl} alt="Foto de la reseña" className="h-full w-full object-cover" />
        ) : (
          <div role="img" aria-label="Sin foto" className="flex h-full w-full items-center justify-center text-2xl">
            🖼️
          </div>
        )}
      </div>
      <label htmlFor={inputId} className="mt-1 block cursor-pointer text-center text-[10px] text-blue-600 underline">
        {label}
      </label>
      <input
        id={inputId}
        aria-label={label}
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={uploading}
        onChange={handleChange}
      />
      {error && <p className="mt-0.5 max-w-16 text-[10px] text-red-600">{error}</p>}
    </div>
  )
}
