'use client'

import Link from 'next/link'
import Avatar from './Avatar'

/** Round avatar (photo or initial) that links to /perfil, shown top-right. */
export default function ProfileButton({ userId, userName }: { userId: string; userName: string }) {
  return (
    <Link href="/perfil" aria-label="Perfil" className="block rounded-full">
      <Avatar userId={userId} name={userName} size={36} />
    </Link>
  )
}
