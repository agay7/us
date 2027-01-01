'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

type NavItem = { href: string; label: string; icon: string; match?: string[] }

const ITEMS: NavItem[] = [
  { href: '/inicio', label: 'Inicio', icon: '🏠' },
  { href: '/calendario', label: 'Calendario', icon: '📅' },
  { href: '/tablon', label: 'Reseñas', icon: '⭐' },
  { href: '/retos', label: 'Retos y objetivos', icon: '🏆', match: ['/retos', '/objetivos'] },
  { href: '/viajes', label: 'Viajes', icon: '✈️' },
]

export default function BottomNav() {
  const pathname = usePathname()

  return (
    <nav className="fixed bottom-0 left-0 right-0 flex border-t border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
      {ITEMS.map((item) => {
        const active = (item.match ?? [item.href]).some((p) => pathname.startsWith(p))
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`flex flex-1 flex-col items-center py-2 text-xs ${
              active ? 'text-blue-600 dark:text-blue-400' : 'text-gray-500'
            }`}
          >
            <span className="text-lg">{item.icon}</span>
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
