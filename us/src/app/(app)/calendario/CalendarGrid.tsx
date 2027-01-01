'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  MAX_MONTH,
  MIN_MONTH,
  OWNER_COLOR,
  defaultMonth,
  monthGridDays,
  ownerColorsForDate,
  shiftMonth,
  type CalendarDayPhoto,
  type CalendarPlan,
  type PlanOwner,
} from '@/lib/calendario/plans'

const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const OWNER_DOT_ORDER: PlanOwner[] = ['olaia', 'alberto', 'comun']

function todayUTCString(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function CalendarGrid({
  viewedMonth,
  onMonthChange,
  plans,
  photos,
  selectedDate,
  onSelectDate,
}: {
  viewedMonth: string
  onMonthChange: (month: string) => void
  plans: CalendarPlan[]
  photos: CalendarDayPhoto[]
  selectedDate: string | null
  onSelectDate: (date: string) => void
}) {
  // Takes the raw `photos` array so its reference stays stable across
  // unrelated re-renders (same reasoning as VisitPhotos.tsx) — paths are
  // derived here via useMemo rather than requiring the caller to pre-map.
  const photoPaths = useMemo(() => photos.map((p) => p.storage_path), [photos])
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({})

  useEffect(() => {
    if (photoPaths.length === 0) {
      setThumbUrls({})
      return
    }
    let cancelled = false
    const supabase = createClient()
    supabase.storage
      .from('calendar-photos')
      .createSignedUrls(photoPaths, 3600)
      .then(({ data }) => {
        if (cancelled || !data) return
        const map: Record<string, string> = {}
        photos.forEach((photo, index) => {
          const url = data[index]?.signedUrl
          if (url) map[photo.date] = url
        })
        setThumbUrls(map)
      })
    return () => {
      cancelled = true
    }
  }, [photoPaths, photos])

  const cells = monthGridDays(viewedMonth)
  const today = todayUTCString()
  const [year, month] = viewedMonth.split('-').map(Number)
  const rawMonthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('es-ES', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  // Tailwind's `capitalize` transforms every word (turning "de" into "De"),
  // so capitalize only the leading character here instead of via CSS.
  const monthLabel = rawMonthLabel.charAt(0).toUpperCase() + rawMonthLabel.slice(1)

  return (
    <div>
      <div className="flex items-center gap-1 px-3 py-1.5">
        <button
          type="button"
          onClick={() => onMonthChange(shiftMonth(viewedMonth, -1))}
          disabled={viewedMonth <= MIN_MONTH}
          aria-label="Mes anterior"
          className="px-2 text-lg disabled:opacity-30"
        >
          ‹
        </button>
        <h2 className="flex-1 text-center text-sm font-semibold">{monthLabel}</h2>
        <button
          type="button"
          onClick={() => onMonthChange(shiftMonth(viewedMonth, 1))}
          disabled={viewedMonth >= MAX_MONTH}
          aria-label="Mes siguiente"
          className="px-2 text-lg disabled:opacity-30"
        >
          ›
        </button>
        <button
          type="button"
          onClick={() => onMonthChange(defaultMonth())}
          className="ml-1 rounded-full border border-gray-300 px-2 py-0.5 text-xs font-medium text-gray-600 dark:border-gray-700 dark:text-gray-300"
        >
          Hoy
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 px-3 text-center text-xs text-gray-500 dark:text-gray-400">
        {WEEKDAY_LABELS.map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 p-3 pt-1">
        {cells.map((cell) => {
          const dayNum = Number(cell.date.slice(8, 10))
          const owners = ownerColorsForDate(plans, cell.date)
          const thumbUrl = thumbUrls[cell.date]
          const isToday = cell.date === today
          const isSelected = cell.date === selectedDate

          return (
            <button
              key={cell.date}
              type="button"
              disabled={!cell.inMonth}
              onClick={() => onSelectDate(cell.date)}
              className={`relative h-12 overflow-hidden rounded-lg text-xs ${
                !cell.inMonth ? 'text-gray-300 dark:text-gray-700' : 'text-gray-900 dark:text-gray-100'
              } ${isToday ? 'ring-2 ring-blue-500' : ''} ${
                isSelected ? 'bg-blue-100 !text-gray-900' : 'bg-gray-100 dark:bg-gray-800'
              }`}
            >
              {thumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- signed Supabase Storage URL, expires, not worth next/image's remote-pattern config
                <img
                  src={thumbUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover opacity-60"
                />
              )}
              <span className="relative z-10 flex h-full w-full flex-col items-center justify-center">
                {dayNum}
                {owners.size > 0 && (
                  <span className="mt-0.5 flex gap-0.5">
                    {OWNER_DOT_ORDER.filter((o) => owners.has(o)).map((o) => (
                      <span
                        key={o}
                        className="h-1 w-1 rounded-full"
                        style={{ backgroundColor: OWNER_COLOR[o] }}
                      />
                    ))}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
