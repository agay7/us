'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const TABS = [
  { href: '/retos', label: 'Retos' },
  { href: '/objetivos', label: 'Objetivos' },
]

export default function RetosObjetivosTabs() {
  const pathname = usePathname()

  return (
    <div role="tablist" className="flex border-b border-gray-200">
      {TABS.map((t) => {
        const active = pathname.startsWith(t.href)
        return (
          <Link
            key={t.href}
            href={t.href}
            role="tab"
            aria-selected={active}
            className={`flex-1 py-2 text-center text-sm font-semibold ${
              active ? 'border-b-2 border-blue-600 text-blue-600' : 'text-gray-500'
            }`}
          >
            {t.label}
          </Link>
        )
      })}
    </div>
  )
}
