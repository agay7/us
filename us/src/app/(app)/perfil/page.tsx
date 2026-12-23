'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { notifyAvatarChanged } from '@/lib/avatarBus'

export default function PerfilPage() {
  const router = useRouter()
  const [userId, setUserId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [savedName, setSavedName] = useState('')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function loadProfile() {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()

      if (!user) {
        setLoading(false)
        return
      }
      setUserId(user.id)

      const { data } = await supabase
        .from('profiles')
        .select('display_name, avatar_url')
        .eq('user_id', user.id)
        .maybeSingle()

      setName(data?.display_name ?? '')
      setSavedName(data?.display_name ?? '')
      setLoading(false)

      if (data?.avatar_url) {
        const { data: signed } = await supabase.storage
          .from('avatars')
          .createSignedUrl(data.avatar_url, 3600)
        setAvatarUrl(signed?.signedUrl ?? null)
      }
    }

    loadProfile()
  }, [])

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSaving(true)

    const supabase = createClient()
    const { error } = await supabase.rpc('update_display_name', { p_display_name: name })

    setSaving(false)

    if (error) {
      setError(
        error.message === 'invalid_display_name'
          ? 'El nombre no puede estar vacío.'
          : error.message
      )
      return
    }

    setSavedName(name)
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset immediately (not just at the end): without this, picking the
    // same file again after a failed attempt fires no change event, since
    // the input's value never actually changed.
    e.target.value = ''
    if (!file || !userId) return

    setAvatarError(null)
    setUploadingAvatar(true)

    const supabase = createClient()
    const path = `${userId}/avatar`

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, file, { upsert: true })

    if (uploadError) {
      setUploadingAvatar(false)
      setAvatarError(uploadError.message)
      return
    }

    const { error: rpcError } = await supabase.rpc('update_avatar', { p_avatar_url: path })
    if (rpcError) {
      setUploadingAvatar(false)
      setAvatarError(rpcError.message)
      return
    }

    const { data: signed } = await supabase.storage.from('avatars').createSignedUrl(path, 3600)
    setAvatarUrl(signed?.signedUrl ?? null)
    setUploadingAvatar(false)
    notifyAvatarChanged(userId)
  }

  async function handleLogout() {
    const supabase = createClient()
    await supabase.auth.signOut()
    router.push('/login')
  }

  const initial = (savedName || '?').trim().charAt(0).toUpperCase()

  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Perfil</h1>

      {!loading && (
        <>
          <div className="mt-4 flex flex-col items-center gap-2">
            <label
              htmlFor="avatar-input"
              className="group relative h-24 w-24 cursor-pointer overflow-hidden rounded-full border bg-gray-100"
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
                <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-3xl font-bold text-gray-400">
                  {initial}
                </span>
              )}
              <span
                className={`absolute inset-0 flex items-center justify-center bg-black/40 text-xs text-white ${
                  uploadingAvatar ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {uploadingAvatar ? 'Subiendo...' : 'Cambiar'}
              </span>
            </label>
            <input
              id="avatar-input"
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={uploadingAvatar}
              onChange={handleAvatarChange}
            />
            {avatarError && <p className="text-sm text-red-600">{avatarError}</p>}
          </div>

          <form onSubmit={handleSave} className="mt-4 flex max-w-xs flex-col gap-3">
            <label htmlFor="display-name" className="text-sm">
              Tu nombre
            </label>
            <input
              id="display-name"
              required
              autoComplete="given-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded border px-3 py-2"
            />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={saving || name === savedName}
              className="rounded bg-blue-600 py-2 text-white disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar nombre'}
            </button>
          </form>
        </>
      )}

      <button
        onClick={handleLogout}
        className="mt-6 rounded bg-gray-200 px-4 py-2 text-sm text-gray-900"
      >
        Cerrar sesión
      </button>
    </main>
  )
}
