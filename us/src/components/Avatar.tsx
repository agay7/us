'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { subscribeAvatarChanged } from '@/lib/avatarBus'

// Resolves a user's avatar on its own (profiles.avatar_url -> a signed
// Storage URL) so any screen can drop in <Avatar userId name /> without
// having to thread avatar data through its own data-fetching — the
// signed-URL round trip is cheap and this app's spaces only ever have 1-2
// members, so a few extra requests per screen is not a real cost.
export default function Avatar({
  userId,
  name,
  size = 32,
}: {
  userId: string
  name: string
  size?: number
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  // BottomNav lives in the (app) layout and never remounts while
  // navigating client-side, so without this an avatar uploaded on Perfil
  // would never show up in the nav until a full page reload — this
  // instance just never re-ran its fetch effect, since userId alone
  // doesn't change when you update your own photo.
  useEffect(() => {
    return subscribeAvatarChanged((changedUserId) => {
      if (changedUserId === userId) setRefreshTick((t) => t + 1)
    })
  }, [userId])

  useEffect(() => {
    let cancelled = false
    const supabase = createClient()

    supabase
      .from('profiles')
      .select('avatar_url')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data?.avatar_url) return
        supabase.storage
          .from('avatars')
          .createSignedUrl(data.avatar_url, 3600)
          .then(({ data: signed }) => {
            if (!cancelled) setUrl(signed?.signedUrl ?? null)
          })
      })

    return () => {
      cancelled = true
    }
  }, [userId, refreshTick])

  const initial = (name || '?').trim().charAt(0).toUpperCase()

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-gray-300 bg-gray-100 font-bold text-gray-400"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        initial
      )}
    </span>
  )
}
